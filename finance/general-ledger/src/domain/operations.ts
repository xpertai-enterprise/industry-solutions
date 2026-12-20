import { z } from 'zod'
import { activeRows, allocationBudget } from './subledger-model.js'
import { accountingMonths, monthEnd } from './book.js'
import { cashVouchers, money, side, value, validate } from './ledger.js'
import { MAX_LINE_FEN } from './amount.js'
import type { Book, Period, Draft, Entry, Voucher, Command, Locale } from './types.js'

const key = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\x00-\x1f\x7f]+$/)
const name = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[^\x00-\x1f\x7f]+$/)
const positive = z.number().int().positive().max(MAX_LINE_FEN)
const currency = z.enum(['USD', 'EUR', 'GBP', 'HKD'])
const rate = z.string().regex(/^[0-9]{1,5}(?:\.\d{1,8})?$/)
const days = z.number().int().min(0).max(3650)
const civilDate = z
  .string()
  .regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d)
export const operationsSchema = z
  .object({
    type: z.literal('operations'),
    op: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('extend'), months: z.number().int().min(1).max(12) }).strict(),
      z.object({ kind: z.literal('enableDemoBackfill') }).strict(),
      z.object({ kind: z.literal('backfillDemo'), month: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/) }).strict(),
      z.object({ kind: z.literal('refreshReports'), from: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/) }).strict(),
      z
        .object({
          kind: z.literal('partner'),
          party: name,
          role: z.enum(['customer', 'supplier', 'both']),
          reference: key,
          days,
          source: key,
          prior: key.optional()
        })
        .strict(),
      z
        .object({
          kind: z.literal('splitOpening'),
          item: key,
          parts: z
            .array(z.object({ ref: key, date: civilDate, due: civilDate.optional(), amount: positive }).strict())
            .min(1)
            .max(100),
          basis: key,
          prior: key.optional()
        })
        .strict(),
      z.object({ kind: z.literal('restoreOpening'), item: key, prior: key, reason: key }).strict(),
      z
        .object({
          kind: z.literal('settleFx'),
          item: key,
          payment: key,
          units: positive,
          currency,
          rate,
          source: key,
          date: civilDate
        })
        .strict(),
      z.object({ kind: z.literal('reverseFx'), id: key, reason: key }).strict(),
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
          currency,
          units: positive,
          rate,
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
export type Revaluation = Stamp &
  Extract<Operation, { kind: 'fx' }> & {
    voucherId: string
    adjustment: number
    base: number
    target: number
    payment?: string
    actual?: number
    carrying?: number
    reverses?: string
  }
export type PartnerProfile = Stamp & Extract<Operation, { kind: 'partner' }>
export type OpeningDetail = Stamp & Extract<Operation, { kind: 'splitOpening' | 'restoreOpening' }>
export type OperationsState = {
  terms: Term[]
  allocations: Allocation[]
  fx: Revaluation[]
  partners?: PartnerProfile[]
  openings?: OpeningDetail[]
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

/** Seed one prior synthetic month for a sample book so two-period analysis has a closed baseline. */
export function backfillDemoPeriod(book: Book, current: Period, month: string, locale: Locale): Change {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  if (!book.sample || !book.active || current.status !== 'open' || book.periods.length >= 120)
    return {
      ok: false,
      message: t('仅可在已启用的模拟账簿中补录历史期间。', 'Only active sample books can backfill a history period.')
    }
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month))
    return { ok: false, message: t('请输入有效的会计期间。', 'Enter a valid accounting period.') }
  const first = book.periods[0]
  const expectedNext = accountingMonths(month, 2)[1]
  if (book.periods.some((p) => p.id === month) || first.id !== expectedNext)
    return {
      ok: false,
      message: t('只能紧接当前最早期间补录一个月。', 'The month must immediately precede the current first period.')
    }
  const entries = (debit: number, credit: number, code: string, aux?: string, flow?: Entry['flow']): Entry => ({
    code,
    aux,
    debit,
    credit,
    flow
  })
  const source = (id: string, day: string, summary: string, evidence: string, lines: Entry[]) => ({
    id,
    date: month + '-' + day,
    summary,
    evidence: id + ' · ' + evidence,
    entries: lines,
    kind: 'regular' as const
  })
  const sources = [
    source('DEMO-10-SALE', '10', '十月模拟收入', '月结双月分析演练 · 模拟客户验收', [
      entries(600000, 0, '1122', '模拟客户'),
      entries(0, 600000, '5001')
    ]),
    source('DEMO-10-COST', '20', '十月模拟成本', '月结双月分析演练 · 模拟供应商服务', [
      entries(200000, 0, '5401'),
      entries(0, 200000, '2202', '模拟供应商')
    ]),
    source('DEMO-10-RECEIPT', '28', '十月模拟回款', '月结双月分析演练 · 模拟银行回单', [
      entries(400000, 0, '1002', undefined, 'sales'),
      entries(0, 400000, '1122', '模拟客户')
    ])
  ]
  book.periods.unshift({ id: month, status: 'open', published: false, vouchers: [], sources })
  return { ok: true, detail: t('已补录模拟期间 ' + month, 'Backfilled sample period ' + month) }
}

