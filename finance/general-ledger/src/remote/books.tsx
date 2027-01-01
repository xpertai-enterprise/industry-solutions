import { remoteFormat, remoteText } from './remote.locale'
import { useState } from 'react'
import {
  Icon,
  Button,
  Input,
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
  TableCell,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogDescription,
  DialogTitle,
  Checkbox,
  Label
} from '@xpert-ai/shadcn-ui'
import {
  Add01Icon,
  ArrowRightIcon,
  BookOpenCheckIcon,
  Building02Icon,
  Delete02Icon,
  FileInputIcon,
  FloppyDiskIcon,
  LockKeyholeIcon,
  Search01Icon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import type { FinanceProps } from './view-types'
import type { Account, Book, Category, Entry } from '../domain/types'
import { sameOpening } from '../domain/opening'
import { openingExample } from '../simulation/fixtures.js'
import { validEntries, parseAmount, money, decimal, profitAccount } from '../domain/ledger'
import { Partner, Choose, Confirm, tr, usePending } from './shared'

type T = ReturnType<typeof tr>
const categories = (t: T): Record<Category, string> => ({
  asset: t(...remoteText.books.assets),
  liability: t(...remoteText.books.liabilities),
  equity: t(...remoteText.books.equity),
  income: t(...remoteText.analysis.income),
  expense: t(...remoteText.books.expenses)
})
const dimensions = (t: T) => ({
  customer: t(...remoteText.analysis.customer),
  supplier: t(...remoteText.analysis.supplier),
  department: t(...remoteText.analysis.department)
})
type NewBookProps = Pick<FinanceProps, 'locale'> & {
  books: Book[]
  collaboration?: boolean
  solo?: boolean
  create: (
    company: string,
    name: string,
    sample: boolean,
    entityId?: string,
    preset?: boolean,
    start?: string,
    shared?: boolean
  ) => void
  close: () => void
}
export function NewBook({ locale, create, close, books, collaboration, solo }: NewBookProps) {
  const t = tr(locale)
  const [entity, setEntity] = useState('new')
  const [shared, share] = useState(false)
  const [start, changeStart] = useState('2026-10')
  const existing = new Map(books.map((b) => [b.entityId, b.company]))
  const [company, setCompany] = useState(''),
    [name, setName] = useState(t(...remoteText.books.primaryLedger)),
    [sample, preset] = useState(true),
    [error, show] = useState('')
  const submit = () => {
    if (!company.trim() || !name.trim()) return show(t(...remoteText.books.enterBothNames))
    if (entity === 'new' && [...existing.values()].includes(company.trim()))
      return show(t(...remoteText.books.selectTheExistingCompany))
    if (books.some((b) => b.entityId === entity && b.name === name.trim()))
      return show(t(...remoteText.books.bookAlreadyExistsForThisCompany))
    if (!sample && (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(start) || start >= '9999-12'))
      return show(t(...remoteText.books.selectAValidStartMonth))
    create(
      company.trim(),
      name.trim(),
      sample,
      entity === 'new' ? undefined : entity,
      undefined,
      sample ? undefined : start,
      !sample && shared && collaboration
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(...remoteText.app.newBook)}</DialogTitle>
          <DialogDescription>
            {solo
              ? t(
                  ...remoteText.books.allInOneAssistantYouSelfCheckAndConfirmAPersonalBookEveryStepIsRecorded
                )
              : t(
                  ...remoteText.books.zhiHengLinXiWillPrepareTheOpeningGuYanWillCheckItUseFictionalData
                )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 text-sm">
          <div className="fn-label">
            {t(...remoteText.books.entitySelection)}
            <Choose
              label={t(...remoteText.books.entitySelection)}
              value={entity}
              choices={[['new', t(...remoteText.books.newCompany)], ...existing.entries()]}
              change={(id) => {
                setEntity(id)
                setCompany(existing.get(id) ?? '')
                show('')
              }}
            />
          </div>
          {entity === 'new' && (
            <Label className="fn-label">
              {t(...remoteText.books.company)}
              <Input
                maxLength={55}
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder={t(...remoteText.books.exampleDesignCo)}
              />
            </Label>
          )}
          <Label className="fn-label">
            {t(...remoteText.books.bookName)}
            <Input maxLength={28} value={name} onChange={(e) => setName(e.target.value)} />
          </Label>
          <dl className="grid gap-2 rounded-lg bg-muted/60 p-3 text-[13px]">
            {[
              [t(...remoteText.books.policy), t(...remoteText.books.smallBusinessStandards)],
              [t(...remoteText.books.baseCurrency), t(...remoteText.books.cny)],
              [
                t(...remoteText.books.practicePeriod),
                sample ? '2026-10 — 2026-11' : t(...remoteText.books.twoMonthsExtendible)
              ]
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <Label>
            <Checkbox checked={sample} onCheckedChange={(v) => preset(v === true)} />
            {t(...remoteText.books.includeTwoMonthsOfEvidence)}
          </Label>
          {!sample && collaboration && !solo && (
            <Label>
              <Checkbox checked={shared} onCheckedChange={(v) => share(v === true)} />
              {t(...remoteText.books.sharedPracticeBookRequiresASeparateReviewer)}
            </Label>
          )}
          {!sample && (
            <Label className="fn-label">
              {t(...remoteText.books.startMonth)}
              <Input
                type="month"
                min="1000-01"
                max="9999-11"
                value={start}
                onChange={(e) => changeStart(e.target.value)}
              />
            </Label>
          )}
          <p className="text-muted-foreground text-xs leading-5">
            {sample
              ? t(
                  ...remoteText.books.sampleEvents
                )
              : t(...remoteText.books.emptyBookForManualEntry)}
          </p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {t(...remoteText.app.cancel)}
          </Button>
          <Button onClick={submit}>
            {t(...remoteText.books.createAndEnterBalances)}
            <Icon icon={ArrowRightIcon} />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
export function Books({
  books,
  switchBook,
  add,
  ...p
}: FinanceProps & { books: Book[]; switchBook: (id: string) => void; add: () => void }) {
  const t = tr(p.locale)
  const [backfill, askBackfill] = useState(false),
    [enable, askEnable] = useState(false),
    [refresh, askRefresh] = useState(false)
  const first = p.book.periods[0]
  const prior = first
    ? (() => {
        const [year, month] = first.id.split('-').map(Number)
        return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7)
      })()
    : ''
  const canBackfill =
    p.book.sample &&
    p.book.active &&
    p.period.status === 'open' &&
    !!first &&
    !p.book.periods.some((period) => period.id === prior)
  const canEnable = p.book.active && p.period.status === 'open' && !p.book.sample && !p.book.team?.as
  const refreshFrom = p.book.periods.find(
    (period, index) =>
      period.status === 'closed' &&
      period.published &&
      p.book.periods.slice(index + 1).some((next) => next.status === 'closed' && next.published)
  )
  const canRefresh = !!refreshFrom && p.book.sample && p.book.active && p.period.status === 'open'
  return (
    <div className="space-y-5">
      <Partner {...p} role="director">
        {t(
          ...remoteText.books.eachBookIsIndependentResumeWorkOrStartANewTwoMonthExercise
        )}
      </Partner>
      <div className="flex gap-2 justify-between items-center">
        <h2 className="font-semibold">{t(...remoteText.books.companiesLedgers)}</h2>
        <Button onClick={add}>
          <Icon icon={Add01Icon} />
          {t(...remoteText.app.newBook)}
        </Button>
      </div>
      {books.map((b) => (
        <section key={b.id} className="fn-card p-4 flex items-center gap-4 flex-wrap">
          <Icon icon={Building02Icon} className="text-primary" />
          <div className="flex-1 min-w-36 break-all">
            <h3 className="font-semibold text-[15px]">{b.company}</h3>
            <p className="text-muted-foreground mt-1 text-xs">
              {b.name} · CNY · {t(...remoteText.books.smallBusinessStandards)}
            </p>
          </div>
          <div className="grid gap-1 text-[13px]">
            {b.periods.map((m) => (
              <span key={m.id}>
                {m.id}　
                {!b.active
                  ? t(...remoteText.books.pending)
                  : m.status === 'closed'
                    ? t(...remoteText.app.closed)
                    : m.status === 'future'
                      ? t(...remoteText.books.future)
                      : t(...remoteText.books.open)}
              </span>
            ))}
          </div>
          <Button variant="outline" onClick={() => switchBook(b.id)}>
            {b.active ? t(...remoteText.books.openBook) : t(...remoteText.books.enterBalances)}
            <Icon icon={ArrowRightIcon} />
          </Button>
          {b.id === p.book.id && canEnable && (
            <Button variant="outline" onClick={() => askEnable(true)}>
              {t(...remoteText.books.enableSampleHistory)}
            </Button>
          )}
          {b.id === p.book.id && canBackfill && (
            <Button variant="outline" onClick={() => askBackfill(true)}>
              {t(...remoteText.books.backfillSampleHistory)}
            </Button>
          )}
          {b.id === p.book.id && canRefresh && (
            <Button variant="outline" onClick={() => askRefresh(true)}>
              {t(...remoteText.books.refreshLaterReports)}
            </Button>
          )}
        </section>
      ))}
      {enable && (
        <Confirm
          locale={p.locale}
          heading={t(...remoteText.books.enableSyntheticHistoryForThisBook)}
          approve={t(...remoteText.books.enable)}
          close={() => askEnable(false)}
          action={() => {
            askEnable(false)
            void p.run({ type: 'operations', op: { kind: 'enableDemoBackfill' } })
          }}
        >
          {t(
            ...remoteText.books.thisMarksTheSharedAcceptanceBookAsAPracticeBookLaterBackfillsStillRequireSyntheticEvidence
          )}
        </Confirm>
      )}
      {refresh && refreshFrom && (
        <Confirm
          locale={p.locale}
          heading={t(...remoteText.books.refreshReportsAfterTheHistoricalPeriod)}
          approve={t(...remoteText.books.refresh)}
          close={() => askRefresh(false)}
          action={() => {
            askRefresh(false)
            void p.run({ type: 'operations', op: { kind: 'refreshReports', from: refreshFrom.id } })
          }}
        >
          {remoteFormat.refreshReports(p.locale, refreshFrom.id)}
        </Confirm>
      )}
      {backfill && (
        <Confirm
          locale={p.locale}
          heading={t(...remoteText.books.backfillOneSampleHistoryPeriod)}
          approve={t(...remoteText.books.backfillPeriod)}
          close={() => askBackfill(false)}
          action={() => {
            askBackfill(false)
            void p.run({ type: 'operations', op: { kind: 'backfillDemo', month: prior } })
          }}
        >
          {remoteFormat.backfillDemo(p.locale, prior, first?.id ?? '')}
        </Confirm>
      )}
    </div>
  )
}

type Row = { code: string; debit: string; credit: string; aux: string; memo: string }
const empty = (): Row => ({ code: '', debit: '', credit: '', aux: '', memo: '' })
const fromEntries = (entries: Entry[]) =>
  entries.map((e) => ({
    code: e.code,
    aux: e.aux ?? '',
    memo: e.memo ?? '',
    debit: e.debit ? decimal(e.debit) : '',
    credit: e.credit ? decimal(e.credit) : ''
  }))
export function Opening(p: FinanceProps) {
  const { book, locale, go, run } = p
  const t = tr(locale)
  const [rows, setRows] = useState(() =>
    book.opening.length || book.active ? fromEntries(book.opening) : [empty(), empty()]
  )
  const [confirm, setConfirm] = useState(false)
  const validAccounts = book.accounts.filter((a) => !profitAccount(a))
  const edit = (i: number, changes: Partial<Row>) =>
    setRows((prev) => prev.map((r, n) => (i === n ? { ...r, ...changes } : r)))
  const filled = rows.filter((r) => Object.values(r).some((v) => v.trim()))
  const invalid = filled.some((r) => parseAmount(r.debit) === null || parseAmount(r.credit) === null)
  const entries = filled.map((r) => ({
    ...r,
    aux: r.aux.trim(),
    debit: parseAmount(r.debit) ?? 0,
    credit: parseAmount(r.credit) ?? 0
  }))
  const saved = !!book.openingPreparedBy && !invalid && sameOpening(book.opening, entries)
  usePending(!book.active && (invalid || !sameOpening(book.opening, entries)))
  const debit = entries.reduce((s, r) => s + r.debit, 0),
    credit = entries.reduce((s, r) => s + r.credit, 0)
  const error = invalid ? t(...remoteText.books.checkTheAmounts) : validEntries(book, entries, locale, true)
  return (
    <div className="space-y-4">
      <Partner {...p} role={p.assistantRole === 'solo' ? 'solo' : book.active ? 'reviewer' : 'accountant'}>
        {book.active
          ? t(
              ...remoteText.books.openingLockedSubsequentPeriodsCarryForwardThePreviousClose
            )
          : t(
              ...remoteText.books.iCheckDirectionsAndDimensionsTheExampleIncludesCash50000Payables2000AndCapital48000
            )}
      </Partner>
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h2 className="font-semibold">
          {t(...remoteText.books.asOf)}　{book.periods[0].id}-01　
          <span className="text-muted-foreground font-normal">CNY</span>
        </h2>
        {!book.active ? (
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" onClick={() => setRows(fromEntries(openingExample()))}>
              <Icon icon={FileInputIcon} />
              {t(...remoteText.books.fillSampleOpening)}
            </Button>
            <Button variant="outline" onClick={() => setRows([...rows, empty()])}>
              <Icon icon={Add01Icon} />
              {t(...remoteText.books.addLine)}
            </Button>
          </div>
        ) : (
          <span className="fn-state">
            <Icon icon={LockKeyholeIcon} size={14} />
            {p.assistantRole === 'solo' ? t(...remoteText.books.selfCheckedAndLocked) : t(...remoteText.books.locked)}
          </span>
        )}
      </div>
      <div className="fn-card overflow-hidden">
        <Table className="fn-opening text-[13px]">
          <TableHeader className="bg-muted/60">
            <TableRow>
              {[
                t(...remoteText.analysis.accountLabel),
                t(...remoteText.books.dimension),
                t(...remoteText.books.openingDebit),
                t(...remoteText.books.openingCredit),
                t(...remoteText.books.originalReference),
                ''
              ].map((n, i) => (
                <TableHead className={i === 2 || i === 3 ? 'text-right' : ''} key={i}>
                  {n}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, i) => {
              const a = validAccounts.find((a) => a.code === row.code)
              return (
                <TableRow key={i}>
                  <TableCell className="min-w-44">
                    {book.active ? (
                      a?.code + ' ' + a?.name
                    ) : (
                      <Choose
                        cls="w-full"
                        label={t(...remoteText.books.accountLabel) + (i + 1)}
                        choices={validAccounts.map((a) => [a.code, a.code + ' ' + a.name])}
                        value={row.code}
                        change={(code) => edit(i, { code, aux: '' })}
                      />
                    )}
                  </TableCell>
                  <TableCell className="min-w-32" data-title={t(...remoteText.books.dimension)}>
                    {book.active ? (
                      row.aux || '—'
                    ) : a?.aux ? (
                      <Input
                        placeholder={dimensions(t)[a.aux]}
                        aria-label={t(...remoteText.books.dimensionPrefix) + (i + 1)}
                        value={row.aux}
                        onChange={(e) => edit(i, { aux: e.target.value })}
                      />
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  {(['debit', 'credit'] as const).map((k) => (
                    <TableCell
                      key={k}
                      className="text-right tabular-nums min-w-32"
                      data-title={k === 'debit' ? t(...remoteText.books.openingDebit) : t(...remoteText.books.openingCredit)}
                    >
                      {book.active ? (
                        row[k] ? (
                          money(parseAmount(row[k])!)
                        ) : (
                          '—'
                        )
                      ) : (
                        <Input
                          className="text-right"
                          aria-invalid={parseAmount(row[k]) === null}
                          aria-label={
                            (k === 'debit' ? t(...remoteText.books.openingDebitPrefix) : t(...remoteText.books.openingCreditPrefix)) +
                            (i + 1)
                          }
                          inputMode="decimal"
                          placeholder="0.00"
                          value={row[k]}
                          onChange={(e) => edit(i, { [k]: e.target.value })}
                        />
                      )}
                    </TableCell>
                  ))}
                  <TableCell data-title={t(...remoteText.books.originalReference)}>
                    {book.active ? (
                      row.memo || '—'
                    ) : (
                      <Input
                        aria-label={t(...remoteText.books.originalReferencePrefix) + (i + 1)}
                        className="min-w-24"
                        value={row.memo}
                        onChange={(e) => edit(i, { memo: e.target.value })}
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    {!book.active && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={t(...remoteText.books.remove) + (i + 1)}
                        onClick={() => setRows(rows.filter((_, j) => j !== i))}
                      >
                        <Icon icon={Delete02Icon} />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
            <TableRow className="fn-totals font-semibold bg-muted/40 tabular-nums">
              <TableCell colSpan={2}>{t(...remoteText.books.total)}</TableCell>
              <TableCell data-title={t(...remoteText.analysis.debit)} className="text-right">
                {money(debit)}
              </TableCell>
              <TableCell data-title={t(...remoteText.analysis.credit)} className="text-right">
                {money(credit)}
              </TableCell>
              <TableCell colSpan={2} />
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center flex-wrap gap-2">
        {error ? (
          <p role="alert" className="text-destructive mr-auto">
            {error}
          </p>
        ) : (
          <span className="flex items-center gap-1 text-primary mr-auto">
            <Icon icon={Tick02Icon} size={16} />
            {entries.length ? t(...remoteText.books.balanced) : t(...remoteText.books.zeroOpening)}
          </span>
        )}
        {book.active ? (
          <Button onClick={() => go('journal')}>
            {t(...remoteText.books.openJournal)}
            <Icon icon={ArrowRightIcon} />
          </Button>
        ) : (
          <>
            <Button
              variant="outline"
              disabled={saved || invalid || entries.some((e) => !e.code)}
              onClick={() => run({ type: 'opening', entries, activate: false })}
            >
              <Icon icon={FloppyDiskIcon} />
              {t(...remoteText.books.saveDraft)}
            </Button>
            <span className="text-xs text-muted-foreground" role="status">
              {saved
                ? p.assistantRole === 'solo'
                  ? t(...remoteText.books.draftSavedAwaitingYourSelfCheckConfirmation)
                  : t(...remoteText.books.draftSavedAwaitingIndependentReview)
                : p.assistantRole === 'solo'
                  ? t(...remoteText.books.saveTheOpeningBeforeSelfCheckConfirmation)
                  : t(...remoteText.books.saveTheOpeningBeforeIndependentReview)}
            </span>
            <Button disabled={!!error || !saved} onClick={() => setConfirm(true)}>
              <Icon icon={BookOpenCheckIcon} />
              {p.assistantRole === 'solo' ? t(...remoteText.books.selfCheckAndActivate) : t(...remoteText.books.approveOpening)}
            </Button>
          </>
        )}
      </div>
      {confirm && (
        <Confirm
          locale={locale}
          heading={t(...remoteText.books.activateBook)}
          approve={t(...remoteText.books.activate)}
          close={() => setConfirm(false)}
          action={async () => {
            if (saved && (await run({ type: 'opening', entries: book.opening, activate: true }))) go('journal')
          }}
        >
          {book.company} · {book.periods[0].id} ·{' '}
          {p.assistantRole === 'solo'
            ? t(...remoteText.books.youSelfCheckAndActivateThisBookEachSide)
            : book.team
              ? t(
                  ...remoteText.books.aDifferentAuthorizedReviewerActivatesTheOpeningEachSide
                )
              : t(
                  ...remoteText.books.wangNingSignsTheOpeningLockedAfterActivationEachSide
                )}
          {money(debit)}
        </Confirm>
      )}
    </div>
  )
}

export function Accounts(p: FinanceProps) {
  const { book, locale, period, run } = p,
    t = tr(locale)
  const [query, filter] = useState(''),
    [modal, open] = useState(false)
  const [draft, set] = useState<Account>({ code: '', name: '', category: 'asset' })
  const rows = book.accounts.filter((a) => (a.code + a.name).includes(query.trim()))
  return (
    <div className="space-y-4">
      <Partner {...p} role="accountant">
        {t(
          ...remoteText.books.iCheckDimensionsAndCashFlowClassificationsNewAccountsAreIncludedInTheCorrespondingStatementGroup
        )}
      </Partner>
      <div className="flex items-center gap-2 flex-wrap">
        <Icon icon={Search01Icon} size={15} />
        <Input
          aria-label={t(...remoteText.books.searchAccounts)}
          value={query}
          onChange={(e) => filter(e.target.value)}
          className="max-w-56"
          placeholder={t(...remoteText.books.searchCodeOrName)}
        />
        <span className="text-xs text-muted-foreground mr-auto">{rows.length}</span>
        {period.status === 'open' && (
          <Button
            onClick={() => {
              set({ code: '', name: '', category: 'asset' })
              open(true)
            }}
          >
            <Icon icon={Add01Icon} />
            {t(...remoteText.books.addAccount)}
          </Button>
        )}
      </div>
      <div className="fn-card overflow-hidden">
        <Table>
          <TableHeader className="bg-muted/60">
            <TableRow>
              {[
                t(...remoteText.books.code),
                t(...remoteText.analysis.account),
                t(...remoteText.books.class),
                t(...remoteText.books.normalBalance),
                t(...remoteText.books.auxiliaryDimension)
              ].map((k) => (
                <TableHead key={k}>{k}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((a) => (
              <TableRow key={a.code}>
                <TableCell>{a.code}</TableCell>
                <TableCell>
                  <Button variant="link" className="p-0" onClick={() => p.go('ledger', a.code)}>
                    {a.name}
                  </Button>
                </TableCell>
                <TableCell>{categories(t)[a.category]}</TableCell>
                <TableCell>
                  {(a.category === 'asset' && a.code !== '1602') || a.category === 'expense'
                    ? t(...remoteText.books.debit)
                    : t(...remoteText.books.credit)}
                </TableCell>
                <TableCell>{a.aux ? dimensions(t)[a.aux] : a.cash ? t(...remoteText.books.cashFlows) : '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {modal && (
        <Dialog open onOpenChange={open}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t(...remoteText.books.addAccount)}</DialogTitle>
              <DialogDescription>{t(...remoteText.books.addAPostingAccount)}</DialogDescription>
            </DialogHeader>
            <Label className="fn-label">
              {t(...remoteText.books.accountCode)}
              <Input value={draft.code} maxLength={8} onChange={(e) => set({ ...draft, code: e.target.value })} />
            </Label>
            <Label className="fn-label">
              {t(...remoteText.books.accountName)}
              <Input value={draft.name} maxLength={40} onChange={(e) => set({ ...draft, name: e.target.value })} />
            </Label>
            <div className="fn-label">
              {t(...remoteText.books.class)}
              <Choose
                label={t(...remoteText.books.class)}
                choices={Object.entries(categories(t))}
                change={(v) => {
                  const category = Object.keys(categories(t)).find((x): x is Category => x === v)
                  if (category) set({ ...draft, category })
                }}
                value={draft.category}
              />
            </div>
            <div className="fn-label">
              {t(...remoteText.books.auxiliaryDimension)}
              <Choose
                label={t(...remoteText.books.auxiliaryDimension)}
                choices={[['none', t(...remoteText.books.none)], ...Object.entries(dimensions(t))]}
                value={draft.aux ?? 'none'}
                change={(v) =>
                  set({ ...draft, aux: v === 'customer' || v === 'supplier' || v === 'department' ? v : undefined })
                }
              />
            </div>
            <DialogFooter>
              <Button
                onClick={async () => {
                  if (await run({ type: 'account', account: draft })) open(false)
                }}
              >
                {t(...remoteText.books.saveAccount)}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
