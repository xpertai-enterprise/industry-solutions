import { describe, it, expect } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook, openingExample, months } from '../simulation/fixtures.js'
import {
  bankingContext,
  bankReport,
  bankingSchema,
  bankingEvidence,
  bankingSummary,
  bankingDraftSources,
  type BankingCommand,
  type ImportRow
} from './banking.js'
import { toBase } from './banking-fx.js'
import { checkPeriod, balances, side } from './ledger.js'
import { monthEnd } from './book.js'
import type { Book, Command } from './types.js'

const [oct, nov] = months
type Op = BankingCommand['op']
const open = (period = nov, opening = 4700000, name = '测试行甲'): Op => ({
  kind: 'open',
  type: 'bank',
  code: '1002',
  currency: 'CNY',
  start: period + '-01',
  name,
  bank: '演练行',
  tail: '1234',
  opening
})
const row = (transaction: string, amount: number, index = 2, date = nov + '-20'): ImportRow => ({
  transaction,
  row: index,
  date,
  amount,
  kind: 'normal',
  currency: 'CNY',
  summary: '演练回单'
})
const receive = (...rows: ImportRow[]): Extract<Op, { kind: 'import' }> => ({
  kind: 'import',
  accountId: 'B1',
  file: '测试.csv',
  provider: 'bank',
  rows
})
function run(b: Book, cmd: Command, month = nov) {
  const result = execute(b, month, cmd)
  if (!result.ok) throw Error(cmd.type + ' ' + result.message)
  return result.book
}
function apply(b: Book, op: Op, month = nov) {
  return run(b, { type: 'banking', op }, month)
}
function reject(b: Book, op: Op, month = nov) {
  const copy = structuredClone(b)
  expect(execute(b, month, { type: 'banking', op }).ok).toBe(false)
  expect(b).toEqual(copy)
}
const context = (b: Book, idx = 1) => bankingContext(b, b.periods[idx])
const summary = (b: Book, idx = 1) => bankingSummary(b, b.periods[idx])
const match = (bankId: string, ledgerId: string, amount: number): Op => ({
  kind: 'match',
  accountId: 'B1',
  rows: [{ bankId, ledgerId, amount }]
})
const sign = (balance: number, date = monthEnd(nov)): Op => ({
  kind: 'sign',
  date,
  balance,
  note: '演练日结',
  accountId: 'B1'
})
function blank() {
  const b = createBook('practice', '测试', '主账', false)
  const park = run(b, { type: 'opening', entries: openingExample(), activate: false }, oct)
  return run(park, { type: 'opening', entries: openingExample(), activate: true }, oct)
}
function receipt(book: Book, amount: number, month = oct) {
  const b = run(
    book,
    {
      type: 'save',
      draft: {
        date: month + '-06',
        summary: '跨月收款',
        evidence: '演练回执',
        entries: [
          { code: '1002', flow: 'sales', ...side(amount) },
          { code: '1122', aux: '测试方', ...side(-amount) }
        ]
      }
    },
    month
  )
  const ids = [b.periods.find((p) => p.id === month)!.vouchers.at(-1)!.id]
  return run(run(run(b, { type: 'submit', ids }, month), { type: 'approve', ids }, month), { type: 'post', ids }, month)
}
describe('bank account reconciliation', () => {
  it('keeps retired cash boxes visible and only permits retirement cancellation within the same period', () => {
    const box = apply(
      blank(),
      {
        kind: 'open',
        type: 'cash',
        name: '出纳现金箱',
        code: '1001',
        bank: '',
        tail: '',
        currency: 'CNY',
        opening: 0,
        start: oct + '-01'
      },
      oct
    )
    const stopped = apply(box, { kind: 'retire', accountId: 'B1', date: oct + '-12' }, oct)
    reject(stopped, receive(row('A', 20, 2, oct + '-06')), oct)
    const resumed = apply(stopped, { kind: 'resume', accountId: 'B1' }, oct)
    expect(resumed.banking!.accounts[0].end).toBeUndefined()
    const signed = apply(stopped, sign(0, oct + '-12'), oct)
    const next = run(signed, { type: 'close' }, oct)
    reject(next, { kind: 'resume', accountId: 'B1' })
    expect(summary(next)).toMatchObject({ accounts: 0, ready: true })
    expect(context(next).accounts).toHaveLength(1)
    expect(summary(next, 0)).toMatchObject({ accounts: 1, ready: true })
  })
  it('requires explicit undo and reassignment after a posted correction supersedes a matched voucher', () => {
    const start = apply(receipt(blank(), 5000), open(oct, 5000000), oct)
    const original = context(start, 0).ledger[0]
    const assigned = apply(start, { kind: 'assign', accountId: 'B1', ledgerIds: [original.id] }, oct)
    const imported = apply(assigned, receive(row('A', 5000, 2, oct + '-06')), oct)
    const linked = apply(imported, match('F1.2', original.id, 5000), oct)
    let corrected = run(linked, { type: 'correct', id: original.voucherId, reason: '模拟更正' }, oct)
    const ids = corrected.periods[0].vouchers.slice(-2).map((v) => v.id)
    for (const type of ['submit', 'approve', 'post'] as const) corrected = run(corrected, { type, ids }, oct)
    expect(summary(corrected, 0)).toMatchObject({ staleMatches: 1, ready: false, unassigned: 1 })
    const reversed = apply(corrected, { kind: 'undo', accountId: 'B1', matchId: 'M1', reason: '凭证更正' }, oct)
    const updated = context(reversed, 0).ledger[0]
    expect(updated.id).not.toBe(original.id)
    const reallocated = apply(reversed, { kind: 'assign', accountId: 'B1', ledgerIds: [updated.id] }, oct)
    const matched = apply(reallocated, match('F1.2', updated.id, 5000), oct)
    expect(summary(apply(matched, sign(5005000, monthEnd(oct)), oct), 0).ready).toBe(true)
  })
  it('automatically assigns bank-origin postings and forbids using their external source elsewhere', () => {
    const start = apply(receipt(blank(), 5000), open(oct, 5000000), oct)
    const existing = context(start, 0).ledger[0]
    const assigned = apply(start, { kind: 'assign', accountId: 'B1', ledgerIds: [existing.id] }, oct)
    const imported = apply(assigned, receive(row('A', 5000, 2, oct + '-06'), row('B', 5000, 3, oct + '-06')), oct)
    let b = run(
      imported,
      {
        type: 'documents',
        op: {
          type: 'bankDraft',
          mode: 'single',
          rows: [{ id: 'F1.2', amount: 5000, fee: 0, counter: '1122', aux: '演练', flow: 'sales' }]
        }
      },
      oct
    )
    reject(b, match('F1.2', existing.id, 5000), oct)
    const ids = [b.periods[0].vouchers.at(-1)!.id]
    for (const type of ['submit', 'approve', 'post'] as const) b = run(b, { type, ids }, oct)
    const generated = context(b, 0).ledger.find((l) => l.originId === 'F1.2')!
    expect(generated.accountId).toBe('B1')
    reject(b, match('F1.3', generated.id, 5000), oct)
    const first = apply(b, match('F1.2', generated.id, 5000), oct)
    expect(summary(apply(first, match('F1.3', existing.id, 5000), oct), 0)).toMatchObject({
      unmatchedLedger: 0,
      unmatchedBank: 0
    })
  })
  it('partitions posted cash legs under separate accounts without changing the cashbook or GL', () => {
    const b = demoBook('zh-CN')
    expect(summary(b).ready).toBe(true)
    const first = apply(b, open(nov, 4000000))
    const second = apply(first, open(nov, 700000, '测试行乙'))
    expect(summary(second)).toMatchObject({ accounts: 2, unassigned: 5, unsigned: 2, ready: false })
    const [one, ...others] = context(second).ledger.map((l) => l.id)
    const assigned = apply(apply(second, { kind: 'assign', accountId: 'B1', ledgerIds: [one] }), {
      kind: 'assign',
      accountId: 'B2',
      ledgerIds: others
    })
    expect(context(assigned).mapped[0]).toMatchObject({
      allocated: 5590000,
      closing: 5590000,
      difference: 0,
      balanced: true
    })
    expect(assigned.periods).toEqual(b.periods)
    expect(balances(assigned, assigned.periods[1])).toEqual(balances(b, b.periods[1]))
    expect(checkPeriod(assigned, assigned.periods[1]).checks.banking).toBe(false)
    reject(assigned, { kind: 'assign', accountId: 'B2', ledgerIds: ['bad', one] })
    reject(assigned, open(nov, 700000, '测试行乙'))
    const revised = apply(assigned, { kind: 'opening', accountId: 'B2', opening: 690000 })
    expect(context(revised).mapped[0].difference).toBe(10000)
  })
  it('treats reclassifying a reference as a conflict, never a second bank movement', () => {
    const b = apply(demoBook('zh-CN'), open())
    const original = row('S1', 9800)
    const entry = apply(b, receive(original))
    for (const kind of ['fee', 'refund', 'reversal'] as const) {
      const second = { ...row('ｓ１', 9800, 3), kind }
      reject(b, receive(original, second))
      reject(entry, receive(row('S2', 200), second))
      reject(entry, receive({ ...second, amount: -9800 }))
    }
    expect(bankingDraftSources(entry, entry.periods[1]).map((r) => r.id)).toEqual(['F1.2'])
    const separate = apply(entry, receive({ ...row('S1-FEE', -200), kind: 'fee' }))
    expect(summary(separate)).toMatchObject({ imported: 2, duplicates: 0 })
  })
  it('rejects invalid shapes, preserves batch references, flags conflicting transactions and isolates non-CNY rows', () => {
    const b = apply(demoBook('zh-CN'), open())
    const one = row('A', 100)
    const add = receive(one, row('B', 100, 3), { ...row('C', 80, 4), currency: 'USD' })
    const imported = apply(b, add)
    expect(summary(imported)).toMatchObject({ imported: 3, unsupported: 1, duplicates: 0 })
    expect(bankingDraftSources(imported, imported.periods[1])).toHaveLength(2)
    reject(imported, { ...add, file: '重命名.csv' })
    reject(imported, receive(row('A', 101)))
    reject(imported, receive(row('D', 100), row('E', 100)))
    reject(imported, receive({ ...one, date: nov + '-31' }))
    expect(bankingSchema.safeParse({ type: 'banking', op: { ...add, actor: 'intruder' } }).success).toBe(false)
    expect(bankingSchema.safeParse({ type: 'banking', op: receive({ ...one, amount: 0 }) }).success).toBe(false)
    expect(bankingSchema.safeParse({ type: 'banking', op: receive({ ...one, amount: 1.2 }) }).success).toBe(false)
    const next = apply(
      imported,
      receive(
        row('ａ', 100),
        { ...row('D', -20, 3), kind: 'refund' },
        { ...row('E', -10, 4), kind: 'fee' },
        { ...row('F', 50, 5), kind: 'reversal' }
      )
    )
    expect(summary(next)).toMatchObject({ imported: 6, duplicates: 1 })
    expect(next.banking!.batches[1].rows[0].duplicateOf).toBe('F1.2')
    const excluded = apply(next, { kind: 'exclude', bankId: 'F1.4', accountId: 'B1', reason: '外币单独办理' })
    expect(summary(excluded).unsupported).toBe(0)
    expect(context(excluded).valid).toHaveLength(5)
    expect(JSON.stringify(bankingEvidence(excluded, excluded.periods[1]))).not.toMatch(/测试行|演练回单|测试.csv|1234/)
  })
  it('checks both allocation legs across splits, merges, partial matches, incorrect directions, and undo', () => {
    const b = apply(demoBook('zh-CN'), open())
    const all = context(b).ledger
    const assigned = apply(b, { kind: 'assign', accountId: 'B1', ledgerIds: all.map((l) => l.id) })
    const small = all.find((l) => l.amount === 350000)!.id,
      large = all.find((l) => l.amount === 1200000)!.id
    const withFile = apply(assigned, receive(row('T1', 200000), row('T2', 250000, 3)))
    const one = apply(withFile, match('F1.2', small, 180000))
    reject(one, match('F1.2', large, 20001))
    reject(one, match('F1.3', small, 170001))
    reject(one, match('F1.2', all.find((l) => l.amount < 0)!.id, 1))
    reject(one, {
      kind: 'match',
      accountId: 'B1',
      rows: [
        { bankId: 'F1.2', ledgerId: large, amount: 20000 },
        { bankId: 'F1.2', ledgerId: large, amount: 1 }
      ]
    })
    const two = apply(one, match('F1.3', small, 170000))
    const merged = apply(two, match('F1.3', large, 80000))
    expect(summary(merged)).toMatchObject({ unmatchedBank: 1, unmatchedLedger: 4 })
    expect(bankingDraftSources(merged, merged.periods[1])).toEqual([])
    reject(merged, { kind: 'exclude', accountId: 'B1', bankId: 'F1.3', reason: '重复' })
    const undo: Op = { kind: 'undo', accountId: 'B1', matchId: 'M2', reason: '误勾对' }
    const reverted = apply(merged, undo)
    expect(summary(reverted)).toMatchObject({ unmatchedBank: 2, unmatchedLedger: 5 })
    expect(reverted.banking!.matches[1].undone).toBe('误勾对')
    reject(reverted, undo)
  })
  it('rolls explained timing differences into next month without modifying the signed original', () => {
    const first = apply(receipt(blank(), 30000), open(oct, 5000000), oct)
    const line = context(first, 0).ledger[0]
    const allocated = apply(first, { kind: 'assign', accountId: 'B1', ledgerIds: [line.id] }, oct)
    const ctx = context(allocated, 0)
    const r = bankReport(ctx, ctx.active[0], monthEnd(oct))
    expect(r.snapshot.bankAdjusted).toBe(r.snapshot.ledgerAdjusted)
    expect(r.unexplained).toHaveLength(1)
    reject(allocated, sign(5000000, monthEnd(oct)), oct)
    const explained = apply(
      allocated,
      { kind: 'explain', side: 'ledger', accountId: 'B1', lineId: line.id, reason: '银行次月入账', owner: '出纳' },
      oct
    )
    reject(explained, sign(5030000, monthEnd(oct)), oct)
    const signed = apply(explained, sign(5000000, monthEnd(oct)), oct)
    expect(summary(signed, 0)).toMatchObject({ ready: true, unmatchedLedger: 1 })
    const saved = structuredClone(signed.banking!.signs[0])
    const closed = run(signed, { type: 'close' }, oct)
    const imported = apply(closed, receive(row('A', 30000)))
    const matched = apply(imported, match('F1.2', line.id, 30000))
    expect(summary(matched)).toMatchObject({ unmatchedLedger: 0, unmatchedBank: 0, unsigned: 1 })
    const next = apply(matched, sign(5030000))
    expect(summary(next).ready).toBe(true)
    expect(summary(next, 0)).toMatchObject({ ready: true, unmatchedLedger: 1 })
    expect(next.banking!.signs[0]).toEqual(saved)
    reject(next, { kind: 'undo', accountId: 'B1', matchId: 'M1', reason: '已锁定' }, oct)
  })
  it('retains versions and blocks close after a later posting changes the signed position', () => {
    const first = apply(blank(), open(oct, 5000000), oct)
    const signed = apply(first, sign(5000000, monthEnd(oct)), oct)
    expect(summary(signed, 0).ready).toBe(true)
    const later = receipt(signed, 2000)
    expect(summary(later, 0)).toMatchObject({ ready: false, unsigned: 1, unassigned: 1 })
    expect(execute(later, oct, { type: 'close' }).ok).toBe(false)
    const line = context(later, 0).ledger[0]
    const allocated = apply(later, { kind: 'assign', accountId: 'B1', ledgerIds: [line.id] }, oct)
    const file = apply(allocated, receive(row('T', 2000, 2, oct + '-05')), oct)
    const matched = apply(file, match('F1.2', line.id, 2000), oct)
    const resigned = apply(matched, sign(5002000, monthEnd(oct)), oct)
    expect(resigned.banking!.signs).toHaveLength(2)
    expect(summary(resigned, 0).ready).toBe(true)
    reject(resigned, sign(5002000, monthEnd(oct)), oct)
  })
})

