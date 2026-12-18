import { totalsFit } from './amount.js'
import {
  canUnlink,
  duplicateCashDocument,
  matchingVouchers,
  reservedCashSource,
  validateCashInput,
  willDiscardOnUnlink
} from './cashbook.js'
import { cashEntries, currentLinks, matchesCashRecord } from './cash-links.js'
import { cashVouchers, money, posted } from './ledger.js'
import type { Book, CashCommand, CashInput, CashRecord, Draft, Locale, Period, Voucher } from './types.js'

type Mutation = { ok: true; detail: string; count?: number; discardedDraft?: true } | { ok: false; message: string }

/** Include every registered but not yet posted movement once when reserving the exact range. */
export function cashTotalsFit(book: Book, period: Period) {
  if (!period.cashRecords?.length) return true
  const postedIds = new Set(posted(period).map((v) => v.id))
  const extra = period.cashRecords.filter((record) => !record.voucherId || !postedIds.has(record.voucherId))
  if (!extra.length) return true
  return totalsFit([
    book.opening,
    ...book.periods.flatMap((p) => posted(p).map((v) => v.entries)),
    ...extra.map(cashEntries)
  ])
}

function normalized(input: CashInput): CashInput {
  return {
    account: input.account,
    counter: input.counter,
    date: input.date,
    flow: input.flow,
    income: input.income,
    expense: input.expense,
    summary: input.summary.trim(),
    category: input.category.trim(),
    aux: input.aux?.trim() || undefined,
    party: input.party?.trim() || undefined,
    document: input.document?.trim() || undefined
  }
}

function describe(row: CashRecord) {
  return [
    row.number,
    row.date,
    row.account,
    row.counter,
    row.flow,
    money(row.income - row.expense),
    row.category,
    row.party,
    row.aux,
    row.document,
    row.summary
  ]
    .filter(Boolean)
    .join(' · ')
}

