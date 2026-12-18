import type { Book, Period, Entry } from './types.js'
import { posted, value } from './ledger.js'

export type Step = 'assign' | 'reconcile' | 'verify' | 'analyze' | 'adopt' | 'defer'
export type Decision = { customer: string; basis: string; step: Step; note: string }
// The ledger protects decision integrity. Participants choose which analysis to perform and in what order.
export function canRecordDecision(current: Decision | undefined, step: Step) {
  return current?.step !== 'adopt' && current?.step !== step
}

type Origin = { id: string; period: string; number?: string; summary: string }
type Exposure = { customer: string; opening: number; debit: number; credit: number; balance: number; origins: Origin[] }
// A case is about a customer balance, not an invoice allocation or proof of lateness.
// Only posted movements and approved opening items participate, even after close.
export function exposures(book: Book, period: Period) {
  const rows = new Map<string, Exposure>()
  const collect = (line: Entry, prior: boolean, origin?: Origin) => {
    if (line.code !== '1122' || !line.aux?.trim()) return
    const customer = line.aux.trim()
    const row: Exposure = rows.get(customer) ?? { customer, opening: 0, debit: 0, credit: 0, balance: 0, origins: [] }
    row.balance += value(line)
    if (prior) row.opening += value(line)
    else {
      row.debit += line.debit
      row.credit += line.credit
    }
    if (origin && !row.origins.some((r) => r.id === origin.id)) row.origins.push(origin)
    rows.set(customer, row)
  }
  if (book.active) {
    for (const e of book.opening) collect(e, true)
    for (const m of book.periods)
      if (m.id <= period.id)
        for (const v of posted(m))
          for (const e of v.entries)
            collect(e, m.id < period.id, { period: m.id, id: v.id, number: v.number, summary: v.summary })
  }
  const cash = book.accounts.filter((a) => a.cash).map((a) => a.code)
  const cashIds = posted(period)
    .filter((v) => v.entries.some((e) => cash.includes(e.code)))
    .map((v) => v.id)
  return [...rows.values()]
    .filter((r) => r.balance > 0)
    .sort((a, b) => b.balance - a.balance)
    .map((row) => {
      const basis = JSON.stringify([row.opening, row.debit, row.credit, row.origins.map((v) => v.id), cashIds])
      const prior = period.decisions?.find((d) => d.customer === row.customer)
      const current = prior?.basis === basis ? prior : undefined
      return { ...row, basis, stale: !!prior && !current, current }
    })
}
