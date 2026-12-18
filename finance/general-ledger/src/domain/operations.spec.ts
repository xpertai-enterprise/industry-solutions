import { describe, it, expect } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { PracticeSession } from '../simulation/session.js'
import type { Book, Command } from './types.js'
import { openItems, equivalent, type OperationsCommand } from './operations.js'
import { statement, checkPeriod, balances, side } from './ledger.js'
import { openingPack, inspectPack } from './handover.js'
import { accountingMonths } from './book.js'

const op = (op: OperationsCommand['op']): OperationsCommand => ({ type: 'operations', op })
function apply(b: Book, c: Command) {
  const r = execute(b, '2026-11', c)
  if (!r.ok) throw Error(r.message)
  return r.book
}
const items = (b: Book) => openItems(b, b.periods[1]).rows
const id = (b: Book, label: string) => items(b).find((x) => x.label === label)!.id
describe('settlement register', () => {
  it('splits a cross-month payment without touching GL; prevents overspend, wrong party, duplicate lines and stale corrections', () => {
    const b = demoBook('zh-CN')
    const payment = id(b, 'B01')
    const first = { item: id(b, 'R01'), amount: 700000 },
      second = { item: id(b, 'R02'), amount: 500000 }
    const clear = (parts: (typeof first)[]) => op({ kind: 'allocate', payment, basis: 'receipt', parts })
    for (const bad of [
      [first, first],
      [{ ...first, amount: 700001 }],
      [{ item: id(b, 'R03'), amount: 1 }],
      [{ item: id(b, 'P10'), amount: 1 }],
      []
    ]) {
      expect(execute(b, '2026-11', clear(bad)).ok).toBe(false)
    }
    const a = apply(b, clear([first, second]))
    expect(items(a).find((i) => i.id === payment)?.remaining).toBe(0)
    expect(openItems(a, a.periods[0]).rows.find((x) => x.label === 'R01')?.remaining).toBe(700000)
    expect(execute(a, '2026-11', clear([second])).ok).toBe(false)
    expect(execute(a, '2026-11', { type: 'correct', id: payment.split('#')[0], reason: 'wrong' }).ok).toBe(false)
    expect(statement(a, a.periods[1])).toEqual(statement(b, b.periods[1]))
    const undone = apply(a, op({ kind: 'reverse', id: a.operations!.allocations[0].id, reason: 'wrong batch' }))
    expect(items(undone).find((x) => x.id === payment)?.remaining).toBe(1200000)
    expect(undone.operations?.allocations[0].reversal?.reason).toBe('wrong batch')
  })
  it('keeps contract conflicts separate from aging and allocates a partial receipt', () => {
    let b = demoBook('zh-CN')
    const item = id(b, 'R03')
    b = apply(
      b,
      op({ kind: 'allocate', payment: id(b, 'R03-P'), parts: [{ item, amount: 350000 }], basis: 'contract' })
    )
    const debt = () => items(b).find((x) => x.id === item)!
    expect(debt().remaining).toBe(550000)
    expect(debt().late).toBeUndefined()
    b = apply(b, op({ kind: 'terms', item, due: '2026-11-25', contract: 'A' }))
    expect(debt().late).toBe(5)
    b = apply(b, op({ kind: 'terms', item, due: '2026-12-26', contract: 'B' }))
    expect(debt().late).toBeUndefined()
    expect(debt().conflict).toBe(true)
    b = apply(b, op({ kind: 'resolve', item, due: '2026-12-26', contract: 'B', reason: 'signed copy' }))
    expect(debt().late).toBe(0)
  })
  it('rounds at the fen, prevents repeat FX and tracks a real draft until posted', () => {
    expect(equivalent(1, '1.5')).toBe(2)
    expect(equivalent(100, '1e3')).toBeNull()
    let b = demoBook('zh-CN')
    const item = id(b, 'R03')
    const change = op({
      kind: 'fx',
      item,
      units: 125000,
      currency: 'USD',
      rate: '7.25',
      date: '2026-11-30',
      source: 'example'
    })
    b = apply(b, change)
    expect(b.operations?.fx[0].adjustment).toBe(6250)
    expect(execute(b, '2026-11', change).ok).toBe(false)
    const ids = [b.operations!.fx[0].voucherId]
    expect(checkPeriod(b, b.periods[1]).ready).toBe(false)
    expect(execute(b, '2026-11', { type: 'discard', id: ids[0] }).ok).toBe(false)
    for (const type of ['submit', 'approve', 'post'] as const) b = apply(b, { type, ids })
    expect(checkPeriod(b, b.periods[1]).ready).toBe(true)
    expect(items(b).find((x) => x.id === item)?.amount).toBe(906250)
    expect(statement(b, b.periods[1]).ar).toBe(556250)
  })
})
describe('accounting calendar & balance transfer', () => {
  it('opens any permitted calendar, including a leap year, rolls forward and preserves a signed close', () => {
    expect(accountingMonths('2027-12', 3)).toEqual(['2027-12', '2028-01', '2028-02'])
    expect(() => accountingMonths('9999-12', 2)).toThrow()
    const original = demoBook('zh-CN')
    const a = apply(original, op({ kind: 'extend', months: 3 }))
    expect(a.periods.map((p) => p.id).slice(-3)).toEqual(['2026-12', '2027-01', '2027-02'])
    expect(a.periods[0].reportRun).toEqual(original.periods[0].reportRun)
    expect(execute(a, '2026-11', op({ kind: 'extend', months: 13 })).ok).toBe(false)
  })
  it('accepts a signed trial into an empty adjacent opening only, verifies checksum and never imports approvals', () => {
    const s = new PracticeSession('zh-CN')
    const raw = openingPack(s.initial, s.initial.periods[0])
    expect(() => openingPack(s.initial, s.initial.periods[1])).toThrow()
    const b = s.add('transfer', 'trial', false, undefined, '2026-11')
    const restored = inspectPack(raw, b, 'zh-CN')
    expect(restored.error).toBeUndefined()
    const broken = JSON.parse(raw)
    broken.body.entries[0].debit++
    expect(inspectPack(JSON.stringify(broken), b, 'zh-CN').error).toBeTruthy()
    expect(inspectPack(raw, s.add('future', 'test', false, undefined, '2027-01'), 'zh-CN').error).toBeTruthy()
    const parked = apply(b, { type: 'opening', activate: false, entries: restored.body!.entries })
    expect(parked.active).toBe(false)
    expect(openItems(parked, parked.periods[0]).rows).toHaveLength(0)
    expect(openItems(s.initial, s.initial.periods[1]).rows.length).toBeGreaterThan(0)
    const active = apply(parked, { type: 'opening', activate: true, entries: parked.opening })
    expect(statement(active, active.periods[0]).bank).toBe(4700000)
    expect(active.periods[0].vouchers.length).toBe(0)
  })
})

