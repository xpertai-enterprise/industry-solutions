import { decimal, posted, value } from '../domain/ledger.js'
import type { Balance, Book, Entry, Period } from '../domain/types.js'
import { historicalView, periodsTo, postingLines } from '../domain/report-run.js'
export {
  amount,
  compareStatement,
  isFlow,
  periodsTo,
  postingLines,
  reportRows,
  statementRows,
  trace,
  trialBalance,
  type Metric,
  type Posting,
  type Report
} from '../domain/report-run.js'

export type Ledger = 'general' | 'detail' | 'auxiliary'
export type Cell = number | string
export function groupedLedger(input: Book, month: Period, code: string) {
  const { book, period } = historicalView(input, month)
  const rows = new Map<string, Pick<Balance, 'opening' | 'debit' | 'credit' | 'closing'>>()
  function receive(entry: Entry, opening: boolean) {
    if (entry.code !== code) return
    const key = entry.aux ?? ''
    const row = rows.get(key) ?? { opening: 0, debit: 0, credit: 0, closing: 0 }
    if (opening) row.opening += value(entry)
    else {
      row.debit += entry.debit
      row.credit += entry.credit
    }
    row.closing += value(entry)
    rows.set(key, row)
  }
  for (const entry of book.opening) receive(entry, true)
  for (const p of periodsTo(book, period)) {
    for (const v of posted(p)) for (const entry of v.entries) receive(entry, p.id < period.id)
  }
  return [...rows]
    .map(([name, totals]) => ({ name, ...totals }))
    .sort((a, b) => Math.abs(b.closing) - Math.abs(a.closing))
}

export function detailLedger(book: Book, period: Period, code: string, auxiliary?: string) {
  const groups = groupedLedger(book, period, code).filter((r) => auxiliary === undefined || r.name === auxiliary)
  const opening = groups.reduce((n, row) => n + row.opening, 0)
  let closing = opening,
    debit = 0,
    credit = 0
  const lines = postingLines([historicalView(book, period).period])
    .filter(({ entry }) => entry.code === code && (auxiliary === undefined || (entry.aux ?? '') === auxiliary))
    .map((line) => {
      debit += line.entry.debit
      credit += line.entry.credit
      closing += value(line.entry)
      return { ...line, closing }
    })
  return { opening, lines, debit, credit, closing }
}

export { cashBridge } from '../domain/cash-bridge.js'

// All numeric cells are integer cents. Quoted labels still need protection against spreadsheet formula execution.
export function csv(rows: Cell[][]) {
  const field = (cell: Cell) => {
    if (typeof cell === 'number') return decimal(cell)
    const safe = /^[\s\uFEFF]*[=+@\-＝＋－＠]/u.test(cell) ? "'" + cell : cell
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map((row) => row.map(field).join(',')).join('\r\n')
}
