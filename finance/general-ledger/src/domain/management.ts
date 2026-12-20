import { projectOf } from './controls.js'
import { balances, statement, value } from './ledger.js'
import { historicalView, postingLines, type Posting } from './report-run.js'
import type { Account, Book, Period } from './types.js'

export type ManagementRange = 'month' | 'quarter' | 'year'
export type Axis = 'project' | 'projectDept' | 'account' | 'auxiliary' | 'department' | 'voucher' | 'accountAux'
export type Metric = 'profit' | 'expense' | 'debit' | 'credit' | 'movement'
export type ManagementLine = Posting & {
  project?: string
  month: string
  account: Account
  income: number
  expense: number
  profit: number
}
export type Movement = {
  debit: number
  credit: number
  income: number
  expense: number
  profit: number
  movement: number
}
const amounts = (): Movement => ({ debit: 0, credit: 0, income: 0, expense: 0, profit: 0, movement: 0 })
function accumulate(result: Movement, r: ManagementLine) {
  result.debit += r.entry.debit
  result.credit += r.entry.credit
  result.income += r.income
  result.expense += r.expense
  result.profit += r.profit
  result.movement += value(r.entry)
}
export function managementTotals(lines: ManagementLine[]) {
  const result = amounts()
  for (const row of lines) accumulate(result, row)
  return result
}

export function rangeStart(id: string, range: ManagementRange) {
  if (range === 'month') return id
  const start = range === 'year' ? 1 : Math.floor((Number(id.slice(5)) - 1) / 3) * 3 + 1
  return id.slice(0, 5) + String(start).padStart(2, '0')
}

// Balance sheet amounts are point-in-time. Only movements, never period-end balances,
// are accumulated. A closed month keeps its chart and posting history, even in a live range.
export function management(book: Book, cutoff: Period, range: ManagementRange) {
  const start = rangeStart(cutoff.id, range)
  const periods =
    book.active && cutoff.status !== 'future'
      ? book.periods.filter((m) => m.id >= start && m.id <= cutoff.id && m.status !== 'future')
      : []
  const months = periods.map((m) => {
    const view = historicalView(book, m)
    const accounts = new Map(view.book.accounts.map((a) => [a.code, a]))
    const lines: ManagementLine[] = postingLines([view.period]).map((row) => {
      const a = accounts.get(row.entry.code)!
      const change = row.voucher.kind === 'closing' ? 0 : value(row.entry)
      const income = a.category === 'income' ? -change : 0
      const expense = a.category === 'expense' ? change : 0
      return {
        ...row,
        project: projectOf(book, row.voucher, row.index),
        month: m.id,
        account: a,
        income,
        expense,
        profit: income - expense
      }
    })
    const s = statement(view.book, view.period)
    const b = balances(view.book, view.period)
    const openingEquity = b.reduce(
      (total, r) => total - (['equity', 'income', 'expense'].includes(r.account.category) ? r.opening : 0),
      0
    )
    const tax = b.find((r) => r.account.code === '2221')
    return {
      id: m.id,
      lines,
      ...managementTotals(lines),
      cash: s.cashChange,
      equity: s.equity,
      openingEquity,
      equityChange: s.equity - openingEquity,
      taxOpening: -(tax?.opening ?? 0),
      taxDebit: tax?.debit ?? 0,
      taxCredit: tax?.credit ?? 0,
      taxClosing: -(tax?.closing ?? 0),
      signed: m.published,
      closed: m.status === 'closed',
      definition: m.reportRun?.definitionVersion,
      version: m.reportRun?.version
    }
  })
  const lines = months.flatMap((m) => m.lines)
  return {
    months,
    lines,
    start: months[0]?.id,
    end: months.at(-1)?.id,
    partial: months[0]?.id !== start,
    ...managementTotals(lines),
    cash: months.reduce((n, m) => n + m.cash, 0),
    openingEquity: months[0]?.openingEquity ?? 0,
    equity: months.at(-1)?.equity ?? 0
  }
}

export function groupMovements(lines: ManagementLine[], axis: Axis) {
  const groups = new Map<
    string,
    { row: ManagementLine; lines: ManagementLine[]; totals: Movement; monthly: Map<string, Movement> }
  >()
  for (const r of lines) {
    const dimension = r.account.aux && r.entry.aux?.trim() ? [r.account.aux, r.entry.aux.trim()] : []
    const key = JSON.stringify(
      axis === 'project'
        ? [r.project ?? '']
        : axis === 'projectDept'
          ? [r.project ?? '', r.account.aux === 'department' ? (r.entry.aux ?? '') : '']
          : axis === 'account'
            ? [r.account.code]
            : axis === 'department'
              ? dimension[0] === 'department'
                ? dimension
                : []
              : axis === 'accountAux'
                ? [r.account.code, ...dimension]
                : axis === 'auxiliary'
                  ? dimension
                  : [r.voucher.id]
    )
    const group = groups.get(key) ?? {
      row: r,
      lines: [] as ManagementLine[],
      totals: amounts(),
      monthly: new Map<string, Movement>()
    }
    const month = group.monthly.get(r.month) ?? amounts()
    accumulate(month, r)
    accumulate(group.totals, r)
    group.lines.push(r)
    group.monthly.set(r.month, month)
    groups.set(key, group)
  }
  return [...groups.values()]
}
