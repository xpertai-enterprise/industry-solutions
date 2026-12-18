import { describe, it, expect } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook, extendedChart, openingExample } from '../simulation/fixtures.js'
import {
  activeRows,
  assetCard,
  settlementLimit,
  outstanding,
  recordStatus,
  stockBalance,
  subledgerSummary,
  subledgerSchema,
  supplementChoices,
  type SubledgerCommand,
  type SubledgerEvent
} from './subledger.js'
import { balances, checkPeriod, statement } from './ledger.js'
import type { Book, Command } from './types.js'

function scope(seed: Book = demoBook('zh-CN')) {
  let b = seed
  const p = () => b.periods.find((x) => x.status === 'open')!
  const tryCommand = (c: Command) => execute(b, p().id, c)
  const run = (c: Command) => {
    const x = tryCommand(c)
    if (!x.ok) throw Error(x.message)
    b = JSON.parse(JSON.stringify(x.book))
  }
  const cmd = (op: SubledgerCommand['op']): Command => ({ type: 'subledger', op })
  const record = (event: SubledgerEvent) => {
    run(cmd({ kind: 'record', event }))
    return b.subledger!.rows.at(-1)!.id
  }
  const refuse = (event: SubledgerEvent) => expect(tryCommand(cmd({ kind: 'record', event })).ok).toBe(false)
  const row = (id: string) => b.subledger!.rows.find((x) => x.id === id)!
  const post = (id: string) => {
    run(cmd({ kind: 'draft', id }))
    const ids = [row(id).voucherId!]
    run({ type: 'submit', ids })
    run({ type: 'approve', ids })
    run({ type: 'post', ids })
  }
  const close = () => {
    if (checkPeriod(b, p()).remaining.length) {
      run({ type: 'closing' })
      const ids = [p().vouchers.at(-1)!.id]
      run({ type: 'approve', ids })
      run({ type: 'post', ids })
    }
    run({ type: 'close' })
  }
  return {
    book: () => b,
    p,
    run,
    tryCommand,
    cmd,
    record,
    refuse,
    row,
    post,
    close,
    summary: () => subledgerSummary(b, p()),
    bal: (code: string) => balances(b, p()).find((x) => x.account.code === code)!.closing,
    statement: () => statement(b, p()),
    active: () => activeRows(b, p())
  }
}
function fresh() {
  const b = createBook('blank', 'Sample', 'Book', false)
  b.accounts = structuredClone(extendedChart)
  const s = scope(b)
  s.run({ type: 'opening', entries: openingExample(), activate: false })
  s.run({ type: 'opening', entries: openingExample(), activate: true })
  return s
}
const date = '2026-11-30'
const oct = '2026-10-25'
const expense = {
  kind: 'invoice',
  date,
  ref: 'F-001',
  party: 'M',
  department: 'D',
  route: 'expense',
  amount: 10600,
  tax: 600,
  format: 'xml'
} as const
const wage = {
  kind: 'payroll',
  date,
  people: 3,
  base: 400000,
  bonus: 20000,
  leave: 0,
  insurance: 30000,
  housing: 20000,
  withheld: 2500
} as const
const receipt = {
  kind: 'receipt',
  date,
  ref: 'IN-1',
  party: 'Factory',
  amount: 10001,
  sku: 'P',
  warehouse: 'Main',
  qty: 3,
  order: 'PO',
  ordered: 5
} as const
const bill = {
  kind: 'bill',
  ref: 'BILL-1',
  date: '2026-11-21',
  due: '2026-11-30',
  party: '领航信息',
  amount: 100000
} as const
const notes = { code: '1121', name: '应收票据', category: 'asset' } as const
describe('Subledger records and journal boundaries', () => {
  it('keeps an existing book untouched, rejects fabricated journal lines, bad dates and payroll details', () => {
    const s = scope()
    expect(s.summary()).toMatchObject({ ready: true, total: 0 })
    for (const e of [
      { ...expense, date: '2026-11-31' },
      { ...expense, amount: 11.5 },
      { ...expense, entries: [] },
      { ...wage, employee: 'x' },
      { ...wage, people: 2.1 }
    ]) {
      expect(subledgerSchema.safeParse({ type: 'subledger', op: { kind: 'record', event: e } }).success).toBe(false)
    }
    s.refuse({ ...expense, date: oct })
    expect(s.book().subledger).toBeUndefined()
  })
  it('rejects duplicate numbers across case and formats and blocks close until a reviewed and posted journal exists', () => {
    const s = scope()
    const id = s.record(expense)
    s.refuse({ ...expense, ref: 'ｆ-001', format: 'manual' })
    expect(s.tryCommand({ type: 'closing' }).ok).toBe(false)
    s.run(s.cmd({ kind: 'draft', id }))
    expect(s.tryCommand(s.cmd({ kind: 'draft', id })).ok).toBe(false)
    const v = s.p().vouchers.at(-1)!
    expect(v.status).toBe('draft')
    expect(s.tryCommand({ type: 'discard', id: v.id }).ok).toBe(false)
    expect(s.tryCommand({ type: 'save', id: v.id, revision: v.revision, draft: { ...v, date: '2026-11-29' } }).ok).toBe(
      false
    )
    s.run({ type: 'submit', ids: [v.id] })
    expect(s.tryCommand(s.cmd({ kind: 'void', id })).ok).toBe(false)
    s.run({ type: 'reject', ids: [v.id], reason: 'Check' })
    s.run(s.cmd({ kind: 'void', id }))
    expect(s.p().vouchers).toHaveLength(10)
    expect(s.summary().ready).toBe(true)
    const next = s.record(expense)
    s.post(next)
    expect(s.bal('2241')).toBe(-10600)
    expect(s.summary()).toMatchObject({ ready: true, total: 1, posted: 1 })
    expect(JSON.stringify(s.summary())).not.toContain('F-001')
    const linked = s.row(next).voucherId!
    expect(s.tryCommand({ type: 'correct', id: linked, reason: 'test' }).ok).toBe(false)
    expect(s.tryCommand(s.cmd({ kind: 'void', id: next })).ok).toBe(false)
    const part = s.record({ kind: 'settle', parent: next, amount: 5000, ref: 'P1', date })
    s.post(part)
    expect(outstanding(s.active(), s.row(next))).toBe(5600)
    s.refuse({ kind: 'settle', parent: next, amount: 5601, ref: 'P2', date })
    s.refuse({ kind: 'red', parent: next, ref: 'RD1', date })
  })
  it('records an invoiced sale and its full credit once, with no pretended cash', () => {
    const s = scope(),
      prior = s.statement()
    const parent = s.record({ ...expense, route: 'sale' })
    s.post(parent)
    expect(s.statement().revenue).toBe(prior.revenue + 10000)
    expect(s.bal('2221')).toBe(-600)
    s.post(s.record({ kind: 'red', parent, date, ref: 'RED1' }))
    s.refuse({ kind: 'red', parent, date, ref: 'RED2' })
    expect(s.statement()).toEqual(prior)
  })
  it('allows split supplemental invoices from last month without a second revenue posting', () => {
    const s = scope()
    const old = s.statement()
    const item = supplementChoices(s.book(), s.p()).find((c) => c.voucher.source === 'R01')!
    const e = {
      kind: 'supplement',
      original: item.voucher.id,
      ref: 'FU-1',
      party: item.party,
      amount: 450000,
      tax: 0,
      format: 'json',
      date
    } as const
    const id = s.record(e)
    expect(s.tryCommand(s.cmd({ kind: 'draft', id })).ok).toBe(false)
    s.refuse({ ...e, ref: 'FU-2', amount: 250001 })
    s.record({ ...e, ref: 'FU-2', amount: 250000 })
    expect(s.summary()).toMatchObject({ linked: 2, ready: true })
    expect(s.statement()).toEqual(old)
  })
  it('links existing payroll, rejects duplicate accrual and checks actual payout against deductions', () => {
    const s = scope()
    s.refuse({ ...wage, base: 390000 })
    const parent = s.record(wage)
    expect(recordStatus(s.book(), s.row(parent))).toBe('linked')
    s.refuse(wage)
    s.refuse({ kind: 'pay', parent, amount: 420000, date, receipt: 'PAY1' })
    s.post(s.record({ kind: 'pay', parent, amount: 367500, date, receipt: 'PAY1' }))
    expect(s.bal('2211')).toBe(0)
    expect(s.bal('2221')).toBe(-2500)
    expect(s.bal('2241')).toBe(-50000)
    s.refuse({ kind: 'pay', parent, amount: 367500, date, receipt: 'PAY2' })
    expect(JSON.stringify(s.summary())).not.toContain('367500')
  })
  it('accrues a new payroll with no employee field then pays in another period', () => {
    const s = fresh()
    const parent = s.record({ ...wage, date: oct })
    s.post(parent)
    expect(s.bal('2211')).toBe(-420000)
    s.close()
    s.post(s.record({ kind: 'pay', parent, date, receipt: 'PAY2', amount: 367500 }))
    expect(s.bal('2211')).toBe(0)
  })
  it('tracks fixed asset cost, transfer, straight-line charge, net book value and retirement', () => {
    const s = fresh()
    const parent = s.record({
      kind: 'asset',
      date: oct,
      ref: 'FA1',
      name: 'Workstation',
      party: 'P',
      department: 'A',
      months: 3,
      amount: 10001,
      residual: 100
    })
    s.post(parent)
    s.refuse({ kind: 'depreciate', date: oct, parent, ref: 'CHG1' })
    s.close()
    s.record({ kind: 'transfer', date, parent, ref: 'TA', department: 'B' })
    s.post(s.record({ kind: 'depreciate', date, parent, ref: 'CHG1' }))
    expect(s.bal('1602')).toBe(-3300)
    expect(assetCard(s.active(), s.row(parent))).toMatchObject({ department: 'B', net: 6701 })
    s.refuse({ kind: 'depreciate', date, parent, ref: 'CHG2' })
    s.post(s.record({ kind: 'retire', date, parent, ref: 'DISP' }))
    expect([s.bal('1601'), s.bal('1602'), s.bal('5711')]).toEqual([0, 0, 6701])
    s.refuse({ kind: 'transfer', date, parent, ref: 'TB', department: 'C' })
  })
  it('enforces ordered quantities, moving cost, previous posting, returns and exact final cents', () => {
    const s = scope()
    const one = s.record(receipt)
    const two = { ...receipt, ref: 'IN-2', qty: 2, amount: 1099 }
    s.refuse(two)
    s.post(one)
    s.refuse({ ...two, qty: 3 })
    s.post(s.record(two))
    const sale = {
      kind: 'sale',
      ref: 'SO-1',
      sku: 'P',
      party: 'Customer',
      amount: 5555,
      qty: 2,
      warehouse: 'Main',
      date
    } as const
    s.refuse({ ...sale, qty: 6 })
    const parent = s.record(sale)
    s.post(parent)
    expect(s.bal('1405')).toBe(6660)
    s.post(s.record({ kind: 'return', parent, ref: 'RET1', qty: 1, date }))
    s.post(s.record({ kind: 'return', parent, ref: 'RET2', qty: 1, date }))
    s.refuse({ kind: 'return', parent, ref: 'RET3', qty: 1, date })
    expect(stockBalance(s.active(), 'p', 'MAIN')).toMatchObject({ quantity: 5, value: 11100 })
    expect(s.bal('1405')).toBe(11100)
    expect(outstanding(s.active(), s.row(parent))).toBe(0)
  })
  it('reserves available receivables, never books unredeemed paper as cash and requires net plus fee to tie', () => {
    const s = scope()
    s.refuse(bill)
    s.run({ type: 'account', account: notes })
    s.refuse({ ...bill, date: '2026-11-01' })
    const parent = s.record(bill)
    s.refuse({ ...bill, amount: 450001, ref: 'BILL-2' })
    const before = s.bal('1002')
    s.post(parent)
    expect(s.bal('1002')).toBe(before)
    const event = {
      kind: 'discount',
      parent,
      ref: 'DIS1',
      date: '2026-11-28',
      amount: 98000,
      fee: 2000,
      nonRecourse: true
    } as const
    s.refuse({ ...event, fee: 1000 })
    s.post(s.record(event))
    expect([s.bal('1002'), s.bal('5603'), s.bal('1121')]).toEqual([before + 98000, 2000, 0])
    s.refuse({ kind: 'redeem', date, parent, ref: 'RC-1', amount: 100000 })
  })
  it('deducts external allocations without charging the same settlement twice', () => {
    const s = scope()
    const parent = s.record({ ...expense, route: 'sale', amount: 100000, party: '领航信息' })
    s.post(parent)
    const item = s.row(parent).voucherId + '#0'
    const ref = s.p().vouchers.find((v) => v.source === 'R03-P')!.id
    s.run({
      type: 'operations',
      op: { kind: 'allocate', payment: ref + '#1', parts: [{ item, amount: 50000 }], basis: 'test' }
    })
    s.refuse({ kind: 'settle', date, ref: 'BB', parent, amount: 51000 })
    const child = s.record({ kind: 'settle', date, ref: 'BB', parent, amount: 10000 })
    s.post(child)
    s.run({
      type: 'operations',
      op: { kind: 'allocate', payment: s.row(child).voucherId + '#1', parts: [{ item, amount: 10000 }], basis: 'test' }
    })
    expect(settlementLimit(s.book(), s.p(), s.active(), s.row(parent))).toBe(40000)
  })
  it('supports maturity, endorsement and dishonor without double collection', () => {
    for (const kind of ['redeem', 'endorse', 'recourse'] as const) {
      const s = scope()
      s.run({ type: 'account', account: notes })
      const before = s.bal('1002')
      const parent = s.record(bill)
      s.post(parent)
      const ref = 'END'
      s.refuse({ kind: 'redeem', date: '2026-11-27', ref, parent, amount: 100000 })
      s.post(
        s.record(
          kind === 'redeem'
            ? { kind, date, ref, parent, amount: 100000 }
            : kind === 'endorse'
              ? { kind, date: '2026-11-27', ref, parent, supplier: '苏盛外包' }
              : { kind, date, ref, parent }
        )
      )
      expect(s.bal('1121')).toBe(0)
      expect(s.bal('1002') - before).toBe(kind === 'redeem' ? 100000 : 0)
    }
  })
})
