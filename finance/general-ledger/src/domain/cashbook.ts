import { cashEntries, currentLinks, matchesCashRecord, sameMovement } from './cash-links.js'
import { balances, cashVouchers, flowNames, validate } from './ledger.js'
import { hasValidApproval } from './journal.js'
import { refKey } from './subledger-model.js'
import type { Book, CashInput, CashRecord, Locale, Period, Voucher } from './types.js'

/** Amounts and balance are always from the selected account's perspective, including both sides of a transfer. */
export type CashRow = CashInput & {
  id: string
  number: string
  revision: number
  balance: number
  record?: CashRecord
  voucher?: Voucher
}

export function validateCashInput(book: Book, period: Period, input: CashInput, locale: Locale = 'zh-CN') {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  const text = (s: string | undefined, max: number, required = false) =>
    s === undefined
      ? !required
      : typeof s === 'string' && s.length <= max && !s.includes('\0') && (!required || s.trim() !== '')
  if (
    !text(input.date, 10, true) ||
    !text(input.summary, 1000, true) ||
    !text(input.category, 120, true) ||
    !text(input.party, 240) ||
    !text(input.aux, 240) ||
    !text(input.document, 120)
  )
    return t('请核对日期、摘要、收支类别及文本长度', 'Check date, summary, category and field lengths')
  const account = book.accounts.find((a) => a.code === input.account)
  const counter = book.accounts.find((a) => a.code === input.counter)
  if (!account?.cash || account.category !== 'asset' || !counter || account.code === counter.code)
    return t('请选择资金科目和不同的对方科目', 'Choose a cash account and a different counter account')
  if (!!counter.cash !== (input.flow === 'transfer'))
    return t('两个资金科目间只能用内部划转', 'Use transfer only between two cash accounts')
  if (input.aux?.trim() && !counter.aux)
    return t('对方科目未启用辅助核算', 'The counter account does not use a dimension')
  return validate(
    book,
    period,
    { date: input.date, summary: input.summary, entries: cashEntries(input), evidence: input.category },
    locale
  )
}

const documentKey = (document?: string) => (document ? refKey(document) : undefined)
const cashAccounts = (r: CashInput) => (r.flow === 'transfer' ? [r.account, r.counter] : [r.account])

export function duplicateCashDocument(period: Period, input: CashInput, exceptId?: string) {
  const doc = documentKey(input.document)
  if (!doc) return false
  const scope = cashAccounts(input)
  return (period.cashRecords ?? []).some(
    (r) => r.id !== exceptId && documentKey(r.document) === doc && cashAccounts(r).some((code) => scope.includes(code))
  )
}

// A known business document reserves both legs of a transfer. Do not infer IDs from editable evidence text.
export function reservedCashSource(book: Book, period: Period, input: CashInput) {
  const doc = documentKey(input.document)
  if (!doc) return
  // Subledger numbers are book-wide, including pending settlements that do not yet have a draft.
  const row = book.subledger?.rows.find((r) => !r.voidedBy && r.period <= period.id && refKey(r.ref) === doc)
  if (row) return { doc, row }
  const scope = cashAccounts(input)
  if (
    period.sources.some((s) => documentKey(s.id) === doc && s.entries.some((e) => scope.includes(e.code))) ||
    period.vouchers.some((v) => documentKey(v.source) === doc && v.entries.some((e) => scope.includes(e.code)))
  )
    return { doc }
  return undefined
}

export function canUnlink(period: Period, record: CashRecord): boolean {
  if (!record.voucherId || period.status !== 'open' || period.vouchers.some((v) => v.kind === 'closing')) return false
  const voucher = period.vouchers.find((v) => v.id === record.voucherId)
  return voucher?.status === 'draft' || voucher?.status === 'returned'
}

export function willDiscardOnUnlink(period: Period, record: CashRecord): boolean {
  if (!canUnlink(period, record)) return false
  const voucher = period.vouchers.find((v) => v.id === record.voucherId)
  return voucher?.kind === 'regular' && !voucher.source && voucher.cashOriginId === record.id
}

