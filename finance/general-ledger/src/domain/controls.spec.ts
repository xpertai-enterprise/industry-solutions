import { describe, it, expect } from 'vitest'
import { execute, demoBook } from '../simulation/actions.js'
import { PracticeSession } from '../simulation/session.js'
import type { Book, Command } from './types.js'
import { checkPeriod, statement, side } from './ledger.js'
import { payTotals, priorPay } from './payroll.js'
import { management, groupMovements } from './management.js'
import { carriedTotals, effectiveFormulas } from './controls.js'
import { exampleMigration, inspectMigration, migrationDiff, migrationFile, signedTransfer } from './migration.js'
const start = '2026-11'
const fresh = () => new PracticeSession('zh-CN').add('示例服务', '核算', false, undefined, start)
function send(b: Book, ...commands: Command[]) {
  for (const c of commands) {
    const r = execute(b, b.periods.find((m) => m.status === 'open')!.id, c)
    if (!r.ok) throw Error(c.type + ' ' + r.message)
    b = r.book
  }
  return b
}
const active = (b: Book) =>
  send(b, ...[false, true].map((activate) => ({ type: 'opening' as const, entries: b.opening, activate })))
const process = (b: Book, ids: string[]) =>
  send(b, { type: 'submit', ids }, { type: 'approve', ids }, { type: 'post', ids })
