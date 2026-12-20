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
  z.object({ kind: z.literal('credit'), ...next, amount, tax: optionalAmount }).strict(),
  z
    .object({
      kind: z.literal('settle'),
      ...next,
      amount,
      also: z
        .array(z.object({ parent: text, amount }).strict())
        .min(1)
        .max(49)
        .optional()
    })
    .strict(),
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
      category: z.enum(['fixed', 'intangible']).optional(),
      months: qty.max(600),
      residual: optionalAmount
    })
    .strict(),
  z
    .object({ kind: z.literal('change'), ...next, months: qty.max(600), residual: optionalAmount, reason: text })
    .strict(),
  z.object({ kind: z.literal('depreciate'), ...next }).strict(),
  z.object({ kind: z.literal('transfer'), ...next, department: text }).strict(),
  z.object({ kind: z.literal('retire'), ...next }).strict(),
  z.object({ kind: z.literal('receipt'), ...goods, order: text, ordered: qty }).strict(),
  z.object({ kind: z.literal('sale'), ...goods }).strict(),
  z
    .object({
      kind: z.literal('count'),
      ...base,
      sku: text,
      warehouse: text,
      counted: z.number().int().nonnegative().max(9999999),
      department: text,
      reason: text
    })
    .strict(),
  z.object({ kind: z.literal('return'), ...next, qty }).strict(),
  z.object({ kind: z.literal('bill'), ...trade, due: date }).strict(),
  z.object({ kind: z.literal('endorse'), ...next, supplier: text }).strict(),
  z.object({ kind: z.literal('discount'), ...next, fee: amount, amount, nonRecourse: z.literal(true) }).strict(),
  z.object({ kind: z.literal('redeem'), ...next, amount }).strict(),
  z.object({ kind: z.literal('recourse'), ...next }).strict(),
  z.object({ kind: z.literal('recover'), ...next, amount }).strict()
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
  invoiceSide?: 'sale' | 'purchase'
  originalId?: string
  voucherId?: string
  voidedBy?: string
}
export type SubledgerState = { rows: SubledgerRecord[] }
export const label = (locale: Locale) => (cn: string, en: string) => (locale === 'zh-CN' ? cn : en)
export const refKey = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toUpperCase()
export const activeRows = (book: Book, period: Period) =>
  (book.subledger?.rows ?? []).filter((r) => r.period <= period.id && !r.voidedBy)
