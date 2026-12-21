import 'reflect-metadata'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { DataSource } from 'typeorm'
import { FinanceStore, FinanceLedgerEntity, type FinanceScope, type FinanceResult } from './index.js'
import { memberCode } from './collaboration.js'
import { FinanceEvidence } from './evidence.js'
import { FinanceEvents } from './events.js'
import { Subscription, Evidence, FinanceInsight } from './activity.entity.js'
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
  db = await new DataSource({
    type: 'sqljs',
    entities: [FinanceLedgerEntity, Subscription, Evidence, FinanceInsight],
    synchronize: true
  }).initialize()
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
    const listen = (actor: FinanceScope) =>
      subscriptions.register(
        actor,
        { assistant: 'one', workspace: 'test', project: '' },
        { bookId: b.id, types: [financeEvents[0]] }
      )
    await expect(listen(owner)).resolves.toMatchObject({ enabled: false })
    await expect(listen(prep)).resolves.toMatchObject({ enabled: false })
    await expect(listen(review)).rejects.toThrow('invalid_subscription_scope')
    await grant(prep, 'viewer')
    await expect(listen(prep)).rejects.toThrow('invalid_subscription_scope')
    expect(await evidence.versions(prep, [b.id])).toEqual([])
    await grant(prep, 'revoke')
    expect(await evidence.versions(prep, [b.id])).toEqual([])
    await expect(
      subscriptions.register(
        prep,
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
    const signer = scope('signer')
    await grant(signer, 'sign')
    expect(await act(prep, { type: 'close' })).toMatchObject({ ok: false, code: 'forbidden' })
    expect(
      await act(signer, { type: 'account', account: { code: '8810', name: 'external', category: 'asset' } })
    ).toMatchObject({ ok: false, code: 'forbidden' })
    await apply(signer, { type: 'close' })
    await apply(signer, { type: 'publish' })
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
      for (const op of ['banking', 'settlements', 'resources', 'projects'] as const) {
        const allowed =
          op === 'projects' ? role === 'analyst' : role === 'accountant' || (role === 'reviewer' && op === 'resources')
        expect(tool.schema.safeParse({ op }).success).toBe(allowed)
        if (!allowed) continue
        const raw = await tool.invoke({ op, period: '2026-11' })
        if (typeof raw !== 'string') throw Error('Unexpected chat envelope')
        const data = JSON.parse(raw)
        expect(data.ok).toBe(true)
        expect(raw).not.toContain('data:image')
        if (op === 'settlements') expect(data.items.some((i: { source: string }) => i.source === 'R03')).toBe(true)
        if (op === 'banking') expect(data.checks.ready).toBe(true)
        if (op === 'resources') expect(data.originals.files).toBe(0)
        if (op === 'projects')
          expect(data).toMatchObject({
            writes: false,
            profit: '3000.00',
            items: [{ project: '未分配', income: '9000.00', profit: '3000.00' }]
          })
      }
    }
    expect(JSON.stringify(book)).toBe(original)
  })
})

