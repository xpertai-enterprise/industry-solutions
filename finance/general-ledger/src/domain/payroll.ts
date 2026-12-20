import { z } from 'zod'
import { monthEnd } from './book.js'
import { MAX_LINE_FEN } from './amount.js'
import { applySubledger } from './subledger.js'
import type { Book, Period, Locale, Draft, Voucher } from './types.js'

const key = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\u0000-\u001f]+$/)
const value = z.number().int().min(0).max(1000000000)
const employee = z
  .object({
    code: key.regex(/^[a-zA-Z0-9-]+$/).transform((s) => s.toUpperCase()),
    name: key,
    department: key,
    salary: value.positive(),
    start: z.string().date(),
    end: z.string().date().optional()
  })
  .strict()
const row = z
  .object({
    code: key,
    days: z.number().int().min(1).max(31),
    absent: z.number().int().min(0).max(31),
    bonus: value,
    insurance: value,
    housing: value,
    allowance: value,
    otherDeduction: value,
    rate: z.number().int().min(0).max(10000),
    quick: value,
    priorTaxable: z.number().int().safe(),
    priorTax: z.number().int().nonnegative().safe()
  })
  .strict()
const command = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('profile'), employee }).strict(),
  z.object({ kind: z.literal('entry'), input: row }).strict(),
  z.object({ kind: z.literal('remove'), code: key }).strict(),
  z.object({ kind: z.literal('accrue'), date: z.string().date(), basis: key }).strict()
])
export const payrollSchema = z.object({ type: z.literal('payroll'), op: command }).strict()
export type PayrollCommand = z.infer<typeof payrollSchema>
export type Employee = z.infer<typeof employee>
export type PayInput = z.infer<typeof row>
export type PayLine = { month: string; employee: Employee; input: PayInput }
export type PayrollState = {
  employees: Employee[]
  lines: PayLine[]
  runs: { month: string; ref: string; basis: string }[]
}
export const activeIn = (e: Employee, month: string) => e.start <= monthEnd(month) && (!e.end || e.end >= month + '-01')
export const emptyPayroll = (): PayrollState => ({ employees: [], lines: [], runs: [] })
export function paySlip(emp: Employee, i: PayInput) {
  const leave = Math.round((emp.salary * i.absent) / i.days)
  const gross = emp.salary + i.bonus - leave
  const taxable = gross - i.insurance - i.housing - i.allowance - i.otherDeduction
  const cumulative = Math.max(0, taxable + i.priorTaxable)
  const assessed =
    Number.isSafeInteger(cumulative) && Number.isInteger(i.rate)
      ? Math.max(0, Number((BigInt(cumulative) * BigInt(i.rate) + 5000n) / 10000n) - i.quick)
      : NaN
  const withheld = Math.max(0, assessed - i.priorTax)
  return { leave, gross, taxable, cumulative, assessed, withheld, net: gross - i.insurance - i.housing - withheld }
}
export function priorPay(state: PayrollState, month: string, code: string) {
  const prior = state.lines
    .filter(
      (l) =>
        l.employee.code === code &&
        l.month < month &&
        l.month.slice(0, 4) === month.slice(0, 4) &&
        state.runs.some((r) => r.month === l.month)
    )
    .sort((a, b) => a.month.localeCompare(b.month))
  if (!prior.length) return
  const first = prior[0].input
  return prior.reduce(
    (n, l) => {
      const s = paySlip(l.employee, l.input)
      return { priorTaxable: n.priorTaxable + s.taxable, priorTax: n.priorTax + s.withheld }
    },
    { priorTaxable: first.priorTaxable, priorTax: first.priorTax }
  )
}
export function payTotals(lines: PayLine[]) {
  const n = { base: 0, bonus: 0, leave: 0, insurance: 0, housing: 0, withheld: 0, net: 0, gross: 0 }
  for (const l of lines) {
    const s = paySlip(l.employee, l.input)
    n.base += l.employee.salary
    for (const k of ['bonus', 'insurance', 'housing'] as const) n[k] += l.input[k]
    for (const k of ['leave', 'withheld', 'gross', 'net'] as const) n[k] += s[k]
  }
  return n
}
export function payrollPending(book: Book, p: Period) {
  const state = book.payroll
  return !!state?.lines.some((l) => l.month === p.id) && !state.runs.some((r) => r.month === p.id)
}
export function applyPayroll(
  book: Book,
  p: Period,
  cmd: PayrollCommand,
  locale: Locale,
  actor: string,
  attach: (d: Draft) => Voucher
) {
  const fail = (cn: string, en: string) => ({ ok: false as const, message: locale === 'zh-CN' ? cn : en })
  const parsed = payrollSchema.safeParse(cmd)
  if (!parsed.success) return fail('请核对人员、金额、日期和计薪参数', 'Check employee, dates and payroll inputs.')
  const op = parsed.data.op
  const state = (book.payroll ??= emptyPayroll())
  const rows = state.lines.filter((l) => l.month === p.id)
  const done = state.runs.find((r) => r.month === p.id)
  if (done && book.subledger?.rows.some((r) => r.id === done.ref && !r.voidedBy))
    return fail('本期已登记工资汇总，不能修改原明细', 'Payroll for the month is already registered.')
  if (done) state.runs = state.runs.filter((r) => r !== done)
  if (op.kind === 'profile') {
    const e = op.employee
    const priorProfile = state.employees.find((v) => v.code === e.code)
    if (priorProfile && (priorProfile.name !== e.name || priorProfile.start !== e.start))
      return fail(
        '工号已绑定姓名和入职日期。新人员须另建工号。',
        'Employee ID is bound to name and hire date. Use a new code.'
      )
    if (
      (e.end && e.end < e.start) ||
      rows.some((l) => l.employee.code === e.code) ||
      (!state.employees.some((l) => l.code === e.code) && state.employees.length >= 500)
    )
      return fail(
        '日期不符、已达人数限制或有未结明细，请先撤下当期明细',
        'Check dates, employee limit and current payslip.'
      )
    state.employees = state.employees.filter((l) => l.code !== e.code).concat(e)
  } else if (op.kind === 'entry') {
    const i = op.input
    const e = state.employees.find((e) => e.code === i.code && activeIn(e, p.id))
    if (!e || i.absent > i.days || i.days > Number(monthEnd(p.id).slice(-2)))
      return fail('请核对在职状态和考勤天数', 'Check employment status and attendance.')
    const prior = priorPay(state, p.id, i.code)
    if (prior && (prior.priorTaxable !== i.priorTaxable || prior.priorTax !== i.priorTax))
      return fail('本年累计数据与已核算期间不符', 'Previous year-to-date values do not match.')
    const s = paySlip(e, i)
    if (!Number.isSafeInteger(s.net) || s.gross <= 0 || s.net <= 0)
      return fail('实发必须大于零，请检查考勤和扣款', 'Net pay must be positive.')
    state.lines = state.lines
      .filter((l) => l.month !== p.id || l.employee.code !== i.code)
      .concat({ month: p.id, input: i, employee: structuredClone(e) })
  } else if (op.kind === 'remove') {
    if (!rows.some((l) => l.employee.code === op.code)) return fail('找不到该工资条', 'Payslip missing.')
    state.lines = state.lines.filter((l) => l.month !== p.id || l.employee.code !== op.code)
  } else {
    const employees = state.employees.filter((e) => activeIn(e, p.id))
    if (
      !rows.length ||
      employees.length !== rows.length ||
      !employees.every((e) => rows.some((l) => l.employee.code === e.code)) ||
      op.date.slice(0, 7) !== p.id
    )
      return fail('请为所有在职人员完成明细并核对期间', 'Finish all active payslips and check the posting month.')
    const { base, bonus, leave, insurance, housing, withheld, gross } = payTotals(rows)
    if (gross > MAX_LINE_FEN) return fail('汇总金额超限', 'Amount exceeds the journal limit.')
    const added = applySubledger(
      book,
      p,
      {
        type: 'subledger',
        op: {
          kind: 'record',
          event: {
            kind: 'payroll',
            people: rows.length,
            date: op.date,
            base,
            bonus,
            leave,
            insurance,
            housing,
            withheld
          }
        }
      },
      locale,
      actor,
      attach
    )
    if (!added.ok) return added
    const source = book.subledger!.rows.at(-1)!
    state.runs.push({ month: p.id, ref: source.id, basis: op.basis })
    if (!source.voucherId) {
      const generated = applySubledger(
        book,
        p,
        { type: 'subledger', op: { kind: 'draft', id: source.id } },
        locale,
        actor,
        attach
      )
      if (!generated.ok) return generated
    }
  }
  // Never copy individual earnings or identities to public journal logs.
  return { ok: true as const, detail: [p.id, op.kind].join(' · ') }
}
