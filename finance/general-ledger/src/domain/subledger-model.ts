import { z } from 'zod'
import { MAX_LINE_FEN } from './amount.js'
import type { Book, Draft, Locale, Period, Voucher } from './types.js'

const amount = z.number().int().min(1).max(MAX_LINE_FEN)
const optionalAmount = z.number().int().nonnegative().max(MAX_LINE_FEN)
const qty = z.number().int().positive().max(9999999)
const text = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\u0000-\u001f]+$/)
const date = z.string().date()
const base = { date, ref: text }
const next = { ...base, parent: text }
const trade = { ...base, party: text, amount }
const goods = { ...trade, sku: text, warehouse: text, qty }
const tax = { ...trade, tax: optionalAmount, format: z.enum(['manual', 'xml', 'json']) }

// Every transition carries only business inputs. No journal lines, participant records,
// account mappings, verification flags, workflow status or precomputed totals cross this boundary.
export const subledgerEvent = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('invoice'), ...tax, route: z.enum(['expense', 'sale']), department: text.optional() })
    .strict(),
  z.object({ kind: z.literal('supplement'), ...tax, original: text }).strict(),
  z.object({ kind: z.literal('red'), ...next }).strict(),
  z.object({ kind: z.literal('settle'), ...next, amount }).strict(),
  z
    .object({
      kind: z.literal('payroll'),
      date,
      people: qty,
      base: amount,
      bonus: optionalAmount,
      leave: optionalAmount,
      insurance: optionalAmount,
      housing: optionalAmount,
      withheld: optionalAmount
    })
    .strict(),
  z
    .object({ kind: z.literal('pay'), date, parent: text, amount, receipt: z.string().regex(/^[A-Za-z0-9-]{1,15}$/) })
    .strict(),
  z
    .object({
      kind: z.literal('asset'),
      ...trade,
      name: text,
      department: text,
      months: qty.max(600),
      residual: optionalAmount
    })
    .strict(),
  z.object({ kind: z.literal('depreciate'), ...next }).strict(),
  z.object({ kind: z.literal('transfer'), ...next, department: text }).strict(),
  z.object({ kind: z.literal('retire'), ...next }).strict(),
  z.object({ kind: z.literal('receipt'), ...goods, order: text, ordered: qty }).strict(),
  z.object({ kind: z.literal('sale'), ...goods }).strict(),
  z.object({ kind: z.literal('return'), ...next, qty }).strict(),
  z.object({ kind: z.literal('bill'), ...trade, due: date }).strict(),
  z.object({ kind: z.literal('endorse'), ...next, supplier: text }).strict(),
  z.object({ kind: z.literal('discount'), ...next, fee: amount, amount, nonRecourse: z.literal(true) }).strict(),
  z.object({ kind: z.literal('redeem'), ...next, amount }).strict(),
  z.object({ kind: z.literal('recourse'), ...next }).strict()
])
export const subledgerSchema = z
  .object({
    type: z.literal('subledger'),
    op: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('record'), event: subledgerEvent }).strict(),
      z.object({ kind: z.literal('draft'), id: text }).strict(),
      z.object({ kind: z.literal('void'), id: text }).strict()
    ])
  })
  .strict()
export type SubledgerCommand = z.infer<typeof subledgerSchema>
export type SubledgerEvent = z.infer<typeof subledgerEvent>
export type Group = 'invoice' | 'payroll' | 'asset' | 'stock' | 'bill'
export type StockMovement = { sku: string; warehouse: string; quantity: number; value: number }
export type SubledgerRecord = {
  id: string
  period: string
  actor: string
  group: Group
  ref: string
  event: SubledgerEvent
  amount: number
  stock?: StockMovement
  draft?: Draft
  voucherId?: string
  voidedBy?: string
}
export type SubledgerState = { rows: SubledgerRecord[] }
export const label = (locale: Locale) => (cn: string, en: string) => (locale === 'zh-CN' ? cn : en)
export const refKey = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toUpperCase()
export const activeRows = (book: Book, period: Period) =>
  (book.subledger?.rows ?? []).filter((r) => r.period <= period.id && !r.voidedBy)
export const related = (rows: SubledgerRecord[], parent: string) =>
  rows.filter((r) => 'parent' in r.event && r.event.parent === parent)
export const voucherOf = (book: Book, row: SubledgerRecord) =>
  row.voucherId ? book.periods.flatMap((p) => p.vouchers).find((v) => v.id === row.voucherId) : undefined
