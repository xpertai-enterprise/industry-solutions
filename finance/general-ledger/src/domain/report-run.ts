import { balances, cashFlowLines, checkPeriod, flowNames, posted, profitAccount, statement, value } from './ledger.js'
import type { Account, Balance, Book, Entry, Flow, Period, Statement, Voucher } from './types.js'

export type Report = 'assets' | 'income' | 'cash'
export type Posting = { voucher: Voucher; entry: Entry; index: number }

export function periodsTo(book: Book, period: Period) {
  return book.periods.filter((p) => p.id <= period.id).sort((a, b) => a.id.localeCompare(b.id))
}

export function postingLines(periods: Period[]): Posting[] {
  return periods.flatMap((p) =>
    posted(p)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || (a.number ?? a.id).localeCompare(b.number ?? b.id, 'en', { numeric: true })
      )
      .flatMap((voucher) => voucher.entries.map((entry, index) => ({ voucher, entry, index })))
  )
}

// A display-only period spans the available months. Never append it to the book or carry opening entries twice.
function cumulativePeriod(book: Book, period: Period): Period {
  return {
    ...period,
    published: false,
    closeRun: undefined,
    reportRun: undefined,
    vouchers: periodsTo(book, period).flatMap((p) => posted(p))
  }
}

export function trialBalance(book: Book, period: Period): TrialRow[] {
  if (period.closeRun) return structuredClone(period.closeRun.balances)
  const aggregate = cumulativePeriod(book, period)
  const totals = new Map(balances({ ...book, periods: [aggregate] }, aggregate).map((r) => [r.account.code, r]))
  return balances(book, period).map((row) => {
    const total = totals.get(row.account.code)
    return { ...row, debitToDate: total?.debit ?? 0, creditToDate: total?.credit ?? 0 }
  })
}

export function compareStatement(book: Book, period: Period, type: Report) {
  if (period.reportRun) return structuredClone(period.reportRun.comparisons[type])
  if (period.closeRun) return structuredClone(period.closeRun.comparisons[type])
  if (type === 'assets') {
    const earlier = book.periods.filter((p) => p.id < period.id)
    return statement({ ...book, periods: earlier }, { ...period, vouchers: [] })
  }
  const aggregate = cumulativePeriod(book, period)
  return statement({ ...book, periods: [aggregate] }, aggregate)
}

export type Metric =
  | Exclude<keyof Statement, 'flows' | 'cashIn' | 'cashOut'>
  | 'combined'
  | 'operating'
  | 'investing'
  | 'financing'
  | Exclude<Flow, 'transfer'>

export type Selection = {
  id: Metric
  accounts: (a: Account) => boolean
  factor: 1 | -1
  basis: 'closing' | 'activity' | 'cash' | 'opening'
  flows?: Flow[]
  total?: boolean
}
const account = (code: string) => (a: Account) => a.code === code
const cash = (a: Account) => !!a.cash
const group =
  (category: Account['category'], ...omit: string[]) =>
  (a: Account) =>
    a.category === category && !omit.includes(a.code)
const equity = (a: Account) => a.category === 'equity' || profitAccount(a)
const operating: Flow[] = ['sales', 'vendor', 'staff', 'otherIn', 'otherOut']
const investing: Flow[] = ['investIn', 'investOut']
const financing: Flow[] = ['financeIn', 'financeOut']

