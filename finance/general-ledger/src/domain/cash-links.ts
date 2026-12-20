import type { Book, CashInput, CashRecord, Draft, Entry, Period, Voucher } from './types.js'
import { activeRows, refKey } from './subledger-model.js'

export function cashEntries(row: CashInput): Entry[] {
  const funds: Entry = { code: row.account, debit: row.income, credit: row.expense, flow: row.flow }
  const counter: Entry = { code: row.counter, debit: row.expense, credit: row.income }
  if (row.flow === 'transfer') counter.flow = 'transfer'
  if (row.aux?.trim()) counter.aux = row.aux.trim()
  return row.income ? [funds, counter] : [counter, funds]
}

// Do not let a matching net balance mask a different cash leg, split counterparty or transfer.
export function matchesCashRecord(record: CashInput, draft: Draft) {
  if (draft.date !== record.date || draft.entries.length !== 2) return false
  return cashEntries(record).every((expected) =>
    draft.entries.some(
      (entry) =>
        expected.code === entry.code &&
        expected.debit === entry.debit &&
        expected.credit === entry.credit &&
        expected.flow === entry.flow &&
        (expected.aux ?? '') === (entry.aux?.trim() ?? '')
    )
  )
}

/** Preserve the original association. A posted replacement can correct classification, never a confirmed movement. */
export function sameMovement(book: Book, record: CashRecord, draft: Draft) {
  if (record.date !== draft.date) return false
  const codes = new Set(book.accounts.filter((account) => account.cash).map((a) => a.code))
  const legs = (entries: Entry[]) =>
    entries
      .filter((entry) => codes.has(entry.code))
      .map((entry) =>
        JSON.stringify([entry.code, entry.debit, entry.credit, entry.flow === 'transfer', entry.aux?.trim() || ''])
      )
      .sort()
  return JSON.stringify(legs(cashEntries(record))) === JSON.stringify(legs(draft.entries))
}

/** Map the current effective posting (or unposted voucher) to the immutable cash record identity. */
export function currentLinks(period: Period) {
  const links = new Map<string, CashRecord>()
  for (const record of period.cashRecords ?? []) {
    if (record.voucherId) links.set(record.voucherId, record)
  }
  // Posting sequence is book-wide. Follow even a multi-step correction chain in order.
  const replacements = period.vouchers
    .filter((v) => v.status === 'posted' && v.kind === 'replacement' && v.corrects)
    .sort((a, b) => (a.postingSeq ?? 0) - (b.postingSeq ?? 0))
  for (const replacement of replacements) {
    const record = links.get(replacement.corrects!)
    if (record) {
      links.delete(replacement.corrects!)
      links.set(replacement.id, record)
    }
  }
  return links
}

export function preservesCashLink(book: Book, period: Period, voucher: Voucher, draft: Draft) {
  const original = period.cashRecords?.find((record) => record.voucherId === voucher.id)
  if (voucher.cashOriginId !== undefined && voucher.cashOriginId !== original?.id) return false
  if (!period.cashRecords?.length) return true
  if (original) return matchesCashRecord(original, draft)
  if (voucher.kind !== 'replacement' || !voucher.corrects) return true
  const previous =
    currentLinks(period).get(voucher.corrects) ??
    period.cashRecords.find((record) => record.voucherId === voucher.corrects)
  return !previous || sameMovement(book, previous, draft)
}

export function cashLinksReady(book: Book, period: Period) {
  const records = period.cashRecords
  const origins = new Map(records?.map((record) => [record.id, record.voucherId]))
  if (period.vouchers.some((v) => v.cashOriginId !== undefined && origins.get(v.cashOriginId) !== v.id)) return false
  if (!records?.length) return true
  // Legacy books may have generated two independent vouchers from the same receipt.
  const sources = new Map(activeRows(book, period).map((row) => [refKey(row.ref), row]))
  const vouchers = new Map(period.vouchers.map((v) => [v.id, v]))
  const links = currentLinks(period)
  if (links.size !== records.length) return false
  for (const [id, record] of links) {
    const source = record.document && sources.get(refKey(record.document))
    if (source && (source.period !== period.id || source.voucherId !== record.voucherId)) return false
    const original = record.voucherId && vouchers.get(record.voucherId)
    const current = vouchers.get(id)
    if (
      !original ||
      original.status !== 'posted' ||
      !matchesCashRecord(record, original) ||
      !current ||
      current.status !== 'posted' ||
      !sameMovement(book, record, current)
    )
      return false
  }
  return true
}