function accountingKey(d: Draft) {
  return JSON.stringify([d.date, d.entries.map((e) => [e.code, e.aux || '', e.debit, e.credit, e.flow || ''])])
}
export function preservesSubledgerLink(book: Book, id: string, next?: Draft) {
  return (book.subledger?.rows ?? []).every(
    (row) =>
      row.voidedBy || row.voucherId !== id || (next && row.draft && accountingKey(row.draft) === accountingKey(next))
  )
}
export function recordStatus(book: Book, row: SubledgerRecord, voucher?: Voucher) {
  if (row.voidedBy) return 'void'
  if (!row.voucherId) return row.draft ? 'registered' : 'linked'
  const v = voucher ?? voucherOf(book, row)
  if (!v || (row.draft && accountingKey(row.draft) !== accountingKey(v))) return 'mismatch'
  if (!row.draft) return v.status === 'posted' ? 'linked' : 'mismatch'
  return v.status
}
export function subledgerSummary(book: Book, period: Period) {
  const byModule: Record<Group, number> = { invoice: 0, payroll: 0, asset: 0, stock: 0, bill: 0 }
  let total = 0,
    posted = 0,
    pending = 0,
    linked = 0,
    issues = 0
  const vouchers = new Map(
    book.periods.filter((p) => p.id <= period.id).flatMap((p) => p.vouchers.map((v) => [v.id, v] as const))
  )
  for (const r of book.subledger?.rows ?? []) {
    if (r.period !== period.id || r.voidedBy) continue
    total++
    byModule[r.group]++
    const s = recordStatus(book, r, vouchers.get(r.voucherId ?? ''))
    if (s === 'mismatch') issues++
    else if (s === 'linked') linked++
    else if (s === 'posted') posted++
    else pending++
  }
  return { ready: !pending && !issues, total, pending, posted, linked, issues, byModule }
}
export function payrollBasis(e: Extract<SubledgerEvent, { kind: 'payroll' }>) {
  const gross = e.base + e.bonus - e.leave
  return { gross, net: gross - e.insurance - e.housing - e.withheld }
}
export function stockBalance(rows: SubledgerRecord[], sku: string, warehouse: string) {
  const movements = rows.filter(
    (r) => r.stock && refKey(r.stock.sku) === refKey(sku) && refKey(r.stock.warehouse) === refKey(warehouse)
  )
  return {
    movements,
    quantity: movements.reduce((s, r) => s + r.stock!.quantity, 0),
    value: movements.reduce((s, r) => s + r.stock!.value, 0)
  }
}
// Round cumulative allocations. The final unit/month gets exactly the remaining cents.
export function allocate(amount: number, n: number, total: number) {
  return Number((2n * BigInt(amount) * BigInt(n) + BigInt(total)) / (2n * BigInt(total)))
}
export function assetCard(rows: SubledgerRecord[], r: SubledgerRecord) {
  const children = related(rows, r.id)
  const charges = children.filter((x) => x.event.kind === 'depreciate')
  const charged = charges.reduce((s, x) => s + x.amount, 0)
  const department = [r, ...children].reduce((d, x) => ('department' in x.event && x.event.department) || d, '')
  const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5))
  const through = charges.at(-1)?.period ?? r.period
  const months = r.event.kind === 'asset' ? Math.min(index(through) - index(r.period), r.event.months) : 0
  return {
    department,
    charges,
    charged,
    months,
    net: r.amount - charged,
    retired: children.some((x) => x.event.kind === 'retire')
  }
}
export function outstanding(rows: SubledgerRecord[], r: SubledgerRecord) {
  const children = related(rows, r.id)
  if (children.some((x) => x.event.kind === 'red')) return 0
  return (
    r.amount -
    children.filter((x) => x.event.kind === 'settle' || x.event.kind === 'return').reduce((s, x) => s + x.amount, 0)
  )
}

// A cash settlement or return may also be allocated in the open-item register.
// Deduct independent allocations once, never count a matching child voucher twice.
export function settlementLimit(book: Book, p: Period, rows: SubledgerRecord[], r: SubledgerRecord) {
  const remaining = outstanding(rows, r)
  if (!r.voucherId || !book.operations) return remaining
  const children = new Set(related(rows, r.id).map((x) => x.voucherId))
  let external = 0
  for (const allocation of book.operations.allocations) {
    if (allocation.period > p.id || (allocation.reversal && allocation.reversal.period <= p.id)) continue
    if (children.has(allocation.payment.split('#')[0])) continue
    for (const part of allocation.parts) if (part.item.startsWith(r.voucherId + '#')) external += part.amount
  }
  return Math.max(0, remaining - external)
}
