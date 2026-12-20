import { describe, it, expect } from 'vitest'
import { establish, monthEnd } from '../domain/book.js'
import { Cny, totalsFit } from '../domain/amount.js'
import { createBook, chart, openingExample } from '../simulation/fixtures.js'
import type { Command, Draft } from '../domain/types.js'
import { MemoryLedgerRepository } from '../infrastructure/memory-ledger.js'
import { keyOf, type Receipt, type LedgerKey } from './repository.js'
import { LedgerService, requiredDuty, type Grant, type Request } from './ledger-service.js'

function harness(repository = new MemoryLedgerRepository()) {
  const book = createBook('gl-1', '示例公司', '主账', false)
  const service = new LedgerService(repository)
  const key = keyOf(book)
  repository.create(book)
  const grant = (command: Command): Grant => ({
    key,
    kind: 'human',
    actorId: 'user-' + requiredDuty(command),
    duties: [requiredDuty(command)]
  })
  let counter = 0
  const current = () => repository.load(key)!
  function request(command: Command): Request {
    return { key, periodId: '2026-10', expectedRevision: current().revision, requestId: 'r' + ++counter, command }
  }
  function act(command: Command) {
    const r = request(command)
    const result = service.dispatch(grant(command), r)
    if (!result.ok) throw Error(result.message)
    return result
  }
  return { book, key, service, grant, current, request, act }
}
const opening: Command = { type: 'opening', entries: openingExample(), activate: false }
const activation: Command = { ...opening, activate: true }
const draft = (cents: number): Draft => ({
  date: '2026-10-10',
  summary: '验收 A',
  evidence: '验收 A-1',
  entries: [
    { code: '1122', aux: '甲', debit: cents, credit: 0 },
    { code: '5001', debit: 0, credit: cents }
  ]
})

describe('application command boundary', () => {
  it('assigns historical sample-period backfill to the close duty', () => {
    expect(requiredDuty({ type: 'operations', op: { kind: 'backfillDemo', month: '2026-10' } })).toBe('close')
  })

  it('rejects stale approval after the same voucher is resubmitted for a different amount', () => {
    const { act, request, grant, service, current } = harness()
    act(opening)
    act(activation)
    const v = act({ type: 'save', draft: draft(10000), submit: true }).book.periods[0].vouchers[0]
    const ids = [v.id]
    const stale = request({ type: 'approve', ids })
    act({ type: 'reject', ids, reason: '金额应为 900' })
    act({
      type: 'save',
      draft: draft(90000),
      id: v.id,
      revision: current().periods[0].vouchers[0].revision,
      submit: true
    })
    expect(service.dispatch(grant(stale.command), stale)).toMatchObject({ ok: false, code: 'stale_version' })
    expect(current().periods[0].vouchers[0]).toMatchObject({
      status: 'pending',
      entries: [{ debit: 90000 }, { credit: 90000 }]
    })
    act({ type: 'approve', ids })
    expect(act({ type: 'post', ids }).receipt.voucherNumbers).toEqual(['记-001'])
  })

  it('returns the original receipt after later commits, protects command identity and detached snapshots', () => {
    const { act, request, grant, service, current, key } = harness()
    const r = request(opening)
    const who = grant(opening)
    const first = service.dispatch(who, r)
    if (!first.ok) throw Error('failed')
    first.book.opening[0].debit = 1
    act(activation)
    act({ type: 'save', draft: draft(300) })
    expect(service.dispatch(who, r)).toMatchObject({ replayed: true, receipt: first.receipt, book: { revision: 3 } })
    expect(current().opening[0].debit).toBe(5000000)
    expect(service.dispatch(who, { ...r, command: { ...opening, entries: [] } })).toMatchObject({
      ok: false,
      code: 'request_reused'
    })
    expect(service.lookup({ ...who, actorId: 'other' }, key, r.requestId)).toBeUndefined()
    expect(service.lookup({ ...who, duties: [] }, key, r.requestId)).toBeUndefined()
    expect(first.receipt).not.toHaveProperty('fingerprint')
  })

  it('forbids switching entity, book, duty or assistant identity including on replay', () => {
    const { service, request, grant, current } = harness()
    const r = request(opening),
      who = grant(opening)
    expect(service.dispatch(who, r).ok).toBe(true)
    for (const denied of [
      { ...who, kind: 'assistant' as const },
      { ...who, duties: [] },
      { ...who, key: { ...r.key, entityId: 'another' } },
      { ...who, key: { ...r.key, bookId: 'other' } }
    ]) {
      expect(service.dispatch(denied, r)).toMatchObject({ ok: false, code: 'forbidden', effect: 'none' })
    }
    expect(current().revision).toBe(1)
  })

  it('on a lost acknowledgement exposes unknown outcome and allows lookup without automatic replay', () => {
    class Interrupted extends MemoryLedgerRepository {
      calls = 0
      override commit(...args: Parameters<MemoryLedgerRepository['commit']>): boolean {
        this.calls++
        super.commit(...args)
        throw Error('connection interrupted')
      }
    }
    const repo = new Interrupted()
    const { request, grant, service, key } = harness(repo)
    const r = request(opening),
      who = grant(opening)
    expect(service.dispatch(who, r)).toMatchObject({ ok: false, code: 'unknown', effect: 'unknown' })
    expect(service.lookup(who, key, r.requestId)).toMatchObject({ revision: 1 })
    expect(repo.calls).toBe(1)
  })

  it('handles a competing writer between validation and commit', () => {
    class Competition extends MemoryLedgerRepository {
      override commit(key: LedgerKey, version: number, next: ReturnType<typeof createBook>, receipt: Receipt) {
        super.commit(key, version, next, { ...receipt, requestId: 'winner' })
        return super.commit(key, version, next, receipt)
      }
    }
    const { request, grant, service, current } = harness(new Competition())
    expect(service.dispatch(grant(opening), request(opening))).toMatchObject({ ok: false, code: 'stale_version' })
    expect(current().revision).toBe(1)
  })
})