function finish(b: Book, month: string) {
  if (checkPeriod(b, b.periods.find((p) => p.id === month)!).remaining.length) {
    b = send(b, { type: 'closing' })
    const ids = [b.periods.find((m) => m.id === month)!.vouchers.at(-1)!.id]
    b = send(b, { type: 'approve', ids }, { type: 'post', ids })
  }
  b = send(b, { type: 'close' })
  const result = execute(b, month, { type: 'publish' })
  if (!result.ok) throw Error(result.message)
  return result.book
}
describe('staff and payroll', () => {
  const e = { code: 'E001', name: 'Staff A', department: 'Admin', salary: 800000, start: '2026-11-01' }
  const i = {
    code: e.code,
    days: 22,
    absent: 0,
    insurance: 60000,
    housing: 40000,
    bonus: 50000,
    rate: 300,
    quick: 0,
    allowance: 500000,
    otherDeduction: 0,
    priorTaxable: 0,
    priorTax: 0
  }
  const entry: Command = { type: 'payroll', op: { kind: 'entry', input: i } }
  const accrue: Command = { type: 'payroll', op: { kind: 'accrue', date: '2026-11-30', basis: 'Simulated basis' } }
  const staff: Command = { type: 'payroll', op: { kind: 'profile', employee: e } }
  it('accepts one summary, posts only upon approval, and stores no payslip in the voucher or audit', () => {
    const b = send(active(fresh()), staff, entry)
    expect(payTotals(b.payroll!.lines)).toMatchObject({ gross: 850000, withheld: 7500, net: 742500 })
    expect(checkPeriod(b, b.periods[0]).ready).toBe(false)
    const staged = send(b, accrue)
    expect(execute(staged, start, accrue).ok).toBe(false)
    expect(execute(staged, start, entry).ok).toBe(false)
    expect(JSON.stringify([staged.logs, staged.periods, staged.subledger])).not.toContain(e.name)
    expect(statement(staged, staged.periods[0]).profit).toBe(0)
    const posted = process(staged, [staged.periods[0].vouchers[0].id])
    expect(statement(posted, posted.periods[0]).profit).toBe(-850000)
    expect(checkPeriod(posted, posted.periods[0]).ready).toBe(true)
    const next = finish(posted, start)
    expect(priorPay(next.payroll!, '2026-12', e.code)).toEqual({ priorTaxable: 250000, priorTax: 7500 })
    expect(priorPay(next.payroll!, '2027-01', e.code)).toBeUndefined()
    expect(execute(next, '2026-12', entry).ok).toBe(false)
  })
  it('preserves negative allowance carryover and blocks nonworking or incomplete staff', () => {
    const b = send(active(fresh()), staff)
    expect(execute(b, start, { type: 'payroll', op: { kind: 'entry', input: { ...i, absent: 23 } } }).ok).toBe(false)
    const low = send(b, { type: 'payroll', op: { kind: 'entry', input: { ...i, allowance: 800000 } } })
    expect(
      execute(send(low, { type: 'payroll', op: { kind: 'profile', employee: { ...e, code: 'E002' } } }), start, accrue)
        .ok
    ).toBe(false)
    const d = send(low, accrue)
    const next = finish(process(d, [d.periods[0].vouchers[0].id]), start)
    const prior = priorPay(next.payroll!, '2026-12', e.code)
    expect(prior?.priorTaxable).toBe(-50000)
    expect(
      send(next, { type: 'payroll', op: { kind: 'entry', input: { ...i, ...prior } } }).payroll?.lines.length
    ).toBe(2)
  })
})
describe('reporting controls', () => {
  it('requires balanced pre-start YTD, locks on activation and resets by year', () => {
    const c = {
      type: 'controls',
      op: {
        kind: 'prior',
        basis: 'source',
        rows: [
          { code: '5001', ...side(-120000) },
          { code: '1122', ...side(120000) }
        ]
      }
    } satisfies Command
    const b = fresh()
    expect(execute(b, start, { type: 'controls', op: { ...c.op, rows: c.op.rows.slice(1) } }).ok).toBe(false)
    const enabled = active(send(b, c))
    expect(execute(enabled, start, c).ok).toBe(false)
    expect(carriedTotals(enabled, enabled.periods[0]).find((r) => r.account.code === '5001')?.credit).toBe(120000)
    expect(statement(enabled, enabled.periods[0]).profit).toBe(0)
  })
  it('keeps project totals complete, traces formula sources and protects old months', () => {
    const b = demoBook('zh-CN')
    const journal = b.periods[1].vouchers.find((v) => v.source === 'R03')!
    const tag: Command = {
      type: 'controls',
      op: {
        kind: 'project',
        voucher: journal.id,
        line: journal.entries.findIndex((e) => e.code === '5001'),
        project: 'P1'
      }
    }
    const formula: Command = {
      type: 'controls',
      op: {
        kind: 'formula',
        name: 'contribution',
        basis: 'basis',
        terms: [
          { code: '5001', factor: -1 },
          { code: '5401', factor: -1 }
        ]
      }
    }
    const after = send(b, tag, formula)
    expect(effectiveFormulas(after, after.periods[1])[0].amount).toBe(720000)
    expect(effectiveFormulas(after, after.periods[0])).toHaveLength(0)
    const lines = management(after, after.periods[1], 'month').lines
    expect(groupMovements(lines, 'project').find((r) => r.row.project === 'P1')?.totals.profit).toBe(900000)
    expect(groupMovements(lines, 'projectDept').reduce((s, r) => s + r.totals.profit, 0)).toBe(300000)
    expect(execute(after, '2026-10', tag).ok).toBe(false)
    expect(after.periods).toEqual(b.periods)
  })
  it('creates a reviewed adjustment in the next period, not a rewrite of the signed original', () => {
    const b = send(active(fresh()), {
      type: 'save',
      draft: {
        date: start + '-03',
        summary: 'prior',
        evidence: 'abc',
        entries: [
          { code: '5603', ...side(12000) },
          { code: '2241', ...side(-12000) }
        ]
      }
    })
    const v = b.periods[0].vouchers[0]
    const closed = finish(
      send(process(b, [v.id]), {
        type: 'controls',
        op: { kind: 'project', voucher: v.id, line: 0, project: 'Original project' }
      }),
      start
    )
    const c: Command = { type: 'controls', op: { kind: 'adjust', voucher: v.id, date: '2026-12-04', reason: 'fix' } }
    const drafted = send(closed, c)
    expect(execute(drafted, '2026-12', c).ok).toBe(false)
    const draft = drafted.periods[1].vouchers[0]
    const changed = structuredClone(draft)
    changed.entries[0].credit = changed.entries[1].debit = 24000
    expect(
      execute(drafted, '2026-12', {
        type: 'save',
        id: draft.id,
        revision: draft.revision,
        draft: changed,
        submit: true
      }).ok
    ).toBe(false)
    const next = process(drafted, [draft.id])
    const all = management(next, next.periods[1], 'year')
    expect(groupMovements(all.lines, 'project').find((r) => r.row.project === 'Original project')?.totals.profit).toBe(
      0
    )
    expect(next.periods[0]).toEqual(closed.periods[0])
    expect(statement(next, next.periods[1]).profit).toBe(12000)
  })
})
describe('legacy migration', () => {
  it('rejects tampering, unexpected roles, unbalanced and duplicate sources without changing any book', () => {
    const b = fresh()
    const bytes = exampleMigration(start)
    const o = JSON.parse(bytes)
    expect(inspectMigration(b, bytes.replace('100000', '100001'), 'zh-CN').error).toBeTruthy()
    for (const change of [
      { ...o.body, approver: 'untrusted' },
      { ...o.body, opening: [{ code: '1002', ...side(30) }] },
      { ...o.body, journals: [o.body.journals[0], o.body.journals[0]] }
    ]) {
      expect(inspectMigration(b, migrationFile(change), 'zh-CN').error).toBeTruthy()
    }
    expect(b.migration).toBeUndefined()
  })
  it('migrates two months as unsigned drafts, reloads the package into an isolated book and checks signed totals', () => {
    const c: Command = { type: 'migration', op: { kind: 'stage', raw: exampleMigration(start) } }
    const run = () => {
      let b = send(fresh(), c)
      expect(execute(b, start, c).ok).toBe(false)
      b = send(b, { type: 'opening', activate: true, entries: b.opening })
      for (const [i, m] of b.periods.entries()) {
        const load: Command = { type: 'migration', op: { kind: 'load' } }
        b = send(b, load)
        expect(execute(b, m.id, load).ok).toBe(false)
        const v = b.periods[i].vouchers[0]
        expect(v.status).toBe('draft')
        expect(v.reviewer).toBeUndefined()
        b = finish(process(b, [v.id]), m.id)
        expect(migrationDiff(b, b.periods[i]).every((r) => !r.delta)).toBe(true)
        const signed = execute(b, m.id, { type: 'migration', op: { kind: 'ack', reason: 'checked' } })
        if (!signed.ok) throw Error(signed.message)
        b = signed.book
      }
      return b
    }
    const b = run(),
      copy = run()
    const exported = signedTransfer(b, b.periods[1])
    const inspected = inspectMigration(fresh(), exported, 'zh-CN')
    expect(inspected.data?.journals.length).toBe(2)
    expect(inspected.data?.checks[1].ar).toBe(40000)
    expect(exported).not.toContain(b.periods[0].reportRun!.publishedBy)
    expect(b.migration?.reviews.length).toBe(2)
    expect(statement(b, b.periods[1])).toMatchObject({ bank: 60000, ar: 40000, profit: 0 })
    expect(copy.periods.map((m) => m.reportRun?.statement)).toEqual(b.periods.map((m) => m.reportRun?.statement))
  })
})
