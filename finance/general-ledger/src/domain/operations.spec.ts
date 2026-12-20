import { describe, it, expect } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { PracticeSession } from '../simulation/session.js'
import type { Book, Command } from './types.js'
import { openItems, equivalent, aging, partnersAt, carryingPart, fxAt, type OperationsCommand } from './operations.js'
import { statement, checkPeriod, balances, posted, side, value } from './ledger.js'
import { openingPack, inspectPack } from './handover.js'
import { accountingMonths } from './book.js'
import { ledgerTool } from '../lib/ledger-tools.js'

const op = (op: OperationsCommand['op']): OperationsCommand => ({ type: 'operations', op })
function apply(b: Book, c: Command) {
  const r = execute(b, '2026-11', c)
  if (!r.ok) throw Error(r.message)
  return r.book
}
function applyAt(b: Book, periodId: string, c: Command) {
  const r = execute(b, periodId, c)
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

  it('backfills one prior synthetic month and closes it without reopening the signed next month', () => {
    let original = demoBook('zh-CN')
    original = applyAt(original, '2026-11', { type: 'closing' })
    const closing = original.periods[1].vouchers.at(-1)!.id
    original = applyAt(original, '2026-11', { type: 'approve', ids: [closing] })
    original = applyAt(original, '2026-11', { type: 'post', ids: [closing] })
    original = applyAt(original, '2026-11', { type: 'close' })
    original = applyAt(original, '2026-11', { type: 'publish' })
    original = applyAt(original, '2026-11', { type: 'operations', op: { kind: 'extend', months: 1 } })
    original.periods = original.periods.filter((p) => p.id !== '2026-10')
    expect(original.periods.map((p) => p.id)).toEqual(['2026-11', '2026-12'])
    expect(original.periods[0].status).toBe('closed')

    expect(execute(original, '2026-12', op({ kind: 'backfillDemo', month: '2026-13' })).ok).toBe(false)
    const rejectedMonth = execute(original, '2026-12', op({ kind: 'backfillDemo', month: '2026-09' }))
    expect(rejectedMonth.ok).toBe(false)
    const rejectedNonSample = execute(
      { ...structuredClone(original), sample: false },
      '2026-12',
      op({ kind: 'backfillDemo', month: '2026-09' })
    )
    expect(rejectedNonSample.ok).toBe(false)
    const enabled = execute(
      { ...structuredClone(original), sample: false },
      '2026-12',
      op({ kind: 'enableDemoBackfill' })
    )
    expect(enabled.ok).toBe(true)
    expect(enabled.ok && enabled.book.sample).toBe(true)

    let book = execute(original, '2026-12', op({ kind: 'backfillDemo', month: '2026-09' }))
    expect(book.ok).toBe(false)
    book = execute(original, '2026-12', op({ kind: 'backfillDemo', month: '2026-10' }))
    expect(book.ok).toBe(true)
    if (!book.ok) return
    expect(book.book.periods.map((p) => p.id)).toEqual(['2026-10', '2026-11', '2026-12'])
  })

  it('runs the backfilled month through posting, close and publication while preserving the existing signed month', () => {
    let original = demoBook('zh-CN')
    original = applyAt(original, '2026-11', { type: 'closing' })
    const existingClosing = original.periods[1].vouchers.at(-1)!.id
    original = applyAt(original, '2026-11', { type: 'approve', ids: [existingClosing] })
    original = applyAt(original, '2026-11', { type: 'post', ids: [existingClosing] })
    original = applyAt(original, '2026-11', { type: 'close' })
    original = applyAt(original, '2026-11', { type: 'publish' })
    original = applyAt(original, '2026-11', { type: 'operations', op: { kind: 'extend', months: 1 } })
    original.periods = original.periods.filter((p) => p.id !== '2026-10')
    let book = execute(original, '2026-12', op({ kind: 'backfillDemo', month: '2026-10' }))
    expect(book.ok).toBe(true)
    if (!book.ok) return
    const month = book.book.periods[0]
    expect(month.status).toBe('open')
    expect(month.sources).toHaveLength(3)
    let next = applyAt(book.book, '2026-10', { type: 'generate', sources: month.sources.map((s) => s.id) })
    const ids = next.periods[0].vouchers.map((v) => v.id)
    next = applyAt(next, '2026-10', { type: 'submit', ids })
    next = applyAt(next, '2026-10', { type: 'approve', ids })
    next = applyAt(next, '2026-10', { type: 'post', ids })
    next = applyAt(next, '2026-10', { type: 'closing' })
    const closing = next.periods[0].vouchers.at(-1)!.id
    next = applyAt(next, '2026-10', { type: 'approve', ids: [closing] })
    next = applyAt(next, '2026-10', { type: 'post', ids: [closing] })
    next = applyAt(next, '2026-10', { type: 'close' })
    expect(next.periods[0].status).toBe('closed')
    expect(next.periods[1].status).toBe('closed')
    expect(next.periods[1].published).toBe(true)
    expect(next.periods[1].closeRun?.statement.bankOpening).toBe(statement(next, next.periods[0]).bank)
    expect(next.periods[1].reportRun?.statement.bankOpening).toBe(statement(next, next.periods[0]).bank)
    const novemberArMovement = posted(next.periods[1])
      .flatMap((voucher) => voucher.entries)
      .filter((entry) => entry.code === '1122')
      .reduce((total, entry) => total + value(entry), 0)
    expect(next.periods[1].reportRun?.statement.ar).toBe(statement(next, next.periods[0]).ar + novemberArMovement)
    next = applyAt(next, '2026-10', { type: 'publish' })
    expect(next.periods[0].published).toBe(true)
    expect(next.periods[0].closeRun).toBeDefined()
    expect(next.periods[0].reportRun).toBeDefined()
    expect(next.periods[0].vouchers.every((v) => v.status === 'posted')).toBe(true)
    expect(statement(next, next.periods[0]).profit).toBe(400000)
    expect(checkPeriod(next, next.periods[0]).ready).toBe(true)
  })

  it('uses adjacent signed balances for the working-capital bridge after a historical backfill', async () => {
    let book = demoBook('zh-CN')
    book = applyAt(book, '2026-11', { type: 'closing' })
    const closing = book.periods[1].vouchers.at(-1)!.id
    book = applyAt(book, '2026-11', { type: 'approve', ids: [closing] })
    book = applyAt(book, '2026-11', { type: 'post', ids: [closing] })
    book = applyAt(book, '2026-11', { type: 'close' })
    book = applyAt(book, '2026-11', { type: 'publish' })
    book = applyAt(book, '2026-11', { type: 'operations', op: { kind: 'extend', months: 1 } })
    book.periods = book.periods.filter((p) => p.id !== '2026-10')
    let result = execute(book, '2026-12', op({ kind: 'backfillDemo', month: '2026-10' }))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    book = result.book
    const month = book.periods[0]
    book = applyAt(book, month.id, { type: 'generate', sources: month.sources.map((s) => s.id) })
    const ids = month.sources.map((s) => book.periods[0].vouchers.find((v) => v.source === s.id)!.id)
    book = applyAt(book, month.id, { type: 'submit', ids })
    book = applyAt(book, month.id, { type: 'approve', ids })
    book = applyAt(book, month.id, { type: 'post', ids })
    book = applyAt(book, month.id, { type: 'closing' })
    const transfer = book.periods[0].vouchers.at(-1)!.id
    book = applyAt(book, month.id, { type: 'approve', ids: [transfer] })
    book = applyAt(book, month.id, { type: 'post', ids: [transfer] })
    book = applyAt(book, month.id, { type: 'close' })
    const october = statement(book, book.periods[0])
    const november = statement(book, book.periods[1])
    expect(november.bankOpening).toBe(october.bank)
    const novemberArMovement = posted(book.periods[1])
      .flatMap((voucher) => voucher.entries)
      .filter((entry) => entry.code === '1122')
      .reduce((total, entry) => total + value(entry), 0)
    expect(november.ar - october.ar).toBe(novemberArMovement)
    const tool = ledgerTool('analyst', async () => [book])
    const overview = JSON.parse(await tool.invoke({ op: 'overview', period: '2026-11' }))
    expect(overview.current.openingCash).toBe((october.bank / 100).toFixed(2))
    const arAdjustment = overview.current.workingCapitalAdjustments.find(
      (row: { account: string }) => row.account === '1122'
    )
    expect(arAdjustment?.adjustment).toBe((-novemberArMovement / 100).toFixed(2))
    expect(overview.current.unexplainedByTheseAdjustments).toBe('0.00')
  })
  it('repairs stale signed snapshots from an adjacent signed period without changing journal status', () => {
    let book = demoBook('zh-CN')
    book = applyAt(book, '2026-11', { type: 'closing' })
    const closing = book.periods[1].vouchers.at(-1)!.id
    book = applyAt(book, '2026-11', { type: 'approve', ids: [closing] })
    book = applyAt(book, '2026-11', { type: 'post', ids: [closing] })
    book = applyAt(book, '2026-11', { type: 'close' })
    book = applyAt(book, '2026-11', { type: 'publish' })
    const p10 = book.periods[0]
    const p11 = book.periods[1]
    const stale = structuredClone(book)
    stale.periods[1].closeRun!.statement.bankOpening = 0
    stale.periods[1].reportRun!.statement.bankOpening = 0
    const repaired = execute(stale, '2026-11', op({ kind: 'refreshReports', from: '2026-10' }))
    expect(repaired.ok).toBe(true)
    if (!repaired.ok) return
    expect(repaired.book.periods[0].status).toBe(p10.status)
    expect(repaired.book.periods[0].published).toBe(p10.published)
    expect(repaired.book.periods[1].status).toBe(p11.status)
    expect(repaired.book.periods[1].published).toBe(p11.published)
    expect(repaired.book.periods[1].reportRun?.statement.bankOpening).toBe(statement(repaired.book, p10).bank)
    expect(repaired.book.periods[1].closeRun?.statement.bankOpening).toBe(statement(repaired.book, p10).bank)
    expect(repaired.book.logs[0].action).toBe('operations')
    expect(
      execute({ ...structuredClone(stale), sample: false }, '2026-11', op({ kind: 'refreshReports', from: '2026-10' }))
        .ok
    ).toBe(false)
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

describe('counterparties, opening charges and FX settlement', () => {
  const refuse = (b: Book, c: Command) => {
    const before = structuredClone(b)
    expect(execute(b, '2026-11', c).ok).toBe(false)
    expect(b).toEqual(before)
  }
  const postLast = (b: Book) => {
    const ids = [b.periods[1].vouchers.at(-1)!.id]
    for (const type of ['submit', 'approve', 'post'] as const) b = apply(b, { type, ids })
    return b
  }
  it('keeps versioned partner terms and opening details as-of the selected period', () => {
    let b = demoBook('zh-CN')
    const original = items(b).find((r) => r.opening)!
    const profile = {
      kind: 'partner',
      party: original.party,
      role: 'supplier',
      days: 30,
      source: 'C1',
      reference: 'V1'
    } as const
    refuse(b, op({ ...profile, role: 'customer' }))
    b = apply(b, op(profile))
    refuse(b, op({ ...profile, party: 'other', reference: 'ｖ１' }))
    refuse(b, op({ ...profile, days: 60 }))
    b = apply(b, op({ ...profile, days: 60, prior: b.operations!.partners![0].id }))
    expect(partnersAt(b, b.periods[0])).toEqual([])
    expect(partnersAt(b, b.periods[1])[0].days).toBe(60)
    const line = { ref: 'X', amount: 120000, date: '2026-09-21', due: '2026-11-26' }
    const other = { ref: 'Y', amount: 80000, date: '2026-08-01' }
    const split = (parts: (typeof other)[]) =>
      op({ kind: 'splitOpening', item: original.id, parts, basis: 'breakdown' })
    refuse(b, split([line]))
    refuse(b, split([line, { ...other, ref: 'ｘ' }]))
    refuse(b, split([line, { ...other, date: '2026-10-01' }]))
    const old = statement(b, b.periods[1])
    b = apply(b, split([line, other]))
    expect(statement(b, b.periods[1])).toEqual(old)
    expect(openItems(b, b.periods[0]).rows.find((r) => r.opening)?.age).toBeUndefined()
    const detail = items(b).filter((r) => r.opening)
    expect(detail.map((r) => [r.label, r.remaining, r.age, r.late])).toEqual([
      ['X', 120000, 70, 4],
      ['Y', 80000, 121, undefined]
    ])
    expect(aging(detail).map((r) => r.amount)).toEqual([0, 0, 0, 120000, 80000, 0, 0])
    const restore = op({
      kind: 'restoreOpening',
      item: original.id,
      prior: b.operations!.openings![0].id,
      reason: 'typo'
    })
    const payment = items(b).find((r) => r.code === original.code && r.receipt)!
    const allocated = apply(
      b,
      op({ kind: 'allocate', payment: payment.id, parts: [{ item: detail[0].id, amount: 200 }], basis: 'receipt' })
    )
    refuse(allocated, restore)
    expect(items(apply(b, restore)).find((r) => r.opening)?.remaining).toBe(200000)
  })
  it('settles a revalued receivable partially, then fully, and recovers the posted balance via a reversal', () => {
    let b = demoBook('zh-CN')
    const item = id(b, 'R03'),
      payment = id(b, 'R03-P')
    const quote = { item, currency: 'USD', source: 'Quote', date: '2026-11-30' } as const
    const d = () => items(b).find((r) => r.id === item)!
    const pay = () => items(b).find((r) => r.id === payment)!
    b = postLast(apply(b, op({ ...quote, kind: 'fx', units: 125000, rate: '7.25' })))
    const settle = { ...quote, kind: 'settleFx', payment, units: 50000, rate: '7' } as const
    refuse(b, op({ ...settle, currency: 'EUR' }))
    refuse(b, op({ ...settle, payment: id(b, 'B01') }))
    refuse(b, op({ ...settle, units: 50001 }))
    refuse(b, op({ ...settle, date: '2026-11-29' }))
    refuse(b, op({ kind: 'allocate', payment, parts: [{ item, amount: 100 }], basis: 'not FX' }))
    b = apply(b, op(settle))
    expect(d()).toMatchObject({ locked: true, remaining: 906250 })
    expect(pay()).toMatchObject({ locked: true, remaining: 350000 })
    refuse(b, op(settle))
    refuse(b, { type: 'correct', id: pay().voucherId!, reason: 'change' })
    expect(b.operations!.fx.at(-1)).toMatchObject({ actual: 350000, carrying: 362500, adjustment: -12500 })
    b = postLast(b)
    expect(d()).toMatchObject({ remaining: 543750, fx: { units: 75000 } })
    expect(pay().remaining).toBe(0)
    expect(statement(b, b.periods[1]).ar).toBe(543750)
    b = postLast(
      apply(b, {
        type: 'save',
        draft: {
          date: '2026-11-30',
          summary: 'USD',
          evidence: 'receipt 2',
          entries: [
            { code: '1002', flow: 'sales', ...side(555000) },
            { code: '1122', aux: d().party, ...side(-555000) }
          ]
        }
      })
    )
    const last = items(b)
      .filter((r) => r.receipt && r.party === d().party)
      .at(-1)!
    b = postLast(apply(b, op({ ...settle, payment: last.id, units: 75000, rate: '7.40' })))
    expect(d()).toMatchObject({ remaining: 0, fx: { units: 0 } })
    expect(statement(b, b.periods[1]).ar).toBe(0)
    expect(checkPeriod(b, b.periods[1]).ready).toBe(true)
    const records = fxAt(b, b.periods[1]).active
    refuse(b, op({ kind: 'reverseFx', id: records[0].id, reason: 'out of order' }))
    const reverse = op({ kind: 'reverseFx', id: records.at(-1)!.id, reason: 'wrong rate' })
    b = apply(b, reverse)
    refuse(b, reverse)
    b = postLast(b)
    expect(d().remaining).toBe(543750)
    expect(statement(b, b.periods[1]).ar).toBe(-11250)
    expect(items(b).find((r) => r.id === last.id)?.remaining).toBe(555000)
    refuse(b, reverse)
  })
  it('revalues only the remaining units next month and preserves prior signed balances', () => {
    let b = demoBook('zh-CN')
    const item = id(b, 'R03')
    const quote = { item, currency: 'USD', source: 'November', date: '2026-11-30' } as const
    b = postLast(apply(b, op({ ...quote, kind: 'fx', units: 125000, rate: '7.25' })))
    b = postLast(apply(b, op({ ...quote, kind: 'settleFx', payment: id(b, 'R03-P'), units: 50000, rate: '7' })))
    const broken = structuredClone(b)
    broken.operations!.fx[1].rate = '6.9'
    expect(openItems(broken, broken.periods[1]).valid).toBe(false)
    b = apply(b, op({ kind: 'extend', months: 1 }))
    b = apply(b, { type: 'closing' })
    const ids = [b.periods[1].vouchers.at(-1)!.id]
    for (const type of ['approve', 'post'] as const) b = apply(b, { type, ids })
    b = apply(apply(b, { type: 'close' }), { type: 'publish' })
    const original = b.periods[1].reportRun
    const dec = { ...quote, kind: 'fx', units: 75000, date: '2026-12-31', source: 'December', rate: '7.1' } as const
    expect(execute(b, '2026-12', op({ ...dec, units: 125000 })).ok).toBe(false)
    const command = (c: Command) => {
      const result = execute(b, '2026-12', c)
      if (!result.ok) throw Error(result.message)
      b = result.book
    }
    command(op(dec))
    for (const type of ['submit', 'approve', 'post'] as const)
      command({ type, ids: [b.periods[2].vouchers.at(-1)!.id] })
    expect(b.periods[1].reportRun).toEqual(original)
    expect(items(b).find((r) => r.id === item)?.remaining).toBe(543750)
    expect(openItems(b, b.periods[2]).rows.find((r) => r.id === item)?.remaining).toBe(532500)
    expect(statement(b, b.periods[2]).ar).toBe(532500)
  })
  it('handles an equal conversion without a journal and reverses a payable difference in the right direction', () => {
    expect(carryingPart(1000, 3, 1)).toBe(333)
    expect(carryingPart(667, 2, 1)).toBe(334)
    expect(carryingPart(333, 1, 1)).toBe(333)
    expect(carryingPart(1, 2, 1)).toBeNull()
    let b = demoBook('zh-CN')
    const bill = items(b).find((r) => r.opening)!
    const payment = items(b).find((r) => r.receipt && r.code === '2202')!
    const quote = {
      item: bill.id,
      units: 25000,
      rate: '8',
      date: '2026-11-30',
      source: 'sample',
      currency: 'EUR'
    } as const
    const n = b.periods[1].vouchers.length
    b = apply(b, op({ ...quote, kind: 'fx' }))
    expect(b.periods[1].vouchers.length).toBe(n)
    const settle = op({ ...quote, kind: 'settleFx', payment: payment.id, units: 5000, rate: '7' })
    b = apply(b, settle)
    expect(b.periods[1].vouchers.at(-1)?.entries.map((e) => [e.code, e.debit, e.credit])).toEqual([
      ['2202', 5000, 0],
      ['5603', 0, 5000]
    ])
    b = postLast(b)
    expect(items(b).find((r) => r.id === bill.id)).toMatchObject({ remaining: 160000, fx: { units: 20000 } })
  })
})
