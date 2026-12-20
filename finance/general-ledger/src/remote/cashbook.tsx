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
            ? t('账簿没有可用的资金科目。', 'There are no cash accounts.')
            : p.book.active
              ? t('请先结清上一期间。', 'Close the previous period first.')
              : t('启用账簿后即可登记收支。', 'Activate the ledger before recording cash movements.')}
        </p>
        {!p.book.active && <Button onClick={() => p.go('opening')}>{t('录入期初', 'Enter opening balances')}</Button>}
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
  const title = [book.company, book.name, accountName, t('日记账', 'Cashbook')].join(' · ')
  const statuses: [string, string][] = [
    ['all', t('全部状态', 'All statuses')],
    ['unlinked', t('未关联', 'Unlinked')],
    ['pending', t('已关联未记账', 'Linked, unposted')],
    ['posted', t('已记账', 'Posted')]
  ]
  const detail = [
    view.from + ' — ' + view.to,
    statuses.find(([key]) => key === filters.status)?.[1],
    filters.search.trim(),
    t('人民币元', 'CNY'),
    view.filtered && t('收支按筛选合计，余额含全部收支', 'Filtered totals, unfiltered balances')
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
    view.from === dates.from ? t('期初余额', 'Opening balance') : t('区间期初', 'Balance brought forward')
  const totalCaption = view.filtered ? t('所列合计', 'Shown totals') : t('合计', 'Total')
  const inc = t('收入（借）', 'Receipts (Dr)'),
    out = t('支出（贷）', 'Payments (Cr)'),
    balance = t('余额', 'Balance')
  const selectionLabel = t('全选未关联记录', 'Select all unlinked entries')
  const selectAll = (
    <Checkbox
      aria-label={selectionLabel}
      disabled={!eligible.length}
      checked={all ? true : chosen.length ? 'indeterminate' : false}
      onCheckedChange={() => choose(all ? [] : eligible.map((r) => r.id))}
    />
  )
  const metrics = [
    [t('月初余额', 'Opening'), sheet.opening],
    [t('本月收入', 'Receipts'), sheet.income],
    [t('本月支出', 'Payments'), sheet.expense],
    [t('日记账余额', 'Cashbook'), sheet.closing],
    [t('总账已记账', 'Posted GL'), sheet.postedClosing],
    [t('账簿差额', 'Book − GL'), sheet.difference]
  ] as const
  return (
    <section className="cb-page min-w-0 space-y-3">
      <div className="cb-tools flex flex-wrap items-center gap-2">
        <Choose
          label={t('资金账户', 'Cash account')}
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
              {t('导入', 'Import')}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={view.invalid || p.canExport === false}
            onClick={() => saveFile('csv')}
          >
            <Icon icon={Download01Icon} />
            {t('导出 CSV', 'Export CSV')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={view.invalid || p.canExport === false}
            onClick={() => open({ kind: 'print' })}
          >
            <Icon icon={PrinterIcon} />
            {t('打印', 'Print')}
          </Button>
          {writable && (
            <Button size="sm" onClick={() => open({ kind: 'add' })}>
              <Icon icon={Add01Icon} />
              {t('新增', 'New entry')}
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
            {sheet.reconciled ? t('总账相符', 'GL balanced') : t('待核对', 'Review needed')}
          </Badge>
          <span className="text-muted-foreground">
            {t('未关联 ', 'Unlinked ')}
            {sheet.unlinked} · {t('已关联未记账 ', 'Linked, unposted ')}
            {sheet.pending}
          </span>
          <Button variant="link" size="xs" className="px-0" onClick={() => go('ledger', code)}>
            {t('查明细账', 'View ledger')}
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Label className="text-xs">
              {t('实际余额', 'Actual balance')}
              <Input
                className="h-7 w-28 text-right text-xs tabular-nums"
                inputMode="decimal"
                value={actual}
                placeholder={t('临时核对', 'Check only')}
                onChange={(e) => enter(e.target.value)}
              />
            </Label>
            {amount === null ? (
              <span className="text-destructive">{t('请核对金额', 'Check amount')}</span>
            ) : (
              <span className={cn('tabular-nums', variance ? 'text-destructive' : 'text-muted-foreground')}>
                {t('账实差额 ', 'Actual − book ')}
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
            aria-label={t('开始日期', 'From date')}
            min={dates.from}
            max={dates.to}
            value={filters.from}
            onChange={(e) => filter({ from: e.target.value })}
          />
          <span className="text-xs text-muted-foreground">–</span>
          <Input
            className="cb-date"
            type="date"
            aria-label={t('结束日期', 'To date')}
            min={dates.from}
            max={dates.to}
            value={filters.to}
            onChange={(e) => filter({ to: e.target.value })}
          />
        </div>
        <Choose
          label={t('凭证状态', 'Voucher status')}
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
            placeholder={t('摘要、往来单位、单据号', 'Summary, party, ref.')}
            aria-label={t('搜索日记账', 'Search entries')}
            onChange={(e) => filter({ search: e.target.value })}
          />
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={!filtered && !view.invalid}
          onClick={() => filter(defaultFilters(period.id))}
        >
          {t('显示全部', 'Show all')}
        </Button>
      </div>
      {view.invalid ? (
        <p role="alert" className="rounded-lg bg-destructive/5 p-4 text-sm text-destructive">
          {t(
            '起止日期应在本期内，开始日期不能晚于结束日期。',
            'Choose an ordered date range within the current period.'
          )}
        </p>
      ) : (
        <>
          <div className="cb-tools flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {writable && <span className="cb-small-only">{selectAll}</span>}
              <span className="tabular-nums text-muted-foreground">
                {view.rows.length} / {sheet.rows.length} {t('笔', 'entries')}
              </span>
              {writable && (
                <Button
                  size="sm"
                  disabled={!chosen.length || chosen.length > 500}
                  variant={chosen.length ? 'default' : 'outline'}
                  onClick={() => open({ kind: 'generate' })}
                >
                  <Icon icon={BookOpenCheckIcon} />
                  {t('生成凭证', 'Draft vouchers')} ({chosen.length})
                </Button>
              )}
              {writable && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!chosen.length || chosen.length > 500}
                  onClick={() => open({ kind: 'batch', rows: chosen })}
                >
                  {t('批量操作', 'Batch actions')}
                </Button>
              )}
              {!!chosen.length && (
                <span>
                  {chosen.length > 500
                    ? t('每批最多 500 笔', 'Up to 500 per batch')
                    : t('已选收支净额 ', 'Net selected ') + money(chosen.reduce((n, r) => n + r.income - r.expense, 0))}
                </span>
              )}
              {!writable && <Badge variant="secondary">{t('本期只读', 'Read only')}</Badge>}
            </div>
            <span className="text-muted-foreground">
              {view.filtered
                ? t('合计按筛选，余额包含未显示的收支。', 'Totals reflect the filter. Balances include hidden entries.')
                : t('逐笔余额含未记账收支 · 单位 元', 'Running balances include unposted entries · CNY')}
            </span>
          </div>
          <div className="cb-grid rounded-lg border">
            <Table className="cb-table text-[13px]">
              <TableHeader>
                <TableRow className="bg-muted/55">
                  <TableHead className="cb-tools w-8">{writable && selectAll}</TableHead>
                  <TableHead>{t('日期 / 序号', 'Date / No.')}</TableHead>
                  <TableHead>{t('摘要 / 类别', 'Summary / Category')}</TableHead>
                  <TableHead>{t('往来单位', 'Counterparty')}</TableHead>
                  {[inc, out, balance].map((s) => (
                    <TableHead key={s} className="text-right">
                      {s}
                    </TableHead>
                  ))}
                  <TableHead>{t('关联凭证', 'Voucher')}</TableHead>
                  <TableHead className="cb-tools text-right">{t('操作', 'Actions')}</TableHead>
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
                          ? t('没有符合筛选条件的记录。', 'No entries match your filters.')
                          : writable
                            ? t(
                                '暂无收支。可新增、导入，或通过已记账凭证自动列示。',
                                'Add or import an entry. Posted vouchers also appear automatically.'
                              )
                            : t('本期暂无收支。', 'No cash movements this period.')}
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
                            aria-label={t('选择 ', 'Select ') + r.number}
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
                          {r.counter || t('多科目', 'Split')} · {flowLabel(r.flow, locale)}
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
                                (voucher.status === 'draft' ? t('查看草稿', 'View draft') : statusLabel(r, locale))}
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
                              {t('关联', 'Link')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              title={t('修改', 'Edit')}
                              aria-label={t('修改 ', 'Edit ') + r.number}
                              onClick={() => open({ kind: 'edit', record })}
                            >
                              <Icon icon={NoteEditIcon} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              title={t('删除', 'Delete')}
                              aria-label={t('删除 ', 'Delete ') + r.number}
                              onClick={() => open({ kind: 'delete', record })}
                            >
                              <Icon icon={Delete02Icon} />
                            </Button>
                          </div>
                        ) : record && canUnlink(period, record) ? (
                          <Button variant="ghost" size="xs" onClick={() => open({ kind: 'unlink', record })}>
                            {t('解除关联', 'Unlink')}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {record ? t('已锁定', 'Locked') : t('凭证带入', 'From GL')}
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
          '凭证带入行来自已记账分录，关联同笔登记后合并。账簿差额为日记账减已记账总账，实际余额仅在当前页面核对，不保存。',
          'Posted entries appear automatically and merge when linked. Book variance compares this register with the posted GL. Actual balance is a temporary check only.'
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
          title={t('打印日记账', 'Print cashbook')}
          detail={title}
          cancel={t('取消', 'Cancel')}
          close={close}
          action={t('打开打印窗口', 'Print now')}
          submit={async () => {
            if (p.authorizeExport && !(await p.authorizeExport())) return
            close()
            window.requestAnimationFrame(() => window.print())
          }}
        >
          <p className="text-sm">
            {detail} · {view.rows.length} {t('笔', 'entries')}
          </p>
          <p className="text-xs leading-5 text-muted-foreground">
            {t(
              '打印当前筛选结果。若宿主限制打印，请下载打印稿后用浏览器打开。',
              'Prints the current view. If printing is blocked, download the print copy and open it in your browser.'
            )}
          </p>
          <Button variant="outline" onClick={() => saveFile('html')}>
            {t('下载打印稿', 'Download print copy')}
          </Button>
        </ActionDialog>
      )}
      {modal?.kind === 'delete' && (
        <Confirm
          locale={locale}
          close={close}
          heading={t('删除未关联记录？', 'Delete unlinked entry?')}
          approve={t('确认删除', 'Delete entry')}
          action={() => submit({ type: 'cashDelete', id: modal.record.id, revision: modal.record.revision })}
        >
          {[
            modal.record.number,
            modal.record.summary,
            money(modal.record.income || modal.record.expense),
            modal.record.flow === 'transfer' && t('转账双方记录都会移除。', 'Both sides will be removed.')
          ]
            .filter(Boolean)
            .join(' · ')}
        </Confirm>
      )}
      {modal?.kind === 'unlink' && (
        <Confirm
          locale={locale}
          close={close}
          heading={t('解除凭证关联？', 'Unlink voucher?')}
          approve={t('确认解除', 'Unlink')}
          action={() => submit({ type: 'cashUnlink', id: modal.record.id })}
        >
          {modal.record.number} · {modal.record.summary} ·{' '}
          {willDiscardOnUnlink(period, modal.record)
            ? t(
                '保留日记账记录，同时撤销由它生成的凭证草稿，含后续编辑。此操作不可撤回。',
                'Keep this entry and discard its generated voucher draft, including later edits. This cannot be undone.'
              )
            : t('保留原凭证和日记账记录。请勿重复制证。', 'The voucher and entry remain. Avoid drafting duplicates.')}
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
      title={t('生成凭证草稿', 'Draft vouchers')}
      detail={[
        p.book.company,
        p.book.name,
        p.period.id,
        t('每笔一张，需另行送审和记账。', 'One draft per entry. Review and posting are separate.')
      ].join(' · ')}
      cancel={t('取消', 'Cancel')}
      close={close}
      disabled={!!matches || !!reserved || !rows.length}
      action={t('确认生成', 'Create drafts') + ' (' + rows.length + ')'}
      submit={() => submit({ type: 'cashGenerate', recordIds: rows.map((r) => r.id) })}
    >
      {!matches && reserved && (
        <p role="alert" className="text-sm text-destructive">
          {reserved.number} ·{' '}
          {t(
            '单据号已用于业务单据或子账。请核对期间、科目、日期和金额，勿重复制证。',
            'This document already exists. Check the period, accounts, date and amount before linking.'
          )}
        </p>
      )}
      {matches && (
        <p role="alert" className="text-sm text-destructive">
          {matches.number} · {t('已有匹配凭证，请返回清单关联。', 'Matching voucher found. Link it from the list.')}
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
                {t('借 ', 'Dr ')}
                {r.income ? r.account : r.counter} · {t('贷 ', 'Cr ')}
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
