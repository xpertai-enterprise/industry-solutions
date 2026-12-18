import 'reflect-metadata'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { DataSource } from 'typeorm'
import { FinanceStore, FinanceLedgerEntity, type FinanceScope, type FinanceResult } from './index.js'
import { memberCode } from './collaboration.js'
import { FinanceEvidence } from './evidence.js'
import { FinanceEvents } from './events.js'
import { Subscription, Evidence } from './activity.entity.js'
import { financeEvents } from '../../domain/events.js'
import type { Book, Command } from '../../domain/types.js'
import { openingExample } from '../../simulation/fixtures.js'
import { ledgerTool } from '../ledger-tools.js'
import { demoBook } from '../../simulation/actions.js'

const owner = { tenantId: 'tenant', organizationId: 'org', userId: 'owner' }
const scope = (userId: string) => ({ ...owner, userId })
const prep = scope('preparer'),
  review = scope('reviewer'),
  poster = scope('poster'),
  boss = scope('boss')
const setup = { company: '协作演练', name: '测试账', start: '2027-12', sample: false, shared: true, requestId: 'open' }
let db: DataSource, store: FinanceStore, b: Book, n: number
beforeEach(async () => {
  db = await new DataSource({ type: 'sqljs', entities: [FinanceLedgerEntity], synchronize: true }).initialize()
  store = new FinanceStore(db.getRepository(FinanceLedgerEntity))
  b = success(await store.act(owner, 'createBook', setup))
  n = 0
})
afterEach(async () => {
  if (db.isInitialized) await db.destroy()
})
function success(r: FinanceResult) {
  if (!r.ok) throw new Error(r.code + ' ' + r.message)
  return r.book
}
async function act(who: FinanceScope, command: Command, book = b, id = 'c' + ++n) {
  return store.act(who, 'runCommand', {
    entityId: book.entityId,
    bookId: book.id,
    periodId: book.periods[0].id,
    expectedRevision: book.revision,
    command,
    requestId: id
  })
}
async function apply(who: FinanceScope, c: Command) {
  success(await act(who, c))
  b = (await store.list(owner))[0]
}
async function grant(user: FinanceScope, role: Extract<Command, { type: 'access' }>['role']) {
  await apply(owner, { type: 'access', code: memberCode(user), role, expires: '2099-12-31' })
}
const park: Command = { type: 'opening', entries: openingExample(), activate: false }
const activate: Command = { ...park, activate: true }
describe('authenticated collaboration on opt-in books', () => {
  it('rechecks access to versioned evidence on role change and keeps subscriptions private', async () => {
    const evidence = new FinanceEvidence(db.getRepository(Evidence))
    const subscriptions = new FinanceEvents(db.getRepository(Subscription))
    expect(await evidence.versions(prep)).toEqual([])
    await grant(prep, 'prepare')
    expect(await evidence.versions(prep, [b.id])).toEqual([
      { entityId: b.entityId, bookId: b.id, revision: b.revision }
    ])
    expect(await evidence.versions(prep, ['other'])).toEqual([])
    await grant(prep, 'viewer')
    expect(await evidence.versions(prep, [b.id])).toEqual([])
    await grant(prep, 'revoke')
    expect(await evidence.versions(prep, [b.id])).toEqual([])
    await expect(
      subscriptions.register(
        owner,
        { assistant: 'one', workspace: 'test', project: '' },
        { bookId: b.id, types: [financeEvents[0]] }
      )
    ).rejects.toThrow('invalid_subscription_scope')
  })
  it('isolates prior private and sample books, failed invites, organization and expired access', async () => {
    expect(b.periods.map((m) => m.id)).toEqual(['2027-12', '2028-01'])
    expect(await store.list(review)).toEqual([])
    expect(
      await act(owner, { type: 'access', role: 'review', code: memberCode(review), expires: '2001-01-01' })
    ).toMatchObject({ ok: false })
    expect(await store.act(owner, 'createBook', { ...setup, sample: true })).toMatchObject({ ok: false })
    await grant(review, 'review')
    expect((await store.list(review))[0].team).toEqual({ members: [], as: 'review' })
    for (const other of [
      { ...review, organizationId: 'other' },
      { ...review, tenantId: 'other' }
    ]) {
      expect(await store.list(other)).toEqual([])
      expect(await act(other, activate)).toMatchObject({ ok: false })
    }
    expect(
      await act(review, { type: 'access', code: memberCode(prep), role: 'prepare', expires: '2099-12-31' })
    ).toMatchObject({ ok: false, code: 'forbidden' })
    const privateBook = success(
      await store.act(owner, 'createBook', { company: '私有', name: '另一本', requestId: 'private', sample: false })
    )
    expect(
      await act(
        owner,
        { type: 'access', code: memberCode(review), role: 'prepare', expires: '2099-12-31' },
        privateBook
      )
    ).toMatchObject({ ok: false })
    expect(await store.list(review)).toHaveLength(1)
    await grant(review, 'revoke')
    expect(await store.list(review)).toEqual([])
    expect(await act(review, activate)).toMatchObject({ ok: false })
  })
  it('requires different real principals, enforces roles and resolves duplicate posts with one number', async () => {
    await grant(prep, 'prepare')
    await grant(review, 'review')
    await grant(poster, 'post')
    await grant(boss, 'viewer')
    await apply(prep, park)
    await grant(prep, 'review')
    expect(await act(prep, activate)).toMatchObject({ ok: false })
    await grant(prep, 'prepare')
    await apply(review, activate)
    expect(await act(review, park)).toMatchObject({ ok: false, code: 'forbidden' })
    const draft = {
      summary: '模拟采购',
      evidence: '单据 A',
      date: '2027-12-20',
      entries: [
        { code: '1405', debit: 10000, credit: 0 },
        { code: '2202', aux: '模拟供应商', debit: 0, credit: 10000 }
      ]
    }
    await apply(prep, { type: 'save', draft, submit: true })
    const ids = [b.periods[0].vouchers[0].id]
    expect(await act(prep, { type: 'approve', ids })).toMatchObject({ ok: false, code: 'forbidden' })
    await apply(review, { type: 'approve', ids })
    const c: Command = { type: 'post', ids },
      before = b
    const [first, second] = await Promise.all([act(poster, c, b, 'post-1'), act(poster, c, b, 'post-2')])
    expect([first, second].filter((r) => r.ok)).toHaveLength(1)
    const confirmed = success(await act(poster, c, b, first.ok ? 'post-1' : 'post-2'))
    expect(confirmed.revision).toBe(before.revision + 1)
    expect(confirmed.periods[0].vouchers).toHaveLength(1)
    expect(confirmed.periods[0].vouchers[0]).toMatchObject({
      status: 'posted',
      number: '记-001',
      author: memberCode(prep),
      reviewer: memberCode(review),
      postedBy: memberCode(poster)
    })
    b = (await store.list(owner))[0]
    expect((await store.list(boss, true))[0].team?.reports).toHaveLength(0)
    await apply(owner, { type: 'close' })
    await apply(owner, { type: 'publish' })
    expect(b.periods[1].status).toBe('open')
    const summary = (await store.list(boss, true))[0]
    expect(summary.team?.reports?.[0].statement.ap).toBe(210000)
    expect(summary.periods[0].vouchers).toHaveLength(0)
    expect(JSON.stringify(summary)).not.toContain('模拟供应商')
    expect(await store.list(boss)).toHaveLength(0)
    expect(await act(boss, park)).toMatchObject({ ok: false, code: 'forbidden' })
    await grant(poster, 'revoke')
    expect(await act(poster, c, before, first.ok ? 'post-1' : 'post-2')).toMatchObject({ ok: false })
  })
  it('reads bounded, redacted business facts from the same four role tools without issuing commands', async () => {
    const book = demoBook('zh-CN')
    const original = JSON.stringify(book)
    for (const role of ['accountant', 'director', 'reviewer', 'analyst'] as const) {
      const tool = ledgerTool(role, async () => [book])
      for (const op of ['banking', 'settlements', 'resources'] as const) {
        const raw = await tool.invoke({ op, period: '2026-11' })
        if (typeof raw !== 'string') throw Error('Unexpected chat envelope')
        const data = JSON.parse(raw)
        expect(data.ok).toBe(true)
        expect(raw).not.toContain('data:image')
        if (op === 'settlements') expect(data.items.some((i: { source: string }) => i.source === 'R03')).toBe(true)
        if (op === 'banking') expect(data.checks.ready).toBe(true)
        if (op === 'resources') expect(data.originals.files).toBe(0)
      }
    }
    expect(JSON.stringify(book)).toBe(original)
  })
})