// Mutates only the private command copy, which is discarded on any failed row in a batch.
export function applyCashCommand(
  book: Book,
  period: Period,
  command: CashCommand,
  locale: Locale,
  attach: (draft: Draft) => Voucher
): Mutation {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  const fail = (zh: string, en: string): Mutation => ({ ok: false, message: t(zh, en) })
  const stale = () => fail('日记账记录已变化，请重新核对', 'Cashbook entries changed. Review the current version.')
  const records = (period.cashRecords ??= [])
  const check = (input: CashInput, except?: string) =>
    validateCashInput(book, period, input, locale) ||
    (duplicateCashDocument(period, input, except)
      ? t('本期同一资金账户的单据号重复', 'Duplicate document for this account and period')
      : '')
  if (command.type === 'cashAdd') {
    if (!command.records.length || command.records.length > 500)
      return fail('每批请登记 1–500 笔', 'Register 1–500 entries per batch')
    const added: CashRecord[] = []
    for (const input of command.records) {
      const error = check(input)
      if (error)
        return {
          ok: false,
          message: t('第 ' + (added.length + 1) + ' 笔', 'Entry ' + (added.length + 1)) + ' · ' + error
        }
      const seq = (period.cashSequence ?? records.length) + 1
      if (!Number.isSafeInteger(seq) || seq < 1) return stale()
      const record: CashRecord = {
        ...normalized(input),
        id: 'cash-' + period.id + '-' + seq,
        number: '日-' + String(seq).padStart(4, '0'),
        revision: 1
      }
      period.cashSequence = seq
      added.push(record)
      records.push(record)
    }
    return { ok: true, detail: added.map(describe).join(' / '), count: added.length }
  }
  if (command.type === 'cashBatch') {
    const { rows, change } = command
    if (!rows.length || rows.length > 500) return fail('每批请选 1–500 笔', 'Select 1–500 entries')
    const expected = new Map(rows.map(({ id, revision }) => [id, revision]))
    const selected = records.filter((r) => expected.has(r.id))
    if (
      expected.size !== rows.length ||
      selected.length !== rows.length ||
      selected.some((r) => r.revision !== expected.get(r.id))
    )
      return stale()
    if (selected.some((r) => r.voucherId))
      return fail('所选记录中已有凭证关联，请仅选择未关联记录', 'Select unlinked cashbook entries only')
    if (change.type === 'delete') {
      const detail = t('批量删除', 'Delete') + ' · ' + selected.map(describe).join(' / ')
      period.cashRecords = records.filter((row) => !expected.has(row.id))
      return { ok: true, detail, count: selected.length }
    }
    const field = change.type
    if ((field !== 'summary' && field !== 'category' && field !== 'party') || typeof change.value !== 'string')
      return fail('仅可修改摘要、收支类别或往来单位', 'Only summary, category or party may be changed')
    const value = change.value.trim()
    const changes = new Map<string, CashRecord>()
    for (const row of selected) {
      const next = { ...row, [field]: field === 'party' && !value ? undefined : value, revision: row.revision + 1 }
      const error = validateCashInput(book, period, next, locale)
      if (error) return { ok: false, message: row.number + ' · ' + error }
      changes.set(row.id, next)
    }
    const label = { summary: t('摘要', 'Summary'), category: t('收支类别', 'Category'), party: t('往来单位', 'Party') }[
      field
    ]
    const detail =
      label + ' · ' + selected.map((r) => r.number + ' · ' + (r[field] || '—')).join(' / ') + ' → ' + (value || '—')
    period.cashRecords = records.map((r) => changes.get(r.id) ?? r)
    return { ok: true, detail, count: selected.length }
  }
  if (command.type === 'cashGenerate') {
    const selected = new Set(command.recordIds)
    const rows = records.filter((record) => selected.has(record.id))
    if (!rows.length || rows.length > 500 || rows.length !== command.recordIds.length || selected.size !== rows.length)
      return stale()
    const used = currentLinks(period)
    const candidates = [
      ...cashVouchers(period),
      ...period.vouchers.filter((v) => v.status !== 'posted' && (v.kind === 'regular' || v.kind === 'replacement'))
    ].filter((voucher) => !used.has(voucher.id))
    const missing = period.sources.filter(
      (s) => (s.kind === 'regular' || s.kind === 'replacement') && !period.vouchers.some((v) => v.source === s.id)
    )
    const details: string[] = []
    for (const record of rows) {
      // Same request replays via the receipt. A different request cannot create a second draft for a linked row.
      if (record.voucherId) return fail('已关联凭证，请刷新后仅选未关联记录', 'Select unlinked entries only')
      const error = check(record, record.id)
      if (error) return { ok: false, message: record.number + ' · ' + error }
      if (reservedCashSource(period, record))
        return fail(
          record.number + ' 单据号已对应本期同一资金账户的业务单据，请核对并关联原单凭证',
          record.number + ' has an existing document for this account and period. Review and link its voucher.'
        )
      if (candidates.some((v) => matchesCashRecord(record, v)) || missing.some((s) => matchesCashRecord(record, s)))
        return fail(
          record.number + ' 已有相符凭证或待制证单据，请先核对并关联',
          record.number + ' matches an existing voucher or source. Review and link it first.'
        )
      const voucher = attach({
        date: record.date,
        summary: record.summary,
        evidence: [period.id, record.number, record.document, record.category, record.party]
          .filter(Boolean)
          .join(' · '),
        entries: cashEntries(record)
      })
      voucher.cashOriginId = record.id
      record.voucherId = voucher.id
      record.revision++
      details.push(record.number + ' · ' + voucher.id)
    }
    return { ok: true, detail: details.join(' / '), count: rows.length }
  }
  const index = records.findIndex((record) => record.id === command.id)
  const row = records[index]
  if (!row || ('revision' in command && row.revision !== command.revision)) return stale()
  if (command.type === 'cashUnlink') {
    if (!canUnlink(period, row))
      return fail('仅能解除草稿或退回凭证的关联', 'Only draft or returned vouchers can be unlinked')
    const detail = row.number + ' · ' + row.voucherId
    const discard = willDiscardOnUnlink(period, row)
    const voucher = period.vouchers.find((v) => v.id === row.voucherId)!
    if (voucher.cashOriginId !== undefined && !discard) return stale()
    if (discard) {
      if (records.some((other) => other !== row && other.voucherId === voucher.id)) return stale()
      period.vouchers = period.vouchers.filter((v) => v !== voucher)
    }
    delete row.voucherId
    row.revision++
    if (discard)
      return {
        ok: true,
        discardedDraft: true,
        detail: [detail, voucher.summary, money(row.income - row.expense), voucher.reason].filter(Boolean).join(' · ')
      }
    return { ok: true, detail }
  }
  if (row.voucherId) return fail('已关联凭证，不能直接修改或删除', 'Linked entries cannot be changed or deleted')
  if (command.type === 'cashLink') {
    const voucher = matchingVouchers(book, period, row).find((v) => v.id === command.voucherId)
    if (!voucher)
      return fail(
        '日期、资金、对方科目或辅助项不匹配，或凭证不可关联',
        'Check date, cash flow, accounts, dimensions and voucher availability'
      )
    row.voucherId = voucher.id
    row.revision++
    return { ok: true, detail: row.number + ' · ' + voucher.id }
  }
  if (command.type === 'cashDelete') {
    records.splice(index, 1)
    return { ok: true, detail: describe(row) }
  }
  const error = check(command.record, row.id)
  if (error) return { ok: false, message: error }
  const next = { ...normalized(command.record), id: row.id, number: row.number, revision: row.revision + 1 }
  records[index] = next
  return { ok: true, detail: describe(row) + ' → ' + describe(next) }
}