// These predicates select contributing rows for drill-downs. The statement service supplies all report amounts.
function movement(id: Exclude<Flow, 'transfer'>): Selection {
  return { id, basis: 'cash', accounts: cash, factor: 1, flows: [id] }
}
export const reportRows: Record<Report, Selection[]> = {
  assets: [
    { id: 'bank', basis: 'closing', accounts: cash, factor: 1 },
    { id: 'ar', basis: 'closing', accounts: account('1122'), factor: 1 },
    { id: 'otherAssets', basis: 'closing', accounts: (a) => !a.cash && group('asset', '1122')(a), factor: 1 },
    { id: 'assets', basis: 'closing', accounts: group('asset'), factor: 1, total: true },
    { id: 'ap', basis: 'closing', accounts: account('2202'), factor: -1 },
    { id: 'payroll', basis: 'closing', accounts: account('2211'), factor: -1 },
    { id: 'otherLiabilities', basis: 'closing', accounts: group('liability', '2202', '2211'), factor: -1 },
    { id: 'liabilities', basis: 'closing', accounts: group('liability'), factor: -1, total: true },
    { id: 'capital', basis: 'closing', accounts: account('3001'), factor: -1 },
    { id: 'result', basis: 'closing', accounts: (a) => a.code === '3103' || profitAccount(a), factor: -1 },
    { id: 'otherEquity', basis: 'closing', accounts: group('equity', '3001', '3103'), factor: -1 },
    { id: 'equity', basis: 'closing', accounts: equity, factor: -1, total: true },
    {
      id: 'combined',
      basis: 'closing',
      accounts: (a) => a.category === 'liability' || equity(a),
      factor: -1,
      total: true
    }
  ],
  income: [
    { id: 'revenue', basis: 'activity', accounts: account('5001'), factor: -1 },
    { id: 'otherIncome', basis: 'activity', accounts: group('income', '5001'), factor: -1 },
    { id: 'cost', basis: 'activity', accounts: account('5401'), factor: 1 },
    { id: 'admin', basis: 'activity', accounts: account('5602'), factor: 1 },
    { id: 'otherExpenses', basis: 'activity', accounts: group('expense', '5401', '5602'), factor: 1 },
    { id: 'profit', basis: 'activity', accounts: profitAccount, factor: -1, total: true }
  ],
  cash: [
    movement('sales'),
    movement('vendor'),
    movement('staff'),
    movement('otherIn'),
    movement('otherOut'),
    { id: 'operating', basis: 'cash', accounts: cash, factor: 1, flows: operating, total: true },
    movement('investIn'),
    movement('investOut'),
    { id: 'investing', basis: 'cash', accounts: cash, factor: 1, flows: investing, total: true },
    movement('financeIn'),
    movement('financeOut'),
    { id: 'financing', basis: 'cash', accounts: cash, factor: 1, flows: financing, total: true },
    {
      id: 'cashChange',
      basis: 'cash',
      accounts: cash,
      factor: 1,
      flows: [...operating, ...investing, ...financing],
      total: true
    },
    { id: 'bankOpening', basis: 'opening', accounts: cash, factor: 1 },
    { id: 'bank', basis: 'closing', accounts: cash, factor: 1, total: true }
  ]
}

export function isFlow(id: Metric): id is Exclude<Flow, 'transfer'> {
  return Object.hasOwn(flowNames, id)
}

export function amount(s: Statement, id: Metric) {
  switch (id) {
    case 'combined':
      return s.liabilities + s.equity
    case 'operating':
      return operating.reduce((n, key) => n + s.flows[key], 0)
    case 'investing':
      return s.flows.investIn + s.flows.investOut
    case 'financing':
      return s.flows.financeIn + s.flows.financeOut
    default:
      return (isFlow(id) ? s.flows[id] : s[id]) + 0 // Normalise signed zero on credit balances.
  }
}

function currentTrace(book: Book, period: Period, report: Report, row: Selection, comparison: boolean) {
  const periods = periodsTo(book, period)
  const cumulative = comparison && report !== 'assets'
  const openingOnly = row.basis === 'opening' || (comparison && report === 'assets')
  const balance = row.basis === 'closing' || row.basis === 'opening'
  const first = cumulative ? periods[0] : period
  const start = balance ? balances(book, first) : []
  const earlier = balance ? postingLines(periods.filter((p) => p.id < first.id)) : []
  const selected = cumulative ? periods : [period]
  const lines = openingOnly
    ? []
    : row.basis === 'cash'
      ? selected.flatMap((month) => cashFlowLines(book, month)).filter(({ flow }) => row.flows?.includes(flow))
      : postingLines(selected).filter(({ voucher }) => balance || voucher.kind !== 'closing')
  return book.accounts.filter(row.accounts).map((account) => {
    const opening = start.find((r) => r.account.code === account.code)?.opening ?? 0
    const entries = lines.filter((x) => x.entry.code === account.code)
    const contribution = row.factor * entries.reduce((n, x) => n + value(x.entry), opening)
    const previous = earlier.filter((x) => x.entry.code === account.code)
    const initial = balance ? book.opening.filter((x) => x.code === account.code) : []
    return { account, opening, entries, contribution, previous, initial }
  })
}

