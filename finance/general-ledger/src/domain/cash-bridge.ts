import { balances, profitAccount } from './ledger.js'
import type { Book, Period, Statement } from './types.js'
import { amount } from './report-run.js'

// Only show this short explanation when these three movements really reconcile the operating cash gap.
export function cashBridge(book: Book, period: Period, result: Statement) {
  const rows = balances(book, period)
  const adjustments = ['1122', '2202', '2211'].map((code) => {
    const row = rows.find((r) => r.account.code === code)
    return row ? row.opening - row.closing : 0
  })
  const gap = amount(result, 'operating') - result.profit
  if (!adjustments.some(Boolean) || adjustments.reduce((n, movement) => n + movement, 0) !== gap) return null
  if (
    rows.some(
      (r) =>
        (r.debit || r.credit) &&
        !r.account.cash &&
        !profitAccount(r.account) &&
        !['1122', '2202', '2211', '3103'].includes(r.account.code)
    )
  )
    return null
  if (amount(result, 'investing') || amount(result, 'financing')) return null
  return { receivables: adjustments[0], payables: adjustments[1], payroll: adjustments[2], gap }
}
