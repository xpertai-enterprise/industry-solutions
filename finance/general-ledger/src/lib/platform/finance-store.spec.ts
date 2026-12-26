import 'reflect-metadata'
import { DataSource } from 'typeorm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Book, CashInput, Command } from '../../domain/types.js'
import { cashbook } from '../../domain/cashbook.js'
import { hasValidApproval } from '../../domain/journal.js'
import { statement } from '../../domain/ledger.js'
import { openingExample } from '../../simulation/fixtures.js'
import { FinanceLedgerEntity, FinanceStore, type FinanceScope, type FinanceResult } from './index.js'
import { memberCode } from './collaboration.js'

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
  it('allows the Solo owner to enter month close without a collaboration team', async () => {
    const book = ok(await store.act(owner, 'createBook', { ...create, sample: false }))
    expect(book.workflowMode).toBe('solo')
    const row = await store.closeRow(owner, { bookId: book.id, entityId: book.entityId })
    expect(row.book.team).toBeUndefined()
    expect(row.userId).toBe(owner.userId)
  })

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
      actorId: memberCode(owner),
      voucherNumbers: ['记-001', '记-002']
    })
    expect(saved.book.periods[0].vouchers[0]).toMatchObject({
      author: memberCode(owner),
      reviewer: memberCode(owner),
      postedBy: memberCode(owner)
    })
    expect(saved.userId).toBe(owner.userId)
    expect(saved.book.periods[0].vouchers[0].reviewer).toBe(memberCode(owner))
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

  it('accepts only scoped cashbook batch fields, compares every row revision and persists a single replayable receipt', async () => {
    const original = ok(await store.act(owner, 'createBook', { ...create, sample: false }))
    const book = await run(await run(original, 'park', park), 'activate', activate)
    const m: CashInput = {
      account: '1001',
      counter: '1002',
      date: '2026-10-02',
      category: '提现',
      summary: '备用金',
      income: 100,
      expense: 0,
      flow: 'transfer'
    }
    const b = await run(book, 'add', { type: 'cashAdd', records: [m, { ...m, income: 101 }] })
    const rows = b.periods[0].cashRecords!.map(({ id, revision }) => ({ id, revision }))
    const c: Command = { type: 'cashBatch', rows, change: { type: 'category', value: '其他周转' } }
    const q = payload(b, 'batch', c)
    for (const change of [
      { type: 'delete', value: '' },
      { type: 'account', value: '1002' },
      { type: 'flow', value: 'sales' },
      { type: 'summary', value: ' ' },
      { type: 'party', value: 'x'.repeat(241) },
      { type: 'category', value: 'x'.repeat(121) },
      { type: 'party', value: '试验', actor: 'other' }
    ])
      expect(await store.act(owner, 'runCommand', { ...q, command: { ...c, change } })).toMatchObject({
        code: 'invalid_request'
      })
    for (const invalid of [
      [],
      [rows[0], rows[0]],
      [{ ...rows[1], voucherId: 'x' }],
      [{ ...rows[0], revision: 0 }],
      Array.from({ length: 501 }, (_, i) => ({ id: 'entry-' + i, revision: 1 }))
    ])
      expect(await store.act(owner, 'runCommand', { ...q, command: { ...c, rows: invalid } })).toMatchObject({
        code: 'invalid_request'
      })
    const stale = { ...c, rows: [rows[0], { ...rows[1], revision: 2 }] }
    expect(await store.act(owner, 'runCommand', { ...q, command: stale })).toMatchObject({ code: 'domain_rejected' })
    expect((await store.list(owner))[0]).toEqual(b)
    const changed = ok(await store.act(owner, 'runCommand', q))
    expect(ok(await store.act(owner, 'runCommand', q)).revision).toBe(b.revision + 1)
    const [saved] = await db.getRepository(FinanceLedgerEntity).findBy(owner)
    expect(saved.receipts.filter((r) => r.command === 'cashBatch')).toHaveLength(1)
    expect(saved.book.periods[0].cashRecords!.map((r) => r.category)).toEqual(['其他周转', '其他周转'])
    const deleted = await run(changed, 'delete', {
      type: 'cashBatch',
      rows: rows.map((row) => ({ ...row, revision: 2 })),
      change: { type: 'delete' }
    })
    expect(deleted.periods[0].cashRecords).toEqual([])
    expect(deleted.logs.slice(1)).toEqual(changed.logs)
  })

  it('persists one registered transfer and one generated voucher across replays with scoped CAS', async () => {
    const original = ok(await store.act(owner, 'createBook', { ...create, sample: false }))
    const book = await run(await run(original, 'park', park), 'activate', activate)
    const movement: CashInput = {
      account: '1002',
      counter: '1001',
      date: '2026-10-04',
      summary: '演练取现',
      category: '备用金',
      income: 0,
      expense: 12101,
      flow: 'transfer',
      document: 'T-1'
    }
    const request = payload(book, 'register', { type: 'cashAdd', records: [movement] })
    const registered = ok(await store.act(owner, 'runCommand', request))
    expect(ok(await store.act(owner, 'runCommand', request)).revision).toBe(registered.revision)
    expect(await store.act(owner, 'runCommand', { ...request, requestId: 'different' })).toMatchObject({
      code: 'stale_version'
    })
    expect(await store.act({ ...owner, userId: 'peer' }, 'runCommand', request)).toMatchObject({ code: 'missing' })
    const id = registered.periods[0].cashRecords![0].id
    const generate = payload(registered, 'generate', { type: 'cashGenerate', recordIds: [id] })
    const [first, second] = await Promise.all([
      store.act(owner, 'runCommand', generate),
      store.act(owner, 'runCommand', generate)
    ])
    const generated = ok(first)
    expect(ok(second).revision).toBe(generated.revision)
    expect(generated.periods[0].vouchers).toHaveLength(1)
    const v = generated.periods[0].vouchers[0]
    const pending = await run(generated, 'annotate', {
      type: 'save',
      submit: true,
      id: v.id,
      revision: v.revision,
      draft: {
        date: v.date,
        entries: v.entries,
        summary: v.summary,
        evidence: v.evidence,
        note: '回单已核',
        attachmentCount: 1
      }
    })
    const approved = await run(pending, 'review', { type: 'approve', ids: [v.id] })
    await run(approved, 'post', { type: 'post', ids: [v.id] })
    const read = (await new FinanceStore(db.getRepository(FinanceLedgerEntity)).list(owner))[0]
    expect(read.periods[0].cashRecords).toHaveLength(1)
    expect(read.periods[0].vouchers[0]).toMatchObject({ note: '回单已核', attachmentCount: 1, status: 'posted' })
    expect(hasValidApproval(read, read.periods[0], read.periods[0].vouchers[0])).toBe(true)
    expect(cashbook(read, read.periods[0], '1001')).toMatchObject({ income: 12101, closing: 12101, reconciled: true })
    expect(cashbook(read, read.periods[0], '1002')).toMatchObject({
      expense: 12101,
      closing: 4987899,
      reconciled: true
    })
    expect(statement(read, read.periods[0]).cashChange).toBe(0)
  })

  it('rejects embedded identities, links, malformed rows and untrusted attachment metadata on the command boundary', async () => {
    const book = ok(await store.act(owner, 'createBook', create))
    const request = payload(book, 'bad', park)
    const row = {
      account: '1001',
      counter: '1002',
      date: '2026-10-08',
      summary: '演练',
      category: '提现',
      income: 200,
      expense: 0,
      flow: 'transfer'
    }
    const draft = { date: row.date, summary: row.summary, evidence: '演练回单', entries: [] }
    for (const command of [
      ...[
        { voucherId: 'x' },
        { id: 'fake' },
        { operator: 'peer' },
        { balance: 1 },
        { revision: 2 },
        { number: '日-0002' },
        { income: -1 },
        { income: 1.01 },
        { expense: 1 },
        { account: '1002' },
        { party: 'a'.repeat(241) },
        { category: ' ' }
      ].map((patch) => ({ type: 'cashAdd', records: [{ ...row, ...patch }] })),
      { type: 'cashAdd', records: Array.from({ length: 501 }, () => row) },
      { type: 'cashEdit', id: 'ABC', revision: 1, record: { ...row, linked: true } },
      { type: 'cashUnlink', id: 'ABC', voucherId: 'old' },
      { type: 'cashUnlink', id: 'ABC', discard: true },
      { type: 'cashLink', id: 'ABC', voucherId: 'foo', reviewer: 'peer' },
      { type: 'cashGenerate', recordIds: ['ABC'], submit: true },
      ...[
        { cashOriginId: 'fake' },
        { attachmentCount: -1 },
        { attachmentCount: 10000 },
        { attachmentCount: 2.1 },
        { note: 'a'.repeat(2001) },
        { note: 2 }
      ].map((patch) => ({ type: 'save', draft: { ...draft, ...patch } }))
    ]) {
      expect(await store.act(owner, 'runCommand', { ...request, command })).toMatchObject({
        ok: false,
        code: 'invalid_request'
      })
    }
    expect((await store.list(owner))[0].revision).toBe(0)
  })

  it('commits unlink and draft cancellation together and never revives an old draft on command replay', async () => {
    const created = ok(await store.act(owner, 'createBook', { ...create, sample: false }))
    const activated = await run(await run(created, 'park', park), 'activate', activate)
    const entry: CashInput = {
      date: '2026-10-18',
      account: '1001',
      counter: '1002',
      income: 200,
      expense: 0,
      flow: 'transfer',
      summary: '取现',
      category: '备用金'
    }
    const added = await run(activated, 'register', { type: 'cashAdd', records: [entry] })
    const id = added.periods[0].cashRecords![0].id
    const generate = payload(added, 'generate', { type: 'cashGenerate', recordIds: [id] })
    const made = ok(await store.act(owner, 'runCommand', generate))
    const voucher = made.periods[0].vouchers[0]
    expect(voucher.cashOriginId).toBe(id)
    const unlink = payload(made, 'unlink', { type: 'cashUnlink', id })
    const released = ok(await store.act(owner, 'runCommand', unlink))
    expect(released.logs[0]).toMatchObject({ action: 'cashUnlinkDiscard' })
    expect(released.periods[0].vouchers).toEqual([])
    expect(released.periods[0].cashRecords![0].voucherId).toBeUndefined()
    const changed = await run(released, 'edit', {
      type: 'cashEdit',
      id,
      revision: 3,
      record: { ...entry, income: 300 }
    })
    const next = await run(changed, 'new-draft', generate.command)
    expect(next.periods[0].vouchers).toHaveLength(1)
    expect(next.periods[0].vouchers[0].id).not.toBe(voucher.id)
    for (const q of [generate, unlink]) {
      const replay = ok(await store.act(owner, 'runCommand', q))
      expect(replay).toEqual(next)
    }
    const [saved] = await db.getRepository(FinanceLedgerEntity).findBy(owner)
    expect(saved.receipts.filter((r) => r.command === 'cashUnlink')).toHaveLength(1)
    expect(saved.book).toEqual(next)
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