type TrialRow = Balance & { debitToDate: number; creditToDate: number }
type Month = Pick<Period, 'id' | 'vouchers'>
type Run = {
  id: string
  entityId: string
  bookId: string
  bookRevision: number
  periodId: string
  cutoffSeq: number
  chartId: string
}

export type CloseRun = Run & {
  closedBy: string
  company: string
  bookName: string
  checks: ReturnType<typeof checkPeriod>['checks']
  closingVoucherIds: string[]
  accounts: Account[]
  opening: Entry[]
  history: Month[]
  balances: TrialRow[]
  statement: Statement
  comparisons: Record<Report, Statement>
}

type ReportSource = { contribution: number } & (
  | { kind: 'opening'; index: number }
  | { kind: 'entry'; voucherId: string; index: number; previous: boolean }
)
type SourceGroup = { code: string; opening: number; contribution: number; sources: ReportSource[] }
type FrozenRow = Omit<Selection, 'accounts'> & {
  report: Report
  current: number
  comparison: number
  currentSources: SourceGroup[]
  comparisonSources: SourceGroup[]
}

export type ReportRun = Run & {
  closeRunId: string
  publishedBy: string
  version: number
  definitionVersion: number
  statement: Statement
  comparisons: Record<Report, Statement>
  rows: FrozenRow[]
}

// Do not copy earlier snapshots into the next one. The prototype holds only one detached
// list of approved opening lines and posted vouchers per close, never a recursive Book.
export function createCloseRun(book: Book, period: Period, closedBy: string): CloseRun {
  const history = periodsTo(book, period).map((p) => ({ id: p.id, vouchers: posted(p) }))
  const vouchers = history.flatMap((m) => m.vouchers)
  const cutoffSeq = vouchers.reduce((last, v) => Math.max(last, v.postingSeq ?? 0), vouchers.length)
  const id = [book.id, period.id, 'C1'].join('/')
  const cumulative = compareStatement(book, period, 'income')
  return structuredClone({
    id,
    entityId: book.entityId,
    bookId: book.id,
    periodId: period.id,
    bookRevision: book.revision,
    chartId: id + '/chart',
    cutoffSeq,
    closedBy,
    company: book.company,
    bookName: book.name,
    checks: checkPeriod(book, period).checks,
    closingVoucherIds: posted(period)
      .filter((v) => v.kind === 'closing')
      .map((v) => v.id),
    accounts: book.accounts,
    opening: book.opening,
    history,
    balances: trialBalance(book, period),
    statement: statement(book, period),
    comparisons: { assets: compareStatement(book, period, 'assets'), income: cumulative, cash: cumulative }
  })
}

// Historical lookups must use the chart and the evidence set that existed at this cutoff.
// Current application capabilities and authorization are intentionally never snapshotted.
export function historicalView(book: Book, period: Period) {
  const run = period.closeRun
  if (!run) return { book, period }
  const months = run.history.map(
    ({ id, vouchers }): Period => ({
      id,
      vouchers,
      status: 'closed',
      published: false,
      sources: []
    })
  )
  const current = { ...period, vouchers: months.find((m) => m.id === period.id)?.vouchers ?? [] }
  return {
    book: {
      ...book,
      name: run.bookName,
      company: run.company,
      accounts: run.accounts,
      opening: run.opening,
      periods: months.map((m) => (m.id === period.id ? current : m))
    },
    period: current
  }
}

type Trace = ReturnType<typeof currentTrace>
function sources(book: Book, accounts: Trace, factor: 1 | -1): SourceGroup[] {
  const link = (p: Posting, previous: boolean): ReportSource => ({
    kind: 'entry',
    index: p.index,
    voucherId: p.voucher.id,
    previous,
    contribution: factor * value(p.entry)
  })
  return accounts.map(({ account, opening, contribution, initial, previous, entries }) => ({
    code: account.code,
    opening,
    contribution,
    sources: [
      ...initial.map(
        (entry): ReportSource => ({
          kind: 'opening',
          index: book.opening.indexOf(entry),
          contribution: factor * value(entry)
        })
      ),
      ...previous.map((p) => link(p, true)),
      ...entries.map((p) => link(p, false))
    ]
  }))
}