describe('accounting calendar and value objects', () => {
  it('uses contiguous periods across years and honors leap years', () => {
    const definition = {
      id: 'book-A',
      name: '主账',
      entity: { id: 'entity-A', name: '测试企业' },
      periods: ['2027-12', '2028-01', '2028-02'],
      chart
    }
    expect(monthEnd('2028-02')).toBe('2028-02-29')
    expect(establish(definition, 'supervisor').periods.map((p) => p.status)).toEqual(['open', 'future', 'future'])
    for (const periods of [[], ['2026-13'], ['2026-01', '2026-03'], ['2026-01', '2026-01']])
      expect(() => establish({ ...definition, periods }, 'supervisor')).toThrow()
    expect(() => establish({ ...definition, chart: [...chart, chart[0]] }, 'supervisor')).toThrow()
  })
  it('keeps integer fen precise through display and rejects overflow on either side', () => {
    expect(Cny.of(Number.MAX_SAFE_INTEGER).decimal(true)).toBe('90,071,992,547,409.91')
    expect(Cny.parseEntry('1,020.30')?.plus(Cny.of(-1)).fen).toBe(102029)
    expect(() => Cny.of(1.1)).toThrow()
    expect(() => Cny.of(Number.MAX_SAFE_INTEGER).plus(Cny.of(1))).toThrow()
    expect(
      totalsFit([
        [
          { debit: Number.MAX_SAFE_INTEGER, credit: 0 },
          { debit: 1, credit: 0 }
        ]
      ])
    ).toBe(false)
  })
})

describe('opening authorization', () => {
  const approve: Command = { type: 'opening', activate: true, entries: openingExample() }
  const prepare: Command = { ...approve, activate: false }
  it('requires an independently prepared revision, including for a zero opening', () => {
    const { service, grant, request, current, act } = harness()
    const reviewer = grant(approve)
    const zero = { ...approve, entries: [] }
    expect(service.dispatch(reviewer, request(zero))).toMatchObject({ ok: false, code: 'domain_rejected' })
    act({ ...prepare, entries: [] })
    const attempt = request(zero)
    expect(service.dispatch({ ...reviewer, actorId: grant(prepare).actorId }, attempt)).toMatchObject({
      ok: false,
      code: 'domain_rejected'
    })
    expect(service.dispatch(grant(prepare), attempt)).toMatchObject({ ok: false, code: 'forbidden' })
    expect(service.dispatch(reviewer, request(prepare))).toMatchObject({ ok: false, code: 'forbidden' })
    expect(current().active).toBe(false)
    expect(service.dispatch(reviewer, attempt)).toMatchObject({ ok: true, book: { active: true, opening: [] } })
    expect(service.dispatch(reviewer, attempt)).toMatchObject({ ok: true, replayed: true })
  })
  it('never stores replacement balances or metadata from an approval request', () => {
    const { service, grant, request, act, current, key } = harness()
    act(prepare)
    const before = current()
    for (const entries of [
      [],
      openingExample().map((e) => ({ ...e, debit: e.debit * 2, credit: e.credit * 2 })),
      openingExample().map((e) => ({ ...e, aux: 'another' })),
      openingExample().map((e) => ({ ...e, memo: 'edited' }))
    ]) {
      const r = request({ ...approve, entries })
      expect(service.dispatch(grant(approve), r)).toMatchObject({ ok: false, code: 'domain_rejected', effect: 'none' })
      expect(service.lookup(grant(approve), key, r.requestId)).toBeUndefined()
      expect(current()).toEqual(before)
    }
    const stale = request(approve)
    act(prepare)
    expect(service.dispatch(grant(approve), stale)).toMatchObject({ ok: false, code: 'stale_version' })
    const active = act(approve).book
    expect(active.opening).toEqual(before.opening)
    expect(active.openingPreparedBy).toBe(grant(prepare).actorId)
    expect(active.openingReviewedBy).toBe(grant(approve).actorId)
  })
})
