import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LedgerService, requiredDuty, type Grant, type Request } from '../application/ledger-service.js'
import { keyOf, type LedgerKey, type Receipt } from '../application/repository.js'
import { demoBook } from '../simulation/actions.js'
import { createBook, months, openingExample } from '../simulation/fixtures.js'
import { balances, statement } from '../domain/ledger.js'
import type { Book, Command } from '../domain/types.js'
import { SqliteLedgerRepository } from './sqlite-ledger.js'

// Snapshot persistence uses JSON. Optional undefined properties are absent and -0 is 0 in this format.
const snapshot = (book: Book): Book => JSON.parse(JSON.stringify(book))
const [oct, nov] = months
let directory: string
let filename: string
const handles = new Set<SqliteLedgerRepository | DatabaseSync>()
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'xpert-finance-'))
  filename = join(directory, 'ledger.sqlite')
})
afterEach(() => {
  for (const handle of handles) handle.close()
  handles.clear()
  rmSync(directory, { recursive: true, force: true })
})
function reopen(previous?: SqliteLedgerRepository) {
  if (previous) {
    previous.close()
    handles.delete(previous)
  }
  const repository = new SqliteLedgerRepository(filename)
  handles.add(repository)
  return repository
}
function inspect() {
  const db = new DatabaseSync(filename)
  handles.add(db)
  return db
}
function send(repo: SqliteLedgerRepository, book: Book, command: Command, requestId: string, periodId = oct) {
  const key = keyOf(book)
  const duty = requiredDuty(command)
  const grant: Grant = { kind: 'human', actorId: 'user-' + duty, key, duties: [duty] }
  const request: Request = { key, periodId, requestId, command, expectedRevision: book.revision }
  const result = new LedgerService(repo).dispatch(grant, request)
  if (!result.ok) throw new Error(result.code + ' ' + result.message)
  return { ...result, request, grant }
}
function nextReceipt(book: Book, id: string): Receipt {
  return {
    requestId: id,
    fingerprint: 'test-' + id,
    actorId: 'fixture',
    command: 'account',
    periodId: oct,
    revision: book.revision,
    message: 'added',
    voucherNumbers: []
  }
}
function expectTrial(repo: SqliteLedgerRepository, book: Book) {
  for (const period of book.periods) {
    const sql = repo.recomputeBalances(keyOf(book), period.id, book.revision)
    expect(sql).toEqual(balances(book, period))
  }
}

