import 'reflect-metadata'
import { DataSource } from 'typeorm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Book, Command } from '../../domain/types.js'
import { hasValidApproval } from '../../domain/journal.js'
import { statement } from '../../domain/ledger.js'
import { openingExample } from '../../simulation/fixtures.js'
import { people } from '../../simulation/actions.js'
import { FinanceLedgerEntity, FinanceStore, type FinanceScope, type FinanceResult } from './index.js'

const owner: FinanceScope = { tenantId: 'tenant', organizationId: 'office', userId: 'person' }
const create = { requestId: 'create', company: '模拟甲企业', name: '主账', sample: true }
let db: DataSource
let store: FinanceStore

beforeEach(async () => {
  // Exercise the real scoped ORM writes in a disposable in-memory database. No platform connection.
  db = await new DataSource({ type: 'sqljs', entities: [FinanceLedgerEntity], synchronize: true }).initialize()
  store = new FinanceStore(db.getRepository(FinanceLedgerEntity))
})
afterEach(async () => {
  if (db.isInitialized) await db.destroy()
})

function ok(result: FinanceResult) {
  if (!result.ok) throw new Error(result.code + ' ' + result.message)
  return result.book
}
function payload(book: Book, requestId: string, command: Command, periodId = '2026-10') {
  return { entityId: book.entityId, bookId: book.id, expectedRevision: book.revision, requestId, periodId, command }
}
async function run(book: Book, id: string, command: Command, periodId?: string) {
  return ok(await store.act(owner, 'runCommand', payload(book, id, command, periodId)))
}
const activate: Command = { type: 'opening', entries: openingExample(), activate: true }
const park: Command = { ...activate, activate: false }

