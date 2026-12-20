import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook, months } from '../simulation/fixtures.js'
import { checkPeriod } from './ledger.js'
import { openItems } from './operations.js'
import {
  exampleMigration,
  inspectMigration,
  migrationDiff,
  migrationFile,
  signedTransfer,
  type MigrationState
} from './migration.js'
import type { Book, Command } from './types.js'

const fresh = () => createBook('new', 'New', 'Transfer', false)
const [oct, nov] = months
function run(book: Book, month: string, ...commands: Command[]) {
  for (const cmd of commands) {
    const result = execute(book, month, cmd)
    if (!result.ok) throw Error(cmd.type + ' ' + result.message)
    book = result.book
  }
  return book
}
function post(book: Book, month: string, ids: string[]) {
  return run(book, month, { type: 'submit', ids }, { type: 'approve', ids }, { type: 'post', ids })
}
function finish(book: Book, month: string) {
  const period = () => book.periods.find((p) => p.id === month)!
  if (checkPeriod(book, period()).remaining.length) {
    book = run(book, month, { type: 'closing' })
    const ids = [period().vouchers.at(-1)!.id]
    book = run(book, month, { type: 'approve', ids }, { type: 'post', ids })
  }
  book = run(book, month, { type: 'close' }, { type: 'publish' })
  if (!book.migration) return book
  expect(migrationDiff(book, period()).every((d) => d.delta === 0)).toBe(true)
  return run(book, month, { type: 'migration', op: { kind: 'ack', reason: 'matched' } })
}
const loadMonth: Command = { type: 'migration', op: { kind: 'load' } }
function load(raw: string) {
  const book = run(fresh(), oct, { type: 'migration', op: { kind: 'stage', raw } })
  return run(book, oct, { type: 'opening', activate: true, entries: book.opening }, loadMonth)
}
function november(raw: string) {
  const b = load(raw)
  return run(
    finish(
      post(
        b,
        oct,
        b.periods[0].vouchers.map((v) => v.id)
      ),
      oct
    ),
    nov,
    loadMonth
  )
}
function complete(b: Book) {
  return finish(
    post(
      b,
      nov,
      b.periods[1].vouchers.map((v) => v.id)
    ),
    nov
  )
}
const open = (b: Book) => openItems(b, b.periods[1])
const projection = (b: Book) =>
  open(b).rows.map((r) => [r.date, r.party, r.code, r.amount, r.receipt, r.remaining, r.fx])
function body(raw: string): MigrationState['data'] {
  return JSON.parse(raw).body
}
function withFx() {
  let b = demoBook('zh-CN')
  const item = (label: string) => open(b).rows.find((r) => r.label === label)!.id
  b = run(
    b,
    nov,
    {
      type: 'operations',
      op: { kind: 'allocate', payment: item('B01'), parts: [{ item: item('R01'), amount: 700000 }], basis: 'bank' }
    },
    {
      type: 'operations',
      op: {
        kind: 'splitOpening',
        item: 'opening#1',
        parts: [
          { ref: 'A', amount: 100000, date: '2026-08-10' },
          { ref: 'B', amount: 100000, date: '2026-09-09' }
        ],
        basis: 'opening'
      }
    }
  )
  b = run(b, nov, {
    type: 'operations',
    op: { kind: 'allocate', payment: item('B00'), parts: [{ item: item('B'), amount: 90000 }], basis: 'payment' }
  })
  const common = { item: item('R03'), currency: 'USD', date: '2026-11-30', source: 'quote' } as const
  b = run(b, nov, { type: 'operations', op: { ...common, kind: 'fx', rate: '7.25', units: 125000 } })
  b = post(b, nov, [b.periods[1].vouchers.at(-1)!.id])
  b = run(b, nov, {
    type: 'operations',
    op: { ...common, kind: 'settleFx', payment: item('R03-P'), rate: '7', units: 50000 }
  })
  return post(b, nov, [b.periods[1].vouchers.at(-1)!.id])
}

