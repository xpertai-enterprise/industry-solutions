import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { exposures, type Step } from './receivables'
import { statement } from './ledger'
import type { Book } from './types'
const items = (b: Book) => exposures(b, b.periods[1])
const stepFor = (b: Book, step: Step, note = '') => ({
  type: 'decision' as const,
  customer: items(b)[0].customer,
  basis: items(b)[0].basis,
  step,
  note
})
const act = (b: Book, step: Step, note = '') => {
  const result = execute(b, '2026-11', stepFor(b, step, note))
  if (!result.ok) throw Error(result.message)
  return result.book
}
describe('receivable case', () => {
  it('separates customers and periods, and requires a reason for the decision', () => {
    let b = demoBook('zh-CN')
    expect(exposures(b, b.periods[0]).map((x) => x.customer)).toEqual(['青禾文化'])
    expect(items(b)).toHaveLength(1)
    expect(items(b)[0]).toMatchObject({ customer: '领航信息', debit: 900000, credit: 350000, balance: 550000 })
    const before = statement(b, b.periods[1])
    expect(execute(b, '2026-11', stepFor(b, 'adopt', ' ')).ok).toBe(false)
    for (const s of ['assign', 'reconcile', 'verify', 'analyze'] as const) b = act(b, s)
    expect(execute(b, '2026-11', stepFor(b, 'adopt', ' ')).ok).toBe(false)
    expect(items(act(b, 'defer', '补件'))[0].current?.step).toBe('defer')
    b = act(b, 'adopt', '对账')
    expect(statement(b, b.periods[1])).toEqual(before)
    expect(execute(b, '2026-11', stepFor(b, 'analyze')).ok).toBe(false)
    expect(execute(b, '2026-11', stepFor(b, 'adopt', 'duplicate')).ok).toBe(false)
    expect(exposures(b, b.periods[0])[0].current).toBeUndefined()
    expect(b.logs.slice(0, 5).map((v) => v.action)).toEqual(['adopt', 'analyze', 'verify', 'reconcile', 'assign'])
  })
  it('invalidates a handoff after a cash movement without dropping the earlier note', () => {
    const b = act(demoBook('zh-CN'), 'assign')
    const cmd = stepFor(b, 'reconcile')
    const p = b.periods[1]
    p.vouchers.push({ ...p.vouchers[0], id: 'later-payment' })
    expect(items(b)[0]).toMatchObject({ stale: true, current: undefined })
    expect(execute(b, p.id, cmd).ok).toBe(false)
    expect(p.decisions).toHaveLength(1)
  })
})

it('supports independent task selection without staging a role sequence', () => {
  const original = demoBook('en-US')
  for (const step of ['analyze', 'verify', 'reconcile', 'assign', 'defer'] as const) {
    const command = stepFor(original, step, 'Evidence')
    const result = execute(original, '2026-11', command, 'en-US', 'case-owner')
    if (!result.ok) throw Error(result.message)
    expect(result.book.logs[0]).toMatchObject({ actor: 'case-owner', action: step })
    expect(result.book.logs[0]).not.toHaveProperty('role')
    expect(execute(result.book, '2026-11', command).ok).toBe(false)
  }
  const b = act(act(act(original, 'analyze'), 'verify'), 'reconcile')
  expect(items(b)[0].current?.step).toBe('reconcile')
  expect(execute(b, '2026-11', stepFor(b, 'defer', '   ')).ok).toBe(false)
  expect(items(act(b, 'adopt', 'Confirmed evidence'))[0].current?.step).toBe('adopt')
})