export function matchingVouchers(book: Book, period: Period, record: CashRecord) {
  if (
    !book.active ||
    period.status !== 'open' ||
    record.voucherId ||
    validateCashInput(book, period, record) ||
    period.vouchers.some((v) => v.kind === 'closing')
  )
    return []
  const used = currentLinks(period)
  const effective = new Set(cashVouchers(period))
  // Linking a soon-to-be-retired posting could strand an approved correction that can no longer be edited.
  const corrected = new Set(period.vouchers.map((v) => v.corrects).filter(Boolean))
  const correctedSources = new Set(period.sources.map((s) => s.corrects).filter(Boolean))
  const source = reservedCashSource(book, period, record)
  // A posted replacement may no longer carry the original source number. Follow its verified lineage.
  const lineage = new Set<string>()
  if (source?.row) {
    if (source.row.period !== period.id || !source.row.voucherId) return []
    lineage.add(source.row.voucherId)
  } else if (source) {
    for (const v of period.vouchers) if (documentKey(v.source) === source.doc) lineage.add(v.id)
    for (const v of period.vouchers) {
      if (v.kind === 'replacement' && v.corrects && lineage.has(v.corrects)) lineage.add(v.id)
    }
  }
  return period.vouchers.filter((v) => {
    if (v.cashOriginId !== undefined || (source && !lineage.has(v.id))) return false
    if (corrected.has(v.id) || (v.source && correctedSources.has(v.source))) return false
    if (used.has(v.id) || v.kind === 'closing' || v.kind === 'reversal' || !matchesCashRecord(record, v)) return false
    if (validate(book, period, v, 'zh-CN')) return false
    if (v.status === 'posted') return effective.has(v) && hasValidApproval(book, period, v)
    return v.kind === 'regular' && (v.status === 'draft' || v.status === 'returned')
  })
}

function fromRecord(record: CashRecord, account: string, voucher?: Voucher): CashRow {
  const mirror = record.account !== account
  return {
    ...record,
    account,
    counter: mirror ? record.account : record.counter,
    income: mirror ? record.expense : record.income,
    expense: mirror ? record.income : record.expense,
    balance: 0,
    record,
    voucher
  }
}

/**
 * Registration is not posting. Unlinked and draft movements are provisional. Posted cash lines without
 * a separate registration provide the read-only history for older books and ordinary manual vouchers.
 * Matching is explicit, never an inference from a coincidentally equal amount.
 */
export function cashbook(book: Book, period: Period, account: string, locale: Locale = 'zh-CN') {
  const total = balances(book, period).find((row) => row.account.code === account && row.account.cash)
  const opening = total?.opening ?? 0
  const postedClosing = total?.closing ?? 0
  const rows: CashRow[] = []
  const links = currentLinks(period)
  const byId = new Map(period.vouchers.map((v) => [v.id, v]))
  const linked = new Map([...links].map(([id, record]) => [record.id, byId.get(id)]))
  let unlinked = 0,
    pending = 0,
    valid = true
  for (const record of period.cashRecords ?? []) {
    if (record.account !== account && !(record.flow === 'transfer' && record.counter === account)) continue
    const voucher = linked.get(record.id)
    if (!voucher) unlinked++
    else if (voucher.status !== 'posted') pending++
    const row = fromRecord(record, account, voucher)
    if (voucher && voucher.id !== record.voucherId) {
      // Retain the document and registration number, show classification from the effective correction.
      const funds = voucher.entries.find((e) => e.code === account)
      const other = voucher.entries.filter((e) => e !== funds)
      row.counter = other.length === 1 ? other[0].code : ''
      row.aux = other.length === 1 ? other[0].aux : undefined
      row.flow = funds?.flow ?? row.flow
      if (!sameMovement(book, record, voucher)) valid = false
    } else if (voucher && !matchesCashRecord(record, voucher)) valid = false
    rows.push(row)
  }
  for (const voucher of cashVouchers(period)) {
    if (links.has(voucher.id)) continue
    voucher.entries.forEach((entry, index) => {
      if (entry.code !== account || !entry.flow) return
      const counter = voucher.entries.length === 2 ? voucher.entries[1 - index] : undefined
      rows.push({
        id: 'posted:' + voucher.id + ':' + index,
        number: voucher.number ?? voucher.id,
        revision: voucher.revision,
        date: voucher.date,
        account,
        counter: counter?.code ?? '',
        aux: counter?.aux,
        party:
          counter?.aux &&
          book.accounts.some((a) => a.code === counter.code && (a.aux === 'customer' || a.aux === 'supplier'))
            ? counter.aux
            : undefined,
        flow: entry.flow,
        income: entry.debit,
        expense: entry.credit,
        category: flowNames[entry.flow][locale === 'en-US' ? 1 : 0],
        summary: entry.memo?.trim() || voucher.summary,
        document: voucher.source,
        voucher,
        balance: 0
      })
    })
  }
  // Equal dates retain the original registration (then posting and entry) order, independent of edits.
  rows.sort((a, b) => a.date.localeCompare(b.date))
  let income = 0,
    expense = 0,
    closing = opening
  for (const r of rows) {
    income += r.income
    expense += r.expense
    closing += r.income - r.expense
    r.balance = closing
  }
  const difference = closing - postedClosing
  const reconciled =
    !!total && book.active && period.status !== 'future' && valid && !unlinked && !pending && difference === 0
  return { opening, income, expense, closing, postedClosing, difference, unlinked, pending, reconciled, rows }
}