/** Explicitly marks an owner-controlled shared practice book before synthetic history is added. */
export function enableDemoBackfill(book: Book, current: Period, locale: Locale): Change {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  if (book.sample)
    return { ok: false, message: t('这本账簿已经启用模拟数据。', 'Synthetic practice data is already enabled.') }
  if (!book.active || current.status !== 'open')
    return {
      ok: false,
      message: t('只能在已启用且开放的期间启用模拟补录。', 'Enable synthetic history only from an active open period.')
    }
  book.sample = true
  return {
    ok: true,
    detail: t(
      '已启用模拟历史补录，请继续选择要补录的月份。',
      'Synthetic history is enabled. Choose a month to backfill.'
    )
  }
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
  opening?: string
  fx?: { currency: Revaluation['currency']; units: number }
  locked?: boolean
  age?: number
}
export const normalized = (s: string) => s.trim().normalize('NFKC').toUpperCase()
export function partnersAt(book: Book, p: Period) {
  const byName = new Map<string, PartnerProfile>()
  for (const row of book.operations?.partners ?? []) if (row.period <= p.id) byName.set(row.party, row)
  return [...byName.values()]
}
export function openingsAt(book: Book, p: Period) {
  const latest = new Map<string, OpeningDetail>()
  for (const rec of book.operations?.openings ?? []) if (rec.period <= p.id) latest.set(rec.item, rec)
  return latest
}
export const afterDays = (day: string, offset: number) => {
  const date = new Date(Date.parse(day) + offset * 86400000)
  return Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : ''
}
export function aging(rows: Item[]) {
  const buckets = [0, 30, 60, 90, 180, 365, Infinity].map((limit) => ({ limit, count: 0, amount: 0 }))
  for (const r of rows)
    if (!r.receipt && r.remaining) {
      const b = buckets.find((b) => (r.age === undefined ? b.limit === 0 : b.limit > 0 && r.age <= b.limit))!
      b.amount += r.remaining
      b.count++
    }
  return buckets
}
export function carryingPart(cny: number, units: number, take: number) {
  if (![cny, units, take].every((x) => Number.isSafeInteger(x) && x > 0) || take > units) return null
  const amount = Number((BigInt(cny) * BigInt(take) + BigInt(units) / 2n) / BigInt(units))
  return amount > 0 && (amount < cny || take === units) ? amount : null
}
export function fxAt(book: Book, p: Period) {
  const vouchers = new Map(
    book.periods
      .filter((m) => m.id <= p.id)
      .flatMap((m) => m.vouchers)
      .map((v) => [v.id, v])
  )
  const records = (book.operations?.fx ?? []).filter((f) => f.period <= p.id)
  const settled = (r: Revaluation) =>
    r.voucherId ? vouchers.get(r.voucherId)?.status === 'posted' : r.adjustment === 0
  const cancelled = new Set(records.filter((r) => r.reverses && settled(r)).map((r) => r.reverses))
  return {
    records,
    active: records.filter((r) => !r.reverses && !cancelled.has(r.id) && settled(r)),
    pending: records.filter((r) => !settled(r)),
    cancelled
  }
}
export function openItems(book: Book, p: Period) {
  const rows: Item[] = []
  if (!book.active || p.status === 'future') return { rows, valid: true, allocations: Array<Allocation>() }
  const splits = openingsAt(book, p)
  const end = Date.parse(monthEnd(p.id))
  let valid = true
  const add = (entries: Entry[], date: string, label: string, v?: Voucher) => {
    entries.forEach((e, i) => {
      if (!settlementCodes.includes(e.code) || !e.aux?.trim()) return
      const baseId = (v?.id ?? 'opening') + '#' + i
      const amount = value(e) * (e.code.startsWith('2') ? -1 : 1)
      const split = !v ? splits.get(baseId) : undefined
      const parts = split?.kind === 'splitOpening' ? split.parts : undefined
      if (parts && parts.reduce((n, r) => n + r.amount, 0) !== Math.abs(amount)) valid = false
      for (const [idx, part] of (parts ?? [{ date, amount: Math.abs(amount), ref: label }]).entries()) {
        const id = parts ? baseId + '/' + split!.id + '/' + idx : baseId
        const contracts: Term[] = []
        if (split && part.due)
          contracts.push({
            kind: 'terms',
            id,
            actor: split.actor,
            period: split.period,
            item: id,
            contract: part.ref,
            due: part.due
          })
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
          date: part.date,
          label: part.ref,
          voucherId: v?.id,
          party: e.aux!.trim(),
          code: e.code,
          opening: v ? undefined : baseId,
          receipt: amount < 0,
          amount: part.amount,
          remaining: part.amount,
          contracts,
          conflict,
          due,
          late: due ? Math.max(0, (end - Date.parse(due)) / 86400000) : undefined,
          age: v || parts ? (end - Date.parse(part.date)) / 86400000 : undefined
        })
      }
    })
  }
  add(book.opening, book.periods[0].id + '-01', '期初')
  const fx = fxAt(book, p)
  const excluded = new Set(fx.records.map((f) => f.voucherId))
  for (const m of book.periods)
    if (m.id <= p.id)
      for (const v of cashVouchers(m)) if (!excluded.has(v.id)) add(v.entries, v.date, v.source ?? v.number ?? v.id, v)
  const index = new Map(rows.map((r) => [r.id, r]))
  const vouchers = new Map(
    book.periods
      .filter((m) => m.id <= p.id)
      .flatMap((m) => m.vouchers)
      .map((v) => [v.id, v])
  )
  // A ledger adjustment only changes the residual once. Check the accounting direction,
  // effective rate and reversal relationship independently of the original request.
  for (const f of fx.records) {
    const prior = f.reverses ? fx.records.find((r) => r.id === f.reverses && !r.reverses) : undefined
    const entry = f.voucherId ? vouchers.get(f.voucherId) : undefined
    if (
      (f.reverses && (!prior || prior.adjustment !== -f.adjustment || prior.item !== f.item)) ||
      !!f.voucherId !== !!f.adjustment ||
      (f.voucherId &&
        (!entry ||
          entry.entries.length !== 2 ||
          entry.date !== f.date ||
          value(entry.entries[0]) !== f.adjustment ||
          entry.entries[1].code !== '5603' ||
          value(entry.entries[1]) !== -f.adjustment))
    )
      valid = false
  }
  const allocations = (book.operations?.allocations ?? []).filter(
    (a) => a.period <= p.id && (!a.reversal || a.reversal.period > p.id)
  )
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
  for (const f of fx.active) {
    const item = index.get(f.item)
    if (!item || item.receipt || item.remaining !== f.base || (item.fx && f.currency !== item.fx.currency)) {
      valid = false
      continue
    }
    const direction = item.code === '1122' ? 1 : -1
    const movement = f.payment ? (f.actual ?? 0) - (f.carrying ?? 0) : f.target - f.base
    const entry = vouchers.get(f.voucherId)?.entries[0]
    if (
      (entry && (entry.code !== item.code || entry.aux !== item.party)) ||
      f.adjustment !== direction * movement ||
      equivalent(f.units, f.rate) !== (f.payment ? f.actual : f.target)
    ) {
      valid = false
      continue
    }
    if (f.payment) {
      const payment = index.get(f.payment)
      if (
        !item.fx ||
        !payment?.receipt ||
        payment.code !== item.code ||
        payment.party !== item.party ||
        !f.actual ||
        !f.carrying ||
        payment.remaining < f.actual ||
        carryingPart(item.remaining, item.fx.units, f.units) !== f.carrying ||
        f.target !== item.remaining - f.carrying
      ) {
        valid = false
        continue
      }
      payment.remaining -= f.actual
      item.fx.units -= f.units
    } else {
      if (item.fx && item.fx.units !== f.units) {
        valid = false
        continue
      }
      item.amount += f.target - f.base
      item.fx = { currency: f.currency, units: f.units }
    }
    item.remaining = f.target
  }
  for (const f of fx.pending)
    for (const id of [f.item, f.payment]) if (id && index.has(id)) index.get(id)!.locked = true
  const correcting = new Set(p.vouchers.filter((v) => v.corrects && v.status !== 'posted').map((v) => v.corrects))
  for (const r of rows) if (r.voucherId && correcting.has(r.voucherId)) r.locked = true
  const conflict = !!book.subledger && !allocationBudget(activeRows(book, p), allocations).valid
  return { rows, allocations, valid: valid && !conflict, allocationConflict: conflict && valid }
}