describe('period controls', () => {
  it('withdraws rejected revaluation with evidence, releases the source and never withdraws a posted batch', () => {
    let b = demoBook('zh-CN')
    const change = op({
      kind: 'fx',
      item: id(b, 'R03'),
      units: 125000,
      currency: 'USD',
      rate: '7.25',
      date: '2026-11-30',
      source: 'quoted'
    })
    b = apply(b, change)
    const original = b.operations!.fx[0]
    const ids = [original.voucherId]
    const withdraw = op({ kind: 'withdrawFx', id: original.id, reason: 'mistyped price' })
    b = apply(b, { type: 'submit', ids })
    expect(execute(b, '2026-11', withdraw).ok).toBe(false)
    b = apply(b, { type: 'reject', ids, reason: 'price mismatch' })
    b = apply(b, withdraw)
    expect(b.operations!.withdrawals?.[0].reason).toBe('mistyped price')
    expect(b.periods[1].vouchers.find((v) => v.id === ids[0])).toBeUndefined()
    expect(checkPeriod(b, b.periods[1]).ready).toBe(true)
    b = apply(b, change)
    const next = b.operations!.fx[0]
    for (const type of ['submit', 'approve', 'post'] as const) b = apply(b, { type, ids: [next.voucherId] })
    expect(execute(b, '2026-11', op({ kind: 'withdrawFx', id: next.id, reason: 'wrong' })).ok).toBe(false)
  })
  it.each([120000, -120000, 0])('rolls annual income into retained earnings at December close (%s fen)', (amount) => {
    let b = new PracticeSession('zh-CN').add('跨年', '主账', false, undefined, '2027-12')
    const applyDec = (cmd: Command) => {
      const result = execute(b, '2027-12', cmd)
      if (!result.ok) throw Error(cmd.type + ': ' + result.message)
      b = result.book
    }
    const entries = [
      { code: '3103', ...side(-30000) },
      { code: '1122', aux: '客户', ...side(30000) }
    ]
    for (const activate of [false, true]) applyDec({ type: 'opening', activate, entries })
    if (amount) {
      applyDec({
        type: 'save',
        draft: {
          date: '2027-12-05',
          summary: 'December service',
          evidence: 'December reference',
          entries:
            amount > 0
              ? [
                  { code: '1122', aux: '客户', ...side(amount) },
                  { code: '5001', ...side(-amount) }
                ]
              : [
                  { code: '5602', aux: '部门', ...side(-amount) },
                  { code: '2211', ...side(amount) }
                ]
        },
        submit: true
      })
      for (const type of ['approve', 'post'] as const) applyDec({ type, ids: [b.periods[0].vouchers[0].id] })
    }
    expect(openItems(b, b.periods[1]).rows).toEqual([])
    applyDec({ type: 'closing' })
    for (const type of ['approve', 'post'] as const) applyDec({ type, ids: [b.periods[0].vouchers.at(-1)!.id] })
    expect(checkPeriod(b, b.periods[0]).ready).toBe(true)
    applyDec({ type: 'close' })
    applyDec({ type: 'publish' })
    expect(b.periods[0].reportRun?.statement.profit).toBe(amount)
    const next = balances(b, b.periods[1])
    expect(next.find((r) => r.account.code === '3103')?.opening).toBe(0)
    expect(next.find((r) => r.account.code === '3104')?.opening).toBe(-(30000 + amount))
    expect(openItems(b, b.periods[1]).rows[0].date).toBe('2027-12-01')
  })
})
