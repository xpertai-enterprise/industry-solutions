import { useState } from 'react'
import {
  Badge,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn
} from '@xpert-ai/shadcn-ui'
import { balances, money } from '../domain/ledger.js'
import {
  activeRows,
  assetCard,
  settlementLimit,
  payrollBasis,
  recordStatus,
  related,
  stockBalance,
  voucherOf,
  type Group,
  type SubledgerRecord
} from '../domain/subledger.js'
import { Choose, Confirm } from './shared'
import { Preview } from './vouchers.ui'
import { RecordEditor } from './subledger.editor'
import { actionOf, actions, groups, labels, nextActions, type Action } from './subledger.model'
import type { FinanceProps } from './view-types'

type RecordType = SubledgerRecord
const effective = (p: FinanceProps, r: RecordType) => ['posted', 'linked'].includes(recordStatus(p.book, r))
function Metrics({ p, group, rows }: { p: FinanceProps; group: Group; rows: RecordType[] }) {
  const { t } = labels(p)
  const done = rows.filter((r) => effective(p, r))
  const current = done.filter((r) => r.period === p.period.id)
  const bal = balances(p.book, p.period)
  const gl = (code: string) => bal.find((x) => x.account.code === code)?.closing ?? 0
  const cards = done
    .filter((r) => r.event.kind === 'asset')
    .map((r) => assetCard(done, r))
    .filter((x) => !x.retired)
  const wage = current.find((x) => x.event.kind === 'payroll')
  const paid = current.filter((x) => x.event.kind === 'pay').reduce((a, b) => a + b.amount, 0)
  const amount = current.filter((x) => x.event.kind === 'invoice').reduce((s, x) => s + x.amount, 0)
  const red = current.filter((x) => x.event.kind === 'red')
  const output = (r?: RecordType) => (r?.event.kind === 'invoice' && r.event.route === 'sale' ? r.event.tax : 0)
  const tax =
    current.reduce((s, x) => s + output(x), 0) -
    red.reduce((s, x) => s + output(done.find((r) => x.event.kind === 'red' && r.id === x.event.parent)), 0)
  const inventory = done.reduce((a, b) => a + (b.stock?.value ?? 0), 0)
  const held = done.filter((r) => r.event.kind === 'bill' && !related(done, r.id).length)
  const billAmount = held.reduce((s, r) => s + r.amount, 0)
  const info: Record<Group, [string, string][]> = {
    invoice: [
      [t('本期开票与报销', 'Invoices and claims'), money(amount)],
      [t('本期红冲', 'Credits'), money(red.reduce((a, b) => a + b.amount, 0))],
      [t('销项税测算', 'Output tax estimate'), money(tax)]
    ],
    payroll: [
      [t('本期应发', 'Gross'), money(wage?.amount ?? 0)],
      [t('本期实发过账', 'Payments posted'), money(paid)],
      [t('总账应付薪酬', 'GL payroll payable'), money(-gl('2211'))]
    ],
    asset: [
      [t('在用卡片', 'Active cards'), String(cards.length)],
      [t('卡片净值', 'Net book value'), money(cards.reduce((s, x) => s + x.net, 0))],
      [t('总账资产净值', 'Net GL assets'), money(gl('1601') + gl('1602'))]
    ],
    stock: [
      [t('库存数量', 'Units on hand'), String(done.reduce((a, b) => a + (b.stock?.quantity ?? 0), 0))],
      [t('库存成本', 'Inventory cost'), money(inventory)],
      [t('与 1405 差额', 'Difference vs 1405'), money(gl('1405') - inventory)]
    ],
    bill: [
      [t('持有张数', 'Bills held'), String(held.length)],
      [t('持有面额', 'Held face value'), money(billAmount)],
      [t('与 1121 差额', 'Difference vs 1121'), money(gl('1121') - billAmount)]
    ]
  }
  const pending = rows.filter((x) => x.period === p.period.id && !effective(p, x)).length
  return (
    <div className="sl-metrics">
      {[...info[group], [t('本期待办', 'Open this month'), String(pending)]].map(([k, v], i) => (
        <div key={k}>
          <p className="text-muted-foreground text-xs mb-1">{k}</p>
          <b className={cn('tabular-nums font-semibold', i === 3 && pending && 'text-amber-700')}>{v}</b>
        </div>
      ))}
    </div>
  )
}