describe('private Xpert Finance simulation', () => {
  it('reads without seeding and resolves every book, owner and organization independently', async () => {
    expect(db.getMetadata(FinanceLedgerEntity).tableName).toBe('plugin_finance_practice_ledger')
    expect(await store.list(owner)).toEqual([])
    expect(await db.getRepository(FinanceLedgerEntity).countBy(owner)).toBe(0)
    const original = ok(await store.act(owner, 'createBook', create))
    for (const other of [
      { ...owner, userId: 'peer' },
      { ...owner, organizationId: 'other' },
      { ...owner, tenantId: 'other' }
    ]) {
      expect(await store.list(other)).toEqual([])
      expect(await store.act(other, 'runCommand', payload(original, 'activate', activate))).toMatchObject({
        ok: false,
        code: 'missing'
      })
      expect(await store.act(other, 'createBook', { ...create, entityId: original.entityId })).toMatchObject({
        ok: false,
        code: 'missing'
      })
      const isolated = ok(await store.act(other, 'createBook', create))
      expect(isolated.id).not.toBe(original.id)
      expect(isolated.entityId).not.toBe(original.entityId)
    }
    expect((await store.list(owner)).map((book) => book.id)).toEqual([original.id])
    expect(await store.act({ ...owner, userId: '' }, 'createBook', create)).toMatchObject({
      ok: false,
      code: 'forbidden'
    })
    await expect(store.list({ ...owner, organizationId: ' ' })).rejects.toThrow()
  })

  it('accepts concurrent creation only once, enforces request identity and verifies existing entities', async () => {
    const [a, b] = await Promise.all([store.act(owner, 'createBook', create), store.act(owner, 'createBook', create)])
    const first = ok(a)
    expect(ok(b).id).toBe(first.id)
    expect(await store.act(owner, 'createBook', { ...create, sample: false })).toMatchObject({
      ok: false,
      code: 'request_reused'
    })
    expect(await store.act(owner, 'createBook', { ...create, requestId: 'again' })).toMatchObject({
      ok: false,
      code: 'duplicate_book'
    })
    const another = { ...create, entityId: first.entityId, requestId: 'next', sample: false, name: '辅助账' }
    expect(await store.act(owner, 'createBook', { ...another, company: '错误主体' })).toMatchObject({
      ok: false,
      code: 'missing'
    })
    const second = ok(await store.act(owner, 'createBook', another))
    expect(second.entityId).toBe(first.entityId)
    expect(second.id).not.toBe(first.id)
    expect(second.periods[0].sources).toEqual([])
    expect(await store.list(owner)).toHaveLength(2)
    expect(await store.act(owner, 'createBook', { ...another, requestId: 'duplicate' })).toMatchObject({
      ok: false,
      code: 'duplicate_book'
    })
  })

  it('builds posted samples under the actual new book key so all approvals remain valid', async () => {
    const book = ok(await store.act(owner, 'createBook', { ...create, preset: true }))
    expect(book.id).not.toBe('demo')
    expect(book.company).toBe(create.company)
    const [read] = await new FinanceStore(db.getRepository(FinanceLedgerEntity)).list(owner)
    expect(read.revision).toBeGreaterThan(0)
    for (const period of read.periods)
      for (const v of period.vouchers) expect(hasValidApproval(read, period, v)).toBe(true)
    expect(statement(read, read.periods[1])).toMatchObject({ bank: 5590000, ar: 550000, profit: 300000 })
    const drafted = await run(read, 'closing', { type: 'closing' }, '2026-11')
    expect(drafted.periods[1].vouchers.at(-1)).toMatchObject({ kind: 'closing', status: 'pending' })
  })

  it('uses server-selected practice roles, signs a content version, and replays a posted request without new numbering', async () => {
    let book = ok(await store.act(owner, 'createBook', create))
    book = await run(book, 'draft', park)
    expect(await store.act(owner, 'runCommand', payload(book, 'swap', { ...activate, entries: [] }))).toMatchObject({
      ok: false,
      code: 'domain_rejected'
    })
    book = await run(book, 'activate', activate)
    book = await run(book, 'generate', { type: 'generate', sources: ['R01', 'R02'] })
    const ids = book.periods[0].vouchers.map((v) => v.id)
    book = await run(book, 'submit', { type: 'submit', ids })
    book = await run(book, 'approve', { type: 'approve', ids })
    const request = payload(book, 'post', { type: 'post', ids })
    const posted = ok(await store.act(owner, 'runCommand', request))
    const saved = await db.getRepository(FinanceLedgerEntity).findOneByOrFail({ ...owner, bookId: book.id })
    expect(saved.revision).toBe(6)
    expect(saved.receipts).toHaveLength(6)
    expect(saved.receipts.at(-1)).toMatchObject({
      command: 'post',
      actorId: people.post,
      voucherNumbers: ['记-001', '记-002']
    })
    expect(saved.book.periods[0].vouchers[0]).toMatchObject({
      author: people.prepare,
      reviewer: people.review,
      postedBy: people.post
    })
    expect(saved.userId).toBe(owner.userId)
    expect(saved.book.periods[0].vouchers[0].reviewer).not.toBe(owner.userId)
    expect(ok(await store.act(owner, 'runCommand', request)).revision).toBe(posted.revision)
    expect(
      await store.act(owner, 'runCommand', { ...request, command: { type: 'post', ids: [ids[0]] } })
    ).toMatchObject({ ok: false, code: 'request_reused' })
    expect((await store.list(owner))[0].periods[0].vouchers).toHaveLength(2)
  })

  it('conditionally updates the exact revision for conflicting and duplicate page requests', async () => {
    const original = ok(await store.act(owner, 'createBook', create))
    const a = payload(original, 'first', park)
    const b = payload(original, 'other', { type: 'opening', entries: [], activate: false })
    const results = await Promise.all([store.act(owner, 'runCommand', a), store.act(owner, 'runCommand', b)])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.find((r) => !r.ok)).toMatchObject({ code: 'stale_version' })
    const [fresh] = await store.list(owner)
    expect(fresh.revision).toBe(1)
    const active = await run(fresh, 'activate', { ...activate, entries: fresh.opening })
    const command = payload(active, 'batch', { type: 'generate', sources: ['R01'] })
    const [left, right] = await Promise.all([
      store.act(owner, 'runCommand', command),
      store.act(owner, 'runCommand', command)
    ])
    expect(ok(left).revision).toBe(3)
    expect(ok(right).revision).toBe(3)
    const [record] = await db.getRepository(FinanceLedgerEntity).findBy(owner)
    expect(record.receipts).toHaveLength(3)
    expect(record.book.periods[0].vouchers).toHaveLength(1)
  })

  it('rejects forged authority and snapshots, extra nested approval fields, malformed cents, and unsupported actions', async () => {
    expect(await store.act(owner, 'createBook', { ...create, ownerId: 'peer' })).toMatchObject({
      ok: false,
      code: 'invalid_request'
    })
    const book = ok(await store.act(owner, 'createBook', create))
    const request = payload(book, 'activate', activate)
    for (const bad of [
      { ...request, actorId: 'someone' },
      { ...request, role: 'close' },
      { ...request, book },
      { ...request, command: { ...activate, reviewer: 'peer' } },
      { ...request, command: { ...activate, entries: [{ code: '1002', debit: 0.1, credit: 0 }] } },
      { ...request, command: { ...activate, entries: [{ code: '1002', debit: 100, credit: 0, approved: true }] } },
      {
        ...request,
        command: {
          type: 'save',
          draft: { date: '2026-10-01', summary: '', evidence: '', entries: [], status: 'posted' }
        }
      },
      { ...request, command: { type: 'delete' } },
      { ...request, expectedRevision: -1 }
    ])
      expect(await store.act(owner, 'runCommand', bad)).toMatchObject({ ok: false, code: 'invalid_request' })
    expect(await store.act(owner, 'reset', {})).toMatchObject({ ok: false, code: 'invalid_request' })
    expect(await store.act(owner, 'runCommand', payload(book, 'early', { type: 'publish' }))).toMatchObject({
      ok: false,
      code: 'domain_rejected'
    })
    expect((await store.list(owner))[0].revision).toBe(0)
  })

  it('does not replay an uncertain update or disclose database errors', async () => {
    const book = ok(await store.act(owner, 'createBook', create))
    const repository = db.getRepository(FinanceLedgerEntity)
    const update = vi.spyOn(repository, 'update').mockRejectedValueOnce(new Error('private infrastructure diagnostic'))
    const result = await store.act(owner, 'runCommand', payload(book, 'unknown', park))
    expect(result).toMatchObject({ ok: false, code: 'unknown' })
    expect(result.message).not.toContain('private infrastructure')
    expect(update).toHaveBeenCalledTimes(1)
    expect((await store.list(owner))[0].revision).toBe(0)
  })
})
