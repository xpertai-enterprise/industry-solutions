import { z } from 'zod'
import { applyOperations, openItems, operationsSchema, type OperationsCommand } from './operations.js'
import type { Book, Entry, Period, Voucher, Locale } from './types.js'

type Op = OperationsCommand['op']
type Link = Extract<
  Op,
  { kind: 'splitOpening' | 'restoreOpening' | 'allocate' | 'reverse' | 'fx' | 'settleFx' | 'reverseFx' }
>
type Record = { month: string; op: Link; voucher?: string }
export const linksSchema = z
  .array(
    z
      .object({
        month: z.string().regex(/^\d{4}-\d{2}$/),
        op: operationsSchema.shape.op.refine((op): op is Link =>
          ['splitOpening', 'restoreOpening', 'allocate', 'reverse', 'fx', 'settleFx', 'reverseFx'].includes(op.kind)
        ),
        voucher: z
          .string()
          .regex(/^J\d+$/)
          .optional()
      })
      .strict()
  )
  .max(500)

// No ledger IDs or operator identities cross books. J and M are zero-based offsets
// in the validated journal and operations lists, including split opening lines.
function lineRef(id: string, journals: Map<string, string>, operations: Map<string, string>) {
  const m = /^([^#]+)#(\d+)(?:\/([^/]+)\/(\d+))?$/.exec(id)
  if (!m) throw Error('Invalid item reference')
  const v = m[1] === 'opening' ? 'opening' : journals.get(m[1])
  const split = m[3] && operations.get(m[3])
  if (!v || (m[3] && !split)) throw Error('Unknown item reference')
  return v + '#' + m[2] + (split ? '/' + split + '/' + m[4] : '')
}
function translate(op: Op, journals: Map<string, string>, operations: Map<string, string>): Link {
  const row = (id: string) => lineRef(id, journals, operations)
  const prior = (id: string) => {
    const result = operations.get(id)
    if (!result) throw Error('Unknown earlier transaction')
    return result
  }
  switch (op.kind) {
    case 'splitOpening':
    case 'restoreOpening':
      return op.prior ? { ...op, prior: prior(op.prior) } : op
    case 'allocate':
      return { ...op, payment: row(op.payment), parts: op.parts.map((r) => ({ ...r, item: row(r.item) })) }
    case 'reverse':
    case 'reverseFx':
      return { ...op, id: prior(op.id) }
    case 'fx':
      return { ...op, item: row(op.item) }
    case 'settleFx':
      return { ...op, item: row(op.item), payment: row(op.payment) }
    default:
      throw Error('Unsupported transfer operation')
  }
}
export function transferLinks(book: Book, through: Period, rows: Voucher[]): Record[] {
  const state = book.operations
  if (!state) return []
  const vouchers = new Map(rows.map((v, i) => [v.id, 'J' + i]))
  const operations = new Map<string, string>()
  const records: (Record & { id: string })[] = []
  for (const { actor, period, id, ...op } of state.openings ?? [])
    if (period <= through.id) records.push({ month: period, id, op })
  for (const { actor, period, id, reversal, ...op } of state.allocations) {
    if (period > through.id || reversal?.period === period) continue
    records.push({ id, month: period, op })
    if (reversal && reversal.period <= through.id)
      records.push({ id: '', month: reversal.period, op: { kind: 'reverse', id, reason: reversal.reason } })
  }
  for (const f of state.fx) {
    if (f.period > through.id) continue
    const common = { item: f.item, currency: f.currency, units: f.units, rate: f.rate, date: f.date, source: f.source }
    const op: Link = f.reverses
      ? { kind: 'reverseFx', id: f.reverses, reason: f.source }
      : f.payment
        ? { kind: 'settleFx', payment: f.payment, ...common }
        : { kind: 'fx', ...common }
    if (f.voucherId && !vouchers.has(f.voucherId)) throw Error('Missing FX voucher')
    records.push({ month: f.period, id: f.id, op, voucher: vouchers.get(f.voucherId) })
  }
  // Earlier imported records precede local actions. Revoke prior-month allocations
  // before applying a new split in the same month.
  const order = (id: string) => (!id ? -1 : id.startsWith('M') ? Number(id.slice(1)) : 500 + Number(id.slice(3)))
  return records
    .sort((a, b) => a.month.localeCompare(b.month) || order(a.id) - order(b.id))
    .map(({ id, ...record }, i) => {
      const op = translate(record.op, vouchers, operations)
      if (id) operations.set(id, 'M' + i)
      return { ...record, op }
    })
}

export const entryKey = (entries: Entry[]) =>
  JSON.stringify(entries.map((e) => [e.code, e.aux || '', e.debit, e.credit, e.flow || '']))

/** Rebuild only with the target book's domain rules and existing signed vouchers.
 * The callback validates each computed FX adjustment, never adds a second posting. */
export function replayLinks(book: Book, p: Period, locale: Locale, actor: string): string | undefined {
  const m = book.migration
  const links = m?.data.links
  if (!m || !links?.some((link) => link.month === p.id)) return
  const batch = m.batches.find((row) => row.month === p.id)
  if (!batch || batch.replayed) return
  if (p.vouchers.some((v) => v.status !== 'posted'))
    return locale === 'zh-CN'
      ? '本月有往来或外币关联，请全选本月业务凭证一起记账。'
      : 'Post all imported vouchers together to restore settlement links.'
  const invalid =
    locale === 'zh-CN'
      ? '往来或外币关联不能复原，请核对原单、核销、原币和调汇分录。'
      : 'Cannot reconstruct settlements. Check original items, allocations, currency and FX journals.'
  try {
    const byRef = new Map(m.batches.flatMap((b) => b.pairs.map((r) => [r.ref, r.voucher] as const)))
    const vouchers = new Map<string, string>()
    m.data.journals.forEach((row, i) => {
      const id = byRef.get(row.ref)
      if (id) vouchers.set('J' + i, id)
    })
    const existing = new Set(book.operations?.fx.map((f) => f.voucherId))
    const used = new Map<string, string>()
    for (const [i, link] of links.entries()) {
      const key = 'M' + i
      if (link.month < p.id) {
        used.set(key, key)
        continue
      }
      if (link.month !== p.id) continue
      const op = translate(link.op, vouchers, used)
      let attached = false
      const change = applyOperations(book, p, { type: 'operations', op }, locale, actor, (draft) => {
        const v = p.vouchers.find((row) => row.id === vouchers.get(link.voucher ?? ''))
        if (
          !v ||
          attached ||
          existing.has(v.id) ||
          v.kind !== 'regular' ||
          v.date !== draft.date ||
          entryKey(v.entries) !== entryKey(draft.entries)
        )
          throw Error('Invalid FX journal')
        existing.add(v.id)
        attached = true
        return v
      })
      if (!change.ok) return invalid + ' ' + change.message
      if (attached !== !!link.voucher) return invalid
      const state = book.operations!
      if (op.kind !== 'reverse') {
        const stamp =
          op.kind === 'allocate'
            ? state.allocations.at(-1)
            : ['splitOpening', 'restoreOpening'].includes(op.kind)
              ? state.openings?.at(-1)
              : state.fx.at(-1)
        if (!stamp || stamp.id !== 'OP-' + book.revision) return invalid
        stamp.id = key
        used.set(key, key)
      }
    }
    if (!openItems(book, p).valid) return invalid
    batch.replayed = true
    return
  } catch {
    return invalid
  }
}