function Facts({ p, row, rows }: { p: FinanceProps; row: RecordType; rows: RecordType[] }) {
  const { t, action } = labels(p)
  const e = row.event
  const posted = rows.filter((x) => effective(p, x))
  const facts: [string, string][] = []
  const add = (name: string, val: string | number) => facts.push([name, String(val)])
  const price = (name: string, val: number) => add(name, money(val))
  if ('party' in e) add(t('往来单位', 'Party'), e.party)
  if ('parent' in e) add(t('来源单据', 'Source'), rows.find((r) => r.id === e.parent)?.ref ?? '—')
  if ('tax' in e) {
    price(t('不含税金额', 'Before tax'), e.amount - e.tax)
    price(t('票面税额', 'Tax'), e.tax)
    add(t('来源', 'Source'), e.format === 'manual' ? t('手工录入', 'Manual') : e.format.toUpperCase())
    add(t('内部校验', 'Internal check'), t('已核金额与重号', 'Amount and number checked'))
    add(t('外部查验', 'External check'), t('未查验', 'Not verified'))
    add(t('用途确认', 'Tax purpose'), t('未确认', 'Unconfirmed'))
  }
  if (e.kind === 'payroll') {
    const { gross, net } = payrollBasis(e)
    add(t('人数', 'Headcount'), e.people)
    price(t('基本工资', 'Base pay'), e.base)
    price(t('奖金津贴', 'Bonus'), e.bonus)
    price(t('考勤扣减', 'Absence'), e.leave)
    price(t('应发', 'Gross pay'), gross)
    price(t('社保及公积金', 'Insurance and fund'), e.insurance + e.housing)
    price(t('代扣个税', 'Tax withheld'), e.withheld)
    price(t('应实发', 'Net pay'), net)
    price(
      t('银行已发放', 'Bank payment posted'),
      related(posted, row.id).reduce((s, x) => s + x.amount, 0)
    )
  }
  if (e.kind === 'asset') {
    const card = assetCard(posted, row)
    add(t('资产名称', 'Asset'), e.name)
    add(t('使用部门', 'Assigned to'), card.department)
    add(t('折旧月数', 'Depreciation months'), card.months + ' / ' + e.months)
    price(t('预计净残值', 'Residual'), e.residual)
    price(t('累计折旧', 'Depreciated'), card.charged)
    price(card.retired ? t('报废时净值', 'Value at retirement') : t('卡片净值', 'Net book value'), card.net)
  }
  if (e.kind === 'receipt') {
    const qty = posted.reduce(
      (s, x) =>
        s + (x.event.kind === 'receipt' && x.event.order === e.order && x.event.sku === e.sku ? x.event.qty : 0),
      0
    )
    add(t('采购单号', 'Purchase order'), e.order)
    add(t('已收 / 订购', 'Received / ordered'), qty + ' / ' + e.ordered)
  }
  if (row.stock) {
    const b = stockBalance(posted, row.stock.sku, row.stock.warehouse)
    add(t('商品与仓库', 'SKU and warehouse'), row.stock.sku + ' · ' + row.stock.warehouse)
    add(t('变动数量', 'Units moved'), row.stock.quantity)
    price(t('成本变动', 'Cost movement'), row.stock.value)
    add(t('已入账结存', 'Posted inventory'), b.quantity + ' · ' + money(b.value))
  }
  if (e.kind === 'bill') {
    add(t('到期日', 'Maturity'), e.due)
    const next = related(posted, row.id)[0]
    add(
      t('票据状态', 'Disposition'),
      next
        ? action[actionOf(next.event)]
        : effective(p, row)
          ? t('持有，未收现', 'Held, no cash')
          : t('待入账', 'Awaiting posting')
    )
  }
  if (e.kind === 'discount') price(t('贴现息', 'Discount fee'), e.fee)
  if (e.kind === 'endorse') add(t('背书对象', 'Endorsee'), e.supplier)
  if (e.kind === 'transfer') add(t('调入部门', 'New department'), e.department)
  if (effective(p, row) && ['asset', 'invoice', 'receipt', 'sale'].includes(e.kind))
    price(t('按本单核对未结', 'Open on this document'), settlementLimit(p.book, p.period, posted, row))
  return (
    <dl className="sl-facts">
      {facts.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Subledger(p: FinanceProps) {
  const { book, period, locale, go, run } = p
  const text = labels(p),
    { t } = text
  const [group, setGroup] = useState<Group>(groups.find((g) => g === p.focus) ?? 'invoice')
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('all')
  const [selected, setSelected] = useState('')
  const [edit, setEdit] = useState<{ kind: Action; root?: RecordType }>()
  const [confirm, setConfirm] = useState<{ kind: 'draft' | 'void'; id: string }>()
  const [busy, setBusy] = useState(false)
  const open = book.active && period.status === 'open' && !period.vouchers.some((v) => v.kind === 'closing')
  const missingBill = group === 'bill' && !book.accounts.some((a) => a.code === '1121')
  const active = activeRows(book, period)
  const rows = active.filter((r) => r.group === group)
  const list = (book.subledger?.rows ?? [])
    .filter((r) => {
      if (r.group !== group || r.period > period.id) return false
      if (scope === 'void') return !!r.voidedBy
      if (r.voidedBy || (scope === 'current' && r.period !== period.id) || (scope === 'open' && effective(p, r)))
        return false
      const e = r.event
      return [
        r.ref,
        r.id,
        r.stock?.sku,
        r.stock?.warehouse,
        'party' in e && e.party,
        e.kind === 'asset' && e.name,
        text.action[actionOf(e)],
        voucherOf(book, r)?.number
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
    })
    .reverse()
  const row = list.find((r) => r.id === selected) ?? list[0]
  const voucher = row && voucherOf(book, row)
  const status = row && recordStatus(book, row)
  const mayVoid =
    row &&
    open &&
    row.period === period.id &&
    !row.voidedBy &&
    !related(active, row.id).length &&
    (!row.draft || ['registered', 'draft', 'returned'].includes(status))
  const clear = (id = '') => {
    setSelected(id)
    setScope('all')
    setQuery('')
  }
  const hints: Record<Group, string> = {
    invoice: t(
      '已确认收入请用关联补票。销项税按已记账票面税额减红冲，不含补票和进项抵扣。',
      'Attach late invoices to prior postings. Output tax excludes attachments and input credits.'
    ),
    payroll: t(
      '只登记月度模拟汇总，不录姓名、证件或工资明细。个税按已核定的汇总数登记。',
      'Practice totals only. No personal data. Enter aggregate withholding already calculated.'
    ),
    asset: t(
      '直线法，购入次月开始折旧。调拨保留原卡片，报废后停止计提。',
      'Straight-line depreciation starts next month. Transfers keep the card. Retirement stops charges.'
    ),
    stock: t(
      '按仓库和商品移动加权计价。采购和销售均录不含税总额，已记账出入库计入结存。',
      'Moving weighted average by warehouse and SKU. Use pre-tax totals. Stock includes posted movements only.'
    ),
    bill: t(
      '收票只转应收，不增加现金。兑付和无追索权贴现按实际回单登记。',
      'A bill reclassifies receivables. Record bank proceeds only on collection or non-recourse discount.'
    )
  }
  const act = async () => {
    if (!confirm || busy) return
    setBusy(true)
    try {
      if (await run({ type: 'subledger', op: confirm })) clear(confirm.kind === 'draft' ? confirm.id : '')
    } finally {
      setBusy(false)
      setConfirm(undefined)
    }
  }
  return (
    <div className="sl-page space-y-3">
      <div className="sl-top rounded-xl border bg-card">
        <div className="sl-tabs" role="group" aria-label={t('业务子账分类', 'Subledger categories')}>
          {groups.map((g) => (
            <Button
              key={g}
              variant="ghost"
              aria-pressed={group === g}
              onClick={() => {
                setGroup(g)
                clear()
              }}
            >
              {text.group[g]}
            </Button>
          ))}
        </div>
        <Metrics p={p} rows={rows} group={group} />
        <p className="px-4 pb-3 text-xs leading-5 text-muted-foreground">{hints[group]}</p>
      </div>
      {!open && (
        <div className="bg-muted border rounded-md px-3 py-2 text-sm">
          {t(
            '仅供查询。须启用账簿，并在开放期间结转前登记。',
            'Read only. Register in an active period before closing.'
          )}
        </div>
      )}
      {missingBill && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-card p-3 text-sm">
          {t('使用票据前，请先添加资产科目 1121 应收票据。', 'Add asset account 1121 Notes receivable first.')}
          <Button variant="outline" size="sm" onClick={() => go('accounts')}>
            {t('前往会计科目', 'Open accounts')}
          </Button>
        </div>
      )}
      <div className="sl-actions">
        <Input
          aria-label={t('搜索业务记录', 'Search records')}
          className="h-9 min-w-0 flex-1"
          value={query}
          placeholder={t('单据号、往来、商品…', 'Document, party, SKU…')}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Choose
          label={t('显示范围', 'View')}
          value={scope}
          change={setScope}
          choices={[
            ['all', t('截至本期', 'Through period')],
            ['current', t('仅本期', 'This period')],
            ['open', t('待处理', 'Open')],
            ['void', t('已撤销', 'Voided')]
          ]}
        />
        <div className="flex gap-2 flex-wrap">
          {open &&
            !missingBill &&
            actions[group].map((kind, i) => (
              <Button key={kind} variant={i ? 'outline' : 'default'} onClick={() => setEdit({ kind })}>
                {text.action[kind]}
              </Button>
            ))}
        </div>
      </div>
      <div className="sl-grid">
        <section className="min-w-0 rounded-xl border bg-card overflow-hidden">
          <Table aria-label={text.group[group]} className="sl-records text-[13px] tabular-nums">
            <TableHeader>
              <TableRow>
                <TableHead>{t('业务日期', 'Date')}</TableHead>
                <TableHead>{t('单据 / 类型', 'Reference / action')}</TableHead>
                <TableHead className="text-right">{t('金额', 'Amount')}</TableHead>
                <TableHead>{t('进度', 'Status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((r) => {
                const s = recordStatus(book, r)
                return (
                  <TableRow
                    key={r.id}
                    data-state={r === row ? 'selected' : undefined}
                    className="cursor-pointer"
                    onClick={() => setSelected(r.id)}
                  >
                    <TableCell>{r.event.date}</TableCell>
                    <TableCell>
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto whitespace-normal p-0 text-left"
                        onClick={() => setSelected(r.id)}
                      >
                        {r.ref}
                      </Button>
                      <p className="mt-0.5 text-xs text-muted-foreground">{text.action[actionOf(r.event)]}</p>
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {r.event.kind === 'transfer' ? '—' : money(r.amount)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={s === 'mismatch' ? 'destructive' : effective(p, r) ? 'secondary' : 'outline'}>
                        {text.status[s]}
                      </Badge>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {!list.length && (
            <p className="px-3 py-12 text-center text-sm text-muted-foreground">
              {query || scope !== 'all'
                ? t('没有匹配的记录', 'No matching records')
                : open && !missingBill
                  ? t('尚无记录，可从上方登记第一笔业务。', 'Register the first transaction above.')
                  : t('尚无记录', 'No records')}
            </p>
          )}
          <div className="border-t px-4 py-2 text-muted-foreground text-xs">
            {t('记录数 ', 'Records ') +
              list.length +
              ' · ' +
              t('仅已记账或已关联计入上方金额', 'Totals use only posted and linked records')}
          </div>
        </section>
        <aside className="min-w-0 rounded-xl border bg-card px-4 py-3 space-y-3">
          <div className="flex gap-2 items-center justify-between">
            <h2 className="text-sm font-semibold">{t('逐笔核对', 'Reconciliation')}</h2>
            {row && <span className="text-muted-foreground text-xs">{row.id}</span>}
          </div>
          {!row ? (
            <p className="text-[13px] text-muted-foreground leading-6">
              {t(
                '登记后可查看核对依据并生成凭证草稿，送审和记账沿用总账流程。',
                'Review each record and generate a draft here. Submit and post via the journal.'
              )}
            </p>
          ) : (
            <>
              <div className="flex justify-between gap-2 text-sm break-all">
                <b>{row.ref}</b>
                <span className="shrink-0">{text.status[status]}</span>
              </div>
              <Facts p={p} row={row} rows={rows} />
              {row.draft && (
                <div className="rounded-md bg-muted/60 p-2.5 space-y-1">
                  <p className="font-medium text-xs">{row.draft.summary}</p>
                  <Preview context={p} entries={row.draft.entries} />
                </div>
              )}
              {voucher && !row.voidedBy && (
                <Button variant="outline" size="sm" className="w-full" onClick={() => go('journal', voucher.id)}>
                  {[t('查看凭证', 'Open voucher'), voucher.number].filter(Boolean).join(' · ')}
                </Button>
              )}
              {!row.voidedBy &&
                effective(p, row) &&
                row.draft?.entries.some((entry) => ['1122', '2202'].includes(entry.code)) && (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto whitespace-normal p-0 text-left"
                    onClick={() => go('settlement')}
                  >
                    {t('往来分配请到核销页核对', 'Review allocations in Settlements')}
                  </Button>
                )}
              {row.voidedBy ? (
                <p className="text-xs text-muted-foreground">{t('撤销人 ', 'Voided by ') + row.voidedBy}</p>
              ) : (
                <>
                  {open && (
                    <div className="flex flex-wrap gap-2">
                      {status === 'registered' && (
                        <Button size="sm" onClick={() => setConfirm({ kind: 'draft', id: row.id })}>
                          {t('生成凭证草稿', 'Create draft')}
                        </Button>
                      )}
                      {nextActions(p, row).map((kind) => (
                        <Button key={kind} size="sm" variant="outline" onClick={() => setEdit({ kind, root: row })}>
                          {text.action[kind]}
                        </Button>
                      ))}
                      {mayVoid && (
                        <Button size="sm" variant="ghost" onClick={() => setConfirm({ kind: 'void', id: row.id })}>
                          {t('撤销登记', 'Void entry')}
                        </Button>
                      )}
                    </div>
                  )}
                  {rows
                    .filter(
                      (x) =>
                        ('parent' in x.event && x.event.parent === row.id) ||
                        ('parent' in row.event && row.event.parent === x.id)
                    )
                    .map((r) => (
                      <Button
                        key={r.id}
                        variant="link"
                        size="sm"
                        className="h-auto whitespace-normal text-left p-0"
                        onClick={() => clear(r.id)}
                      >
                        {[r.ref, text.action[actionOf(r.event)], text.status[recordStatus(book, r)]].join(' · ')}
                      </Button>
                    ))}
                </>
              )}
            </>
          )}
        </aside>
      </div>
      {edit && (
        <RecordEditor
          p={p}
          kind={edit.kind}
          root={edit.root}
          close={() => setEdit(undefined)}
          saved={(id) => {
            setEdit(undefined)
            clear(id)
          }}
        />
      )}
      {confirm && (
        <Confirm
          locale={locale}
          close={() => setConfirm(undefined)}
          action={act}
          heading={confirm.kind === 'draft' ? t('生成凭证草稿', 'Create draft') : t('撤销登记', 'Void record')}
          approve={confirm.kind === 'draft' ? t('确认生成', 'Create') : t('确认撤销', 'Void')}
        >
          {row?.ref +
            ' · ' +
            (confirm.kind === 'draft'
              ? t('仅生成普通草稿，不会复核或记账。', 'Only a draft will be created.')
              : t(
                  '一并撤销该记录生成的未送审草稿。已关联的原凭证保留。',
                  'Remove the unsubmitted generated draft. Existing linked originals remain.'
                ))}
        </Confirm>
      )}
    </div>
  )
}