export function operationsGuard(book: Book, p: Period, cmd: Command, locale: Locale) {
  if (!book.operations) return
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  if (cmd.type === 'post' && book.operations.fx.some((f) => cmd.ids.includes(f.voucherId)) && !openItems(book, p).valid)
    return t('汇兑依据或凭证已变更，请核对。', 'Review changed FX evidence or voucher.')
  if ((cmd.type === 'correct' || cmd.type === 'discard' || cmd.type === 'save') && cmd.id) {
    const id = cmd.id
    const fx = fxAt(book, p)
    if (
      fx.records.some((f) => f.voucherId === id) ||
      [...fx.active, ...fx.pending].some((f) => f.item.startsWith(id + '#') || f.payment?.startsWith(id + '#'))
    )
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
  return openItems(book, p).valid && !fxAt(book, p).pending.length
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
  if (
    !parsed.success ||
    !actor.trim() ||
    !book.active ||
    p.status !== 'open' ||
    p.vouchers.some((v) => v.kind === 'closing')
  )
    return fail('请核对期间、金额、日期和必填依据', 'Check period, amounts, dates and evidence.')
  const op = parsed.data.op
  const state: OperationsState = (book.operations ??= { allocations: [], terms: [], fx: [] })
  const stamp = { period: p.id, id: 'OP-' + book.revision, actor }
  const { rows, valid, allocations, allocationConflict } = openItems(book, p)
  // A pre-existing split mismatch must stay reversible even when it blocks closing.
  if (allocationConflict && op.kind !== 'reverse')
    return fail('请先撤销与业务子账分配不符的核销', 'Reverse allocations that conflict with subledger splits first')
  if (!valid && !allocationConflict) return fail('存在失效的核销依据', 'Broken settlement reference.')
  const fx = fxAt(book, p)
  if (op.kind === 'partner') {
    const all = partnersAt(book, p)
    const prior = all.find((r) => r.party === op.party)
    if (
      prior?.id !== op.prior ||
      all.some(
        (r) =>
          r.party !== op.party &&
          (normalized(r.reference) === normalized(op.reference) || normalized(r.party) === normalized(op.party))
      )
    )
      return fail('客商名称或编码已登记，或版本已变化。', 'Name or reference already used, or version changed.')
    if (
      rows.some(
        (r) =>
          r.party === op.party && op.role !== 'both' && op.role !== book.accounts.find((a) => a.code === r.code)?.aux
      )
    )
      return fail('客商角色与核算科目不一致，请选择适用角色。', 'Counterparty role conflicts with current accounts.')
    ;(state.partners ??= []).push({ ...op, ...stamp })
    return ok([op.party, op.reference, op.days].join(' · '))
  }
  if (op.kind === 'splitOpening' || op.kind === 'restoreOpening') {
    const current = rows.filter((r) => r.opening === op.item)
    const prior = openingsAt(book, p).get(op.item)
    if (!current.length || prior?.id !== op.prior || current.some((r) => r.locked || r.fx || r.amount !== r.remaining))
      return fail(
        '期初项目已变化、已核销或已调汇，请先核对。',
        'Review changed, settled or revalued opening items first.'
      )
    if (op.kind === 'splitOpening') {
      const total = current.reduce((sum, r) => sum + r.amount, 0)
      if (
        op.parts.reduce((n, i) => n + i.amount, 0) !== total ||
        new Set(op.parts.map((i) => normalized(i.ref))).size !== op.parts.length ||
        op.parts.some((i) => i.date >= book.periods[0].id + '-01' || (i.due && i.due < i.date))
      )
        return fail(
          '明细合计须与期初相等，原单号不重复，发生日在启用月前，到期日不得早于发生日。',
          'Balance opening amounts, use distinct references and check document and due dates.'
        )
    } else if (prior?.kind !== 'splitOpening') return fail('无可撤销的期初拆分。', 'No opening details to restore.')
    ;(state.openings ??= []).push({ ...op, ...stamp })
    return ok([op.item, op.kind === 'splitOpening' ? op.basis : op.reason].join(' · '))
  }
  if (
    op.kind === 'extend' ||
    op.kind === 'backfillDemo' ||
    op.kind === 'enableDemoBackfill' ||
    op.kind === 'refreshReports'
  )
    return fail('请从日历维护期间', 'Maintain the accounting calendar instead.')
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
    if ([...fx.active, ...fx.pending].some((f) => a.parts.some((x) => x.item === f.item) || f.payment === a.payment))
      return fail('请先核对并冲销关联的外币业务。', 'Reverse linked FX movements first.')
    a.reversal = { period: p.id, actor, reason: op.reason }
    return ok(t('撤销核销', 'Reversed') + ' · ' + a.id + ' · ' + op.reason)
  }
  const recordFx = (record: Revaluation, movement: Item, title: string) => {
    if (record.adjustment) {
      const draft = {
        date: record.date,
        summary: title + ' · ' + movement.party,
        evidence: [record.source, record.currency, record.rate, movement.label, record.id].join(' · '),
        entries: [
          { code: movement.code, aux: movement.party, ...side(record.adjustment) },
          { code: '5603', ...side(-record.adjustment) }
        ]
      }
      const err = validate(book, p, draft, locale)
      if (err) return { ok: false as const, message: err }
      record.voucherId = attach(draft).id
    }
    state.fx.push(record)
    return ok([title, movement.party, record.id, money(record.adjustment)].join(' · '))
  }
  if (op.kind === 'reverseFx') {
    const prior = fx.active.find((r) => r.id === op.id)
    const item = rows.find((r) => r.id === prior?.item)
    if (
      !prior ||
      !item ||
      item.locked ||
      fx.active.filter((f) => f.item === prior.item).at(-1) !== prior ||
      fx.pending.some((f) => prior.payment && prior.payment === f.payment)
    )
      return fail(
        '仅可冲销本项最近一笔生效记录，请先处理待记账凭证。',
        'Reverse the latest effective movement only. Check pending vouchers first.'
      )
    return recordFx(
      {
        ...prior,
        ...stamp,
        date: monthEnd(p.id),
        voucherId: '',
        source: op.reason,
        reverses: prior.id,
        adjustment: -prior.adjustment
      },
      item,
      t('冲销汇兑处理', 'Reverse FX')
    )
  }
  const movement = rows.find((item) => item.id === (op.kind === 'allocate' ? op.payment : op.item))
  if (
    !movement ||
    movement.remaining <= 0 ||
    movement.locked ||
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
        target.locked ||
        target.receipt ||
        target.code !== movement.code ||
        target.party !== movement.party ||
        target.remaining < part.amount ||
        left < part.amount ||
        p.vouchers.some((v) => v.corrects && v.corrects === target.voucherId && v.status !== 'posted')
      )
        return fail('科目或往来单位不符，或金额超过未清余额', 'Account, counterparty or outstanding limit mismatch.')
      if (target.fx) return fail('请在外币核算中按实际原币和本位币清偿核销。', 'Use FX settlement for foreign items.')
      left -= part.amount
    }
    if (book.subledger && !allocationBudget(activeRows(book, p), [...allocations, op]).valid)
      return fail(
        '核销须与业务子账各原单的收付、红冲或退货金额一致，请检查已分配额及待记账业务',
        'Match each subledger source and its remaining split. Check posted allocations and pending transactions.'
      )
    state.allocations.push({ ...stamp, ...op })
    return ok([movement.party, movement.label, money(movement.remaining - left), op.basis].join(' · '))
  }
  if (movement.receipt) return fail('清偿行不能设置账期或调汇', 'Choose an invoice or balance.')
  if (op.kind === 'terms' || op.kind === 'resolve') {
    if (op.due < movement.date && !(movement.opening && movement.age === undefined))
      return fail('到期日不得早于原单发生日。', 'Due date precedes the original document.')
    if (op.kind === 'resolve' && !movement.conflict) return fail('没有待确认的日期冲突', 'No date conflict.')
    if (op.kind === 'terms' && movement.contracts.some((c) => c.contract === op.contract && c.due === op.due))
      return fail('该约定已登记', 'Term already registered.')
    state.terms.push({ ...stamp, ...op })
    return ok([movement.party, op.contract, op.due].join(' · '))
  }
  if (!['1122', '2202'].includes(movement.code) || !op.date.startsWith(p.id + '-'))
    return fail('请核对应收应付科目和当前期间。', 'Check receivable or payable and current period.')
  if (book.subledger) {
    const budget = allocationBudget(activeRows(book, p), allocations)
    if (
      (op.kind === 'settleFx' && budget.payments.has(op.payment)) ||
      (budget.available.get(movement.id) ?? movement.remaining) < movement.remaining
    )
      return fail(
        '请先核对子账原单的人民币收付分配，不可重复用于调汇或外币核销',
        'Reconcile the CNY subledger split before FX processing'
      )
  }
  const direction = movement.code === '1122' ? 1 : -1
  const base = movement.remaining
  const converted = equivalent(op.units, op.rate)
  if (!converted) return fail('原币金额或汇率无效。', 'Check the foreign amount and exchange rate.')
  if (op.kind === 'settleFx') {
    const payment = rows.find((r) => r.id === op.payment)
    const carrying = movement.fx && carryingPart(base, movement.fx.units, op.units)
    const prior = fx.active.filter((f) => f.item === movement.id).at(-1)
    if (
      !payment?.receipt ||
      payment.code !== movement.code ||
      payment.party !== movement.party ||
      payment.locked ||
      converted > payment.remaining ||
      !carrying ||
      movement.fx?.currency !== op.currency ||
      op.date < payment.date ||
      op.date < movement.date ||
      (prior && prior.date > op.date)
    )
      return fail(
        '请核对同一客商、币种、原币余额、清偿可用额和生效日期。',
        'Check party, currency, open amounts, payment balance and effective date.'
      )
    return recordFx(
      {
        ...op,
        ...stamp,
        kind: 'fx',
        actual: converted,
        carrying,
        voucherId: '',
        base,
        target: base - carrying,
        adjustment: (converted - carrying) * direction
      },
      movement,
      t('结汇核销', 'FX settlement')
    )
  }
  if (
    op.date !== monthEnd(p.id) ||
    (!movement.fx && movement.remaining !== movement.amount) ||
    (movement.fx && (op.currency !== movement.fx.currency || op.units !== movement.fx.units)) ||
    fx.active.some((f) => !f.payment && f.item === movement.id && f.period === p.id)
  )
    return fail(
      '请使用月末日期和剩余原币，仅整笔未清单据可首次登记，本期不可重复调汇。',
      'Use period-end date and remaining units. First registration requires a fully open item. Revalue only once per period.'
    )
  return recordFx(
    { ...op, ...stamp, base, target: converted, voucherId: '', adjustment: (converted - base) * direction },
    movement,
    t('期末调汇', 'Period-end revaluation')
  )
}
