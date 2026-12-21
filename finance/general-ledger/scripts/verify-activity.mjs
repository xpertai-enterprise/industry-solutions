import 'reflect-metadata'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import { FinanceLedgerEntity, FinanceStore } from '../dist/lib/platform/index.js'
import { activityEntities, DomainFact, JournalFact, Intent, Evidence } from '../dist/lib/platform/activity.entity.js'
import { FinanceEvents } from '../dist/lib/platform/events.js'
import { FinanceEvidence } from '../dist/lib/platform/evidence.js'
import { ledgerTool } from '../dist/lib/ledger-tools.js'
import { openingExample } from '../dist/simulation/fixtures.js'

// Explicitly opt in to an isolated disposable test database. Never infer a URL from the host.
const port = Number(process.env.FINANCE_ISOLATED_TEST_PORT)
assert(port > 1024 && port !== 5432 && port !== 5433 && process.env.POSTGRES_PASSWORD)
const db = await new DataSource({
  type: 'postgres',
  host: '127.0.0.1',
  port,
  database: 'postgres',
  username: 'postgres',
  password: process.env.POSTGRES_PASSWORD,
  entities: [FinanceLedgerEntity, ...activityEntities],
  synchronize: true
}).initialize()
try {
  const owner = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const store = new FinanceStore(db.getRepository(FinanceLedgerEntity))
  const { Subscription } = await import('../dist/lib/platform/activity.entity.js')
  const events = new FinanceEvents(db.getRepository(Subscription))
  const evidence = new FinanceEvidence(db.getRepository(Evidence))
  const get = async (result) => {
    const r = await result
    assert(r.ok, r.message)
    return r.book
  }
  let book = await get(
    store.act(owner, 'createBook', { requestId: 'init', company: '领航回款演练', name: '总账', sample: true })
  )
  const action = (payload) => store.act(owner, 'runCommand', payload)
  const args = (command) => ({
    bookId: book.id,
    entityId: book.entityId,
    expectedRevision: book.revision,
    periodId: period,
    requestId: randomUUID(),
    command
  })
  const run = async (command) => (book = await get(action(args(command))))
  let period = '2026-10'
  const generate = async (sources) => {
    await run({ type: 'generate', sources })
    const ids = book.periods
      .find((p) => p.id === period)
      .vouchers.filter((v) => v.status === 'draft')
      .map((v) => v.id)
    await run({ type: 'submit', ids })
    await run({ type: 'approve', ids })
    return { type: 'post', ids }
  }
  await run({ type: 'opening', entries: openingExample(), activate: false })
  await run({ type: 'opening', entries: book.opening, activate: true })
  await run(await generate(book.periods[0].sources.map((s) => s.id)))
  await run({ type: 'closing' })
  const ids = [book.periods[0].vouchers.at(-1).id]
  for (const type of ['approve', 'post']) await run({ type, ids })
  await run({ type: 'close' })
  await run({ type: 'publish' })
  period = '2026-11'
  await run(await generate(['R03']))
  const criterion = { bookId: book.id }
  const beforeReview = await db.manager.countBy(DomainFact, criterion)
  assert(beforeReview > 0)
  const conversationId = randomUUID(),
    workspaceId = randomUUID()
  const bind = async (mode, types, overrides = {}) => {
    const xpertId = randomUUID()
    const data = await events.register(
      owner,
      { assistant: xpertId, workspace: workspaceId, project: '', conversationId },
      { bookId: book.id, mode, types, quietStart: 0, quietEnd: 0, ...overrides }
    )
    const c = {
      ...owner,
      workspaceId,
      xpertId,
      signal: new AbortController().signal,
      sourceBindingRef: data.sourceBindingRef,
      bindingId: randomUUID(),
      bindingRevision: 1
    }
    await assert.rejects(events.configure({ ...c, userId: randomUUID() }, true))
    await events.configure(c, true)
    return c
  }
  const ar = 'finance.receivable.changed'
  const c = await bind('inbox', [ar, 'finance.voucher.posted'])
  const wake = await bind('immediate', [ar])
  const posted = 'finance.voucher.posted'
  const batch = await bind('digest', [posted], { windowMinutes: 1 })
  const stopped = await bind('digest', [posted])
  const unknown = await bind('immediate', [posted])
  const budget = await bind('immediate', [posted], { dailyLimit: 1 })
  const stale = await bind('inbox', [ar])
  await events.configure({ ...stale, bindingRevision: 2 }, false)
  const ctx = { ...owner, inputMessageId: randomUUID(), executionId: randomUUID(), conversationId }
  const audit = {
    store: evidence,
    context: ctx,
    authorize: () => owner
  }
  const agent = ledgerTool('accountant', () => store.list(owner), audit)
  const analyst = ledgerTool('analyst', () => store.list(owner), audit)
  const ask = async (input) => JSON.parse(await (input.op === 'overview' ? analyst : agent).invoke(input))
  const q = { op: 'receivables', period, customer: '领航信息' }
  const old = await ask(q)
  assert.equal(old.items[0].closing, '9000.00')
  const initial = await ask({ op: 'overview', period })
  const post = args(await generate(['R03-P']))
  // Submission and approval are committed events, independent of the posting transaction below.
  const baseline = await db.manager.countBy(DomainFact, criterion)
  assert.equal(baseline, beforeReview + 2)
  // Simulate a crash after CAS by failing just after the domain-fact INSERT inside the same database transaction.
  const subscriber = {
    afterInsert(e) {
      if (e.metadata.target === DomainFact) throw new Error('fault_injection')
    }
  }
  db.subscribers.push(subscriber)
  assert.equal((await action(post)).ok, false)
  db.subscribers.pop()
  assert.equal((await store.list(owner))[0].revision, book.revision)
  assert.equal(await db.manager.countBy(DomainFact, criterion), baseline)
  const [one, two] = await Promise.all([get(action(post)), get(action(post))])
  assert.equal(one.revision, two.revision)
  assert.equal(await db.manager.countBy(DomainFact, criterion), baseline + 2)
  assert.equal((await action({ ...post, command: { type: 'submit', ids: post.command.ids } })).ok, false)
  assert.equal(await db.manager.countBy(JournalFact, { binding: stale.bindingId }), 0)
  assert.equal(await db.manager.countBy(JournalFact, { binding: c.bindingId }), 2)
  const changed = await ask({ op: 'version', book: old.book.ref, revision: old.revision })
  assert.equal(changed.error.code, 'REVISION_CHANGED')
  ctx.inputMessageId = randomUUID()
  const now = await ask(q)
  assert.equal(now.items[0].closing, '5500.00')
  assert.equal((await ask({ op: 'overview', period })).current.coreRevenue, initial.current.coreRevenue)
  const voucher = await ask({ op: 'voucher', period, voucher: 'R03-P' })
  assert.equal(voucher.debit, '3500.00')
  const observations = await db.manager.findBy(Evidence, criterion)
  assert(observations.some((r) => r.summary.kind === 'profit') && observations.some((r) => r.summary.kind === 'cash'))
  const { placeholder } = await import('../dist/lib/platform/evidence.js')
  const oldRow = observations.find((r) => r.revision === old.revision && r.summary.kind === 'receivables')
  const request = [{ key: '1', card: placeholder(oldRow.id), messageId: 'answer', executionId: ctx.executionId }]
  const viewer = { ...owner, conversationId, threadId: 'main', signal: c.signal }
  const [card] = await evidence.resolveMany(viewer, request)
  assert.equal(card.status, 'resolved')
  assert(JSON.stringify(card.card.content).includes('9000.00'))
  assert(!JSON.stringify(card.card.content).includes('5500.00'))
  assert.equal((await evidence.resolveMany({ ...viewer, userId: randomUUID() }, request))[0].status, 'unavailable')
  const received = new Map()
  const publisher = {
    async publish(event) {
      const found = received.get(event.sourceEventId)
      if (found) return { status: 'duplicate', receiptId: found.receiptId }
      const receiptId = randomUUID()
      received.set(event.sourceEventId, { receiptId, event, fence: '1' })
      return { status: 'accepted', receiptId }
    }
  }
  await assert.rejects(
    events.drain(
      c,
      {
        async publish(event) {
          await publisher.publish(event)
          throw Error('lost_ack')
        }
      },
      8
    )
  )
  await Promise.all([events.drain(c, publisher, 8), events.drain(c, publisher, 8)])
  assert.equal(received.size, 2)
  for (const d of received.values()) {
    const a = await events.handle(c, d)
    assert.equal(a.status, 'handled')
    assert.deepEqual(await events.handle(c, { ...d, fence: '2' }), a)
  }
  received.clear()
  await events.drain(wake, publisher, 8)
  assert.equal(received.size, 1)
  const d = [...received.values()][0]
  let calls = 0
  const follow = {
    async wake(input) {
      assert.equal(input.conversationId, conversationId)
      calls++
    }
  }
  assert.equal((await events.handle(wake, d, follow)).status, 'handled')
  await events.handle(wake, { ...d, fence: '2' }, follow)
  assert.equal(calls, 1)
  assert.equal(await db.manager.countBy(Intent, { subscription: wake.sourceBindingRef, state: 'accepted' }), 1)
  // A lost wake acknowledgement cannot authorize a second model run.
  const collect = async (context) => {
    received.clear()
    await events.drain(context, publisher, 8)
    return [...received.values()]
  }
  const [ambiguous] = await collect(unknown)
  let effects = 0
  await assert.rejects(
    events.handle(unknown, ambiguous, {
      async wake() {
        effects++
        throw new Error('ack_after_effect')
      }
    }),
    /ack_after_effect/
  )
  assert.equal((await events.handle(unknown, { ...ambiguous, fence: '2' }, follow)).status, 'blocked')
  assert.equal(effects, 1)
  assert.equal(calls, 1)
  const [firstBudget] = await collect(budget)
  assert.equal((await events.handle(budget, firstBudget, follow)).status, 'handled')
  assert.equal(calls, 2)
  assert.deepEqual(await collect(batch), [])
  const pending = { subscription: batch.sourceBindingRef, state: 'waiting' }
  const firstDue = (await db.manager.findOneByOrFail(Intent, pending)).due
  await events.configure({ ...stopped, bindingRevision: 2 }, false)
  assert.equal(await db.manager.countBy(Intent, { subscription: stopped.sourceBindingRef, state: 'cancelled' }), 1)
  book = one
  await run(await generate(['B01']))
  const [settled] = await collect(wake)
  assert.equal((await events.handle(wake, settled, follow)).reasonCode, 'settled')
  const [secondBudget] = await collect(budget)
  assert.equal((await events.handle(budget, secondBudget, follow)).reasonCode, 'budget_or_quiet')
  assert.equal(calls, 2)
  assert.equal((await db.manager.findOneByOrFail(Intent, pending)).due, firstDue)
  const [prior] = await collect(batch)
  assert.equal((await events.handle(batch, prior, follow)).reasonCode, 'superseded')
  const nowFn = Date.now
  try {
    Date.now = () => Date.parse(firstDue) + 100
    const [latest] = await collect(batch)
    assert.equal((await events.handle(batch, latest, follow)).status, 'handled')
    await events.handle(batch, { ...latest, fence: '2' }, follow)
    assert.equal(calls, 3)
  } finally {
    Date.now = nowFn
  }
  console.log(
    'PostgreSQL verified: 9000 -> 5500, unchanged income, two receipt facts, overlapping subscriptions, rollback, concurrent replay, lost ACK, revocation, authorization, card snapshot, digest merge, cancellation, budget, settled balances and uncertain wake (stub).'
  )
} finally {
  await db.destroy()
}
