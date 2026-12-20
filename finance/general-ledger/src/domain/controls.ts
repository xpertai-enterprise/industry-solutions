import { z } from 'zod'
import { MAX_LINE_FEN } from './amount.js'
import { posted, side, value, validate } from './ledger.js'
import type { Book, Command, Locale, Period, Voucher } from './types.js'

const label = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\u0000-\u001f]+$/)
const code = z.string().regex(/^\d{4,8}$/)
const cents = z.number().int().min(0).max(MAX_LINE_FEN)
export const controlSchema = z
  .object({
    type: z.literal('controls'),
    op: z.discriminatedUnion('kind', [
      z
        .object({
          kind: z.literal('project'),
          voucher: label,
          line: z.number().int().min(0),
          project: label.nullable()
        })
        .strict(),
      z
        .object({
          kind: z.literal('prior'),
          rows: z.array(z.object({ code, debit: cents, credit: cents }).strict()).max(500),
          basis: label
        })
        .strict(),
      z
        .object({
          kind: z.literal('formula'),
          name: label,
          basis: label,
          terms: z
            .array(z.object({ code, factor: z.union([z.literal(1), z.literal(-1)]) }).strict())
            .min(1)
            .max(50)
        })
        .strict(),
      z.object({ kind: z.literal('adjust'), voucher: label, date: z.string().date(), reason: label }).strict()
    ])
  })
  .strict()