describe('Original currency cash accounts', () => {
  const fx = { rate: '8.0000', source: 'Practice rate' }
  const account = open(oct, 625000)
  if (account.kind !== 'open') throw new Error('Expected an account')
  const usd: Op = { ...account, currency: 'USD', fx }
  const statement = { ...row('FX', 10000, 2, oct + '-06'), currency: 'USD', fx }
  it('rounds both signs symmetrically without binary float errors and rejects invalid precision', () => {
    expect(toBase(-1, 'USD', { ...fx, rate: '7.50000000' })).toBe(-8)
    expect(toBase(1, 'USD', { ...fx, rate: '7.49999999' })).toBe(7)
    expect(toBase(1, 'USD', { ...fx, rate: '7.499999999' })).toBeNull()
    expect(toBase(1, 'CNY', fx)).toBeNull()
  })
  it('preserves units, verifies exact conversion, categorizes and signs a statement in account currency', () => {
    const first = receipt(blank(), 80000)
    reject(first, { ...usd, fx: undefined }, oct)
    reject(first, { ...usd, fx: { ...fx, rate: '0' } }, oct)
    let b = apply(first, usd, oct)
    reject(b, receive({ ...statement, fx: undefined }), oct)
    reject(b, receive({ ...statement, fx: { ...fx, source: '  ' } }), oct)
    b = apply(b, receive(statement), oct)
    const leg = context(b, 0).ledger[0],
      id = context(b, 0).valid[0].id
    const assign = { kind: 'assign' as const, accountId: 'B1', ledgerIds: [leg.id] }
    reject(b, assign, oct)
    reject(b, { ...assign, fx: { ...fx, units: 10001 } }, oct)
    expect(bankingDraftSources(b, b.periods[0])[0]).toMatchObject({
      original: 10000,
      currency: 'USD',
      amount: 80000,
      fx
    })
    b = apply(b, { kind: 'category', accountId: 'B1', bankId: id, category: '销售收款' }, oct)
    expect(context(b, 0).valid[0].category).toBe('销售收款')
    expect(b.banking!.batches[0].rows[0].category).toBeUndefined()
    b = apply(b, { ...assign, fx: { ...fx, units: 10000 } }, oct)
    reject(b, match(id, leg.id, 80000), oct)
    b = apply(b, match(id, leg.id, 10000), oct)
    reject(b, sign(5080000, monthEnd(oct)), oct)
    b = apply(b, sign(635000, monthEnd(oct)), oct)
    expect(b.banking!.signs[0]).toMatchObject({
      currency: 'USD',
      ledger: 635000,
      baseLedger: 5080000,
      baseStatement: 5080000
    })
    expect(summary(b, 0).ready).toBe(true)
  })
  it('does not sign away a one-cent rounding gap even when all original units match', () => {
    let b = apply(receipt(blank(), 15), usd, oct)
    const rate = { rate: '7.5', source: 'demo' }
    b = apply(
      b,
      receive({ ...statement, fx: rate, amount: 1 }, { ...statement, transaction: 'FX2', fx: rate, row: 3, amount: 1 }),
      oct
    )
    const leg = context(b, 0).ledger[0]
    b = apply(b, { kind: 'assign', accountId: 'B1', ledgerIds: [leg.id], fx: { ...rate, units: 2 } }, oct)
    b = apply(b, match('F1.2', leg.id, 1), oct)
    b = apply(b, match('F1.3', leg.id, 1), oct)
    expect(bankReport(context(b, 0), b.banking!.accounts[0], monthEnd(oct))).toMatchObject({ baseGap: 1, clear: false })
    reject(b, sign(625002, monthEnd(oct)), oct)
  })
  it('posts a CNY voucher from an FX statement and recovers original units when matching', () => {
    let b = apply(apply(blank(), usd, oct), receive(statement), oct)
    const line = { id: 'F1.2', amount: 80000, fee: 0, counter: '1122', aux: '测试方', flow: 'sales' as const }
    const cmd: Command = { type: 'documents', op: { type: 'bankDraft', mode: 'single', rows: [line] } }
    expect(
      execute(b, oct, {
        type: 'documents',
        op: {
          type: 'bankDraft',
          mode: 'split',
          rows: [
            { ...line, amount: 1 },
            { ...line, amount: 79999 }
          ]
        }
      }).ok
    ).toBe(false)
    b = run(b, cmd, oct)
    const ids = b.periods[0].vouchers.map((v) => v.id)
    for (const type of ['submit', 'approve', 'post'] as const) b = run(b, { type, ids }, oct)
    const leg = context(b, 0).ledger[0]
    expect(leg).toMatchObject({ amount: 10000, base: 80000, accountId: 'B1' })
    b = apply(b, match('F1.2', leg.id, 10000), oct)
    expect(bankReport(context(b, 0), b.banking!.accounts[0], monthEnd(oct)).clear).toBe(true)
  })
})
