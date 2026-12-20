import { describe, it, expect } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook, extendedChart, openingExample } from '../simulation/fixtures.js'
import {
  activeRows,
  invoiceEstimate,
  invoiceEvidence,
  billState,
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
import { matchingVouchers } from './cashbook.js'
import { openItems } from './operations.js'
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
const simpleWage = { ...wage, insurance: 0, housing: 0, withheld: 0 }
const cashPayment = {
  date,
  account: '1002',
  counter: '2211',
  category: '工资',
  summary: '工资发放',
  flow: 'staff',
  document: ' Ｐａｙ Ｏｕｔ ',
  income: 0,
  expense: 420000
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
  it('reserves pending and posted payroll receipts against cashbook recoding and links only the original', () => {
    const s = scope()
    const parent = s.record(simpleWage)
    const payment = s.record({ kind: 'pay', parent, amount: 420000, date, receipt: 'PAYOUT' })
    const before = s.bal('1002')
    s.run({ type: 'cashAdd', records: [{ ...cashPayment, counter: '5602', aux: '管理部' }] })
    const { id, revision } = s.p().cashRecords![0]
    const reject = () =>
      expect(s.tryCommand({ type: 'cashGenerate', recordIds: [id] })).toMatchObject({
        ok: false,
        message: expect.stringContaining('单据号')
      })
    reject()
    s.post(payment)
    reject()
    s.run({ type: 'cashEdit', id, revision, record: cashPayment })
    const voucherId = s.row(payment).voucherId!
    s.run({ type: 'save', draft: s.row(payment).draft! })
    const manual = s.p().vouchers.at(-1)!.id
    expect(matchingVouchers(s.book(), s.p(), s.p().cashRecords![0]).map((v) => v.id)).toEqual([voucherId])
    expect(s.tryCommand({ type: 'cashLink', id, voucherId: manual }).ok).toBe(false)
    s.run({ type: 'discard', id: manual })
    s.run({ type: 'cashLink', id, voucherId })
    expect(s.bal('1002')).toBe(before - 420000)
    expect(checkPeriod(s.book(), s.p()).checks.cashbook).toBe(true)
  })
  it('reserves cashbook-first receipts against a subledger payout and releases deleted or voided reservations', () => {
    const s = scope()
    const parent = s.record(simpleWage)
    const payout = { kind: 'pay', parent, amount: 420000, date, receipt: 'PAYOUT' } as const
    s.run({ type: 'cashAdd', records: [cashPayment] })
    const { id, revision } = s.p().cashRecords![0]
    s.refuse(payout)
    s.run({ type: 'cashDelete', id, revision })
    const pending = s.record(payout)
    s.run(s.cmd({ kind: 'void', id: pending }))
    s.run({ type: 'cashAdd', records: [cashPayment] })
    s.run({ type: 'cashGenerate', recordIds: [s.p().cashRecords![0].id] })
    s.refuse(payout)
  })
  it('does not regenerate a prior-period receipt or accept mismatched historical cash links', () => {
    const s = fresh()
    const parent = s.record({ ...simpleWage, date: oct })
    s.post(parent)
    s.post(s.record({ kind: 'pay', parent, amount: 420000, date: oct, receipt: 'PAYOUT' }))
    s.close()
    s.run({ type: 'cashAdd', records: [cashPayment] })
    const recordIds = [s.p().cashRecords![0].id]
    expect(s.tryCommand({ type: 'cashGenerate', recordIds }).ok).toBe(false)
    const record = s.p().cashRecords![0]
    s.run({ type: 'cashEdit', id: record.id, revision: record.revision, record: { ...cashPayment, document: 'NEW' } })
    s.run({ type: 'cashGenerate', recordIds })
    const ids = [s.p().cashRecords![0].voucherId!]
    s.run({ type: 'submit', ids })
    s.run({ type: 'approve', ids })
    s.run({ type: 'post', ids })
    expect(checkPeriod(s.book(), s.p()).checks.cashbook).toBe(true)
    s.p().cashRecords![0].document = 'PAYOUT'
    expect(checkPeriod(s.book(), s.p()).checks.cashbook).toBe(false)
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

describe('Subledger document, estimate, count and claim changes', () => {
  it('accepts a late invoice only against the posting that already holds its original', () => {
    const s = scope()
    const source = supplementChoices(s.book(), s.p()).find((c) => c.voucher.source === 'R03')!
    const other = s.p().vouchers.find((v) => v.source === 'W11')!
    const upload = {
      type: 'upload',
      business: 'fu-1',
      kind: 'invoice',
      data: btoa('counterpart'),
      fileName: 'invoice.txt',
      amount: 10000
    } as const
    s.run({ type: 'documents', op: upload })
    s.run({ type: 'documents', op: { type: 'review', file: 'DOC-1', approved: true, reason: 'reviewed' } })
    const assign = (voucher: string): Command => ({
      type: 'documents',
      op: { type: 'assign', file: 'DOC-1', voucher, amount: upload.amount }
    })
    const supplement = {
      kind: 'supplement',
      original: source.voucher.id,
      ref: 'FU-1',
      party: source.party,
      amount: upload.amount,
      tax: 0,
      format: 'manual',
      date
    } as const
    const matched = scope(s.book())
    s.run(assign(other.id))
    s.refuse(supplement)
    matched.run(assign(source.voucher.id))
    const id = matched.record(supplement)
    expect(matched.row(id).voucherId).toBe(source.voucher.id)
  })
  it('reuses the originals review and prevents a draft until an uploaded invoice passes', () => {
    const s = scope()
    const data = btoa('<invoice>F-001</invoice>')
    s.run({
      type: 'documents',
      op: { type: 'upload', business: 'f-001', kind: 'invoice', data, fileName: 'invoice.xml', amount: expense.amount }
    })
    const id = s.record(expense)
    expect(s.row(id).originalId).toBe('DOC-1')
    expect(JSON.stringify(s.row(id))).not.toContain(data)
    expect(invoiceEvidence(s.book(), s.row(id)).status).toBe('pending')
    expect(s.tryCommand(s.cmd({ kind: 'draft', id })).ok).toBe(false)
    s.run({ type: 'documents', op: { type: 'review', file: 'DOC-1', approved: true, reason: 'matched source' } })
    s.post(id)
    expect(invoiceEstimate(s.book(), s.p())).toEqual({ purchase: 600, sale: 0, difference: -600 })
    s.post(s.record({ kind: 'red', parent: id, date, ref: 'CR-001' }))
    expect(invoiceEstimate(s.book(), s.p()).purchase).toBe(0)
  })
  it('keeps late invoices separate from journal activity and frees only the credited amount for a return', () => {
    const s = scope()
    s.post(s.record(receipt))
    const sale = s.record({
      kind: 'sale',
      sku: receipt.sku,
      warehouse: receipt.warehouse,
      qty: 2,
      amount: 12000,
      date,
      ref: 'SO-2',
      party: 'Shop'
    })
    s.post(sale)
    const original = s.row(sale).voucherId!
    const supplement = {
      kind: 'supplement',
      ref: 'L1',
      party: 'Shop',
      amount: 8000,
      tax: 500,
      format: 'manual',
      date,
      original
    } as const
    const first = s.record(supplement)
    s.record({ ...supplement, ref: 'L2', amount: 4000, tax: 200 })
    expect(invoiceEstimate(s.book(), s.p()).sale).toBe(700)
    const returned = { kind: 'return', parent: sale, date, ref: 'RT', qty: 1 } as const
    s.refuse(returned)
    const credit = { kind: 'credit', parent: first, amount: 6000, tax: 400, ref: 'LC1', date } as const
    s.refuse({ ...credit, tax: 501 })
    const creditId = s.record(credit)
    expect(invoiceEstimate(s.book(), s.p()).sale).toBe(300)
    s.post(s.record(returned))
    expect(s.tryCommand(s.cmd({ kind: 'void', id: creditId })).ok).toBe(false)
    expect(supplementChoices(s.book(), s.p()).find((x) => x.voucher.id === original)).toBeUndefined()
    s.refuse({ ...credit, ref: 'LC2', amount: 2000, tax: 0 })
  })
  it('matches one bank movement to several expense claims and rejects duplicate or mixed-party allocations', () => {
    const s = scope()
    const first = s.record(expense)
    const second = s.record({ ...expense, ref: 'F-2' })
    const other = s.record({ ...expense, ref: 'F-3', party: 'Other' })
    for (const id of [first, second, other]) s.post(id)
    const e = {
      kind: 'settle',
      parent: first,
      ref: 'B-PAY',
      date,
      amount: 4000,
      also: [{ parent: second, amount: 6000 }]
    } as const
    s.refuse({ ...e, also: [...e.also, ...e.also] })
    s.refuse({ ...e, also: [{ parent: other, amount: 4000 }] })
    s.refuse({ ...e, also: [{ parent: second, amount: 12000 }] })
    const before = s.bal('1002')
    s.post(s.record({ ...e, also: [...e.also] }))
    expect(s.bal('1002')).toBe(before - 10000)
    expect(outstanding(s.active(), s.row(first))).toBe(6600)
    expect(outstanding(s.active(), s.row(second))).toBe(4600)
  })
  it('uses current month for an intangible, then revises only future unallocated amounts', () => {
    const s = fresh()
    const parent = s.record({
      kind: 'asset',
      category: 'intangible',
      date: oct,
      ref: 'I',
      name: 'Software',
      party: 'X',
      department: 'IT',
      months: 3,
      amount: 12000,
      residual: 0
    })
    s.post(parent)
    const change = {
      kind: 'change',
      parent,
      months: 2,
      residual: 2000,
      reason: 'usage',
      date: oct,
      ref: 'CHANGE'
    } as const
    s.refuse(change)
    s.post(s.record({ kind: 'depreciate', parent, date: oct, ref: 'A1' }))
    expect(s.bal('1702')).toBe(-4000)
    s.record(change)
    s.refuse({ ...change, ref: 'CHANGE2' })
    s.refuse({ kind: 'depreciate', parent, date: oct, ref: 'A1-X' })
    s.close()
    const move = s.record({ kind: 'transfer', parent, date, department: 'HR', ref: 'T' })
    s.post(s.record({ kind: 'depreciate', parent, date, ref: 'A2' }))
    expect(s.tryCommand(s.cmd({ kind: 'void', id: move })).ok).toBe(false)
    expect(s.bal('1702')).toBe(-7000)
    expect(assetCard(s.active(), s.row(parent))).toMatchObject({ net: 5000, department: 'HR', months: 1, term: 2 })
    s.post(s.record({ kind: 'retire', parent, date, ref: 'R' }))
    expect([s.bal('1701'), s.bal('1702'), s.bal('5711')]).toEqual([0, 0, 5000])
    s.refuse({ ...change, date, ref: 'CH3' })
  })
  it('supports gain, loss and zero variance counts without negative balances or duplicate stock', () => {
    const s = scope()
    const count = {
      kind: 'count',
      ref: 'C',
      date,
      sku: receipt.sku,
      warehouse: receipt.warehouse,
      department: 'Store',
      counted: 4,
      reason: 'signed count'
    } as const
    s.refuse(count)
    s.post(s.record({ ...receipt, amount: 12000 }))
    const id = s.record(count)
    s.refuse({ ...count, ref: 'C-1' })
    s.post(id)
    s.refuse(count)
    expect(s.bal('1405')).toBe(16000)
    const unchanged = s.record({ ...count, ref: 'C-2' })
    expect(s.tryCommand(s.cmd({ kind: 'draft', id: unchanged })).ok).toBe(false)
    s.post(s.record({ ...count, ref: 'C-3', counted: 0 }))
    expect(stockBalance(s.active(), 'p', 'Main')).toMatchObject({ quantity: 0, value: 0 })
    expect(s.bal('1405')).toBe(0)
    expect(s.summary().ready).toBe(true)
  })
  it('collects partial face and tracks only an unpaid claim until separate bank receipts are posted', () => {
    const s = scope()
    s.run({ type: 'account', account: notes })
    const parent = s.record(bill)
    s.post(parent)
    const initial = s.bal('1002')
    s.post(s.record({ kind: 'redeem', parent, date, ref: 'RC1', amount: 35000 }))
    s.refuse({ kind: 'redeem', parent, date, ref: 'RC2', amount: 65001 })
    expect(s.bal('1121')).toBe(65000)
    s.post(s.record({ kind: 'recourse', parent, date, ref: 'DS' }))
    expect(s.bal('1002')).toBe(initial + 35000)
    expect(billState(s.active(), s.row(parent))).toMatchObject({ held: 0, claim: 65000 })
    s.refuse({ kind: 'redeem', parent, date, ref: 'RC3', amount: 1 })
    s.refuse({ kind: 'recover', parent, date, ref: 'RE1', amount: 65001 })
    s.post(s.record({ kind: 'recover', parent, date, ref: 'RE1', amount: 50000 }))
    s.post(s.record({ kind: 'recover', parent, date, ref: 'RE2', amount: 15000 }))
    expect(billState(s.active(), s.row(parent))).toMatchObject({ held: 0, claim: 0, recovered: 65000 })
    expect([s.bal('1002'), s.bal('1121')]).toEqual([initial + 100000, 0])
    s.refuse({ kind: 'recover', parent, date, ref: 'RE3', amount: 1 })
  })
})

describe('Per-source allocation constraints', () => {
  function setup() {
    const s = scope()
    const sale = { ...expense, route: 'sale', amount: 100000, tax: 0, party: '领航信息' } as const
    const a = s.record({ ...sale, ref: 'SALE-A' }),
      b = s.record({ ...sale, ref: 'SALE-B' })
    s.post(a)
    s.post(b)
    const first = s.row(a).voucherId + '#0',
      second = s.row(b).voucherId + '#0'
    const source = s.record({
      kind: 'settle',
      date,
      ref: 'SPLIT',
      parent: a,
      amount: 40000,
      also: [{ parent: b, amount: 60000 }]
    })
    const receipt = s.p().vouchers.find((v) => v.source === 'R03-P')!.id + '#1'
    const other = s.p().vouchers.find((v) => v.source === 'R03')!.id + '#0'
    return { s, a, b, first, second, source, receipt, other }
  }
  const allocate = (payment: string, parts: { item: string; amount: number }[]): Command => ({
    type: 'operations',
    op: { kind: 'allocate', basis: 'proof', payment, parts }
  })
  it('honors the agreed 400/600 across partial allocations and reversals, rejecting same-party diversion', () => {
    const { s, a, b, first, second, source, other } = setup()
    s.post(source)
    const payment = s.row(source).voucherId + '#1'
    expect(s.tryCommand(allocate(payment, [{ item: first, amount: 100000 }])).ok).toBe(false)
    expect(s.tryCommand(allocate(payment, [{ item: other, amount: 1 }])).ok).toBe(false)
    s.run(
      allocate(payment, [
        { item: first, amount: 10000 },
        { item: second, amount: 30000 }
      ])
    )
    expect(s.tryCommand(allocate(payment, [{ item: first, amount: 30001 }])).ok).toBe(false)
    const next = allocate(payment, [
      { item: first, amount: 30000 },
      { item: second, amount: 30000 }
    ])
    s.run(next)
    const open = () => openItems(s.book(), s.p())
    expect(open().valid).toBe(true)
    expect(open().rows.find((r) => r.id === first)?.remaining).toBe(60000)
    expect(open().rows.find((r) => r.id === second)?.remaining).toBe(40000)
    s.run({ type: 'operations', op: { kind: 'reverse', id: open().allocations.at(-1)!.id, reason: 'retry' } })
    expect(settlementLimit(s.book(), s.p(), s.active(), s.row(a))).toBe(60000)
    s.run(next)
    expect(settlementLimit(s.book(), s.p(), s.active(), s.row(b))).toBe(40000)
  })
  it('reserves both original debts at registration, before generation, and allows independent money only on the remainder', () => {
    const { s, a, b, first, second, source, receipt } = setup()
    expect(s.tryCommand(allocate(receipt, [{ item: first, amount: 60001 }])).ok).toBe(false)
    expect(s.tryCommand(allocate(receipt, [{ item: second, amount: 40001 }])).ok).toBe(false)
    s.run(
      allocate(receipt, [
        { item: first, amount: 60000 },
        { item: second, amount: 40000 }
      ])
    )
    s.post(source)
    expect(settlementLimit(s.book(), s.p(), s.active(), s.row(a))).toBe(0)
    expect(settlementLimit(s.book(), s.p(), s.active(), s.row(b))).toBe(0)
    s.refuse({ kind: 'settle', date, ref: 'UNRELATED', parent: a, amount: 1 })
    const payment = s.row(source).voucherId + '#1'
    s.run(
      allocate(payment, [
        { item: first, amount: 40000 },
        { item: second, amount: 60000 }
      ])
    )
    expect(checkPeriod(s.book(), s.p()).ready).toBe(true)
  })
  it('blocks closing on legacy mismatches and keeps reversal available without changing the cash posting', () => {
    const { s, first, source } = setup()
    s.post(source)
    const prior = s.bal('1002')
    const payment = s.row(source).voucherId + '#1'
    s.book().operations = {
      terms: [],
      fx: [],
      allocations: [
        {
          kind: 'allocate',
          period: s.p().id,
          actor: 'Bookkeeper',
          id: 'OLD',
          basis: 'Legacy',
          payment,
          parts: [{ item: first, amount: 100000 }]
        }
      ]
    }
    expect(checkPeriod(s.book(), s.p()).checks.operations).toBe(false)
    s.run({ type: 'operations', op: { kind: 'reverse', id: 'OLD', reason: 'mismatch' } })
    expect(checkPeriod(s.book(), s.p()).checks.operations).toBe(true)
    expect(s.bal('1002')).toBe(prior)
  })
  it('ties a purchase return to its original payable and prevents using a customer clearing or a different supplier invoice', () => {
    const s = scope()
    const first = s.record({ ...receipt, party: '苏盛外包', amount: 12000 })
    s.post(first)
    const returned = s.record({ kind: 'return', ref: 'PUR-RET', parent: first, date, qty: 1 })
    s.post(returned)
    const payment = s.row(returned).voucherId + '#0'
    const wrongSupplier = s.p().vouchers.find((v) => v.source === 'C01-B')!.id + '#1'
    const ar = s.p().vouchers.find((v) => v.source === 'R03')!.id + '#0'
    const ap = s.row(first).voucherId + '#1'
    for (const item of [wrongSupplier, ar])
      expect(s.tryCommand(allocate(payment, [{ item, amount: 4000 }])).ok).toBe(false)
    s.run(allocate(payment, [{ item: ap, amount: 4000 }]))
    expect(settlementLimit(s.book(), s.p(), s.active(), s.row(first))).toBe(8000)
  })
})
