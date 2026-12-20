import type { Book, Period, Draft, Voucher, Entry, CashRecord } from './types.js'
import type { DraftRun } from './documents-bank.js'
import { side } from './ledger.js'
import { converted } from './banking-fx.js'

type Movement = { code: string; transaction: string; date: string; amount: number }
const key = (m: Movement) =>
  JSON.stringify([m.code, m.transaction.trim().normalize('NFKC').toUpperCase(), m.date, m.amount])

// The journal may contain either side of an internal transfer. Never identify a payment by amount alone.
function cashKeys(r: CashRecord) {
  if (!r.document?.trim()) return []
  const tx = { transaction: r.document, date: r.date, amount: r.income - r.expense }
  return [
    key({ ...tx, code: r.account }),
    ...(r.flow === 'transfer' ? [key({ ...tx, amount: -tx.amount, code: r.counter })] : [])
  ]
}

export function registeredMovements(period: Period) {
  const reserved = new Set((period.cashRecords ?? []).flatMap(cashKeys))
  for (const source of period.sources)
    for (const e of source.entries) {
      reserved.add(key({ code: e.code, transaction: source.id, date: source.date, amount: e.debit - e.credit }))
    }
  return (m: Movement) => reserved.has(key(m))
}

function movements(book: Book, period: Period) {
  const rows = new Map<string, Movement>()
  const codes = new Map(book.banking?.accounts.map((a) => [a.id, a]))
  for (const batch of book.banking?.batches ?? []) {
    const account = codes.get(batch.accountId)
    if (batch.period !== period.id || !account) continue
    for (const r of batch.rows) {
      const amount = converted(r, account.currency)
      if (amount !== null) rows.set(r.id, { code: account.code, transaction: r.transaction, date: r.date, amount })
    }
  }
  return rows
}

/** A later cashbook import must not create a second voucher for an already used bank movement. */
export function usedByBank(book: Book, period: Period, recordIds: string[]) {
  if (!book.banking) return false
  const selected = new Set(recordIds)
  const refs = new Set(period.cashRecords?.filter((r) => selected.has(r.id)).flatMap(cashKeys))
  if (!refs.size) return false
  const claims = new Set(period.vouchers.flatMap((v) => v.bankOrigins?.map((o) => o.id) ?? []))
  for (const m of book.banking.matches) if (!m.undone) claims.add(m.bankId)
  for (const [id, m] of movements(book, period)) if (claims.has(id) && refs.has(key(m))) return true
  return false
}

function exact(e: Entry | undefined, n: number) {
  const expected = side(n)
  return e?.debit === expected.debit && e.credit === expected.credit
}

/** Follow replacements to their immutable receipt. Keep each fee attached to the right source even in merged drafts. */
export function bankVerifier(book: Book, period: Period) {
  const sources = movements(book, period)
  const cash = new Set(book.accounts.filter((a) => a.cash).map((a) => a.code))
  const vouchers = new Map(period.vouchers.map((v) => [v.id, v]))
  const byVoucher = new Map<string, DraftRun['items']>()
  const allocated = new Map<string, number>()
  for (const run of book.documents?.runs ?? []) {
    if (run.cancelled || run.period !== period.id) continue
    for (const item of run.items) {
      if (item.cancelled) continue
      const list = byVoucher.get(item.voucher) ?? []
      list.push(item)
      byVoucher.set(item.voucher, list)
      allocated.set(item.source, (allocated.get(item.source) ?? 0) + item.amount)
    }
  }
  return (v: Voucher, draft: Draft = v) => {
    if (!v.bankOrigins) return true
    let root = v
    const seen = new Set<string>()
    while (root.corrects) {
      const previous = vouchers.get(root.corrects)
      if (!previous || seen.has(previous.id)) return false
      seen.add(previous.id)
      root = previous
    }
    const receipt = byVoucher.get(root.id)
    if (!receipt?.length || receipt.length !== v.bankOrigins.length || draft.evidence !== v.evidence) return false
    let index = 0
    let date = ''
    const transactions: string[] = []
    for (const [i, item] of receipt.entries()) {
      const origin = v.bankOrigins[i]
      const source = sources.get(item.source)
      if (
        !source ||
        allocated.get(item.source) !== source.amount ||
        origin.id !== item.source ||
        origin.amount !== item.amount
      )
        return false
      const funds = draft.entries[index++]
      const counter = draft.entries[index++]
      if (
        funds?.code !== source.code ||
        !exact(funds, item.amount) ||
        !counter ||
        cash.has(counter.code) ||
        !exact(counter, -item.amount - item.fee)
      )
        return false
      if (item.fee) {
        const fee = draft.entries[index++]
        if (fee?.code !== '5603' || !exact(fee, item.fee)) return false
      }
      if (date < source.date) date = source.date
      transactions.push(source.transaction)
    }
    return draft.date === date && draft.entries.length === index && root.evidence === transactions.join(' / ')
  }
}
