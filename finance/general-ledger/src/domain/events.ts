import type { Book, Voucher } from './types.js'

export const financeEvents = [
  'finance.voucher.posted',
  'finance.receivable.changed',
  'finance.voucher.submitted',
  'finance.voucher.approved',
  'finance.voucher.rejected',
  'finance.bank.imported',
  'finance.reconciliation.changed',
  'finance.payable.changed',
  'finance.period.closed',
  'finance.report.published',
  'finance.check.daily',
  'finance.check.weekly'
] as const
export const topics = {
  director: [
    'finance.receivable.changed',
    'finance.payable.changed',
    'finance.voucher.posted',
    'finance.period.closed',
    'finance.report.published',
    'finance.check.daily',
    'finance.check.weekly'
  ],
  accountant: [
    'finance.voucher.rejected',
    'finance.bank.imported',
    'finance.reconciliation.changed',
    'finance.receivable.changed',
    'finance.payable.changed',
    'finance.voucher.posted',
    'finance.check.daily',
    'finance.check.weekly'
  ],
  reviewer: [
    'finance.voucher.submitted',
    'finance.voucher.approved',
    'finance.voucher.posted',
    'finance.reconciliation.changed',
    'finance.check.daily',
    'finance.check.weekly'
  ],
  analyst: [
    'finance.report.published',
    'finance.period.closed',
    'finance.voucher.posted',
    'finance.check.daily',
    'finance.check.weekly'
  ],
  solo: [
    'finance.receivable.changed',
    'finance.payable.changed',
    'finance.voucher.posted',
    'finance.period.closed',
    'finance.report.published',
    'finance.check.daily',
    'finance.check.weekly'
  ]
} as const
export const eventLabels: Record<(typeof financeEvents)[number], [string, string]> = {
  'finance.check.daily': ['每日查账 · 09:00', 'Daily review · 09:00'],
  'finance.check.weekly': ['每周一查账 · 09:00', 'Monday review · 09:00'],
  'finance.voucher.posted': ['凭证过账', 'Voucher posted'],
  'finance.receivable.changed': ['客户应收变动', 'Receivables changed'],
  'finance.voucher.submitted': ['凭证送审', 'Submitted for review'],
  'finance.voucher.approved': ['复核通过，待记账', 'Approved for posting'],
  'finance.voucher.rejected': ['凭证退回', 'Returned entry'],
  'finance.bank.imported': ['银行流水导入', 'Bank import'],
  'finance.reconciliation.changed': ['勾对变动', 'Match changed'],
  'finance.payable.changed': ['应付变化', 'Payables changed'],
  'finance.period.closed': ['账期结账', 'Period closed'],
  'finance.report.published': ['三表签发', 'Reports signed']
}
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

export function businessEvents(previous: Book, next: Book): FinanceEvent[] {
  const events = postingEvents(previous, next)
  for (const p of next.periods) {
    const old = previous.periods.find((m) => m.id === p.id)
    if (!old) continue
    const emit = (type: FinanceEvent['type'], v?: Voucher) =>
      events.push({ type, period: p.id, voucher: v?.id ?? '', postingSeq: v?.postingSeq ?? 0, revision: next.revision })
    if (p.published && !old.published) emit('finance.report.published')
    if (p.status === 'closed' && old.status !== 'closed') emit('finance.period.closed')
    const before = new Map(old.vouchers.map((v) => [v.id, v.status]))
    for (const v of p.vouchers) {
      if (before.get(v.id) === v.status) continue
      if (v.status === 'pending') emit('finance.voucher.submitted', v)
      if (v.status === 'approved') emit('finance.voucher.approved', v)
      if (v.status === 'returned') emit('finance.voucher.rejected', v)
      if (v.status === 'posted' && v.entries.some((e) => e.code === '2202')) emit('finance.payable.changed', v)
    }
    if (next.banking?.batches.some((b) => b.period === p.id && !previous.banking?.batches.some((x) => x.id === b.id)))
      emit('finance.bank.imported')
    if (
      next.banking?.matches.some(
        (m) => m.period === p.id && !previous.banking?.matches.some((x) => x.id === m.id && x.undone === m.undone)
      )
    )
      emit('finance.reconciliation.changed')
  }
  return events
}
