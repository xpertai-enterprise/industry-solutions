import { remoteText } from './remote.locale'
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
    project: t(...remoteText.analysis.project),
    projectDept: t(...remoteText.analysis.projectDepartment),
    account: t(...remoteText.analysis.account),
    auxiliary: t(...remoteText.analysis.auxiliaryAccounting),
    accountAux: t(...remoteText.analysis.accountAuxiliary),
    department: t(...remoteText.analysis.department),
    voucher: t(...remoteText.analysis.voucherTotals)
  }
  const metrics: Record<Metric, string> = {
    profit: t(...remoteText.analysis.profitContribution),
    expense: t(...remoteText.analysis.expenses),
    debit: t(...remoteText.analysis.debitMovement),
    credit: t(...remoteText.analysis.creditMovement),
    movement: t(...remoteText.analysis.netDebit)
  }
  const views: Record<View, string> = {
    monthly: t(...remoteText.analysis.monthlyPerformance),
    pivot: t(...remoteText.analysis.pivotTable),
    journal: t(...remoteText.analysis.chronologicalJournal),
    equity: t(...remoteText.analysis.equityAndTaxes)
  }
  const ranges: Record<ManagementRange, string> = {
    month: t(...remoteText.analysis.month),
    quarter: t(...remoteText.analysis.quarterToDate),
    year: t(...remoteText.analysis.yearToDate)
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
          { customer: t(...remoteText.analysis.customer), supplier: t(...remoteText.analysis.supplier), department: t(...remoteText.analysis.department) }[
            r.account.aux
          ],
          r.entry.aux.trim()
        ].join(' · ')
      : t(...remoteText.analysis.unallocated)
  const account = (r: ManagementLine) => r.account.code + ' ' + r.account.name
  const name = (r: ManagementLine) =>
    axis === 'project' || axis === 'projectDept'
      ? (r.project ?? t(...remoteText.analysis.unallocated)) +
        (axis === 'projectDept'
          ? ' · ' + (r.account.aux === 'department' ? r.entry.aux : t(...remoteText.analysis.unallocated))
          : '')
      : axis === 'voucher'
        ? [r.voucher.date, r.voucher.number, r.voucher.summary].join(' · ')
        : axis === 'account'
          ? account(r)
          : axis === 'accountAux'
            ? [account(r), dim(r)].join(' · ')
            : dim(r)
  const month = t(...remoteText.analysis.period),
    income = t(...remoteText.analysis.income),
    expense = t(...remoteText.analysis.expenses),
    profit = t(...remoteText.analysis.profit),
    cash = t(...remoteText.analysis.cashChange)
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
    headings = [month, income, expense, profit, cash, t(...remoteText.analysis.closingEquity), t(...remoteText.analysis.basis)]
    rows = report.months.map((m) => ({
      values: [
        m.id,
        m.income,
        m.expense,
        m.profit,
        m.cash,
        m.equity,
        m.signed
          ? t(...remoteText.analysis.signed) +
            ' V' +
            (m.version ?? 1) +
            (m.definition ? t(...remoteText.analysis.formulaV) + m.definition : '')
          : m.closed
            ? t(...remoteText.app.closed)
            : t(...remoteText.analysis.provisional)
      ],
      action: data ? undefined : () => drill(m.id, m.lines)
    }))
  } else if (view === 'equity') {
    headings = [
      month,
      t(...remoteText.analysis.openingEquity),
      profit,
      t(...remoteText.analysis.otherChanges),
      t(...remoteText.analysis.closingEquity),
      t(...remoteText.analysis.taxOpening),
      t(...remoteText.analysis.taxDr),
      t(...remoteText.analysis.taxCr),
      t(...remoteText.analysis.taxClosing)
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
      t(...remoteText.analysis.debits),
      t(...remoteText.analysis.credits)
    ]
    if (data) {
      const totals = new Map<string, number[]>()
      const empty = t(...remoteText.analysis.unallocated)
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
      t(...remoteText.analysis.voucher),
      t(...remoteText.analysis.date),
      t(...remoteText.analysis.summary),
      t(...remoteText.analysis.accountLabel),
      t(...remoteText.analysis.auxiliary),
      t(...remoteText.analysis.debit),
      t(...remoteText.analysis.credit),
      t(...remoteText.analysis.lineMemo)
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
    ...remoteText.analysis.postedActivityProfitExcludesClosingEntriesTurnoverAndJournalIncludeClosingEntries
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
        {t(...remoteText.analysis.activateTheBookAndSelectAnOpenOrClosedPeriod)}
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
          {report.partial ? t(...remoteText.analysis.availablePeriodsOnly) : ''}
        </span>
        {p.canExport !== false && (
          <Button size="sm" variant="outline" className="ml-auto" disabled={!rows.length} onClick={exportView}>
            {t(...remoteText.analysis.exportCsv)}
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
                    {t(...remoteText.analysis.ar)}
                    {money(item.ar)} · {t(...remoteText.analysis.ap)}
                    {money(item.ap)}
                  </span>
                </div>
                {(
                  [
                    [profit, m.profit],
                    [t(...remoteText.analysis.operatingCash), item.operating]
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
                  label={t(...remoteText.analysis.groupBy)}
                  choices={Object.entries(axes).filter(([key]) => !data || dimensions.some((dim) => dim === key))}
                  value={axis}
                  change={(v) => {
                    setAxis(v as Axis)
                    setPage(0)
                  }}
                />
                <Choose
                  label={t(...remoteText.analysis.metric)}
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
              aria-label={t(...remoteText.analysis.findLines)}
              className="h-9 min-w-36 flex-1"
              placeholder={
                data
                  ? t(...remoteText.analysis.filterGroups)
                  : t(...remoteText.analysis.voucherSummaryAccountAuxiliary)
              }
              value={query}
              onChange={(e) => {
                setPage(0)
                setQuery(e.target.value)
              }}
            />
          </div>
        )}
        <Grid labels={headings} rows={cells} empty={t(...remoteText.analysis.noMatchingPostings)} />
        <div className="gl-toolbar">
          <span className="gl-caption">{t(...remoteText.analysis.total) + rows.length + t(...remoteText.analysis.rows)}</span>
          {rows.length > size && (
            <>
              <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
                {t(...remoteText.analysis.previous)}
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
                {t(...remoteText.analysis.next)}
              </Button>
            </>
          )}
        </div>
        <p>
          {basis}
          {view === 'equity'
            ? t(
                ...remoteText.analysis.account2221OnlyCreditsArePositiveBalancesDebitsNeedNotBePayments
              )
            : view === 'pivot'
              ? t(
                  ...remoteText.analysis.linesWithoutADepartmentRemainUnallocatedAssignProjectsInProjectsPolicies
                )
              : data
                ? t(...remoteText.analysis.aggregateAccessOnly)
                : t(...remoteText.analysis.selectTheFirstColumnToTraceSources)}
        </p>
      </section>
    </div>
  )
}
