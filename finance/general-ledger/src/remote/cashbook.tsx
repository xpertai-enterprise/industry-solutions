import { remoteText } from './remote.locale'
import { useMemo, useRef, useState } from 'react'
import {
  Icon,
  Badge,
  Button,
  Checkbox,
  Input,
  Label,
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableFooter,
  cn
} from '@xpert-ai/shadcn-ui'
import {
  Add01Icon,
  BankIcon,
  Delete02Icon,
  Download01Icon,
  FileInputIcon,
  PrinterIcon,
  Search01Icon,
  NoteEditIcon,
  BookOpenCheckIcon
} from '@hugeicons/core-free-icons'
import { cashbook, canUnlink, matchingVouchers, reservedCashSource, willDiscardOnUnlink } from '../domain/cashbook.js'
import { money, parseAmount } from '../domain/ledger.js'
import type { Account, CashCommand, CashRecord } from '../domain/types.js'
import type { FinanceProps } from './view-types'
import { Choose, Confirm, tr } from './shared'
import { Quote } from './Quote'
import { ActionDialog } from './vouchers.ui'
import {
  cashExport,
  cashView,
  defaultFilters,
  flowLabel,
  monthBounds,
  statusLabel,
  voucherNumber,
  type Filters,
  type Row
} from './cashbook.model'
import { Editor, ImportCsv, LinkVoucher, download } from './cashbook.forms'
import { BatchEditor } from './cashbook.batch'

type Modal =
  | { kind: 'add' | 'import' | 'print' | 'generate' }
  | { kind: 'batch'; rows: Row[] }
  | { kind: 'edit' | 'link' | 'unlink' | 'delete'; record: CashRecord }

export function Cashbook(p: FinanceProps) {
  const t = tr(p.locale)
  const accounts = p.book.accounts.filter((a) => a.cash && a.category === 'asset')
  const [code, select] = useState(p.focus ?? '1002')
  const account = accounts.find((a) => a.code === code) ?? accounts[0]
  if (!account || !p.book.active || p.period.status === 'future')
    return (
      <div className="space-y-3 py-8 text-center text-sm">
        <p>
          {!account
            ? t(...remoteText.cashbook.thereAreNoCashAccounts)
            : p.book.active
              ? t(...remoteText.cashbook.closeThePreviousPeriodFirst)
              : t(...remoteText.cashbook.activateTheLedgerBeforeRecordingCashMovements)}
        </p>
        {!p.book.active && <Button onClick={() => p.go('opening')}>{t(...remoteText.cashbook.enterOpeningBalances)}</Button>}
      </div>
    )
  return (
    <AccountJournal key={[p.book.id, p.period.id, account.code].join('/')} p={p} {...{ accounts, account, select }} />
  )
}

