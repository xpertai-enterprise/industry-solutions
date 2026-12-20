import { z } from 'zod'
import type { Book, Period, Locale, Draft, Voucher, Entry } from './types.js'
import { bankingDraftSources } from './banking.js'
import { registeredMovements } from './documents-origins.js'
import { side, validate } from './ledger.js'
import { MAX_LINE_FEN } from './amount.js'
import { nativePart, toBase } from './banking-fx.js'
const fen = z.number().int().min(0).max(MAX_LINE_FEN)
const text = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .refine((s) => !s.includes('\0'))
const allocation = z
  .object({
    id: text(160),
    counter: text(8),
    aux: text(240).optional(),
    flow: z.enum([
      'sales',
      'otherIn',
      'investIn',
      'financeIn',
      'vendor',
      'staff',
      'otherOut',
      'investOut',
      'financeOut'
    ]),
    amount: fen.positive(),
    fee: fen
  })
  .strict()
export const bankDraftSchema = z
  .object({
    type: z.literal('bankDraft'),
    mode: z.enum(['single', 'merge', 'split']),
    rows: z.array(allocation).min(1).max(100)
  })
  .strict()
export type BankDraft = z.infer<typeof bankDraftSchema>
export type DraftRun = {
  id: string
  period: string
  mode: BankDraft['mode']
  actor: string
  cancelled?: boolean
  items: { source: string; voucher: string; amount: number; fee: number; cancelled?: boolean }[]
}
type Result = { ok: false; message: string } | { ok: true; detail: string }
type DraftUnit = { draft: Draft; source: string; amount: number; fee: number }
export function planVouchers(
  book: Book,
  period: Period,
  op: BankDraft,
  locale: Locale
): { ok: true; plans: DraftUnit[][] } | { ok: false; message: string } {
  const fail = (zh: string, en: string) => ({ ok: false as const, message: locale === 'zh-CN' ? zh : en })
  const sources = new Map(bankingDraftSources(book, period).map((r) => [r.id, r]))
  const registered = registeredMovements(period)
  const totals = new Map<string, number>()
  const accounts = new Set<string>()
  const units: DraftUnit[] = []
  for (const row of op.rows) {
    const source = sources.get(row.id)
    if (!source || period.vouchers.some((v) => v.bankOrigins?.some((origin) => origin.id === row.id)))
      return fail(
        '流水已制证、已核对或不可用，请刷新后核对。',
        'Movement already used or unavailable. Refresh to review.'
      )
    if (registered(source))
      return fail(
        '交易号、资金科目、日期和收支金额已对应日记账或业务单据，请核对已有登记并在银行对账勾对。',
        'Reference, cash account, date and amount match a cashbook entry or source. Review the existing record and reconcile it instead.'
      )
    const counter = book.accounts.find((a) => a.code === row.counter)
    if (!counter || counter.cash || (!counter.aux && row.aux))
      return fail('请核对非资金对方科目和辅助项。', 'Choose a non-cash counter account with the correct dimension.')
    accounts.add(source.accountId)
    totals.set(row.id, (totals.get(row.id) ?? 0) + row.amount)
    const amount = source.amount > 0 ? row.amount : -row.amount
    const settlement = amount + row.fee
    if (
      !Number.isSafeInteger(settlement) ||
      Math.abs(settlement) > MAX_LINE_FEN ||
      Math.sign(settlement) !== Math.sign(amount)
    )
      return fail(
        '付款手续费须小于本笔支出，结算金额不得超限。',
        'Fees must be smaller than the payment. Check the settlement amount.'
      )
    const entries: Entry[] = [
      { code: source.code, flow: row.flow, ...side(amount) },
      { code: row.counter, aux: row.aux, ...side(-settlement) }
    ]
    if (row.fee) entries.push({ code: '5603', ...side(row.fee), memo: locale === 'zh-CN' ? '银行手续费' : 'Bank fee' })
    const draft: Draft = {
      date: source.date,
      summary: source.summary || source.transaction,
      evidence: source.transaction,
      entries
    }
    const problem = validate(book, period, draft, locale)
    if (problem) return { ok: false, message: problem }
    units.push({ source: row.id, draft, amount, fee: row.fee })
  }
  if (accounts.size !== 1) return fail('请选择同一账户的流水。', 'Use one bank account per batch.')
  if (op.mode === 'split' && units.length) {
    const source = sources.get(units[0].source)!
    const parts = units.map((u) => nativePart(u.amount, source.amount, source.original))
    if (
      source.currency !== 'CNY' &&
      (parts.reduce((a, b) => a + b, 0) !== source.original ||
        parts.some((part, i) => toBase(part, source.currency, source.fx) !== units[i].amount))
    )
      return fail('拆分金额无法逐行核回原币，请调整人民币分配', 'Split amounts must reconcile in both currencies')
  }
  if (
    op.mode === 'split'
      ? totals.size !== 1 || units.length < 2
      : units.length !== totals.size || (op.mode === 'merge' && units.length < 2)
  )
    return fail(
      '合并至少两笔不同流水，拆分须为一笔流水的两笔以上分配。',
      'Merge at least two different movements or split one into several amounts.'
    )
  for (const [id, total] of totals)
    if (total !== Math.abs(sources.get(id)!.amount))
      return fail('分配金额合计须等于流水实际收支。', 'Allocated amounts must equal the original movement.')
  if (op.mode === 'merge' && new Set(units.map((u) => Math.sign(u.amount))).size !== 1)
    return fail('合并制证须选择同方向的流水。', 'Merge receipts and payments separately.')
  return { ok: true, plans: op.mode === 'merge' ? [units] : units.map((unit) => [unit]) }
}
export function mergedDraft(units: DraftUnit[], locale: Locale): Draft {
  if (units.length === 1) return units[0].draft
  const date = units
    .map((u) => u.draft.date)
    .sort()
    .at(-1)!
  const evidence = units.map((u) => u.draft.evidence).join(' / ')
  return {
    date,
    summary: locale === 'zh-CN' ? '合并银行流水 ' + units.length + ' 笔' : 'Bank movements · ' + units.length,
    evidence,
    entries: units.flatMap(({ draft }) => draft.entries.map((e) => ({ ...e, memo: e.memo || draft.summary })))
  }
}
export function addBankDrafts(
  book: Book,
  period: Period,
  op: BankDraft,
  locale: Locale,
  actor: string,
  attach: (draft: Draft) => Voucher,
  runs: DraftRun[]
): Result {
  const plan = planVouchers(book, period, op, locale)
  if (!plan.ok) return plan
  const drafts = plan.plans.map((units) => mergedDraft(units, locale))
  for (const d of drafts) {
    if (d.evidence.length > 4000 || d.summary.length > 1000 || d.entries.some((e) => (e.memo?.length ?? 0) > 1000))
      return {
        ok: false,
        message: locale === 'zh-CN' ? '合并依据过长，请减小批次。' : 'Evidence too long. Use smaller batches.'
      }
    const error = validate(book, period, d, locale)
    if (error) return { ok: false, message: error }
  }
  const run: DraftRun = { id: 'BATCH-' + (runs.length + 1), period: period.id, mode: op.mode, actor, items: [] }
  for (const [i, draft] of drafts.entries()) {
    const voucher = attach(draft)
    voucher.bankOrigins = plan.plans[i].map(({ source, amount }) => ({ id: source, amount }))
    for (const { source, amount, fee } of plan.plans[i]) run.items.push({ source, voucher: voucher.id, amount, fee })
  }
  runs.push(run)
  return { ok: true, detail: run.id + ' · ' + drafts.length }
}
