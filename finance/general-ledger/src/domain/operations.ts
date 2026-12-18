import { z } from 'zod'
import { accountingMonths, monthEnd } from './book.js'
import { cashVouchers, money, side, value, validate } from './ledger.js'
import { MAX_LINE_FEN } from './amount.js'
import type { Book, Period, Draft, Entry, Voucher, Command, Locale } from './types.js'

const key = z.string().trim().min(1).max(160)
const positive = z.number().int().positive().max(MAX_LINE_FEN)
const civilDate = z
  .string()
  .regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d)
export const operationsSchema = z
  .object({
    type: z.literal('operations'),
    op: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('extend'), months: z.number().int().min(1).max(12) }).strict(),
      z.object({ kind: z.literal('terms'), item: key, contract: key, due: civilDate }).strict(),
      z.object({ kind: z.literal('resolve'), item: key, contract: key, due: civilDate, reason: key }).strict(),
      z
        .object({
          kind: z.literal('allocate'),
          payment: key,
          parts: z
            .array(z.object({ item: key, amount: positive }).strict())
            .min(1)
            .max(200),
          basis: key
        })
        .strict(),
      z.object({ kind: z.literal('reverse'), id: key, reason: key }).strict(),
      z.object({ kind: z.literal('withdrawFx'), id: key, reason: key }).strict(),
      z
        .object({
          kind: z.literal('fx'),
          item: key,
          currency: z.enum(['USD', 'EUR', 'GBP', 'HKD']),
          units: positive,
          rate: z.string().regex(/^[0-9]{1,5}(?:\.\d{1,8})?$/),
          source: key,
          date: civilDate
        })
        .strict()
    ])
  })
  .strict()
export type OperationsCommand = z.infer<typeof operationsSchema>
type Stamp = { id: string; actor: string; period: string }
type Operation = OperationsCommand['op']
type Term = Stamp & Extract<Operation, { kind: 'terms' | 'resolve' }>
type Allocation = Stamp &
  Extract<Operation, { kind: 'allocate' }> & { reversal?: { period: string; actor: string; reason: string } }
type Revaluation = Stamp &
  Extract<Operation, { kind: 'fx' }> & { voucherId: string; adjustment: number; base: number; target: number }
export type OperationsState = {
  terms: Term[]
  allocations: Allocation[]
  fx: Revaluation[]
  withdrawals?: (Revaluation & { withdrawnBy: string; reason: string })[]
}
type Change = { ok: true; detail: string } | { ok: false; message: string }
export function extendCalendar(book: Book, p: Period, count: number, locale: Locale): Change {
  const last = book.periods.at(-1)!
  if (
    !book.active ||
    p.status === 'future' ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 12 ||
    book.periods.length + count > 120 ||
    Number(last.id.slice(0, 4)) * 12 + Number(last.id.slice(-2)) + count > 120000
  )
    return {
      ok: false,
      message:
        locale === 'zh-CN' ? '请在已启用的期间续建，账簿最多 120 期。' : 'Extend an active calendar up to 120 months.'
    }
  const added = accountingMonths(last.id, count + 1).slice(1)
  for (const id of added)
    book.periods.push({
      id,
      status: book.periods.at(-1)?.status === 'closed' ? 'open' : 'future',
      published: false,
      vouchers: [],
      sources: []
    })
  return { ok: true, detail: added.join(' · ') }
}
export const settlementCodes = ['1122', '2202', '1123', '2203']
export type Item = {
  id: string
  period: string
  date: string
  voucherId?: string
  label: string
  party: string
  code: string
  amount: number
  remaining: number
  receipt: boolean
  contracts: Term[]
  due?: string
  conflict: boolean
  late?: number
}
export function openItems(book: Book, p: Period) {
  const rows: Item[] = []
  if (!book.active || p.status === 'future') return { rows, valid: true, allocations: Array<Allocation>() }
  const add = (entries: Entry[], date: string, label: string, v?: Voucher) => {
    entries.forEach((e, i) => {
      if (!settlementCodes.includes(e.code) || !e.aux?.trim()) return
      const id = (v?.id ?? 'opening') + '#' + i
      const amount = value(e) * (e.code.startsWith('2') ? -1 : 1)
      const contracts: Term[] = []
      for (const t of book.operations?.terms ?? []) {
        if (t.period > p.id || t.item !== id) continue
        if (t.kind === 'resolve') contracts.length = 0
        contracts.push(t)
      }
      const conflict = new Set(contracts.map((t) => t.due)).size > 1
      const due = conflict ? undefined : contracts[0]?.due
      rows.push({
        id,
        period: date.slice(0, 7),
        date,
        label,
        voucherId: v?.id,
        party: e.aux.trim(),
        code: e.code,
        receipt: amount < 0,
        amount: Math.abs(amount),
        remaining: Math.abs(amount),
        contracts,
        conflict,
        due,
        late: due ? Math.max(0, (Date.parse(monthEnd(p.id)) - Date.parse(due)) / 86400000) : undefined
      })
    })
  }
  add(book.opening, book.periods[0].id + '-01', '期初')
  const adjusted = new Set(book.operations?.fx.map((item) => item.voucherId))
  for (const m of book.periods)
    if (m.id <= p.id)
      for (const v of cashVouchers(m)) if (!adjusted.has(v.id)) add(v.entries, v.date, v.source ?? v.number ?? v.id, v)
  for (const f of book.operations?.fx ?? []) {
    if (
      f.period > p.id ||
      !book.periods.find((m) => m.id === f.period)?.vouchers.some((v) => v.id === f.voucherId && v.status === 'posted')
    )
      continue
    const origin = rows.find((x) => x.id === f.item)
    if (origin) {
      origin.amount = f.target
      origin.remaining = f.target
    }
  }
  const index = new Map(rows.map((row) => [row.id, row]))
  const allocations = (book.operations?.allocations ?? []).filter(
    (a) => a.period <= p.id && (!a.reversal || a.reversal.period > p.id)
  )
  let valid = true
  for (const a of allocations) {
    const source = index.get(a.payment)
    for (const part of a.parts) {
      const target = index.get(part.item)
      if (
        !source?.receipt ||
        !target ||
        target.receipt ||
        target.code !== source.code ||
        target.party !== source.party ||
        part.amount <= 0 ||
        target.remaining < part.amount ||
        source.remaining < part.amount
      ) {
        valid = false
        continue
      }
      target.remaining -= part.amount
      source.remaining -= part.amount
    }
  }
  return { rows, allocations, valid }
}