function AccountJournal({
  p,
  accounts,
  account,
  select
}: {
  p: FinanceProps
  accounts: Account[]
  account: Account
  select: (s: string) => void
}) {
  const { book, period, locale, go } = p,
    t = tr(locale)
  const code = account.code,
    accountName = code + ' ' + account.name
  const writable = period.status === 'open' && !period.vouchers.some((v) => v.kind === 'closing')
  const [filters, set] = useState(() => defaultFilters(period.id))
  const [selected, choose] = useState<string[]>([])
  const [modal, open] = useState<Modal>()
  const [actual, enter] = useState('')
  const busy = useRef(false)
  const sheet = useMemo(() => cashbook(book, period, code, locale), [book, period, code, locale])
  const dates = monthBounds(period.id)
  const view = cashView(sheet, filters, period.id)
  const canSelect = (r: Row) => writable && !!r.record && !r.record.voucherId
  const eligible = view.rows.filter(canSelect)
  const chosen = eligible.filter((r) => selected.includes(r.id))
  const all = eligible.length > 0 && chosen.length === eligible.length
  const filtered = view.filtered || view.from !== dates.from || view.to !== dates.to
  const title = [book.company, book.name, accountName, t(...remoteText.cashbook.cashbook)].join(' · ')
  const statuses: [string, string][] = [
    ['all', t(...remoteText.cashbook.allStatuses)],
    ['unlinked', t(...remoteText.cashbook.model.unlinked)],
    ['pending', t(...remoteText.cashbook.linkedUnposted)],
    ['posted', t(...remoteText.cashbook.posted)]
  ]
  const detail = [
    view.from + ' — ' + view.to,
    statuses.find(([key]) => key === filters.status)?.[1],
    filters.search.trim(),
    t(...remoteText.cashbook.cny),
    view.filtered && t(...remoteText.cashbook.filteredTotalsUnfilteredBalances)
  ]
    .filter(Boolean)
    .join(' · ')
  const close = () => open(undefined)
  function filter(changes: Partial<Filters>) {
    set({ ...filters, ...changes })
    choose([])
  }
  async function submit(command: CashCommand) {
    if (busy.current) return
    busy.current = true
    try {
      if (await p.run(command)) {
        choose([])
        if (
          command.type === 'cashAdd' ||
          command.type === 'cashEdit' ||
          command.type === 'cashGenerate' ||
          command.type === 'cashLink'
        )
          set(defaultFilters(period.id))
        close()
      }
    } finally {
      busy.current = false
    }
  }
  const forms = { p, account: code, close, submit }
  const saveFile = (kind: 'csv' | 'html') =>
    download(p, cashExport(title, detail, view, locale, kind), accountName + '_' + view.from + '_' + view.to, kind)
  const amount = actual.trim() ? parseAmount(actual) : undefined
  const variance = amount == null ? undefined : amount - sheet.closing
  const balanceCaption =
    view.from === dates.from ? t(...remoteText.cashbook.openingBalance) : t(...remoteText.cashbook.balanceBroughtForward)
  const totalCaption = view.filtered ? t(...remoteText.cashbook.shownTotals) : t(...remoteText.books.total)
  const inc = t(...remoteText.cashbook.receiptsDr),
    out = t(...remoteText.cashbook.paymentsCr),
    balance = t(...remoteText.cashbook.model.balance)
  const selectionLabel = t(...remoteText.cashbook.selectAllUnlinkedEntries)
  const selectAll = (
    <Checkbox
      aria-label={selectionLabel}
      disabled={!eligible.length}
      checked={all ? true : chosen.length ? 'indeterminate' : false}
      onCheckedChange={() => choose(all ? [] : eligible.map((r) => r.id))}
    />
  )
  const metrics = [
    [t(...remoteText.cashbook.monthOpening), sheet.opening],
    [t(...remoteText.cashbook.monthReceipts), sheet.income],
    [t(...remoteText.cashbook.monthPayments), sheet.expense],
    [t(...remoteText.cashbook.cashbookBalance), sheet.closing],
    [t(...remoteText.cashbook.postedGl), sheet.postedClosing],
    [t(...remoteText.cashbook.bookGl), sheet.difference]
  ] as const
  return (
    <section className="cb-page min-w-0 space-y-3">
      <div className="cb-tools flex flex-wrap items-center gap-2">
        <Choose
          label={t(...remoteText.cashbook.cashAccount)}
          icon={<Icon icon={BankIcon} />}
          cls="max-w-full font-medium"
          choices={accounts.map((a) => [a.code, a.code + ' ' + a.name])}
          value={code}
          change={select}
        />
        <Quote p={p} selection={{ kind: 'cashbook', account: code }} />
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {writable && (
            <Button variant="outline" size="sm" onClick={() => open({ kind: 'import' })}>
              <Icon icon={FileInputIcon} />
              {t(...remoteText.cashbook.import)}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={view.invalid || p.canExport === false}
            onClick={() => saveFile('csv')}
          >
            <Icon icon={Download01Icon} />
            {t(...remoteText.analysis.exportCsv)}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={view.invalid || p.canExport === false}
            onClick={() => open({ kind: 'print' })}
          >
            <Icon icon={PrinterIcon} />
            {t(...remoteText.cashbook.print)}
          </Button>
          {writable && (
            <Button size="sm" onClick={() => open({ kind: 'add' })}>
              <Icon icon={Add01Icon} />
              {t(...remoteText.cashbook.newEntry)}
            </Button>
          )}
        </div>
      </div>
      <div className="cb-print-only">
        <h2>{title}</h2>
        {detail}
      </div>
      <div className="cb-tools rounded-lg border bg-muted/25">
        <dl className="cb-metrics">
          {metrics.map(([label, n], i) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd
                className={cn(
                  'mt-1 break-words font-semibold tabular-nums',
                  i === 3 && 'text-primary',
                  i === 5 && n !== 0 && 'text-destructive'
                )}
              >
                {money(n)}
              </dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t bg-card px-3 py-2 text-xs">
          <Badge variant={sheet.reconciled ? 'success' : 'warning'}>
            {sheet.reconciled ? t(...remoteText.cashbook.glBalanced) : t(...remoteText.cashbook.reviewNeeded)}
          </Badge>
          <span className="text-muted-foreground">
            {t(...remoteText.cashbook.unlinkedPrefix)}
            {sheet.unlinked} · {t(...remoteText.cashbook.linkedUnpostedPrefix)}
            {sheet.pending}
          </span>
          <Button variant="link" size="xs" className="px-0" onClick={() => go('ledger', code)}>
            {t(...remoteText.cashbook.viewLedger)}
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Label className="text-xs">
              {t(...remoteText.banking.reports.actualBalance)}
              <Input
                className="h-7 w-28 text-right text-xs tabular-nums"
                inputMode="decimal"
                value={actual}
                placeholder={t(...remoteText.cashbook.checkOnly)}
                onChange={(e) => enter(e.target.value)}
              />
            </Label>
            {amount === null ? (
              <span className="text-destructive">{t(...remoteText.cashbook.checkAmount)}</span>
            ) : (
              <span className={cn('tabular-nums', variance ? 'text-destructive' : 'text-muted-foreground')}>
                {t(...remoteText.cashbook.actualBook)}
                {variance == null ? '—' : money(variance)}
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="cb-tools flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Input
            className="cb-date"
            type="date"
            aria-label={t(...remoteText.cashbook.fromDate)}
            min={dates.from}
            max={dates.to}
            value={filters.from}
            onChange={(e) => filter({ from: e.target.value })}
          />
          <span className="text-xs text-muted-foreground">–</span>
          <Input
            className="cb-date"
            type="date"
            aria-label={t(...remoteText.cashbook.toDate)}
            min={dates.from}
            max={dates.to}
            value={filters.to}
            onChange={(e) => filter({ to: e.target.value })}
          />
        </div>
        <Choose
          label={t(...remoteText.cashbook.voucherStatus)}
          cls="h-8 text-[13px]"
          value={filters.status}
          choices={statuses}
          change={(status) => filter({ status })}
        />
        <div className="relative min-w-40 flex-1">
          <Icon icon={Search01Icon} className="absolute left-2 top-2 size-4 text-muted-foreground" />
          <Input
            className="h-8 pl-8 text-[13px]"
            value={filters.search}
            placeholder={t(...remoteText.cashbook.summaryPartyRef)}
            aria-label={t(...remoteText.cashbook.searchEntries)}
            onChange={(e) => filter({ search: e.target.value })}
          />
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={!filtered && !view.invalid}
          onClick={() => filter(defaultFilters(period.id))}
        >
          {t(...remoteText.cashbook.showAll)}
        </Button>
      </div>
      {view.invalid ? (
        <p role="alert" className="rounded-lg bg-destructive/5 p-4 text-sm text-destructive">
          {t(
            ...remoteText.cashbook.chooseAnOrderedDateRangeWithinTheCurrentPeriod
          )}
        </p>
      ) : (
        <>
          <div className="cb-tools flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {writable && <span className="cb-small-only">{selectAll}</span>}
              <span className="tabular-nums text-muted-foreground">
                {view.rows.length} / {sheet.rows.length} {t(...remoteText.cashbook.entries)}
              </span>
              {writable && (
                <Button
                  size="sm"
                  disabled={!chosen.length || chosen.length > 500}
                  variant={chosen.length ? 'default' : 'outline'}
                  onClick={() => open({ kind: 'generate' })}
                >
                  <Icon icon={BookOpenCheckIcon} />
                  {t(...remoteText.cashbook.createVouchers)} ({chosen.length})
                </Button>
              )}
              {writable && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!chosen.length || chosen.length > 500}
                  onClick={() => open({ kind: 'batch', rows: chosen })}
                >
                  {t(...remoteText.cashbook.batch.batchActions)}
                </Button>
              )}
              {!!chosen.length && (
                <span>
                  {chosen.length > 500
                    ? t(...remoteText.cashbook.upTo500PerBatch)
                    : t(...remoteText.cashbook.netSelected) + money(chosen.reduce((n, r) => n + r.income - r.expense, 0))}
                </span>
              )}
              {!writable && <Badge variant="secondary">{t(...remoteText.cashbook.readOnly)}</Badge>}
            </div>
            <span className="text-muted-foreground">
              {view.filtered
                ? t(...remoteText.cashbook.totalsReflectTheFilterBalancesIncludeHiddenEntries)
                : t(...remoteText.cashbook.runningBalancesIncludeUnpostedEntriesCny)}
            </span>
          </div>
          <div className="cb-grid rounded-lg border">
            <Table className="cb-table text-[13px]">
              <TableHeader>
                <TableRow className="bg-muted/55">
                  <TableHead className="cb-tools w-8">{writable && selectAll}</TableHead>
                  <TableHead>{t(...remoteText.cashbook.dateNo)}</TableHead>
                  <TableHead>{t(...remoteText.cashbook.summaryCategory)}</TableHead>
                  <TableHead>{t(...remoteText.cashbook.batch.counterparty)}</TableHead>
                  {[inc, out, balance].map((s) => (
                    <TableHead key={s} className="text-right">
                      {s}
                    </TableHead>
                  ))}
                  <TableHead>{t(...remoteText.cashbook.model.voucher)}</TableHead>
                  <TableHead className="cb-tools text-right">{t(...remoteText.cashbook.actions)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="cb-total bg-muted/20">
                  <TableCell className="cb-tools"></TableCell>
                  <TableCell colSpan={5}>{balanceCaption}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(view.opening)}</TableCell>
                  <TableCell></TableCell>
                  <TableCell className="cb-tools"></TableCell>
                </TableRow>
                {!view.rows.length && (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center text-muted-foreground">
                      <div className="py-6">
                        {filtered
                          ? t(...remoteText.cashbook.noEntriesMatchYourFilters)
                          : writable
                            ? t(
                                ...remoteText.cashbook.addOrImportAnEntryPostedVouchersAlsoAppearAutomatically
                              )
                            : t(...remoteText.cashbook.noCashMovementsThisPeriod)}
                      </div>
                    </TableCell>
                  </TableRow>
                )}
                {view.rows.map((r) => {
                  const record = r.record,
                    voucher = r.voucher
                  const editable = canSelect(r),
                    marked = selected.includes(r.id)
                  return (
                    <TableRow key={r.id} className="cb-row" data-state={marked ? 'selected' : undefined}>
                      <TableCell className="cb-tools cb-pick">
                        {editable && (
                          <Checkbox
                            checked={marked}
                            aria-label={t(...remoteText.cashbook.selectPrefix) + r.number}
                            onCheckedChange={(v) =>
                              choose(v ? [...selected, r.id] : selected.filter((id) => id !== r.id))
                            }
                          />
                        )}
                      </TableCell>
                      <TableCell className="cb-id tabular-nums">
                        {r.date}
                        <span className="cb-sub">{r.number}</span>
                      </TableCell>
                      <TableCell className="cb-summary">
                        <span className="font-medium">{r.summary}</span>
                        <span className="cb-sub">{[r.category, r.document].filter(Boolean).join(' · ')}</span>
                      </TableCell>
                      <TableCell className="cb-party">
                        {r.party || r.aux || '—'}
                        <span className="cb-sub">
                          {r.counter || t(...remoteText.cashbook.split)} · {flowLabel(r.flow, locale)}
                        </span>
                      </TableCell>
                      <TableCell data-caption={inc} className="cb-amount text-right tabular-nums">
                        {r.income ? money(r.income) : '—'}
                      </TableCell>
                      <TableCell data-caption={out} className="cb-amount text-right tabular-nums">
                        {r.expense ? money(r.expense) : '—'}
                      </TableCell>
                      <TableCell data-caption={balance} className="cb-amount text-right font-medium tabular-nums">
                        {money(r.balance)}
                      </TableCell>
                      <TableCell className="cb-voucher">
                        {voucher ? (
                          <>
                            <Button
                              variant="link"
                              className="h-auto p-0 text-[13px]"
                              title={[statusLabel(r, locale), voucher.date, voucher.summary].join(' · ')}
                              onClick={() => go('journal', voucher.id)}
                            >
                              {voucher.number ??
                                (voucher.status === 'draft' ? t(...remoteText.cashbook.viewDraft) : statusLabel(r, locale))}
                            </Button>
                            <span className={cn('cb-sub', voucher.status === 'posted' && 'text-primary')}>
                              {voucher.number ? statusLabel(r, locale) : voucherNumber(r, locale)}
                            </span>
                          </>
                        ) : (
                          <Badge variant="warning">{statusLabel(r, locale)}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="cb-tools cb-actions">
                        {record && editable ? (
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="link"
                              size="xs"
                              className="px-1"
                              onClick={() => open({ kind: 'link', record })}
                            >
                              {t(...remoteText.cashbook.link)}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              title={t(...remoteText.cashbook.edit)}
                              aria-label={t(...remoteText.cashbook.editPrefix) + r.number}
                              onClick={() => open({ kind: 'edit', record })}
                            >
                              <Icon icon={NoteEditIcon} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              title={t(...remoteText.cashbook.delete)}
                              aria-label={t(...remoteText.cashbook.deletePrefix) + r.number}
                              onClick={() => open({ kind: 'delete', record })}
                            >
                              <Icon icon={Delete02Icon} />
                            </Button>
                          </div>
                        ) : record && canUnlink(period, record) ? (
                          <Button variant="ghost" size="xs" onClick={() => open({ kind: 'unlink', record })}>
                            {t(...remoteText.cashbook.unlink)}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {record ? t(...remoteText.cashbook.locked) : t(...remoteText.cashbook.fromGl)}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
              <TableFooter>
                <TableRow className="cb-total">
                  <TableCell className="cb-tools"></TableCell>
                  <TableCell colSpan={3}>{totalCaption}</TableCell>
                  {[view.income, view.expense, view.closing].map((n, i) => (
                    <TableCell
                      key={i}
                      data-caption={[inc, out, balance][i]}
                      className="cb-amount text-right tabular-nums"
                    >
                      {money(n)}
                    </TableCell>
                  ))}
                  <TableCell></TableCell>
                  <TableCell className="cb-tools"></TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </>
      )}
      <p className="cb-tools text-xs leading-5 text-muted-foreground">
        {t(
          ...remoteText.cashbook.postedEntriesAppearAutomaticallyAndMergeWhenLinkedBookVarianceComparesThisRegisterWithThePostedGlActualBalanceIsATemporaryCheckOnly
        )}
      </p>
      {modal?.kind === 'add' && <Editor {...forms} />}
      {modal?.kind === 'edit' && <Editor {...forms} record={modal.record} />}
      {modal?.kind === 'import' && <ImportCsv {...forms} />}
      {modal?.kind === 'link' && <LinkVoucher {...forms} record={modal.record} />}
      {modal?.kind === 'generate' && <Generate p={p} rows={chosen} close={close} submit={submit} />}
      {modal?.kind === 'batch' && <BatchEditor {...forms} rows={modal.rows} />}
      {modal?.kind === 'print' && (
        <ActionDialog
          title={t(...remoteText.cashbook.printCashbook)}
          detail={title}
          cancel={t(...remoteText.app.cancel)}
          close={close}
          action={t(...remoteText.cashbook.printNow)}
          submit={async () => {
            if (p.authorizeExport && !(await p.authorizeExport())) return
            close()
            window.requestAnimationFrame(() => window.print())
          }}
        >
          <p className="text-sm">
            {detail} · {view.rows.length} {t(...remoteText.cashbook.entries)}
          </p>
          <p className="text-xs leading-5 text-muted-foreground">
            {t(
              ...remoteText.cashbook.printsTheCurrentViewIfPrintingIsBlockedDownloadThePrintCopyAndOpenItInYourBrowser
            )}
          </p>
          <Button variant="outline" onClick={() => saveFile('html')}>
            {t(...remoteText.cashbook.downloadPrintCopy)}
          </Button>
        </ActionDialog>
      )}
      {modal?.kind === 'delete' && (
        <Confirm
          locale={locale}
          close={close}
          heading={t(...remoteText.cashbook.deleteUnlinkedEntry)}
          approve={t(...remoteText.cashbook.deleteEntry)}
          action={() => submit({ type: 'cashDelete', id: modal.record.id, revision: modal.record.revision })}
        >
          {[
            modal.record.number,
            modal.record.summary,
            money(modal.record.income || modal.record.expense),
            modal.record.flow === 'transfer' && t(...remoteText.cashbook.bothSidesWillBeRemoved)
          ]
            .filter(Boolean)
            .join(' · ')}
        </Confirm>
      )}
      {modal?.kind === 'unlink' && (
        <Confirm
          locale={locale}
          close={close}
          heading={t(...remoteText.cashbook.unlinkVoucher)}
          approve={t(...remoteText.cashbook.confirmUnlink)}
          action={() => submit({ type: 'cashUnlink', id: modal.record.id })}
        >
          {modal.record.number} · {modal.record.summary} ·{' '}
          {willDiscardOnUnlink(period, modal.record)
            ? t(
                ...remoteText.cashbook.keepThisEntryAndDiscardItsGeneratedVoucherDraftIncludingLaterEditsThisCannotBeUndone
              )
            : t(...remoteText.cashbook.theVoucherAndEntryRemainAvoidDraftingDuplicates)}
        </Confirm>
      )}
    </section>
  )
}

function Generate({
  p,
  rows,
  submit,
  close
}: {
  p: FinanceProps
  rows: Row[]
  submit: (command: CashCommand) => void
  close: () => void
}) {
  const t = tr(p.locale)
  const matches = rows.find((row) => row.record && matchingVouchers(p.book, p.period, row.record).length)
  const reserved = rows.find((row) => row.record && reservedCashSource(p.book, p.period, row.record))
  return (
    <ActionDialog
      title={t(...remoteText.cashbook.draftVouchers)}
      detail={[
        p.book.company,
        p.book.name,
        p.period.id,
        t(...remoteText.cashbook.oneDraftPerEntryReviewAndPostingAreSeparate)
      ].join(' · ')}
      cancel={t(...remoteText.app.cancel)}
      close={close}
      disabled={!!matches || !!reserved || !rows.length}
      action={t(...remoteText.cashbook.createDrafts) + ' (' + rows.length + ')'}
      submit={() => submit({ type: 'cashGenerate', recordIds: rows.map((r) => r.id) })}
    >
      {!matches && reserved && (
        <p role="alert" className="text-sm text-destructive">
          {reserved.number} ·{' '}
          {t(
            ...remoteText.cashbook.thisDocumentAlreadyExistsCheckThePeriodAccountsDateAndAmountBeforeLinking
          )}
        </p>
      )}
      {matches && (
        <p role="alert" className="text-sm text-destructive">
          {matches.number} · {t(...remoteText.cashbook.matchingVoucherFoundLinkItFromTheList)}
        </p>
      )}
      <div className="max-h-[45vh] divide-y overflow-auto text-[13px]">
        {rows.map((r) => (
          <div key={r.id} className="py-2">
            <p className="break-words">
              {r.number} · {r.summary}
            </p>
            <div className="mt-1 flex flex-wrap justify-between gap-1 text-muted-foreground">
              <span>
                {t(...remoteText.cashbook.dr)}
                {r.income ? r.account : r.counter} · {t(...remoteText.cashbook.cr)}
                {r.income ? r.counter : r.account} · {r.aux}
              </span>
              <span className="tabular-nums">{money(r.income || r.expense)}</span>
            </div>
          </div>
        ))}
      </div>
    </ActionDialog>
  )
}
