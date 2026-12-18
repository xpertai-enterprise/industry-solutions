import type { Book, Voucher } from './types.js'

export const financeEvents = ['finance.voucher.posted', 'finance.receivable.changed'] as const
export type FinanceEvent = {
  type: (typeof financeEvents)[number]
  period: string
  voucher: string
  postingSeq: number
  revision: number
  change?: { customer: string; cents: number }
}

/** The notification may be delayed. Reconstruct the customer's posted balance at the event, without later postings. */
export function postingBalance(book: Book, period: string, voucher: Voucher) {
  const customers = new Set(voucher.entries.filter((e) => e.code === '1122').map((e) => e.aux?.trim()))
  const customer = [...customers][0]
  const cutoff = voucher.postingSeq
  if (!customer || customers.size !== 1 || !cutoff || voucher.status !== 'posted') return undefined
  const movement = (lines: Voucher['entries']) =>
    lines.reduce((sum, e) => (e.code === '1122' && e.aux?.trim() === customer ? sum + e.debit - e.credit : sum), 0)
  let before = movement(book.opening)
  for (const p of book.periods) {
    if (p.id > period) continue
    for (const v of p.vouchers) {
      if (v.status !== 'posted') continue
      if (!v.postingSeq) return undefined
      if (v.postingSeq < cutoff) before += movement(v.entries)
    }
  }
  const delta = movement(voucher.entries)
  return { before, delta, after: before + delta }
}

/** Differences between two committed states of the same aggregate. Corrections are new postings. */
export function postingEvents(previous: Book, next: Book): FinanceEvent[] {
  if (previous.id !== next.id || previous.entityId !== next.entityId || next.revision <= previous.revision)
    throw new Error('unrelated_book_versions')
  const events: FinanceEvent[] = []
  for (const period of next.periods) {
    const already = new Set(
      previous.periods
        .find((p) => p.id === period.id)
        ?.vouchers.filter((v) => v.status === 'posted')
        .map((v) => v.id)
    )
    for (const v of period.vouchers) {
      if (v.status !== 'posted' || already.has(v.id)) continue
      if (!v.postingSeq) throw new Error('missing_posting_sequence')
      const base = { period: period.id, voucher: v.id, postingSeq: v.postingSeq, revision: next.revision }
      events.push({ ...base, type: 'finance.voucher.posted' })
      const changes = new Map<string, number>()
      for (const line of v.entries) {
        if (line.code !== '1122' || !line.aux?.trim()) continue
        const customer = line.aux.trim()
        changes.set(customer, (changes.get(customer) ?? 0) + line.debit - line.credit)
      }
      for (const customer of [...changes.keys()].sort()) {
        const cents = changes.get(customer)
        if (cents) events.push({ ...base, type: 'finance.receivable.changed', change: { customer, cents } })
      }
    }
  }
  return events.sort((a, b) => a.postingSeq - b.postingSeq)
}
