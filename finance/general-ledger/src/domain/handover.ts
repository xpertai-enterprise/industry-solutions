import { z } from 'zod'
import { sha256 } from './documents-hash.js'
import { balances, posted, profitAccount, side, validEntries, value } from './ledger.js'
import { openItems } from './operations.js'
import { bankingSummary } from './banking-view.js'
import { documentsSummary } from './documents.js'
import { subledgerSummary } from './subledger.js'
import { MAX_LINE_FEN } from './amount.js'
import type { Book, Entry, Period, Locale } from './types.js'

const entry = z
  .object({
    code: z.string().regex(/^\d{4,8}$/),
    debit: z.number().int().min(0).max(MAX_LINE_FEN),
    credit: z.number().int().min(0).max(MAX_LINE_FEN),
    aux: z.string().max(240).optional()
  })
  .strict()
const bodySchema = z
  .object({
    format: z.literal('finance-opening-v1'),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    currency: z.literal('CNY'),
    entries: z.array(entry).max(1000),
    debit: z.number().int().safe().nonnegative(),
    credit: z.number().int().safe().nonnegative()
  })
  .strict()
export const handoverDigest = (s: string) =>
  sha256(Array.from(new TextEncoder().encode(s), (n) => String.fromCharCode(n)).join(''))
export function closingBalances(b: Book, p: Period) {
  const index = new Map<string, Entry>()
  function include(e: Entry) {
    const key = JSON.stringify([e.code, e.aux])
    const n = value(e) + value(index.get(key) ?? { code: e.code, debit: 0, credit: 0 })
    index.set(key, { code: e.code, ...side(n), ...(e.aux ? { aux: e.aux } : {}) })
  }
  b.opening.forEach(include)
  for (const m of b.periods) if (m.id <= p.id) posted(m).forEach((v) => v.entries.forEach(include))
  return [...index.values()].filter((e) => value(e) !== 0)
}
export function openingPack(b: Book, p: Period) {
  if (!b.active || !p.published || !p.reportRun) throw Error('Only signed period balances can be transferred')
  const rows = closingBalances(b, p)
  const body = bodySchema.parse({
    format: 'finance-opening-v1',
    month: p.id,
    currency: 'CNY',
    entries: rows,
    debit: rows.reduce((s, e) => s + e.debit, 0),
    credit: rows.reduce((s, e) => s + e.credit, 0)
  })
  return JSON.stringify({ body, digest: handoverDigest(JSON.stringify(body)) }, null, 2)
}
export function inspectPack(text: string, book: Book, locale: Locale) {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  const bad = t('格式或校验值不匹配，请检查交接文件。', 'Invalid transfer format or checksum.')
  if (text.length > 700000 || book.active || book.opening.length)
    return {
      error: t(
        '仅限未启用且期初为空的账簿，文件不超过 700 KB。',
        'An empty, inactive book and a file up to 700 KB are required.'
      )
    }
  try {
    const { body, digest } = z.object({ body: bodySchema, digest: z.string() }).strict().parse(JSON.parse(text))
    if (
      digest !== handoverDigest(JSON.stringify(body)) ||
      body.entries.reduce((n, e) => n + e.debit, 0) !== body.debit ||
      body.credit !== body.debit
    )
      return { error: bad }
    const month = book.periods[0].id
    if (
      Number(month.slice(0, 4)) * 12 + Number(month.slice(-2)) !==
      Number(body.month.slice(0, 4)) * 12 + Number(body.month.slice(-2)) + 1
    )
      return { error: t('新账启用期必须紧接交接期。', 'Start the new book immediately after the transfer period.') }
    const error = validEntries(book, body.entries, locale, true)
    if (error) return { error }
    if (new Set(body.entries.map((e) => JSON.stringify([e.code, e.aux?.trim()]))).size !== body.entries.length)
      return { error: bad }
    return { body, digest }
  } catch {
    return { error: bad }
  }
}

export function reconciliation(b: Book, p: Period) {
  const rows = balances(b, p),
    total = rows.reduce((a, r) => a + r.closing, 0)
  const unsettled = openItems(b, p)
  return {
    total,
    open: unsettled.rows.filter((r) => r.remaining).length,
    documents: documentsSummary(b, p),
    bank: bankingSummary(b, p),
    subledger: subledgerSummary(b, p),
    unclosed: rows.some((r) => profitAccount(r.account) && r.closing !== 0)
  }
}