describe('migration journal fidelity', () => {
  it('rejects member staging and signed exports independent of the owner UI', () => {
    const b = fresh()
    b.team = { as: 'prepare', members: [] }
    expect(execute(b, oct, { type: 'migration', op: { kind: 'stage', raw: exampleMigration(oct) } }).ok).toBe(false)
    const sample = demoBook('zh-CN')
    sample.team = b.team
    expect(() => signedTransfer(sample, sample.periods[0])).toThrow()
  })
  it('applies a zero-difference FX declaration exactly once in a month without vouchers', () => {
    const opening = [
      { code: '1122', aux: 'Buyer', debit: 70000, credit: 0 },
      { code: '3001', debit: 0, credit: 70000 }
    ]
    let b = run(
      fresh(),
      oct,
      { type: 'opening', entries: opening, activate: false },
      { type: 'opening', entries: opening, activate: true },
      {
        type: 'operations',
        op: {
          kind: 'fx',
          item: 'opening#0',
          currency: 'USD',
          rate: '7',
          units: 10000,
          date: '2026-10-31',
          source: 'rate'
        }
      }
    )
    b = finish(b, oct)
    const copy = load(signedTransfer(b, b.periods[0]))
    expect(copy.periods[0].vouchers).toHaveLength(0)
    expect(openItems(copy, copy.periods[0]).rows[0].fx).toEqual({ currency: 'USD', units: 10000 })
    expect(execute(copy, oct, loadMonth).ok).toBe(false)
    expect(finish(copy, oct).operations!.fx).toHaveLength(1)
  })
  it('preserves an allocation in its original month and removes it on a later reversal', () => {
    const opening = [
      { code: '1122', aux: 'Buyer', debit: 70000, credit: 0 },
      { code: '3001', debit: 0, credit: 70000 }
    ]
    let b = run(
      fresh(),
      oct,
      { type: 'opening', entries: opening, activate: false },
      { type: 'opening', entries: opening, activate: true },
      {
        type: 'save',
        draft: {
          date: oct + '-10',
          summary: 'Cash',
          evidence: 'Receipt',
          entries: [
            { code: '1002', flow: 'sales', debit: 70000, credit: 0 },
            { code: '1122', aux: 'Buyer', debit: 0, credit: 70000 }
          ]
        }
      }
    )
    const id = b.periods[0].vouchers[0].id
    b = finish(
      run(post(b, oct, [id]), oct, {
        type: 'operations',
        op: { kind: 'allocate', payment: id + '#1', parts: [{ item: 'opening#0', amount: 70000 }], basis: 'receipt' }
      }),
      oct
    )
    b = finish(
      run(b, nov, {
        type: 'operations',
        op: { kind: 'reverse', id: b.operations!.allocations[0].id, reason: 'misapplied' }
      }),
      nov
    )
    const copy = november(signedTransfer(b, b.periods[1]))
    expect(openItems(copy, copy.periods[0]).rows.map((r) => r.remaining)).toEqual([0, 0])
    expect(open(copy).rows.map((r) => r.remaining)).toEqual([70000, 70000])
    expect(finish(copy, nov).migration!.reviews).toHaveLength(2)
  })
  it('rejects a new party even if the trial balance, AR and cash totals would be identical', () => {
    const b = load(exampleMigration(oct))
    const v = b.periods[0].vouchers[0]
    for (const draft of [
      { ...v, entries: v.entries.map((e) => (e.aux ? { ...e, aux: '其他客户' } : e)) },
      { ...v, evidence: 'other' },
      { ...v, date: oct + '-01' },
      { ...v, entries: [...v.entries].reverse() }
    ]) {
      expect(execute(b, oct, { type: 'save', id: v.id, revision: 1, draft, submit: true }).ok).toBe(false)
    }
    expect(execute(b, oct, { type: 'save', draft: v }).ok).toBe(false)
    expect(v.entries[0].aux).toBe('模拟客户')
    const damaged = structuredClone(b)
    damaged.periods[0].vouchers[0].entries[0].aux = 'other'
    expect(execute(damaged, oct, { type: 'submit', ids: [v.id] }).ok).toBe(false)
    const clean = complete(november(exampleMigration(oct)))
    expect(clean.migration!.reviews).toHaveLength(2)
  })
  it('transfers all three journals of a correction and retains only the effective payable in aging', () => {
    const original = finish(demoBook('zh-CN'), nov)
    const raw = signedTransfer(original, original.periods[1])
    const draft = november(raw)
    const [mirror, replacement] = draft.periods[1].vouchers.filter((v) => v.corrects)
    expect(mirror.corrects).toBe(replacement.corrects)
    expect(mirror.corrects).toBeTruthy()
    const migrated = complete(draft)
    expect(projection(migrated)).toEqual(projection(original))
    expect(open(migrated).rows.filter((r) => r.code === '2202')).toHaveLength(6)
    expect(migrated.migration!.reviews).toHaveLength(2)
  })
  it('rejects missing, circular, wrong-month and incorrect mirror references during preflight', () => {
    const b = finish(demoBook('zh-CN'), nov)
    const raw = signedTransfer(b, b.periods[1])
    for (const mistake of ['missing', 'cycle', 'other', 'amount', 'orphan']) {
      const data = body(raw)
      const mirror = data.journals.find((j) => j.kind === 'reversal')!
      const replacement = data.journals.find((j) => j.kind === 'replacement')!
      if (mistake === 'missing') mirror.corrects = 'X'
      if (mistake === 'cycle') mirror.corrects = replacement.corrects = replacement.ref
      if (mistake === 'other') mirror.date = replacement.date = oct + '-20'
      if (mistake === 'amount')
        mirror.entries.forEach((e) => {
          if (e.debit) e.debit++
          else e.credit++
        })
      if (mistake === 'orphan') data.journals.splice(data.journals.indexOf(replacement), 1)
      expect(inspectMigration(fresh(), migrationFile(data), 'en-US').error).toBeTruthy()
    }
  })
  it('replays opening splits, allocations and foreign settlement exactly once against posted journals', () => {
    const original = finish(withFx(), nov)
    const raw = signedTransfer(original, original.periods[1])
    expect(raw).not.toContain('OP-')
    const b = november(raw)
    const ids = b.periods[1].vouchers.map((v) => v.id)
    const approved = run(b, nov, { type: 'submit', ids }, { type: 'approve', ids })
    expect(execute(approved, nov, { type: 'post', ids: ids.slice(0, 1) }).ok).toBe(false)
    expect(approved.operations).toBeUndefined()
    const copy = complete(b)
    expect(copy.operations!.fx).toHaveLength(2)
    expect(copy.operations!.allocations).toHaveLength(2)
    expect(open(copy).valid).toBe(true)
    expect(projection(copy)).toEqual(projection(original))
    expect(open(copy).rows.find((r) => r.fx)).toMatchObject({
      remaining: 543750,
      fx: { currency: 'USD', units: 75000 }
    })
    expect(projection(complete(november(signedTransfer(copy, copy.periods[1]))))).toEqual(projection(original))
  })
  it('restores a reversed settlement and rejects altered rates, links and injected authorizations before staging', () => {
    let b = withFx()
    b = run(b, nov, {
      type: 'operations',
      op: { kind: 'reverseFx', id: b.operations!.fx.at(-1)!.id, reason: 'mistake' }
    })
    b = finish(post(b, nov, [b.periods[1].vouchers.at(-1)!.id]), nov)
    const raw = signedTransfer(b, b.periods[1])
    const copy = complete(november(raw))
    expect(projection(copy)).toEqual(projection(b))
    expect(open(copy).rows.find((r) => r.fx)?.remaining).toBe(906250)
    for (const patch of [{ rate: '7.22' }, { item: 'J0#0' }, { actor: 'root' }, { kind: 'extend' }]) {
      const data = body(raw)
      Object.assign(data.links!.find((a) => a.op.kind === 'fx')!.op, patch)
      expect(inspectMigration(fresh(), migrationFile(data), 'zh-CN').error).toBeTruthy()
    }
    const data = body(raw)
    data.links!.find((a) => a.op.kind === 'fx')!.voucher = 'J0'
    expect(inspectMigration(fresh(), migrationFile(data), 'zh-CN').error).toBeTruthy()
  })
})