export const related = (rows: SubledgerRecord[], parent: string) =>
  rows.filter(
    (r) =>
      ('parent' in r.event && r.event.parent === parent) ||
      (r.event.kind === 'settle' && r.event.also?.some((a) => a.parent === parent))
  )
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
const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))
export function assetCard(rows: SubledgerRecord[], r: SubledgerRecord) {
  const children = related(rows, r.id)
  const charges = children.filter((x) => x.event.kind === 'depreciate')
  const charged = charges.reduce((s, x) => s + x.amount, 0)
  const department = [r, ...children].reduce((d, x) => ('department' in x.event && x.event.department) || d, '')
  const change = children.filter((x) => x.event.kind === 'change').at(-1)
  const intangible = r.event.kind === 'asset' && r.event.category === 'intangible'
  const plan = change?.event.kind === 'change' ? change.event : r.event.kind === 'asset' ? r.event : undefined
  const term = plan?.months ?? 0
  const residual = plan?.residual ?? 0
  // Original intangible assets start in their acquisition month. A change only
  // affects months after the current period's charge and never rewrites history.
  const first = change ? monthIndex(change.period) + 1 : monthIndex(r.period) + (intangible ? 0 : 1)
  const prior = charges.filter((c) => monthIndex(c.period) < first).reduce((n, c) => n + c.amount, 0)
  const elapsed = (period: string) => Math.max(0, Math.min(term, monthIndex(period) - first + 1))
  const months = charges.length ? elapsed(charges.at(-1)!.period) : 0
  const charge = (period: string) =>
    term ? allocate(r.amount - prior - residual, elapsed(period), term) - (charged - prior) : 0
  return {
    department,
    charges,
    charged,
    months,
    term,
    residual,
    charge,
    change,
    intangible,
    net: r.amount - charged,
    retired: children.some((x) => x.event.kind === 'retire')
  }
}
export function billState(rows: SubledgerRecord[], r: SubledgerRecord) {
  const children = related(rows, r.id)
  const total = (kind: SubledgerEvent['kind']) =>
    children.filter((x) => x.event.kind === kind).reduce((n, x) => n + x.amount, 0)
  const redeemed = total('redeem'),
    disputed = total('recourse'),
    recovered = total('recover')
  const transferred = children.some((x) => x.event.kind === 'discount' || x.event.kind === 'endorse')
  return {
    redeemed,
    disputed,
    recovered,
    held: transferred ? 0 : r.amount - redeemed - disputed,
    claim: disputed - recovered
  }
}
export function supplementalValue(rows: SubledgerRecord[], voucherId: string) {
  return rows
    .filter((r) => r.event.kind === 'supplement' && r.voucherId === voucherId)
    .reduce(
      (sum, r) =>
        sum +
        r.amount -
        related(rows, r.id)
          .filter((c) => c.event.kind === 'credit')
          .reduce((s, x) => s + x.amount, 0),
      0
    )
}
export function invoiceEvidence(book: Book, row: SubledgerRecord) {
  const key = refKey(row.ref)
  const files = (book.documents?.files ?? []).filter((f) => f.kind === 'invoice' && refKey(f.business) === key)
  const current = files.at(-1)
  if (!current) return { status: row.originalId ? 'restricted' : 'missing' } as const
  const status =
    current.amount !== row.amount
      ? 'amount'
      : !current.review
        ? 'pending'
        : current.review.approved
          ? 'approved'
          : 'rejected'
  return { status, current } as const
}
export function invoiceEstimate(book: Book, period: Period) {
  const rows = activeRows(book, period)
  let sale = 0,
    purchase = 0
  for (const row of rows) {
    if (row.period !== period.id || !['posted', 'linked'].includes(recordStatus(book, row))) continue
    const e = row.event
    const original = e.kind === 'red' || e.kind === 'credit' ? rows.find((x) => x.id === e.parent) : row
    if (!original || !('tax' in original.event) || original.event.kind === 'credit') continue
    const source = original.event
    const side =
      source.kind === 'invoice'
        ? source.route === 'sale'
          ? 'sale'
          : 'purchase'
        : (original.invoiceSide ??
          (voucherOf(book, original)?.entries.some((x) => x.code === '1122' && x.debit > 0) ? 'sale' : 'purchase'))
    const amount = e.kind === 'red' ? -source.tax : e.kind === 'credit' ? -e.tax : source.tax
    if (side === 'sale') sale += amount
    else purchase += amount
  }
  return { sale, purchase, difference: sale - purchase }
}
export function outstanding(rows: SubledgerRecord[], r: SubledgerRecord) {
  const children = related(rows, r.id)
  if (children.some((x) => x.event.kind === 'red')) return 0
  return (
    r.amount -
    children.reduce(
      (s, x) =>
        s +
        (x.event.kind === 'settle'
          ? x.event.parent === r.id
            ? x.event.amount
            : (x.event.also?.find((a) => a.parent === r.id)?.amount ?? 0)
          : x.event.kind === 'return'
            ? x.amount
            : 0),
      0
    )
  )
}

type Allocation = { payment: string; parts: { item: string; amount: number }[] }