export function createReportRun(book: Book, period: Period, publishedBy: string): ReportRun {
  const close = period.closeRun ?? createCloseRun(book, period, publishedBy)
  const snapshot = historicalView(book, { ...period, closeRun: close })
  const rows: FrozenRow[] = []
  for (const report of ['assets', 'income', 'cash'] as const) {
    for (const row of reportRows[report]) {
      const groups = (comparison: boolean) =>
        sources(snapshot.book, currentTrace(snapshot.book, snapshot.period, report, row, comparison), row.factor)
      rows.push({
        report,
        id: row.id,
        total: row.total,
        basis: row.basis,
        factor: row.factor,
        flows: row.flows,
        current: amount(close.statement, row.id),
        comparison: amount(close.comparisons[report], row.id),
        currentSources: groups(false),
        comparisonSources: groups(true)
      })
    }
  }
  return structuredClone({
    id: close.id + '/R1',
    closeRunId: close.id,
    bookId: close.bookId,
    entityId: close.entityId,
    periodId: close.periodId,
    bookRevision: book.revision,
    chartId: close.chartId,
    cutoffSeq: close.cutoffSeq,
    publishedBy,
    version: 1,
    definitionVersion: 1,
    statement: close.statement,
    comparisons: close.comparisons,
    rows
  })
}

/**
 * Rebuild frozen reports after a historical month has been completed.
 * The period status and publication flag remain unchanged. Only periods that
 * already had a close or publication snapshot are refreshed.
 */
export function refreshSubsequentReportRuns(book: Book, from: Period, actor: string) {
  const refreshed: string[] = []
  for (const period of book.periods.filter((candidate) => candidate.id > from.id)) {
    const wasPublished = period.published || !!period.reportRun
    const wasClosed = period.status === 'closed' || !!period.closeRun
    if (!wasClosed && !wasPublished) continue
    period.closeRun = undefined
    period.reportRun = undefined
    period.closeRun = createCloseRun(book, period, actor)
    if (wasPublished) period.reportRun = createReportRun(book, period, actor)
    refreshed.push(period.id)
  }
  return refreshed
}

type DisplayRow = Selection & { current: number; comparison: number }
export function statementRows(book: Book, period: Period, report: Report): DisplayRow[] {
  if (period.reportRun) {
    return period.reportRun.rows
      .filter((r) => r.report === report)
      .map((row) => ({
        id: row.id,
        basis: row.basis,
        factor: row.factor,
        flows: row.flows,
        total: row.total,
        accounts: (account: Account) => row.currentSources.some((g) => g.code === account.code),
        current: row.current,
        comparison: row.comparison
      }))
  }
  const current = statement(book, period)
  const comparison = compareStatement(book, period, report)
  return reportRows[report].map((row) => ({
    ...row,
    current: amount(current, row.id),
    comparison: amount(comparison, row.id)
  }))
}

export function trace(book: Book, period: Period, report: Report, row: Selection, comparison: boolean): Trace {
  const saved = period.reportRun
  const frozen = historicalView(book, period)
  if (!saved) return currentTrace(frozen.book, frozen.period, report, row, comparison)

  // Interpret the signed source index, never today's account selector, cash rule or formula.
  const record = saved.rows.find((r) => r.report === report && r.id === row.id)
  if (!record) return []
  const groups = comparison ? record.comparisonSources : record.currentSources
  const vouchers = new Map(frozen.book.periods.flatMap((m) => m.vouchers).map((v) => [v.id, v]))
  const accounts = new Map(frozen.book.accounts.map((a) => [a.code, a]))
  const result: Trace = []
  for (const group of groups) {
    const account = accounts.get(group.code)
    if (!account) continue
    const initial: Entry[] = []
    const entries: Posting[] = []
    const previous: Posting[] = []
    for (const source of group.sources) {
      if (source.kind === 'opening') {
        const entry = frozen.book.opening[source.index]
        if (entry) initial.push(entry)
        continue
      }
      const voucher = vouchers.get(source.voucherId)
      const entry = voucher?.entries[source.index]
      if (entry && voucher) {
        const target = source.previous ? previous : entries
        target.push({ voucher, entry, index: source.index })
      }
    }
    result.push({ account, opening: group.opening, contribution: group.contribution, initial, entries, previous })
  }
  return result
}
