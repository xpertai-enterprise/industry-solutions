import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { tr, Choose, Confirm } from './shared'
import type { FinanceProps } from './view-types'
import { Field, Grid, Stats } from './operations-ui'
import { activeIn, emptyPayroll, paySlip, payTotals, priorPay, type Employee, type PayInput } from '../domain/payroll'
import { money, parseAmount, decimal } from '../domain/ledger'
import { monthEnd } from '../domain/book'
import { download } from './cashbook.forms'
import { csv } from './reports.model'

const empty = { code: '', name: '', department: '', salary: '', start: '', end: '' }
const initial = {
  days: '22',
  absent: '0',
  bonus: '0',
  insurance: '0',
  housing: '0',
  allowance: '0',
  otherDeduction: '0',
  rate: '0',
  quick: '0',
  priorTaxable: '0',
  priorTax: '0'
}
const amt = (v: string) => parseAmount(v) ?? -1
export function Payroll(p: FinanceProps) {
  const { book, period, locale, go, run } = p
  const t = tr(locale),
    state = book.payroll ?? emptyPayroll(),
    month = period.id
  const employees = state.employees.filter((e) => activeIn(e, month))
  const [form, setForm] = useState({ ...empty, start: month + '-01' })
  const [selected, select] = useState('')
  const [input, change] = useState(initial)
  const [basis, setBasis] = useState('')
  const [date, setDate] = useState(monthEnd(month))
  const [confirm, ask] = useState(false)
  const employee = employees.find((e) => e.code === selected) ?? employees[0]
  const prior = employee ? priorPay(state, month, employee.code) : undefined
  const rows = state.lines.filter((l) => l.month === month)
  const totals = payTotals(rows)
  const ref = state.runs.find((r) => r.month === month)
  const source = book.subledger?.rows.find((r) => r.id === ref?.ref)
  const payment =
    source && book.subledger?.rows.find((r) => !r.voidedBy && r.event.kind === 'pay' && r.event.parent === source.id)
  const locked =
    !!ref ||
    !book.active ||
    period.status !== 'open' ||
    period.vouchers.some((v) => v.kind === 'closing') ||
    (!!book.team?.as && !(book.team.as === 'prepare' && book.team.rights?.payroll === 'all'))
  const spec: Record<keyof typeof initial, string> = {
    days: t('应出勤日', 'Workdays'),
    absent: t('缺勤日', 'Unpaid days'),
    bonus: t('奖金', 'Bonus'),
    insurance: t('个人社保', 'Insurance'),
    housing: t('个人公积金', 'Housing'),
    allowance: t('当期减除额', 'Allowance'),
    otherDeduction: t('专项等扣除', 'Other deductions'),
    rate: t('累计适用税率 %', 'Tax rate %'),
    quick: t('速算扣除数', 'Quick deduction'),
    priorTaxable: t('此前累计计税基数', 'Previous tax base'),
    priorTax: t('此前累计已扣税', 'Tax withheld to date')
  }
  const pick = (code: string) => {
    select(code)
    const saved = rows.find((l) => l.employee.code === code)?.input
    if (!saved) {
      change(initial)
      return
    }
    const next = { ...initial }
    for (const k of Object.keys(spec) as (keyof typeof initial)[])
      next[k] = k === 'days' || k === 'absent' ? String(saved[k]) : decimal(saved[k])
    change(next)
  }
  const line: PayInput = {
    code: employee?.code ?? '',
    days: Number(input.days),
    absent: Number(input.absent),
    bonus: amt(input.bonus),
    insurance: amt(input.insurance),
    housing: amt(input.housing),
    allowance: amt(input.allowance),
    otherDeduction: amt(input.otherDeduction),
    rate: amt(input.rate),
    quick: amt(input.quick),
    priorTaxable: prior?.priorTaxable ?? amt(input.priorTaxable),
    priorTax: prior?.priorTax ?? amt(input.priorTax)
  }
  const preview = employee && line.days > 0 ? paySlip(employee, line) : undefined
  const labels = [
    t('工号', 'Code'),
    t('姓名', 'Name'),
    t('部门', 'Department'),
    t('基本工资', 'Salary'),
    spec.bonus,
    t('缺勤扣款', 'Absence'),
    t('应发', 'Gross'),
    spec.insurance,
    spec.housing,
    t('累计计税基数', 'Taxable YTD'),
    t('本月个税', 'Withheld'),
    t('实发', 'Net')
  ]
  const slips = rows.map((l) => {
    const s = paySlip(l.employee, l.input)
    return [
      l.employee.code,
      l.employee.name,
      l.employee.department,
      ...[
        l.employee.salary,
        l.input.bonus,
        s.leave,
        s.gross,
        l.input.insurance,
        l.input.housing,
        s.cumulative,
        s.withheld,
        s.net
      ].map(decimal)
    ]
  })
  const edit = (e: Employee) => setForm({ ...e, salary: decimal(e.salary), end: e.end ?? '' })
  return (
    <div className="gl-work">
      <Stats
        data={[
          [t('已核算 / 在职', 'Prepared / Active'), rows.length + ' / ' + employees.length],
          [t('应发合计', 'Gross'), money(totals.gross)],
          [t('代扣个税', 'Tax'), money(totals.withheld)],
          [t('实发合计', 'Net'), money(totals.net)]
        ]}
      />
      <section className="gl-panel">
        <div className="gl-toolbar">
          <h2>
            {t('工资条与个税底稿', 'Payslips & tax worksheet')} · {month}
          </h2>
          <Button
            variant="outline"
            size="sm"
            disabled={p.canExport === false || !rows.length}
            onClick={() => download(p, csv([labels, ...slips]), 'pay-' + month)}
          >
            {t('导出工资条', 'Export payslips')}
          </Button>
        </div>
        <p>
          {t(
            '仅用虚构人员。由经办人提供适用税率和扣除参数，系统计算累计差额，不提交申报。人员明细不进入助手工具。',
            'Use fictitious staff. Supply tax parameters for an internal estimate. No filings or employee details in agent tools.'
          )}
        </p>
        <Grid
          labels={[...labels, ...(locked ? [] : [t('操作', 'Actions')])]}
          rows={slips.map((s) => [
            ...s,
            ...(locked
              ? []
              : [
                  <div className="flex gap-2" key={s[0]}>
                    <Button variant="link" size="sm" onClick={() => pick(s[0])}>
                      {t('编辑', 'Edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void run({ type: 'payroll', op: { kind: 'remove', code: s[0] } })}
                    >
                      {t('撤下', 'Remove')}
                    </Button>
                  </div>
                ])
          ])}
          empty={t('暂未保存本期明细。请先建档。', 'No payslips. Add staff first.')}
        />
        {source && (
          <div className="gl-toolbar">
            <span>
              {source.ref} · {ref?.basis}
            </span>
            <Button variant="outline" onClick={() => go('subledger', 'payroll')}>
              {t('工资计提与发放', 'Accrual & payment')}
            </Button>
            {source.voucherId && (
              <Button onClick={() => go('journal', source.voucherId)}>{t('查看计提凭证', 'Accrual voucher')}</Button>
            )}
            {payment?.voucherId && (
              <Button onClick={() => go('journal', payment.voucherId)}>{t('查看发放凭证', 'Payment voucher')}</Button>
            )}
          </div>
        )}
      </section>
      {!locked && (
        <>
          <section className="gl-panel">
            <div className="gl-toolbar">
              <h2>{t('员工档案', 'Staff profiles')}</h2>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setForm({
                    code: 'E001',
                    name: t('许宁（模拟）', 'Alex (example)'),
                    department: t('管理部', 'Administration'),
                    salary: '8000',
                    start: month + '-01',
                    end: ''
                  })
                  change({ ...initial, bonus: '500', insurance: '600', housing: '400', allowance: '5000', rate: '3' })
                  setBasis(t('虚构薪资试算单', 'Example worksheet'))
                }}
              >
                {t('填入虚构示例', 'Fill example')}
              </Button>
            </div>
            <div className="grid grid-cols-2 @2xl:grid-cols-3 gap-3">
              {(Object.keys(empty) as (keyof typeof empty)[]).map((k, i) => (
                <Field
                  key={k}
                  label={i < 4 ? labels[i] : i === 4 ? t('入职日', 'Start') : t('离职日（选填）', 'End (optional)')}
                  type={i >= 4 ? 'date' : i === 3 ? 'money' : 'text'}
                  value={form[k]}
                  set={(v) => setForm({ ...form, [k]: v })}
                />
              ))}
            </div>
            <div className="gl-toolbar">
              <Button
                disabled={!form.code || !form.name || !form.department || amt(form.salary) <= 0}
                onClick={async () => {
                  if (
                    await run({
                      type: 'payroll',
                      op: {
                        kind: 'profile',
                        employee: { ...form, end: form.end || undefined, salary: amt(form.salary) }
                      }
                    })
                  ) {
                    select(form.code.toUpperCase())
                    setForm({ ...empty, start: month + '-01' })
                  }
                }}
              >
                {t('按工号保存档案', 'Save profile by code')}
              </Button>
              {state.employees.map((e) => (
                <Button key={e.code} size="sm" variant="outline" onClick={() => edit(e)}>
                  {e.code} · {e.name}
                </Button>
              ))}
            </div>
          </section>
          {employee && (
            <section className="gl-panel">
              <h2>{t('考勤与个税试算', 'Attendance & withholding')}</h2>
              <Choose
                label={t('选择员工', 'Employee')}
                value={employee.code}
                choices={employees.map((e) => [e.code, e.code + ' · ' + e.name + ' · ' + money(e.salary)])}
                change={pick}
              />
              <div className="grid grid-cols-2 @2xl:grid-cols-4 gap-3">
                {(Object.keys(spec) as (keyof typeof initial)[]).map((k) => {
                  const frozen = prior && (k === 'priorTaxable' || k === 'priorTax') ? decimal(prior[k]) : undefined
                  return (
                    <Field
                      key={k}
                      label={spec[k]}
                      value={frozen ?? input[k]}
                      type="money"
                      disabled={!!frozen}
                      set={(v) => change({ ...input, [k]: v })}
                    />
                  )
                })}
              </div>
              {preview && (
                <p>
                  {t('按月薪与应出勤日折算缺勤。应发', 'Prorated leave. Gross')} {money(preview.gross)} ·{' '}
                  {t('本月代扣', 'Withheld')} {money(preview.withheld)} · {t('实发', 'Net')} {money(preview.net)}
                </p>
              )}
              <Button
                disabled={!preview || preview.net <= 0}
                onClick={() => void run({ type: 'payroll', op: { kind: 'entry', input: line } })}
              >
                {t('保存本月工资条', 'Save payslip')}
              </Button>
            </section>
          )}
          {!!rows.length && (
            <section className="gl-panel">
              <h2>{t('生成管理人员薪酬计提', 'Accrue administrative payroll')}</h2>
              <div className="gl-toolbar">
                <Field label={t('计提日期', 'Accrual date')} type="date" value={date} set={setDate} />
                <Field label={t('计薪与税率依据', 'Calculation basis')} value={basis} set={setBasis} />
                <Button disabled={!basis.trim() || rows.length !== employees.length} onClick={() => ask(true)}>
                  {t('核对计提', 'Review accrual')}
                </Button>
              </div>
            </section>
          )}
        </>
      )}
      {confirm && (
        <Confirm
          locale={locale}
          heading={t('确认本月工资明细？', 'Confirm payroll?')}
          close={() => ask(false)}
          approve={t('汇总并制证', 'Accrue & draft')}
          action={() => void run({ type: 'payroll', op: { kind: 'accrue', date, basis } })}
        >
          {t(
            '将按管理费用汇总。已有符合条件的计提会直接关联，未匹配时不重复生成。',
            'Administration only. An eligible accrual is linked without reposting.'
          )}{' '}
          {money(totals.gross)} · {basis}
        </Confirm>
      )}
    </div>
  )
}