export type ControlCommand = z.infer<typeof controlSchema>
type Op = ControlCommand['op']
export type ControlState = {
  projects: { voucher: string; line: number; project: string }[]
  prior?: Extract<Op, { kind: 'prior' }>
  formulas: (Extract<Op, { kind: 'formula' }> & { start: string; version: number })[]
  adjustments: { source: string; draft: string; reason: string }[]
}
export function projectOf(b: Book, v: Voucher, index: number) {
  const lookup = (id: string) => b.controls?.projects.find((t) => t.voucher === id && t.line === index)?.project
  const id = v.kind === 'reversal' && v.corrects ? v.corrects : v.id
  const source = b.controls?.adjustments.find((a) => a.draft === id)?.source
  return lookup(id) ?? (source ? lookup(source) : undefined)
}
export function priorEligible(b: Book, old: Voucher) {
  return (
    old.kind === 'regular' &&
    !b.periods.some((m) => m.vouchers.some((v) => v.corrects === old.id)) &&
    !old.entries.some(
      (e) => ['1001', '1002', '1122', '2202', '1123', '2203', '2211', '1121'].includes(e.code) || e.flow
    ) &&
    !b.subledger?.rows.some((r) => r.voucherId === old.id) &&
    !b.controls?.adjustments.some(
      (a) =>
        a.draft === old.id || (a.source === old.id && b.periods.some((m) => m.vouchers.some((v) => v.id === a.draft)))
    )
  )
}
// A linked reversal must stay an exact offset when edited or re-submitted.
export function preservesAdjustment(b: Book, p: Period, c: Command) {
  const links = b.controls?.adjustments
  if (!links?.length) return true
  const ids =
    c.type === 'save' && c.id ? [c.id] : c.type === 'submit' || c.type === 'approve' || c.type === 'post' ? c.ids : []
  return ids.every((id) => {
    const link = links.find((a) => a.draft === id)
    if (!link) return true
    const prior = b.periods
      .filter((m) => m.id < p.id && m.status === 'closed')
      .flatMap(posted)
      .find((v) => v.id === link.source)
    const draft = c.type === 'save' ? c.draft : p.vouchers.find((v) => v.id === id)
    return (
      !!prior &&
      !!draft &&
      prior.entries.length === draft.entries.length &&
      prior.entries.every((e, i) => {
        const other = draft.entries[i]
        return (
          e.code === other.code &&
          (e.aux ?? '') === (other.aux ?? '') &&
          !other.flow &&
          e.debit === other.credit &&
          e.credit === other.debit
        )
      })
    )
  })
}
export function effectiveFormulas(b: Book, p: Period) {
  const list = (b.controls?.formulas ?? []).filter((f) => f.start <= p.id)
  return [...new Map(list.map((f) => [f.name, f])).values()].map((f) => {
    const lines = posted(p)
      .filter((v) => v.kind !== 'closing')
      .flatMap((v) =>
        v.entries.flatMap((e) => {
          const term = f.terms.find((t) => t.code === e.code)
          return term ? [{ voucher: v, code: e.code, amount: term.factor * value(e) }] : []
        })
      )
    return { ...f, lines, amount: lines.reduce((a, l) => a + l.amount, 0) }
  })
}
export function carriedTotals(b: Book, p: Period) {
  const start = p.id.slice(0, 4)
  const brought = b.periods[0].id.startsWith(start) ? (b.controls?.prior?.rows ?? []) : []
  const all = b.periods
    .filter((m) => m.id <= p.id && m.id.startsWith(start))
    .flatMap((m) =>
      posted(m)
        .filter((v) => v.kind !== 'closing')
        .flatMap((v) => v.entries)
    )
  return b.accounts.map((a) => {
    const forAccount = brought.find((r) => r.code === a.code)
    const total = all.filter((e) => e.code === a.code)
    return {
      account: a,
      previousDebit: forAccount?.debit ?? 0,
      previousCredit: forAccount?.credit ?? 0,
      debit: total.reduce((n, r) => n + r.debit, forAccount?.debit ?? 0),
      credit: total.reduce((n, r) => n + r.credit, forAccount?.credit ?? 0)
    }
  })
}
export function applyControl(b: Book, p: Period, c: ControlCommand, locale: Locale, actor: string) {
  const fail = (zh: string, en: string) => ({ ok: false as const, message: locale === 'zh-CN' ? zh : en })
  const parsed = controlSchema.safeParse(c)
  if (!parsed.success || p.status !== 'open' || p.vouchers.some((v) => v.kind === 'closing'))
    return fail('请在开放期内核对参数', 'Check fields and open period.')
  const op = parsed.data.op
  const state: ControlState = (b.controls ??= { projects: [], formulas: [], adjustments: [] })
  const ok = (txt: string) => ({ ok: true as const, detail: op.kind + ' · ' + txt })
  if (op.kind === 'prior') {
    const dr = op.rows.reduce((t, r) => t + r.debit, 0),
      cr = op.rows.reduce((t, r) => t + r.credit, 0)
    if (
      b.active ||
      p.id.endsWith('-01') ||
      b.periods[0].id !== p.id ||
      !Number.isSafeInteger(dr) ||
      dr !== cr ||
      new Set(op.rows.map((r) => r.code)).size !== op.rows.length ||
      op.rows.some((r) => !b.accounts.some((a) => a.code === r.code))
    )
      return fail(
        '仅年中启用前可保存，科目不能重复，借贷总额须相等。',
        'Only before a midyear start. Use unique accounts and balanced totals.'
      )
    state.prior = op
    return ok(op.basis)
  }
  if (!b.active) return fail('请先启用账簿', 'Activate the ledger first.')
  if (op.kind === 'project') {
    const v = posted(p).find((v) => v.id === op.voucher)
    if (
      !v ||
      !v.entries[op.line] ||
      v.kind === 'closing' ||
      v.kind === 'reversal' ||
      p.vouchers.some((x) => x.corrects === v.id)
    )
      return fail('请选择有效的已记账业务行', 'Choose an effective posted business line.')
    state.projects = state.projects.filter((x) => x.voucher !== op.voucher || x.line !== op.line)
    if (op.project) state.projects.push({ voucher: op.voucher, line: op.line, project: op.project })
    return ok([v.number, op.line + 1, op.project ?? '—'].join(' · '))
  }
  if (op.kind === 'formula') {
    if (
      op.terms.some((t) => !b.accounts.some((a) => a.code === t.code)) ||
      new Set(op.terms.map((t) => t.code)).size !== op.terms.length
    )
      return fail('请核对公式科目，不得重复', 'Check formula codes and remove duplicates.')
    const version = 1 + state.formulas.filter((f) => f.name === op.name).length
    state.formulas.push({ ...op, start: p.id, version })
    return ok(op.name + ' v' + version)
  }
  const old = b.periods
    .filter((m) => m.id < p.id && m.status === 'closed')
    .flatMap(posted)
    .find((v) => v.id === op.voucher)
  if (!old || !priorEligible(b, old))
    return fail(
      '仅可调整已结期内未关联资金、往来或子账的普通分录，不可重复。',
      'Choose an unadjusted prior non-cash journal without auxiliary settlement or subledger links.'
    )
  const draft = {
    date: op.date,
    summary: (locale === 'zh-CN' ? '跨期调整 ' : 'Prior adjustment ') + old.number,
    evidence: old.id + ' · ' + op.reason,
    entries: old.entries.map((e) => ({ ...e, ...side(-value(e)) }))
  }
  const error = validate(b, p, draft, locale)
  if (error) return fail(error, error)
  p.sequence = (p.sequence ?? p.vouchers.length) + 1
  const id = p.id + '-' + p.sequence
  p.vouchers.push({ ...draft, id, kind: 'regular', author: actor, revision: 1, status: 'draft' })
  state.adjustments.push({ source: old.id, draft: id, reason: op.reason })
  return ok(old.id + ' → ' + id)
}