// The business event reserves its split before a draft exists. Once posted, an
// allocation in the open-item register confirms this split, never a second receipt.
export function allocationBudget(rows: SubledgerRecord[], allocations: Allocation[]) {
  const targets = new Map<string, string>()
  const available = new Map<string, number>()
  const payments = new Map<string, Map<string, number>>()
  const disputed = new Map<string, string>()
  let valid = true
  for (const row of rows) {
    const e = row.event
    if (!row.voucherId || !row.draft || !['invoice', 'sale', 'receipt', 'asset', 'recourse'].includes(e.kind)) continue
    const index = row.draft.entries.findIndex(
      (x) => (x.code === '1122' && x.debit > 0) || (x.code === '2202' && x.credit > 0)
    )
    if (index < 0) continue
    const key = row.voucherId + '#' + index
    targets.set(row.id, key)
    available.set(key, row.amount)
    if (e.kind === 'recourse') disputed.set(e.parent, row.id)
  }
  for (const row of rows) {
    const e = row.event
    if (!row.draft || !(e.kind === 'settle' || e.kind === 'red' || e.kind === 'return' || e.kind === 'recover'))
      continue
    const i = row.draft.entries.findIndex(
      (x) => (x.code === '1122' && x.credit > 0) || (x.code === '2202' && x.debit > 0)
    )
    if (i < 0) continue // Expense reimbursement is booked to 2241, outside AR/AP clearing.
    const allowed = new Map<string, number>()
    const parts =
      e.kind === 'settle'
        ? [{ parent: e.parent, amount: e.amount }, ...(e.also ?? [])]
        : [{ parent: e.kind === 'recover' ? disputed.get(e.parent) : e.parent, amount: row.amount }]
    for (const part of parts) {
      const key = part.parent && targets.get(part.parent)
      if (!key || allowed.has(key)) {
        valid = false
        continue
      }
      const left = available.get(key)! - part.amount
      if (left < 0) valid = false
      available.set(key, left)
      allowed.set(key, part.amount)
    }
    if (row.voucherId) payments.set(row.voucherId + '#' + i, allowed)
  }
  for (const allocation of allocations) {
    const split = payments.get(allocation.payment)
    for (const part of allocation.parts) {
      if (!split && !available.has(part.item)) continue
      const limit = split ?? available
      const left = (limit.get(part.item) ?? 0) - part.amount
      if (left < 0) valid = false
      limit.set(part.item, left)
    }
  }
  return { valid, available, targets, payments }
}

export function settlementLimit(book: Book, p: Period, rows: SubledgerRecord[], r: SubledgerRecord) {
  if (!r.voucherId || !book.operations) return outstanding(rows, r)
  const active = book.operations.allocations.filter(
    (a) => a.period <= p.id && (!a.reversal || a.reversal.period > p.id)
  )
  const budget = allocationBudget(rows, active)
  const target = budget.targets.get(r.id)
  if (!target) return outstanding(rows, r)
  if (!budget.valid) return 0
  const fx = book.operations.fx.filter((f) => f.period <= p.id && f.item === target)
  if (
    fx.some(
      (f) =>
        !f.reverses &&
        !fx.some(
          (x) =>
            x.reverses === f.id &&
            (!x.voucherId ||
              book.periods.some(
                (m) => m.id <= p.id && m.vouchers.some((v) => v.id === x.voucherId && v.status === 'posted')
              ))
        )
    )
  )
    return 0
  return Math.max(0, budget.available.get(target) ?? 0)
}

export function settlementChoices(book: Book, p: Period, root: SubledgerRecord, date: string) {
  const source = root.event
  if (!['invoice', 'receipt', 'sale', 'asset'].includes(source.kind) || !('party' in source)) return []
  const rows = activeRows(book, p)
  const posted = (r: SubledgerRecord) => ['posted', 'linked'].includes(recordStatus(book, r))
  return rows.flatMap((r) => {
    const e = r.event
    if (
      r.id === root.id ||
      e.kind !== source.kind ||
      !('party' in e) ||
      e.party !== source.party ||
      e.date > date ||
      !posted(r)
    )
      return []
    if (e.kind === 'invoice' && (source.kind !== 'invoice' || source.route !== e.route)) return []
    if (related(rows, r.id).some((child) => child.event.date > date || !posted(child))) return []
    const remaining = settlementLimit(book, p, rows, r)
    return remaining > 0 ? [{ id: r.id, ref: r.ref, remaining }] : []
  })
}