describe('SQLite file ledger', () => {
  it('imports an already posted example and reopens both months with the same official numbers and approval evidence', () => {
    const data = demoBook('zh-CN')
    const key = keyOf(data)
    expect(data.revision).toBeGreaterThan(0)
    let repo = reopen()
    expect(repo.create(data)).toBe(true)
    expect(repo.create(data)).toBe(false)
    repo = reopen(repo)
    expect(repo.load(key)).toEqual(snapshot(data))
    expect(repo.load(key, data.revision - 1)).toBeUndefined()
    expectTrial(repo, data)
    const novRows = repo.recomputeBalances(key, nov)
    expect(novRows.find((r) => r.account.code === '1002')).toMatchObject({
      opening: 4700000,
      debit: 1550000,
      credit: 660000,
      closing: 5590000
    })
    expect(novRows.find((r) => r.account.code === '1122')?.closing).toBe(550000)
    const db = inspect()
    const facts = db
      .prepare(
        `SELECT v.period_id, v.number, v.posting_seq, v.voucher_revision, a.approved_revision, a.reviewer, a.content_key
      FROM plugin_finance_voucher v JOIN plugin_finance_approval a USING(entity_id,book_id,voucher_id)
      ORDER BY v.posting_seq`
      )
      .all()
    expect(facts).toHaveLength(16)
    expect(facts[0]).toMatchObject({ period_id: oct, number: '记-001', posting_seq: 1 })
    const first = data.periods[1].vouchers[0]
    expect(facts[6]).toMatchObject({
      period_id: nov,
      number: '记-001',
      posting_seq: 7,
      voucher_revision: first.revision,
      approved_revision: first.approval!.revision,
      reviewer: first.reviewer,
      content_key: first.approval!.contentKey
    })
    expect(db.prepare('SELECT COUNT(*) AS n FROM plugin_finance_opening_line').get()?.n).toBe(3)
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
  })

  it('persists a live posting, replays a lost response after restart and continues through publication', () => {
    let repo = reopen()
    let book = demoBook('zh-CN')
    const before = structuredClone(book)
    expect(repo.create(book)).toBe(true)
    book = send(repo, book, { type: 'closing' }, 'batch', nov).book
    const ids = [book.periods[1].vouchers.at(-1)!.id]
    book = send(repo, book, { type: 'approve', ids }, 'review', nov).book
    const posted = send(repo, book, { type: 'post', ids }, 'post', nov)
    expect(posted.receipt.voucherNumbers).toEqual(['记-011'])
    const { request, grant } = posted
    repo = reopen(repo)
    const service = new LedgerService(repo)
    expect(service.lookup(grant, grant.key, 'post')).toEqual(posted.receipt)
    expect(service.dispatch(grant, request)).toMatchObject({ ok: true, replayed: true, receipt: posted.receipt })
    expect(service.dispatch(grant, { ...request, command: { type: 'post', ids: [] } })).toMatchObject({
      ok: false,
      code: 'request_reused'
    })
    book = send(repo, posted.book, { type: 'close' }, 'lock', nov).book
    book = send(repo, book, { type: 'publish' }, 'publish', nov).book
    repo = reopen(repo)
    expect(repo.load(grant.key, before.revision)).toEqual(snapshot(before))
    expect(repo.load(grant.key)).toEqual(snapshot(book))
    expectTrial(repo, before)
    expectTrial(repo, book)
    expect(statement(book, book.periods[1])).toMatchObject({ profit: 300000, assets: 6140000, cashChange: 890000 })
    expect(repo.recomputeBalances(grant.key, nov).reduce((n, r) => n + r.debit, 0)).toBe(5570000)
  })

  it('isolates identical request IDs and official numbers by entity and book, with no materialization of draft openings', () => {
    let repo = reopen()
    const keys: LedgerKey[] = [
      { entityId: 'subject-a', bookId: 'main' },
      { entityId: 'subject-b', bookId: 'main' },
      { entityId: 'subject-a', bookId: 'secondary' }
    ]
    keys.forEach((key, i) => {
      let book = createBook(key.bookId, '企业', '主账', true, key.entityId)
      expect(repo.create(book)).toBe(true)
      const opening = openingExample()
      opening[0].debit += i
      opening[2].credit += i
      book = send(repo, book, { type: 'opening', entries: opening, activate: false }, 'park').book
      expect(repo.recomputeBalances(key, oct).every((r) => r.opening === 0)).toBe(true)
      book = send(repo, book, { type: 'opening', entries: opening, activate: true }, 'activate').book
      book = send(repo, book, { type: 'generate', sources: ['R01'] }, 'generate').book
      const ids = [book.periods[0].vouchers[0].id]
      book = send(repo, book, { type: 'submit', ids }, 'submit').book
      book = send(repo, book, { type: 'approve', ids }, 'approve').book
      expect(repo.recomputeBalances(key, oct).every((r) => r.debit === 0 && r.credit === 0)).toBe(true)
      book = send(repo, book, { type: 'post', ids }, 'post').book
      expectTrial(repo, book)
    })
    repo = reopen(repo)
    keys.forEach((key, i) => {
      expect(repo.receipt(key, 'post')?.voucherNumbers).toEqual(['记-001'])
      expect(repo.recomputeBalances(key, oct).find((r) => r.account.code === '1002')?.opening).toBe(5000000 + i)
      expect(repo.load(key)?.periods[0].vouchers[0].postingSeq).toBe(1)
    })
    const other = { ...keys[1], bookId: 'secondary' }
    expect(repo.load(other)).toBeUndefined()
    expect(repo.receipt(other, 'post')).toBeUndefined()
    expect(repo.recomputeBalances(other, oct)).toEqual([])
    expect(repo.recomputeBalances(keys[0], '2099-01')).toEqual([])
  })

  it('requires a fresh version and an unused receipt for two writers sharing one file', () => {
    const a = reopen(),
      b = reopen()
    const base = createBook('common', '甲', '主账', false)
    const key = keyOf(base)
    expect(a.create(base)).toBe(true)
    expect(b.create(base)).toBe(false)
    const first = a.load(key)!,
      other = b.load(key)!
    const r = send(a, first, { type: 'opening', entries: openingExample(), activate: false }, 'first')
    const stale = { ...other, revision: other.revision + 1 }
    expect(b.commit(key, other.revision, stale, nextReceipt(stale, 'second'))).toBe(false)
    expect(a.receipt(key, 'second')).toBeUndefined()
    const follow = { ...r.book, revision: r.book.revision + 1 }
    expect(b.commit(key, r.book.revision, follow, nextReceipt(follow, 'first'))).toBe(false)
    expect(b.commit({ ...key, entityId: 'wrong' }, r.book.revision, follow, nextReceipt(follow, 'wrong'))).toBe(false)
    expect(a.load(key)).toEqual(snapshot(r.book))
    const updated = send(
      b,
      r.book,
      { type: 'account', account: { code: '1999', name: '新增科目', category: 'asset' } },
      'second'
    )
    expectTrial(a, r.book)
    expectTrial(a, updated.book)
    expect(a.load(key)).toEqual(snapshot(updated.book))
  })

  it('rolls back the entire transaction if a receipt cannot be persisted after posting', () => {
    let repo = reopen()
    const original = demoBook('zh-CN')
    expect(repo.create(original)).toBe(true)
    const key = keyOf(original)
    const draft = send(repo, original, { type: 'closing' }, 'batch', nov).book
    const ids = [draft.periods[1].vouchers.at(-1)!.id]
    const approved = send(repo, draft, { type: 'approve', ids }, 'review', nov).book
    const db = inspect()
    db.exec(`CREATE TRIGGER fail_receipt BEFORE INSERT ON plugin_finance_receipt
      WHEN NEW.request_id='fault' BEGIN SELECT RAISE(ABORT,'test receipt failure'); END`)
    const service = new LedgerService(repo)
    const result = service.dispatch(
      { kind: 'human', key, actorId: 'poster', duties: ['post'] },
      { key, requestId: 'fault', periodId: nov, expectedRevision: approved.revision, command: { type: 'post', ids } }
    )
    expect(result).toMatchObject({ ok: false, code: 'unknown', effect: 'unknown' })
    expect(db.prepare('SELECT COUNT(*) AS n FROM plugin_finance_voucher').get()?.n).toBe(16)
    expect(db.prepare('SELECT COUNT(*) AS n FROM plugin_finance_approval').get()?.n).toBe(16)
    repo = reopen(repo)
    expect(repo.receipt(key, 'fault')).toBeUndefined()
    expect(repo.load(key)).toEqual(snapshot(approved))
    expect(repo.load(key, approved.revision + 1)).toBeUndefined()
    expectTrial(repo, approved)
    const next = send(repo, approved, { type: 'post', ids }, 'confirmed-after-inspection', nov)
    expect(next.receipt.voucherNumbers).toEqual(['记-011'])
  })

  it('rejects changes to issued facts both through later snapshots and direct SQL updates', () => {
    const repo = reopen(),
      book = demoBook('zh-CN'),
      key = keyOf(book)
    expect(repo.create(book)).toBe(true)
    const attempt = (change: (next: Book) => void) => {
      const next = structuredClone(book)
      next.revision++
      change(next)
      expect(() => repo.commit(key, book.revision, next, nextReceipt(next, 'tampered'))).toThrow()
      expect(repo.load(key)).toEqual(snapshot(book))
      expect(repo.receipt(key, 'tampered')).toBeUndefined()
    }
    attempt((b) => {
      b.periods[1].vouchers[0].summary = 'altered'
    })
    attempt((b) => {
      b.periods[1].vouchers.pop()
    })
    attempt((b) => {
      b.opening[0].debit++
    })
    attempt((b) => {
      b.accounts[0].name = 'altered'
    })
    const db = inspect()
    expect(() => db.exec('UPDATE plugin_finance_journal_line SET cents=cents+1')).toThrow(/append-only/)
    expect(() => db.exec('DELETE FROM plugin_finance_approval')).toThrow(/append-only/)
    expectTrial(repo, book)
  })

  it('preserves the closed chart and signed report when a later month introduces another account', () => {
    const earlier = demoBook('zh-CN')
    const key = keyOf(earlier)
    let repo = reopen()
    expect(repo.create(earlier)).toBe(true)
    const later = send(
      repo,
      earlier,
      { type: 'account', account: { code: '1999', name: '新科目', category: 'asset' } },
      'add',
      nov
    ).book
    repo = reopen(repo)
    expectTrial(repo, later)
    expect(repo.recomputeBalances(key, oct).some((r) => r.account.code === '1999')).toBe(false)
    expect(repo.recomputeBalances(key, nov).some((r) => r.account.code === '1999')).toBe(true)
    expect(repo.recomputeBalances(key, nov, earlier.revision).some((r) => r.account.code === '1999')).toBe(false)
    expect(repo.load(key)?.periods[0].reportRun).toEqual(snapshot(earlier).periods[0].reportRun)
    const invalid = structuredClone(later)
    invalid.revision++
    invalid.periods[0].published = false
    expect(() => repo.commit(key, later.revision, invalid, nextReceipt(invalid, 'undo'))).toThrow(/Published report/)
    expect(repo.load(key)).toEqual(snapshot(later))
  })

  it('rejects duplicate numbers and stale approvals without leaving a partial book', () => {
    const repo = reopen(),
      book = demoBook('zh-CN'),
      key = keyOf(book)
    const duplicate = structuredClone(book)
    duplicate.periods[0].vouchers[1].number = duplicate.periods[0].vouchers[0].number
    expect(() => repo.create(duplicate)).toThrow(/UNIQUE/)
    const unsigned = structuredClone(book)
    unsigned.periods[0].vouchers[1].entries[0].debit++
    expect(() => repo.create(unsigned)).toThrow(/invalid posted voucher/)
    expect(repo.load(key)).toBeUndefined()
    expect(repo.recomputeBalances(key, oct)).toEqual([])
    expect(repo.create(book)).toBe(true)
    expectTrial(repo, book)
  })
})
