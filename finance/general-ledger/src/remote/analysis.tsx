import { aggregateRange, dimensions } from '../domain/page-data.js'
import type { FinanceProjection } from '../lib/session'
import { useMemo, useState, type ReactNode } from 'react'
import { Button, Input } from '@xpert-ai/shadcn-ui'
import { money } from '../domain/ledger.js'
import {
  groupMovements,
  management,
  type Axis,
  type ManagementLine,
  type ManagementRange,
  type Metric
} from '../domain/management.js'
import { Grid, Stats } from './operations-ui'
import { Choose, tr } from './shared'
import { csv, type Cell } from './reports.model'
import { download } from './cashbook.forms'
import type { FinanceProps } from './view-types'

type View = 'monthly' | 'pivot' | 'journal' | 'equity'
type Line = { values: Cell[]; action?: () => void }

export function Analysis(p: FinanceProps) {
  const { locale, book, period } = p
  const t = tr(locale)
  const [range, setRange] = useState<ManagementRange>('quarter')
  const [view, setView] = useState<View>('monthly')
  const [axis, setAxis] = useState<Axis>('account')
  const [metric, setMetric] = useState<Metric>('profit')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<{ label: string; keys: Set<string> }>()
  const [page, setPage] = useState(0)
  const projected: FinanceProjection = book
  const data = projected.dashboard
  const report = useMemo(
    () =>
      data
        ? aggregateRange(
            Object.values(data).flatMap((row) => (row.analysis ? [row.analysis] : [])),
            period.id,
            range
          )
        : management(book, period, range),
    [book, period, range, data]
  )
  const axes: Record<Axis, string> = {
    project: t('项目', 'Project'),
    projectDept: t('项目 × 部门', 'Project × department'),
    account: t('会计科目', 'Account'),
    auxiliary: t('辅助核算', 'Auxiliary'),
    accountAux: t('科目 × 辅助', 'Account × auxiliary'),
    department: t('部门', 'Department'),
    voucher: t('凭证汇总', 'Voucher totals')
  }
  const metrics: Record<Metric, string> = {
    profit: t('利润贡献', 'Profit'),
    expense: t('成本费用', 'Expenses'),
    debit: t('借方发生', 'Debit'),
    credit: t('贷方发生', 'Credit'),
    movement: t('借减贷', 'Net debit')
  }
  const views: Record<View, string> = {
    monthly: t('分月经营', 'Monthly performance'),
    pivot: t('多栏透视', 'Pivot table'),
    journal: t('序时簿', 'Chronological journal'),
    equity: t('权益与税费', 'Equity and taxes')
  }
  const ranges: Record<ManagementRange, string> = {
    month: t('本月', 'Month'),
    quarter: t('本季累计', 'Quarter to date'),
    year: t('本年累计', 'Year to date')
  }
  const pick = (v: View) => {
    setFilter(undefined)
    setQuery('')
    setPage(0)
    setView(v)
  }
  const key = (r: ManagementLine) => r.voucher.id + '#' + r.index
  const drill = (label: string, rows: ManagementLine[]) => {
    pick('journal')
    setFilter({ label, keys: new Set(rows.map(key)) })
  }
  const dim = (r: ManagementLine) =>
    r.account.aux && r.entry.aux?.trim() && (axis !== 'department' || r.account.aux === 'department')
      ? [
          { customer: t('客户', 'Customer'), supplier: t('供应商', 'Supplier'), department: t('部门', 'Department') }[
            r.account.aux
          ],
          r.entry.aux.trim()
        ].join(' · ')
      : t('未分配', 'Unallocated')
  const account = (r: ManagementLine) => r.account.code + ' ' + r.account.name
  const name = (r: ManagementLine) =>
    axis === 'project' || axis === 'projectDept'
      ? (r.project ?? t('未分配', 'Unallocated')) +
        (axis === 'projectDept'
          ? ' · ' + (r.account.aux === 'department' ? r.entry.aux : t('未分配', 'Unallocated'))
          : '')
      : axis === 'voucher'
        ? [r.voucher.date, r.voucher.number, r.voucher.summary].join(' · ')
        : axis === 'account'
          ? account(r)
          : axis === 'accountAux'
            ? [account(r), dim(r)].join(' · ')
            : dim(r)
  const month = t('期间', 'Period'),
    income = t('收入', 'Income'),
    expense = t('成本费用', 'Expenses'),
    profit = t('利润', 'Profit'),
    cash = t('现金净变动', 'Cash change')
  const selected = report.lines.filter(
    (r) =>
      (!filter || filter.keys.has(key(r))) &&
      [r.voucher.summary, r.voucher.number, r.voucher.date, r.entry.aux, r.entry.memo, account(r)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  )
  let headings: string[], rows: Line[]
  if (view === 'monthly') {
    headings = [month, income, expense, profit, cash, t('期末权益', 'Closing equity'), t('依据', 'Basis')]
    rows = report.months.map((m) => ({
      values: [
        m.id,
        m.income,
        m.expense,
        m.profit,
        m.cash,
        m.equity,
        m.signed
          ? t('已签发', 'Signed') +
            ' V' +
            (m.version ?? 1) +
            (m.definition ? t(' · 公式 V', ' · Formula V') + m.definition : '')
          : m.closed
            ? t('已结账', 'Closed')
            : t('已记账草表', 'Provisional')
      ],
      action: data ? undefined : () => drill(m.id, m.lines)
    }))
  } else if (view === 'equity') {
    headings = [
      month,
      t('期初权益', 'Opening equity'),
      profit,
      t('其他权益变动', 'Other changes'),
      t('期末权益', 'Closing equity'),
      t('税费期初', 'Tax opening'),
      t('税费借方', 'Tax Dr'),
      t('税费贷方', 'Tax Cr'),
      t('税费期末', 'Tax closing')
    ]
    rows = report.months.map((m) => ({
      values: [
        m.id,
        m.openingEquity,
        m.profit,
        m.equityChange - m.profit,
        m.equity,
        m.taxOpening,
        m.taxDebit,
        m.taxCredit,
        m.taxClosing
      ],
      action: data
        ? undefined
        : () =>
            drill(
              m.id,
              m.lines.filter(
                (r) => ['equity', 'income', 'expense'].includes(r.account.category) || r.entry.code === '2221'
              )
            )
    }))
  } else if (view === 'pivot') {
    headings = [
      axes[axis],
      ...report.months.map((m) => m.id),
      metrics[metric],
      t('借方合计', 'Debits'),
      t('贷方合计', 'Credits')
    ]
    if (data) {
      const totals = new Map<string, number[]>()
      const empty = t('未分配', 'Unallocated')
      report.months.forEach((m, i) => {
        for (const group of data[m.id].analysis?.groups ?? []) {
          if (group.axis !== axis) continue
          const label =
            group.account ??
            (axis === 'department'
              ? group.department || empty
              : (group.project || empty) + (axis === 'projectDept' ? ' · ' + (group.department || empty) : ''))
          if (!label.toLowerCase().includes(query.toLowerCase().trim())) continue
          const vals = totals.get(label) ?? Array(report.months.length + 3).fill(0)
          vals[i] += group.totals[metric]
          vals[vals.length - 3] += group.totals[metric]
          vals[vals.length - 2] += group.totals.debit
          vals[vals.length - 1] += group.totals.credit
          totals.set(label, vals)
        }
      })
      rows = Array.from(totals, ([label, amounts]) => ({ values: [label, ...amounts] }))
    } else
      rows = groupMovements(selected, axis).map((g) => ({
        values: [
          name(g.row),
          ...report.months.map((m) => g.monthly.get(m.id)?.[metric] ?? 0),
          g.totals[metric],
          g.totals.debit,
          g.totals.credit
        ],
        action: () => drill(name(g.row), g.lines)
      }))
  } else {
    headings = [
      t('凭证号', 'Voucher'),
      t('日期', 'Date'),
      t('摘要', 'Summary'),
      t('科目', 'Account'),
      t('辅助', 'Auxiliary'),
      t('借方', 'Debit'),
      t('贷方', 'Credit'),
      t('行摘要', 'Line memo')
    ]
    rows = selected.map((r) => ({
      values: [
        r.voucher.number ?? '—',
        r.voucher.date,
        r.voucher.summary,
        account(r),
        r.entry.aux ?? '',
        r.entry.debit,
        r.entry.credit,
        r.entry.memo ?? ''
      ],
      action: () => p.go('journal', r.voucher.id)
    }))
  }
  const size = 60,
    offset = page * size
  const cells = rows.slice(offset, offset + size).map((line) =>
    line.values.map(
      (v, i): ReactNode =>
        i === 0 && line.action ? (
          <Button size="sm" variant="link" className="h-auto max-w-full p-0" onClick={line.action}>
            <span className="truncate">{v}</span>
          </Button>
        ) : typeof v === 'number' ? (
          <span className="block text-right">{money(v)}</span>
        ) : (
          v
        )
    )
  )
  const basis = t(
    '已记账口径，利润排除损益结转，借贷发生额和序时簿含结转。',
    'Posted activity. Profit excludes closing entries. Turnover and journal include closing entries.'
  )
  const span = [report.start, report.end].join(' — ')
  const exportView = () =>
    download(
      p,
      csv([
        [book.company, book.name, views[view], ranges[range], span],
        [basis],
        [filter?.label ?? '', query],
        headings,
        ...rows.map((r) => r.values)
      ]),
      views[view]
    )
  if (!report.months.length)
    return (
      <p className="text-sm">
        {t('请先启用账簿，并选择开放或已结账的期间。', 'Activate the book and select an open or closed period.')}
      </p>
    )
  return (
    <div className="gl-work">
      <div className="gl-toolbar">
        {Object.entries(ranges).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            aria-pressed={range === id}
            variant={range === id ? 'default' : 'outline'}
            onClick={() => {
              setRange(id as ManagementRange)
              pick(view)
            }}
          >
            {label}
          </Button>
        ))}
        <span className="gl-caption">
          {span}
          {report.partial ? t(' · 按可用账期', ' · Available periods only') : ''}
        </span>
        {p.canExport !== false && (
          <Button size="sm" variant="outline" className="ml-auto" disabled={!rows.length} onClick={exportView}>
            {t('导出 CSV', 'Export CSV')}
          </Button>
        )}
      </div>
      <Stats
        data={[
          [income, money(report.income)],
          [expense, money(report.expense)],
          [profit, money(report.profit)],
          [cash, money(report.cash)]
        ]}
      />
      {data && (
        <div className="fi-trend-strip">
          {report.months.map((m) => {
            const item = data[m.id].analysis!
            const top = Math.max(
              ...report.months.flatMap((v) => [Math.abs(v.profit), Math.abs(data[v.id].analysis!.operating)]),
              1
            )
            return (
              <section key={m.id}>
                <div className="flex justify-between">
                  <strong>{m.id}</strong>
                  <span>
                    {t('应收 ', 'AR ')}
                    {money(item.ar)} · {t('应付 ', 'AP ')}
                    {money(item.ap)}
                  </span>
                </div>
                {(
                  [
                    [profit, m.profit],
                    [t('经营现金流', 'Operating cash'), item.operating]
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="fi-bar">
                    <span>{label}</span>
                    <div>
                      <i style={{ width: (Math.abs(value) / top) * 100 + '%' }} data-negative={value < 0} />
                    </div>
                    <b>{money(value)}</b>
                  </div>
                ))}
              </section>
            )
          })}
        </div>
      )}
      <section className="gl-panel">
        <div className="gl-toolbar">
          {Object.entries(views)
            .filter(([key]) => !data || key !== 'journal')
            .map(([id, label]) => (
              <Button
                key={id}
                size="sm"
                aria-pressed={view === id}
                variant={view === id ? 'secondary' : 'ghost'}
                onClick={() => pick(id as View)}
              >
                {label}
              </Button>
            ))}
        </div>
        {(view === 'pivot' || view === 'journal') && (
          <div className="gl-toolbar">
            {view === 'pivot' && (
              <>
                <Choose
                  label={t('分组维度', 'Group by')}
                  choices={Object.entries(axes).filter(([key]) => !data || dimensions.some((dim) => dim === key))}
                  value={axis}
                  change={(v) => {
                    setAxis(v as Axis)
                    setPage(0)
                  }}
                />
                <Choose
                  label={t('透视指标', 'Metric')}
                  choices={Object.entries(metrics)}
                  value={metric}
                  change={(v) => setMetric(v as Metric)}
                />
              </>
            )}
            {filter && (
              <Button size="sm" variant="outline" onClick={() => pick('journal')}>
                <span className="truncate">{filter.label} ×</span>
              </Button>
            )}
            <Input
              aria-label={t('搜索分录', 'Find lines')}
              className="h-9 min-w-36 flex-1"
              placeholder={
                data
                  ? t('搜索汇总项', 'Filter groups')
                  : t('凭证号、摘要、科目、辅助项', 'Voucher, summary, account, auxiliary')
              }
              value={query}
              onChange={(e) => {
                setPage(0)
                setQuery(e.target.value)
              }}
            />
          </div>
        )}
        <Grid labels={headings} rows={cells} empty={t('没有匹配的已记账分录', 'No matching postings')} />
        <div className="gl-toolbar">
          <span className="gl-caption">{t('共 ', 'Total ') + rows.length + t(' 行', ' rows')}</span>
          {rows.length > size && (
            <>
              <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
                {t('上一页', 'Previous')}
              </Button>
              <span>
                {page + 1} / {Math.ceil(rows.length / size)}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={offset + size >= rows.length}
                onClick={() => setPage(page + 1)}
              >
                {t('下一页', 'Next')}
              </Button>
            </>
          )}
        </div>
        <p>
          {basis}
          {view === 'equity'
            ? t(
                ' 税费仅列 2221，余额贷方为正，借方发生不直接代表缴税。',
                ' Account 2221 only. Credits are positive balances. Debits need not be payments.'
              )
            : view === 'pivot'
              ? t(
                  ' 按分录辅助项归集，未标部门归入未分配。可在核算与项目中标注项目。',
                  ' Lines without a department remain unallocated. Assign projects in Projects & policies.'
                )
              : data
                ? t(' 当前岗位显示汇总口径。', ' Aggregate access only.')
                : t(' 选择首列可追溯来源。', ' Select the first column to trace sources.')}
        </p>
      </section>
    </div>
  )
}
