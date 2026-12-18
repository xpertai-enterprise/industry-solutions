// Real process restart. No installed application, credentials or existing business database are used.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { LedgerService, requiredDuty } from '../dist/application/ledger-service.js'
import { balances } from '../dist/domain/ledger.js'
import { hasValidApproval } from '../dist/domain/journal.js'
import { chart, sources, months, openingExample } from '../dist/simulation/fixtures.js'

const key = { entityId: 'sample-company', bookId: 'general' }
const expected = [
  { cutoff: 6, profit: 500000, bank: 4700000, ar: 1200000, assets: 5900000, turnover: 4100000 },
  { cutoff: 17, profit: 300000, bank: 5590000, ar: 550000, assets: 6140000, turnover: 5570000 }
]
function write(repo) {
  const service = new LedgerService(repo)
  let book = service.open(
    { key, actorId: 'sample-close', kind: 'human', duties: ['close'] },
    { id: key.bookId, entity: { id: key.entityId, name: '验算企业' }, name: '主账', periods: months, chart },
    new Map(months.map((m) => [m, sources(m)]))
  )
  for (const periodId of months) {
    const period = () => book.periods.find((p) => p.id === periodId)
    function send(command) {
      const duty = requiredDuty(command)
      const result = service.dispatch(
        { kind: 'human', actorId: 'sample-' + duty, duties: [duty], key },
        { key, expectedRevision: book.revision, command, periodId, requestId: periodId + '-' + book.revision }
      )
      assert.equal(result.ok, true, result.message)
      assert.equal(result.replayed, false)
      book = result.book
    }
    if (!book.active) {
      send({ type: 'opening', entries: openingExample(), activate: false })
      send({ type: 'opening', entries: book.opening, activate: true })
    }
    send({ type: 'generate', sources: period().sources.map((s) => s.id) })
    const ids = period().vouchers.map((v) => v.id)
    for (const type of ['submit', 'approve', 'post']) send({ type, ids })
    send({ type: 'closing' })
    const closingIds = [period().vouchers.at(-1).id]
    for (const type of ['approve', 'post']) send({ type, ids: closingIds })
    send({ type: 'close' })
    send({ type: 'publish' })
  }
  console.log('Writer committed both periods, revision', book.revision)
}

function read(repo) {
  const book = repo.load(key)
  assert.equal(book.periods.length, 2)
  for (const [index, p] of book.periods.entries()) {
    const ref = expected[index]
    assert.ok(p.published)
    assert.equal(p.reportRun.cutoffSeq, ref.cutoff)
    assert.equal(p.reportRun.statement.profit, ref.profit)
    assert.equal(p.reportRun.statement.assets, ref.assets)
    assert.equal(p.reportRun.statement.ar, ref.ar)
    assert.equal(p.reportRun.statement.bank, ref.bank)
    assert.ok(p.vouchers.every((v) => hasValidApproval(book, p, v)))
    const computed = repo.recomputeBalances(key, p.id)
    for (const { account, opening, debit, credit, closing } of balances(book, p)) {
      const row = computed.find((r) => r.account.code === account.code)
      assert.deepEqual([row.opening, row.debit, row.credit, row.closing], [opening, debit, credit, closing])
    }
    assert.equal(computed.find((row) => row.account.code === '1002').closing, ref.bank)
    assert.equal(computed.find((row) => row.account.code === '1122').closing, ref.ar)
    for (const side of ['debit', 'credit'])
      assert.equal(
        computed.reduce((n, r) => n + r[side], 0),
        ref.turnover
      )
    console.log(
      'Independent SQL trial balance verified',
      p.id,
      computed.length,
      'accounts',
      p.vouchers.length,
      'vouchers'
    )
  }
}
const [mode, file] = process.argv.slice(2)
if (!mode) {
  const folder = mkdtempSync(join(tmpdir(), 'xpert-finance-proof-'))
  try {
    for (const phase of ['write', 'read']) {
      execFileSync(process.execPath, [fileURLToPath(import.meta.url), phase, join(folder, 'ledger.sqlite')], {
        stdio: 'inherit'
      })
    }
  } finally {
    rmSync(folder, { force: true, recursive: true })
  }
} else {
  assert.ok(mode === 'write' || mode === 'read')
  const { SqliteLedgerRepository } = await import('../dist/infrastructure/sqlite-ledger.js')
  const repo = new SqliteLedgerRepository(file)
  try {
    ;(mode === 'write' ? write : read)(repo)
  } finally {
    repo.close()
  }
}