describe('fine-grained access and receipts', () => {
  const identify = () => ({ bookId: b.id, entityId: b.entityId, revision: b.revision })
  it('separates employee details from tool scope, GL, other payslips and stored receipts', async () => {
    await apply(owner, park)
    await grant(review, 'review')
    await apply(review, activate)
    await grant(prep, 'prepare')
    const employee = { code: 'E1', name: 'TRIAL-SALARY-A', department: 'Admin', salary: 100000, start: '2027-12-01' }
    const profile: Command = { type: 'payroll', op: { kind: 'profile', employee } }
    expect(await act(prep, profile)).toMatchObject({ ok: false, code: 'forbidden' })
    for (const e of [employee, { ...employee, code: 'E2', name: 'TRIAL-SALARY-B' }]) {
      await apply(owner, { type: 'payroll', op: { kind: 'profile', employee: e } })
      await apply(owner, {
        type: 'payroll',
        op: {
          kind: 'entry',
          input: {
            code: e.code,
            bonus: 100,
            days: 20,
            absent: 0,
            insurance: 0,
            housing: 0,
            allowance: 0,
            otherDeduction: 0,
            priorTax: 0,
            priorTaxable: 0,
            rate: 0,
            quick: 0
          }
        }
      })
    }
    await apply(owner, { type: 'payroll', op: { kind: 'accrue', date: '2027-12-30', basis: 'confidential terms' } })
    expect((await store.list(owner, true))[0].payroll?.lines.length).toBe(2)
    expect((await store.list(owner))[0].payroll).toBeUndefined()
    const data = (await store.list(prep, true))[0]
    expect(data.payroll).toBeUndefined()
    expect(data.subledger?.rows).toEqual([])
    expect(data.pendingPayroll).toEqual(['2027-12'])
    expect(JSON.stringify(data)).not.toContain('TRIAL-SALARY')
    const org = await db.getRepository(FinanceLedgerEntity).findOneByOrFail({ bookId: b.id })
    expect(JSON.stringify(org.receipts)).not.toContain('TRIAL-SALARY')
    const id = org.book.subledger!.rows[0].id
    expect(await act(prep, { type: 'subledger', op: { kind: 'void', id } })).toMatchObject({
      ok: false,
      code: 'forbidden'
    })
    await apply(owner, {
      type: 'access',
      role: 'review',
      expires: '2099-12-31',
      code: memberCode(review),
      rights: { employee: 'E1', originals: false, export: false, payroll: 'employee' }
    })
    const restricted = (await store.list(review, true))[0]
    expect(restricted.payroll?.lines.length).toBe(1)
    expect(JSON.stringify(restricted)).not.toContain('TRIAL-SALARY-B')
    expect(JSON.stringify(restricted)).not.toContain('confidential terms')
    expect((await store.list(review))[0].payroll).toBeUndefined()
    expect((await store.inspect(review, identify())).inspection?.allowExport).toBe(false)
  })
  it('checks rights and version on every export and prevents stale downloads or receipt access', async () => {
    await grant(prep, 'prepare')
    await grant(review, 'review')
    await apply(prep, park)
    await apply(review, activate)
    await apply(owner, {
      type: 'documents',
      op: { type: 'upload', business: 'test', kind: 'receipt', amount: 700, fileName: 'training.txt', data: 'SGVsbG8=' }
    })
    const op: Command = { type: 'documents', op: { type: 'download', file: b.documents!.files[0].id } }
    const grantFiles = (enable: boolean) =>
      apply(owner, {
        type: 'access',
        role: 'prepare',
        expires: '2099-12-31',
        code: memberCode(prep),
        rights: { employee: '', originals: true, export: enable, payroll: 'none' }
      })
    expect((await store.list(prep, true))[0].documents).toBeUndefined()
    await grantFiles(false)
    expect((await store.list(prep, true))[0].documents?.files).toHaveLength(1)
    expect(await act(prep, op)).toMatchObject({ ok: false, code: 'forbidden' })
    await grantFiles(true)
    const q = { ...identify(), lookup: 'download' }
    expect((await store.inspect(prep, q)).inspection?.allowExport).toBe(true)
    b = success(await act(prep, op, b, 'download'))
    expect((await store.inspect(prep, q)).inspection).toMatchObject({
      allowExport: false,
      saved: { command: 'documents', revision: b.revision }
    })
    expect((await store.inspect(review, q)).inspection?.saved).toBeUndefined()
    b = (await store.list(owner, true))[0]
    await grant(prep, 'revoke')
    expect(await store.inspect(prep, q)).toEqual({ inspection: null })
    expect((await act(prep, op, b, 'download')).ok).toBe(false)
  })
})

describe('concurrent bulk posting on a shared book', () => {
  it('persists one complete 100-journal batch across 24 competing requests and exposes only its own receipt', async () => {
    const secondPoster = scope('another-poster')
    await grant(prep, 'prepare')
    await grant(review, 'review')
    await grant(poster, 'post')
    await grant(secondPoster, 'post')
    await apply(prep, park)
    await apply(review, activate)
    const startRevision = b.revision
    for (let i = 1; i <= 100; i++) {
      b = success(
        await act(prep, {
          type: 'save',
          submit: true,
          draft: {
            date: '2027-12-21',
            summary: '模拟合同 ' + i,
            evidence: 'E-' + i,
            entries: [
              { code: '1405', debit: i * 100, credit: 0 },
              { code: '2202', aux: '合成供应商', debit: 0, credit: i * 100 }
            ]
          }
        })
      )
    }
    const ids = b.periods[0].vouchers.map((v) => v.id)
    expect(ids).toHaveLength(100)
    await apply(review, { type: 'approve', ids })
    const before = b
    const requests = Array.from({ length: 24 }, (_, i) => ({ user: i % 2 ? poster : secondPoster, id: 'attempt-' + i }))
    const post: Command = { type: 'post', ids }
    const results = await Promise.all(requests.map(({ user, id }) => act(user, post, before, id)))
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.filter((r) => !r.ok && r.code === 'stale_version')).toHaveLength(23)
    const winner = requests[results.findIndex((r) => r.ok)]
    const query = { bookId: b.id, entityId: b.entityId, revision: startRevision, lookup: winner.id }
    const { inspection } = await store.inspect(winner.user, query)
    expect(inspection?.revision).toBe(before.revision + 1)
    expect(inspection?.changes).toHaveLength(10)
    expect(inspection?.saved?.numbers).toHaveLength(100)
    expect(
      (await store.inspect(winner.user === poster ? secondPoster : poster, query)).inspection?.saved
    ).toBeUndefined()
    const retries = await Promise.all(Array.from({ length: 5 }, () => act(winner.user, post, before, winner.id)))
    expect(retries.every((r) => r.ok && r.book.revision === before.revision + 1)).toBe(true)
    const after = (await store.list(owner))[0]
    expect(after.revision).toBe(before.revision + 1)
    const posted = after.periods[0].vouchers
    expect(posted.every((v) => v.status === 'posted' && v.postedBy === memberCode(winner.user))).toBe(true)
    expect(new Set(posted.map((v) => v.number))).toEqual(
      new Set(Array.from({ length: 100 }, (_, i) => '记-' + String(i + 1).padStart(3, '0')))
    )
    expect(posted.reduce((s, v) => s + v.entries[0].debit, 0)).toBe(505000)
  }, 30000)
})
