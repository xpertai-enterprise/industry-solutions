import { monthEnd } from './book.js'
import { cashBridge } from './cash-bridge.js'
import { cashFlowLines, checkPeriod, posted, statement, value } from './ledger.js'
import { groupMovements, management, rangeStart, type ManagementRange, type Movement } from './management.js'
import { amount, historicalView, statementRows, trace, type Report } from './report-run.js'
import type { Book, Period } from './types.js'

export const dimensions = ['account', 'project', 'department', 'projectDept'] as const
export function dailyCash(book: Book, period: Period) {
  const daily = Array.from({ length: Number(monthEnd(period.id).slice(-2)) }, () => 0)
  for (const { voucher, entry } of cashFlowLines(book, period))
    daily[Number(voucher.date.slice(-2)) - 1] += value(entry)
  return daily
}

function analysisMonth(book: Book, period: Period) {
  const { lines, ...totals } = management(book, period, 'month').months[0]
  const groups = dimensions.flatMap((axis) =>
    groupMovements(lines, axis).map(({ row, totals }) => ({
      axis,
      totals,
      account: axis === 'account' ? row.account.code + ' ' + row.account.name : undefined,
      project: axis === 'project' || axis === 'projectDept' ? row.project : undefined,
      department:
        (axis === 'department' || axis === 'projectDept') && row.account.aux === 'department'
          ? row.entry.aux
          : undefined
    }))
  )
  const s = statement(book, period)
  return { ...totals, groups, operating: amount(s, 'operating'), ar: s.ar, ap: s.ap }
}
type Month = ReturnType<typeof analysisMonth>
export function aggregateRange(data: Month[], id: string, range: ManagementRange) {
  const start = rangeStart(id, range)
  const months = data.filter((m) => m.id >= start && m.id <= id).map((m) => ({ ...m, lines: [] }))
  const sum = (key: keyof Movement | 'cash') => months.reduce((n, m) => n + m[key], 0)
  return {
    months,
    lines: [],
    start: months[0]?.id,
    end: months.at(-1)?.id,
    partial: months[0]?.id !== start,
    income: sum('income'),
    expense: sum('expense'),
    profit: sum('profit'),
    cash: sum('cash'),
    equity: months.at(-1)?.equity ?? 0,
    openingEquity: months[0]?.openingEquity ?? 0,
    debit: sum('debit'),
    credit: sum('credit'),
    movement: sum('movement')
  }
}

function closePreview(book: Book, p: Period) {
  const c = checkPeriod(book, p)
  const transfer = p.vouchers.find((v) => v.kind === 'closing')
  return {
    checks: c.checks,
    ready: c.ready,
    canClose: c.canClose,
    locked: c.locked,
    reservedUsed: c.reservedUsed,
    profitGap: c.profitGap,
    missing: c.missing.length,
    posted: posted(p).length,
    total: p.vouchers.length,
    reversals: p.vouchers.filter((v) => v.kind === 'reversal').length,
    remaining: c.remaining.length,
    transfer: transfer && { status: transfer.status, number: transfer.number },
    rows: (transfer?.entries ?? c.remaining).map(({ code, credit, debit }) => ({
      code,
      credit,
      debit,
      name: book.accounts.find((a) => a.code === code)?.name
    }))
  }
}
function reportData(book: Book, p: Period, tab: Report) {
  return statementRows(book, p, tab).map((row) => {
    const sources = (comparison: boolean) =>
      trace(book, p, tab, row, comparison).map(({ account, contribution }) => ({
        code: account.code,
        name: account.name,
        contribution
      }))
    const { id, basis, factor, flows, total, current, comparison } = row
    return {
      id,
      basis,
      factor,
      flows,
      total,
      current,
      comparison,
      currentParts: sources(false),
      previousParts: sources(true)
    }
  })
}
export function pageData(book: Book, p: Period, page: string) {
  const { book: history, period: month } = historicalView(book, p)
  const s = p.reportRun?.statement ?? statement(history, month)
  const checks = page === 'overview' || page === 'close' ? closePreview(book, p) : undefined
  return {
    snapshot: s,
    daily: page === 'overview' ? dailyCash(history, month) : undefined,
    work:
      page === 'overview' && checks
        ? {
            pending: p.vouchers.filter((v) => v.status === 'pending').length,
            drafts: p.vouchers.filter((v) => ['draft', 'returned'].includes(v.status)).length,
            unlinked: checks.missing,
            posted: checks.posted,
            total: checks.total,
            ready: checks.ready
          }
        : undefined,
    closing: page === 'close' ? checks : undefined,
    analysis: page === 'analysis' ? analysisMonth(book, p) : undefined,
    statements:
      page === 'reports'
        ? {
            assets: reportData(book, p, 'assets'),
            income: reportData(book, p, 'income'),
            cash: reportData(book, p, 'cash'),
            bridge: cashBridge(history, month, s),
            version: p.reportRun?.version,
            definition: p.reportRun?.definitionVersion
          }
        : undefined
  }
}
export type PageData = ReturnType<typeof pageData>
