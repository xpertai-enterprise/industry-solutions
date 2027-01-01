import { remoteText } from './remote.locale'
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
    days: t(...remoteText.payroll.workdays),
    absent: t(...remoteText.payroll.unpaidDays),
    bonus: t(...remoteText.payroll.bonus),
    insurance: t(...remoteText.payroll.insurance),
    housing: t(...remoteText.payroll.housing),
    allowance: t(...remoteText.payroll.allowance),
    otherDeduction: t(...remoteText.payroll.otherDeductions),
    rate: t(...remoteText.payroll.taxRate),
    quick: t(...remoteText.payroll.quickDeduction),
    priorTaxable: t(...remoteText.payroll.previousTaxBase),
    priorTax: t(...remoteText.payroll.taxWithheldToDate)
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
    t(...remoteText.payroll.code),
    t(...remoteText.payroll.name),
    t(...remoteText.analysis.department),
    t(...remoteText.payroll.salary),
    spec.bonus,
    t(...remoteText.payroll.absence),
    t(...remoteText.payroll.gross),
    spec.insurance,
    spec.housing,
    t(...remoteText.payroll.taxableYtd),
    t(...remoteText.payroll.monthlyTaxWithheld),
    t(...remoteText.payroll.net)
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
          [t(...remoteText.payroll.preparedActive), rows.length + ' / ' + employees.length],
          [t(...remoteText.payroll.grossTotal), money(totals.gross)],
          [t(...remoteText.payroll.tax), money(totals.withheld)],
          [t(...remoteText.payroll.netTotal), money(totals.net)]
        ]}
      />
      <section className="gl-panel">
        <div className="gl-toolbar">
          <h2>
            {t(...remoteText.payroll.payslipsTaxWorksheet)} · {month}
          </h2>
          <Button
            variant="outline"
            size="sm"
            disabled={p.canExport === false || !rows.length}
            onClick={() => download(p, csv([labels, ...slips]), 'pay-' + month)}
          >
            {t(...remoteText.payroll.exportPayslips)}
          </Button>
        </div>
        <p>
          {t(
            ...remoteText.payroll.useFictitiousStaffSupplyTaxParametersForAnInternalEstimateNoFilingsOrEmployeeDetailsInAgentTools
          )}
        </p>
        <Grid
          labels={[...labels, ...(locked ? [] : [t(...remoteText.cashbook.actions)])]}
          rows={slips.map((s) => [
            ...s,
            ...(locked
              ? []
              : [
                  <div className="flex gap-2" key={s[0]}>
                    <Button variant="link" size="sm" onClick={() => pick(s[0])}>
                      {t(...remoteText.payroll.edit)}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void run({ type: 'payroll', op: { kind: 'remove', code: s[0] } })}
                    >
                      {t(...remoteText.payroll.remove)}
                    </Button>
                  </div>
                ])
          ])}
          empty={t(...remoteText.payroll.noPayslipsAddStaffFirst)}
        />
        {source && (
          <div className="gl-toolbar">
            <span>
              {source.ref} · {ref?.basis}
            </span>
            <Button variant="outline" onClick={() => go('subledger', 'payroll')}>
              {t(...remoteText.payroll.accrualPayment)}
            </Button>
            {source.voucherId && (
              <Button onClick={() => go('journal', source.voucherId)}>{t(...remoteText.payroll.accrualVoucher)}</Button>
            )}
            {payment?.voucherId && (
              <Button onClick={() => go('journal', payment.voucherId)}>{t(...remoteText.payroll.paymentVoucher)}</Button>
            )}
          </div>
        )}
      </section>
      {!locked && (
        <>
          <section className="gl-panel">
            <div className="gl-toolbar">
              <h2>{t(...remoteText.payroll.staffProfiles)}</h2>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setForm({
                    code: 'E001',
                    name: t(...remoteText.payroll.alexExample),
                    department: t(...remoteText.payroll.administration),
                    salary: '8000',
                    start: month + '-01',
                    end: ''
                  })
                  change({ ...initial, bonus: '500', insurance: '600', housing: '400', allowance: '5000', rate: '3' })
                  setBasis(t(...remoteText.payroll.exampleWorksheet))
                }}
              >
                {t(...remoteText.payroll.fillExample)}
              </Button>
            </div>
            <div className="grid grid-cols-2 @2xl:grid-cols-3 gap-3">
              {(Object.keys(empty) as (keyof typeof empty)[]).map((k, i) => (
                <Field
                  key={k}
                  label={i < 4 ? labels[i] : i === 4 ? t(...remoteText.payroll.start) : t(...remoteText.payroll.endOptional)}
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
                {t(...remoteText.payroll.saveProfileByCode)}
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
              <h2>{t(...remoteText.payroll.attendanceWithholding)}</h2>
              <Choose
                label={t(...remoteText.payroll.employee)}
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
                  {t(...remoteText.payroll.proratedLeaveGross)} {money(preview.gross)} ·{' '}
                  {t(...remoteText.payroll.monthlyWithheld)} {money(preview.withheld)} · {t(...remoteText.payroll.net)} {money(preview.net)}
                </p>
              )}
              <Button
                disabled={!preview || preview.net <= 0}
                onClick={() => void run({ type: 'payroll', op: { kind: 'entry', input: line } })}
              >
                {t(...remoteText.payroll.savePayslip)}
              </Button>
            </section>
          )}
          {!!rows.length && (
            <section className="gl-panel">
              <h2>{t(...remoteText.payroll.accrueAdministrativePayroll)}</h2>
              <div className="gl-toolbar">
                <Field label={t(...remoteText.payroll.accrualDate)} type="date" value={date} set={setDate} />
                <Field label={t(...remoteText.payroll.calculationBasis)} value={basis} set={setBasis} />
                <Button disabled={!basis.trim() || rows.length !== employees.length} onClick={() => ask(true)}>
                  {t(...remoteText.payroll.reviewAccrual)}
                </Button>
              </div>
            </section>
          )}
        </>
      )}
      {confirm && (
        <Confirm
          locale={locale}
          heading={t(...remoteText.payroll.confirmPayroll)}
          close={() => ask(false)}
          approve={t(...remoteText.payroll.accrueDraft)}
          action={() => void run({ type: 'payroll', op: { kind: 'accrue', date, basis } })}
        >
          {t(
            ...remoteText.payroll.administrationOnlyAnEligibleAccrualIsLinkedWithoutReposting
          )}{' '}
          {money(totals.gross)} · {basis}
        </Confirm>
      )}
    </div>
  )
}