export function operationsGuard(book: Book, p: Period, cmd: Command, locale: Locale) {
  if (!book.operations) return
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  if ((cmd.type === 'correct' || cmd.type === 'discard' || cmd.type === 'save') && cmd.id) {
    const id = cmd.id
    if (book.operations.fx.some((f) => f.voucherId === id || f.item.startsWith(id + '#')))
      return t('该凭证已参与调汇，请核对原币及调汇依据', 'This voucher is linked to a revaluation.')
    if (cmd.type === 'correct') {
      const { allocations } = openItems(book, p)
      if (allocations.some((a) => a.payment.startsWith(id + '#') || a.parts.some((i) => i.item.startsWith(id + '#'))))
        return t('请先撤销该笔往来核销', 'Reverse the allocation before correcting.')
    }
  }
  return
}
export function operationsReady(book: Book, p: Period) {
  if (!book.operations) return true
  return (
    openItems(book, p).valid &&
    book.operations.fx
      .filter((f) => f.period === p.id)
      .every((f) => p.vouchers.some((v) => v.id === f.voucherId && v.status === 'posted'))
  )
}

/** Exact positive round-half-up for foreign minor units at up to eight decimal places. */
export function equivalent(units: number, rate: string) {
  if (!Number.isSafeInteger(units) || units <= 0 || !/^[0-9]{1,5}(?:\.\d{1,8})?$/.test(rate)) return null
  const [whole, fraction = ''] = rate.split('.')
  const scale = 10n ** BigInt(fraction.length)
  const rounded = (BigInt(whole + fraction) * BigInt(units) + scale / 2n) / scale
  return rounded > 0n && rounded <= BigInt(MAX_LINE_FEN) ? Number(rounded) : null
}
export function applyOperations(
  book: Book,
  p: Period,
  cmd: OperationsCommand,
  locale: Locale,
  actor: string,
  attach: (draft: Draft) => Voucher
): Change {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  const fail = (zh: string, en: string): Change => ({ ok: false, message: t(zh, en) })
  const ok = (detail: string): Change => ({ ok: true, detail })
  const parsed = operationsSchema.safeParse(cmd)
  if (!parsed.success) return fail('请核对金额、日期和必填依据', 'Check amounts, dates and evidence.')
  const op = parsed.data.op
  const state: OperationsState = (book.operations ??= { allocations: [], terms: [], fx: [] })
  const stamp = { period: p.id, id: 'OP-' + book.revision, actor }
  const { rows, valid, allocations } = openItems(book, p)
  if (!valid) return fail('存在失效的核销依据', 'Broken settlement reference.')
  if (op.kind === 'extend') return fail('请从日历续建期间', 'Extend the calendar instead.')
  if (op.kind === 'withdrawFx') {
    const f = state.fx.find((x) => x.id === op.id && x.period === p.id)
    const v = f && p.vouchers.find((x) => x.id === f.voucherId)
    if (
      !f ||
      !v ||
      !['draft', 'returned'].includes(v.status) ||
      book.documents?.allocations.some((x) => x.voucher === v.id && !x.released)
    )
      return fail(
        '只能撤销未分配原件的调汇草稿或退回稿',
        'Only unlinked draft or returned FX vouchers can be withdrawn.'
      )
    ;(state.withdrawals ??= []).push({ ...f, withdrawnBy: actor, reason: op.reason })
    state.fx = state.fx.filter((row) => row !== f)
    p.vouchers = p.vouchers.filter((row) => row !== v)
    return ok([t('撤销调汇', 'FX withdrawn'), v.id, op.reason].join(' · '))
  }
  if (op.kind === 'reverse') {
    const a = allocations.find((a) => a.id === op.id)
    if (!a) return fail('该分配已撤销或不存在', 'Allocation unavailable.')
    a.reversal = { period: p.id, actor, reason: op.reason }
    return ok(t('撤销核销', 'Reversed') + ' · ' + a.id + ' · ' + op.reason)
  }
  const movement = rows.find((item) => item.id === (op.kind === 'allocate' ? op.payment : op.item))
  if (
    !movement ||
    movement.remaining <= 0 ||
    p.vouchers.some((v) => v.corrects === movement.voucherId && v.corrects && v.status !== 'posted')
  )
    return fail('请选择有效未清项', 'Select a current open item.')
  if (op.kind === 'allocate') {
    if (!movement.receipt || new Set(op.parts.map((part) => part.item)).size !== op.parts.length)
      return fail('请选择一笔清偿及不重复的明细', 'Select a settlement and unique lines.')
    let left = movement.remaining
    for (const part of op.parts) {
      const target = rows.find((r) => r.id === part.item)
      if (
        !target ||
        target.receipt ||
        target.code !== movement.code ||
        target.party !== movement.party ||
        target.remaining < part.amount ||
        left < part.amount ||
        p.vouchers.some((v) => v.corrects && v.corrects === target.voucherId && v.status !== 'posted')
      )
        return fail('科目或往来单位不符，或金额超过未清余额', 'Account, counterparty or outstanding limit mismatch.')
      if (state.fx.some((f) => f.item === target.id))
        return fail(
          '已调汇的项目须先核实结汇金额，暂不支持人民币自动核销',
          'Revalued items require foreign-currency settlement.'
        )
      left -= part.amount
    }
    state.allocations.push({ ...stamp, ...op })
    return ok([movement.party, movement.label, money(movement.remaining - left), op.basis].join(' · '))
  }
  if (movement.receipt) return fail('清偿行不能设置账期或调汇', 'Choose an invoice or balance.')
  if (op.kind === 'terms' || op.kind === 'resolve') {
    if (op.kind === 'resolve' && !movement.conflict) return fail('没有待确认的日期冲突', 'No date conflict.')
    if (op.kind === 'terms' && movement.contracts.some((c) => c.contract === op.contract && c.due === op.due))
      return fail('该约定已登记', 'Term already registered.')
    state.terms.push({ ...stamp, ...op })
    return ok([movement.party, op.contract, op.due].join(' · '))
  }
  if (!['1122', '2202'].includes(movement.code) || op.date !== monthEnd(p.id) || movement.remaining !== movement.amount)
    return fail(
      '请选未部分核销的应收或应付款，使用本月末汇率',
      'Use a fully open receivable or payable and period-end rate.'
    )
  const prior = state.fx.filter((f) => f.item === movement.id)
  if (prior.some((f) => f.period === p.id || f.currency !== op.currency || f.units !== op.units))
    return fail('本期已调汇，或原币信息与历史不一致', 'Duplicate revaluation or foreign amount changed.')
  const base = prior.at(-1)?.target ?? movement.remaining
  const target = equivalent(op.units, op.rate)
  if (!target || target === base)
    return fail('核对原币金额和汇率，零差额不生成凭证', 'Invalid conversion or no adjustment needed.')
  const adjustment = (target - base) * (movement.code === '1122' ? 1 : -1)
  const draft = {
    date: op.date,
    summary: t('期末调汇', 'Period-end revaluation') + ' · ' + movement.party,
    evidence: [op.source, op.currency, op.rate, movement.label].join(' · '),
    entries: [
      { code: movement.code, aux: movement.party, ...side(adjustment) },
      { code: '5603', ...side(-adjustment) }
    ]
  }
  const err = validate(book, p, draft, locale)
  if (err) return { ok: false, message: err }
  const voucher = attach(draft)
  state.fx.push({ ...op, ...stamp, voucherId: voucher.id, adjustment, base, target })
  return ok(draft.summary + ' · ' + money(adjustment))
}
