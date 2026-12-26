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
  asset: t('资产', 'Assets'),
  liability: t('负债', 'Liabilities'),
  equity: t('权益', 'Equity'),
  income: t('收入', 'Income'),
  expense: t('费用成本', 'Expenses')
})
const dimensions = (t: T) => ({
  customer: t('客户', 'Customer'),
  supplier: t('供应商', 'Supplier'),
  department: t('部门', 'Department')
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
    [name, setName] = useState(t('企业主账', 'Primary ledger')),
    [sample, preset] = useState(true),
    [error, show] = useState('')
  const submit = () => {
    if (!company.trim() || !name.trim()) return show(t('请填写主体和账簿名称', 'Enter both names'))
    if (entity === 'new' && [...existing.values()].includes(company.trim()))
      return show(t('已存在同名主体，请从现有主体中选择', 'Select the existing company'))
    if (books.some((b) => b.entityId === entity && b.name === name.trim()))
      return show(t('同名主体已存在此账簿', 'Book already exists for this company'))
    if (!sample && (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(start) || start >= '9999-12'))
      return show(t('请选择有效启用月', 'Select a valid start month'))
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
          <DialogTitle>{t('新建账簿', 'New book')}</DialogTitle>
          <DialogDescription>
            {solo
              ? t(
                  '全能财务助手 · 个人账由你完成自查确认，系统会保留每一步操作记录。请使用虚构企业资料。',
                  'All-in-one assistant · You self-check and confirm a personal book. Every step is recorded.'
                )
              : t(
                  '沈知衡 · 我会安排林溪准备期初，顾言检查试算。请使用虚构企业资料。',
                  'Zhi Heng · Lin Xi will prepare the opening, Gu Yan will check it. Use fictional data.'
                )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 text-sm">
          <div className="fn-label">
            {t('主体来源', 'Entity selection')}
            <Choose
              label={t('主体来源', 'Entity selection')}
              value={entity}
              choices={[['new', t('新建核算主体', 'New company')], ...existing.entries()]}
              change={(id) => {
                setEntity(id)
                setCompany(existing.get(id) ?? '')
                show('')
              }}
            />
          </div>
          {entity === 'new' && (
            <Label className="fn-label">
              {t('核算主体', 'Company')}
              <Input
                maxLength={55}
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder={t('例如 云杉设计有限公司', 'Example Design Co.')}
              />
            </Label>
          )}
          <Label className="fn-label">
            {t('账簿名称', 'Book name')}
            <Input maxLength={28} value={name} onChange={(e) => setName(e.target.value)} />
          </Label>
          <dl className="grid gap-2 rounded-lg bg-muted/60 p-3 text-[13px]">
            {[
              [t('会计制度', 'Policy'), t('小企业会计准则', 'Small business standards')],
              [t('本位币', 'Base currency'), t('人民币 CNY', 'CNY')],
              [
                t('演练期间', 'Practice period'),
                sample ? '2026-10 — 2026-11' : t('连续两个月，可续建', 'Two months, extendible')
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
            {t('载入两个月的业务原件', 'Include two months of evidence')}
          </Label>
          {!sample && collaboration && !solo && (
            <Label>
              <Checkbox checked={shared} onCheckedChange={(v) => share(v === true)} />
              {t('协作演练账 · 需要另一位成员审核', 'Shared practice book · requires a separate reviewer')}
            </Label>
          )}
          {!sample && (
            <Label className="fn-label">
              {t('启用月份', 'Start month')}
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
                  '10 月 5 笔、11 月 10 笔，含两笔赊销和一次跨月回款。新账尚未记账。',
                  '5 October and 10 November events. Nothing is posted yet.'
                )
              : t('空白账簿，可自行录入凭证。', 'Empty book for manual entry.')}
          </p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {t('取消', 'Cancel')}
          </Button>
          <Button onClick={submit}>
            {t('建账并录入期初', 'Create and enter balances')}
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
          '我会按主体和期间分别跟进账簿。选择已有账簿继续办理，或从期初启动一次完整演练。',
          'Each book is independent. Resume work or start a new two-month exercise.'
        )}
      </Partner>
      <div className="flex gap-2 justify-between items-center">
        <h2 className="font-semibold">{t('核算主体与主账', 'Companies & ledgers')}</h2>
        <Button onClick={add}>
          <Icon icon={Add01Icon} />
          {t('新建账簿', 'New book')}
        </Button>
      </div>
      {books.map((b) => (
        <section key={b.id} className="fn-card p-4 flex items-center gap-4 flex-wrap">
          <Icon icon={Building02Icon} className="text-primary" />
          <div className="flex-1 min-w-36 break-all">
            <h3 className="font-semibold text-[15px]">{b.company}</h3>
            <p className="text-muted-foreground mt-1 text-xs">
              {b.name} · CNY · {t('小企业会计准则', 'Small business standards')}
            </p>
          </div>
          <div className="grid gap-1 text-[13px]">
            {b.periods.map((m) => (
              <span key={m.id}>
                {m.id}　
                {!b.active
                  ? t('待启用', 'Pending')
                  : m.status === 'closed'
                    ? t('已结账', 'Closed')
                    : m.status === 'future'
                      ? t('未开放', 'Future')
                      : t('开放中', 'Open')}
              </span>
            ))}
          </div>
          <Button variant="outline" onClick={() => switchBook(b.id)}>
            {b.active ? t('进入账簿', 'Open book') : t('录入期初', 'Enter balances')}
            <Icon icon={ArrowRightIcon} />
          </Button>
          {b.id === p.book.id && canEnable && (
            <Button variant="outline" onClick={() => askEnable(true)}>
              {t('启用模拟历史补录', 'Enable sample history')}
            </Button>
          )}
          {b.id === p.book.id && canBackfill && (
            <Button variant="outline" onClick={() => askBackfill(true)}>
              {t('补录模拟历史月份', 'Backfill sample history')}
            </Button>
          )}
          {b.id === p.book.id && canRefresh && (
            <Button variant="outline" onClick={() => askRefresh(true)}>
              {t('刷新后续冻结报表', 'Refresh later reports')}
            </Button>
          )}
        </section>
      ))}
      {enable && (
        <Confirm
          locale={p.locale}
          heading={t('启用这本账簿的模拟历史补录？', 'Enable synthetic history for this book?')}
          approve={t('确认启用', 'Enable')}
          close={() => askEnable(false)}
          action={() => {
            askEnable(false)
            void p.run({ type: 'operations', op: { kind: 'enableDemoBackfill' } })
          }}
        >
          {t(
            '这会把当前共享验收账标记为演练账，后续只允许补录带有模拟依据的历史期间。',
            'This marks the shared acceptance book as a practice book. Later backfills still require synthetic evidence.'
          )}
        </Confirm>
      )}
      {refresh && refreshFrom && (
        <Confirm
          locale={p.locale}
          heading={t('刷新历史期间之后的冻结报表？', 'Refresh reports after the historical period?')}
          approve={t('确认刷新', 'Refresh')}
          close={() => askRefresh(false)}
          action={() => {
            askRefresh(false)
            void p.run({ type: 'operations', op: { kind: 'refreshReports', from: refreshFrom.id } })
          }}
        >
          {t(
            `会按 ${refreshFrom.id} 期末余额重建后续已签发快照，不改凭证、审批或期间状态。`,
            `Rebuild signed snapshots after ${refreshFrom.id} from its ending balances without changing journals, approvals or period status.`
          )}
        </Confirm>
      )}
      {backfill && (
        <Confirm
          locale={p.locale}
          heading={t('补录一个模拟历史期间？', 'Backfill one sample history period?')}
          approve={t('确认补录', 'Backfill period')}
          close={() => askBackfill(false)}
          action={() => {
            askBackfill(false)
            void p.run({ type: 'operations', op: { kind: 'backfillDemo', month: prior } })
          }}
        >
          {t(
            `将补录 ${prior} 的模拟收入、成本和回款，现有 ${first?.id ?? ''} 及之后期间保持不变。`,
            `Adds synthetic revenue, cost and receipt for ${prior}. Existing periods from ${first?.id ?? ''} stay unchanged.`
          )}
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
  const error = invalid ? t('请检查金额格式', 'Check the amounts') : validEntries(book, entries, locale, true)
  return (
    <div className="space-y-4">
      <Partner {...p} role={p.assistantRole === 'solo' ? 'solo' : book.active ? 'reviewer' : 'accountant'}>
        {book.active
          ? t(
              '我已核对启用期初，后续月份从上期已结余额自动承接。',
              'Opening locked. Subsequent periods carry forward the previous close.'
            )
          : t(
              '我会逐行查借贷方向和辅助项。演练样本含银行存款 50,000 元、应付苏盛 2,000 元和实收资本 48,000 元。',
              'I check directions and dimensions. The example includes cash 50,000, payables 2,000 and capital 48,000.'
            )}
      </Partner>
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h2 className="font-semibold">
          {t('启用日', 'As of')}　{book.periods[0].id}-01　
          <span className="text-muted-foreground font-normal">CNY</span>
        </h2>
        {!book.active ? (
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" onClick={() => setRows(fromEntries(openingExample()))}>
              <Icon icon={FileInputIcon} />
              {t('填入示例期初', 'Fill sample opening')}
            </Button>
            <Button variant="outline" onClick={() => setRows([...rows, empty()])}>
              <Icon icon={Add01Icon} />
              {t('添加行', 'Add line')}
            </Button>
          </div>
        ) : (
          <span className="fn-state">
            <Icon icon={LockKeyholeIcon} size={14} />
            {p.assistantRole === 'solo' ? t('已自查锁定', 'Self-checked and locked') : t('已审核锁定', 'Locked')}
          </span>
        )}
      </div>
      <div className="fn-card overflow-hidden">
        <Table className="fn-opening text-[13px]">
          <TableHeader className="bg-muted/60">
            <TableRow>
              {[
                t('科目', 'Account'),
                t('辅助项', 'Dimension'),
                t('借方期初', 'Opening debit'),
                t('贷方期初', 'Opening credit'),
                t('原始单号', 'Reference'),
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
                        label={t('科目 ', 'Account ') + (i + 1)}
                        choices={validAccounts.map((a) => [a.code, a.code + ' ' + a.name])}
                        value={row.code}
                        change={(code) => edit(i, { code, aux: '' })}
                      />
                    )}
                  </TableCell>
                  <TableCell className="min-w-32" data-title={t('辅助项', 'Dimension')}>
                    {book.active ? (
                      row.aux || '—'
                    ) : a?.aux ? (
                      <Input
                        placeholder={dimensions(t)[a.aux]}
                        aria-label={t('辅助项 ', 'Dimension ') + (i + 1)}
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
                      data-title={k === 'debit' ? t('借方期初', 'Opening debit') : t('贷方期初', 'Opening credit')}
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
                            (k === 'debit' ? t('借方期初 ', 'Opening debit ') : t('贷方期初 ', 'Opening credit ')) +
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
                  <TableCell data-title={t('原始单号', 'Reference')}>
                    {book.active ? (
                      row.memo || '—'
                    ) : (
                      <Input
                        aria-label={t('原始单号 ', 'Reference ') + (i + 1)}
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
                        aria-label={t('删除行 ', 'Remove ') + (i + 1)}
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
              <TableCell colSpan={2}>{t('合计', 'Total')}</TableCell>
              <TableCell data-title={t('借方', 'Debit')} className="text-right">
                {money(debit)}
              </TableCell>
              <TableCell data-title={t('贷方', 'Credit')} className="text-right">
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
            {entries.length ? t('借贷试算平衡', 'Balanced') : t('零期初', 'Zero opening')}
          </span>
        )}
        {book.active ? (
          <Button onClick={() => go('journal')}>
            {t('前往凭证录入', 'Open journal')}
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
              {t('暂存期初', 'Save draft')}
            </Button>
            <span className="text-xs text-muted-foreground" role="status">
              {saved
                ? p.assistantRole === 'solo'
                  ? t('已暂存，待本人自查确认', 'Draft saved. Awaiting your self-check confirmation.')
                  : t('已暂存，待另一人复核', 'Draft saved. Awaiting independent review.')
                : p.assistantRole === 'solo'
                  ? t('请先暂存期初，再进行自查确认', 'Save the opening before self-check confirmation.')
                  : t('请先暂存期初，再由另一人复核', 'Save the opening before independent review.')}
            </span>
            <Button disabled={!!error || !saved} onClick={() => setConfirm(true)}>
              <Icon icon={BookOpenCheckIcon} />
              {p.assistantRole === 'solo' ? t('自查并启用', 'Self-check and activate') : t('审核并启用', 'Approve opening')}
            </Button>
          </>
        )}
      </div>
      {confirm && (
        <Confirm
          locale={locale}
          heading={t('确认启用账簿', 'Activate book')}
          approve={t('确认启用', 'Activate')}
          close={() => setConfirm(false)}
          action={async () => {
            if (saved && (await run({ type: 'opening', entries: book.opening, activate: true }))) go('journal')
          }}
        >
          {book.company} · {book.periods[0].id} ·{' '}
          {p.assistantRole === 'solo'
            ? t('由你完成自查确认并启用，启用后期初锁定。借贷各 ', 'You self-check and activate this book. Each side ')
            : book.team
              ? t(
                  '由有权复核的另一位成员签署，启用后期初锁定。借贷各 ',
                  'A different authorized reviewer activates the opening. Each side '
                )
              : t(
                  '模拟复核人王宁签署。启用后期初将锁定，借贷各 ',
                  'Wang Ning signs the opening. Locked after activation. Each side '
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
          '我按科目要求核对往来单位、部门与现金流项目。新增科目将同时进入余额表和对应的报表分类。',
          'I check dimensions and cash flow classifications. New accounts are included in the corresponding statement group.'
        )}
      </Partner>
      <div className="flex items-center gap-2 flex-wrap">
        <Icon icon={Search01Icon} size={15} />
        <Input
          aria-label={t('搜索科目', 'Search accounts')}
          value={query}
          onChange={(e) => filter(e.target.value)}
          className="max-w-56"
          placeholder={t('搜索科目编码或名称', 'Search code or name')}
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
            {t('新增科目', 'Add account')}
          </Button>
        )}
      </div>
      <div className="fn-card overflow-hidden">
        <Table>
          <TableHeader className="bg-muted/60">
            <TableRow>
              {[
                t('编码', 'Code'),
                t('会计科目', 'Account'),
                t('类别', 'Class'),
                t('余额方向', 'Normal balance'),
                t('辅助核算', 'Dimension')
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
                    ? t('借', 'Debit')
                    : t('贷', 'Credit')}
                </TableCell>
                <TableCell>{a.aux ? dimensions(t)[a.aux] : a.cash ? t('现金流项目', 'Cash flows') : '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {modal && (
        <Dialog open onOpenChange={open}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('新增科目', 'Add account')}</DialogTitle>
              <DialogDescription>{t('新增一个可独立记账的末级科目', 'Add a posting account')}</DialogDescription>
            </DialogHeader>
            <Label className="fn-label">
              {t('科目编码', 'Account code')}
              <Input value={draft.code} maxLength={8} onChange={(e) => set({ ...draft, code: e.target.value })} />
            </Label>
            <Label className="fn-label">
              {t('科目名称', 'Account name')}
              <Input value={draft.name} maxLength={40} onChange={(e) => set({ ...draft, name: e.target.value })} />
            </Label>
            <div className="fn-label">
              {t('类别', 'Class')}
              <Choose
                label={t('类别', 'Class')}
                choices={Object.entries(categories(t))}
                change={(v) => {
                  const category = Object.keys(categories(t)).find((x): x is Category => x === v)
                  if (category) set({ ...draft, category })
                }}
                value={draft.category}
              />
            </div>
            <div className="fn-label">
              {t('辅助核算', 'Dimension')}
              <Choose
                label={t('辅助核算', 'Dimension')}
                choices={[['none', t('无', 'None')], ...Object.entries(dimensions(t))]}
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
                {t('保存科目', 'Save account')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
