import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import {
  DefaultRuntimeCapabilityRegistry,
  AssistantTaskRuntimeCapability,
  RequestContext,
  type AgentMiddlewareAssistantTaskInput,
  type AgentMiddlewareAssistantTaskStatusInput,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectTasksRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  type ManagedQueueService,
  type ManagedQueueEnqueueInput,
  type ProjectAccessApi
} from '@xpert-ai/plugin-sdk'
import { DataSource } from 'typeorm'
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
import { businessEvents } from '../../domain/events.js'
import { claimFollowUp, reconcileFollowUp, type FollowUpState } from '../../domain/follow-up.js'
import type { Book, Command, Draft } from '../../domain/types.js'
import { memberCode } from '../platform/collaboration.js'
import { FinanceStore, FinanceLedgerEntity, type FinanceResult, type FinanceScope } from '../platform/index.js'
import { projectType, slots, configuration, subjectRef } from '../month-close/configuration.js'
import { digest, objectKey, subject, targetDigest } from '../month-close/facts.js'
import type { CloseWork } from '../../domain/month-close.js'
import { CloseProject } from '../month-close/project.js'
import { FEATURE, PLUGIN } from '../workbench.js'
import { bindings } from '../capabilities.js'
import { FollowUpAssistant } from './assistant.js'
import { FollowUps } from './service.js'
import { FollowUpEntity, scoped } from './entity.js'
import { FollowUpWake, job } from './wake.js'

const owner: FinanceScope = { tenantId: 'local-test', organizationId: 'org', userId: 'owner' }
const reviewer = { ...owner, userId: 'reviewer' }
const alternate = { ...owner, userId: 'alternate' }
const preparer = { ...owner, userId: 'preparer' }
const poster = { ...owner, userId: 'poster' }
const projectId = randomUUID(),
  round = randomUUID(),
  periodId = '2026-12'
const draft: Draft = {
  summary: '销售确认',
  evidence: '验收及收款依据',
  date: '2026-12-10',
  entries: [
    { code: '1002', flow: 'sales', debit: 300000, credit: 0 },
    { code: '1122', aux: '测试客户', debit: 200000, credit: 0 },
    { code: '5001', debit: 0, credit: 500000 }
  ]
}

const unused = async (): Promise<never> => {
  throw Error('Unexpected operation')
}
function assertOK(result: FinanceResult) {
  if (!result.ok) throw Error(result.message)
  return result.book
}

let db: DataSource, store: FinanceStore, wake: FollowUpWake, book: Book, service: FollowUps
let dispatchEnabled: boolean
let archived: boolean, denied: Set<string>, queued: ManagedQueueEnqueueInput[]
const refreshed = vi.fn()
const tickets = () => db.getRepository(FollowUpEntity)
const row = () => store.closeRow(owner, { bookId: book.id, entityId: book.entityId })
const current = (index = 0) => book.periods[0].vouchers[index]
const load = (id: string) => tickets().findOneByOrFail({ id })
const act = (
  scope: FinanceScope,
  command: Command,
  requestId: string = randomUUID(),
  expectedRevision = book.revision
) =>
  store.act(scope, 'runCommand', {
    entityId: book.entityId,
    bookId: book.id,
    periodId,
    requestId,
    expectedRevision,
    command
  })
async function commit(scope: FinanceScope, command: Command, requestId?: string) {
  const before = book
  assertOK(await act(scope, command, requestId))
  book = (await row()).book
  return businessEvents(before, book)
}
async function grant(scope: FinanceScope, role: Extract<Command, { type: 'access' }>['role']) {
  await commit(owner, { type: 'access', code: memberCode(scope), role, expires: '2099-12-31' })
}

beforeEach(async () => {
  db = await new DataSource({
    type: 'sqljs',
    entities: [FinanceLedgerEntity, FollowUpEntity],
    synchronize: true
  }).initialize()
  archived = false
  queued = []
  denied = new Set()
  const queue: ManagedQueueService = {
    async enqueue(input) {
      queued.push(input)
      return { jobId: input.jobId! }
    },
    getJob: unused,
    cancel: unused,
    getExecutionPoolHealth: unused,
    getRedis: unused
  }
  const access: ProjectAccessApi = {
    async listReadable({ actor, projectIds }) {
      if (
        !actor.userId ||
        denied.has(actor.userId) ||
        actor.tenantId !== owner.tenantId ||
        actor.organizationId !== owner.organizationId ||
        !projectIds?.includes(projectId)
      )
        return []
      return [{ ...projectType, projectId, archived, role: 'editor', canManage: false }]
    },
    assertEdit: unused,
    assertManage: unused,
    assertAssistant: unused
  }
  dispatchEnabled = true
  refreshed.mockClear()
  const runtime = new DefaultRuntimeCapabilityRegistry([
    [ProjectTasksRuntimeCapability, { refresh: refreshed }],
    [ProjectAccessRuntimeCapability, access],
    [
      ProjectPipelinesRuntimeCapability,
      {
        graph: async (_: unknown, id: string) => ({
          instance: { id },
          roundId: round,
          dispatchEnabled,
          historical: false,
          runState: 'waiting',
          round: { state: 'awaiting_new_subject' },
          attentions: [],
          nodes: ['ready', 'rework'].map((nodeKey) => ({
            projection: { nodeKey, state: { applicability: 'selected', lifecycle: 'completed' } }
          }))
        })
      }
    ]
  ])
  wake = new FollowUpWake(queue, tickets(), runtime)
  store = new FinanceStore(db.getRepository(FinanceLedgerEntity), wake)
  const project = new CloseProject(store, runtime)
  service = new FollowUps(tickets(), project, wake, new FollowUpAssistant(project, tickets()))
  book = assertOK(
    await store.act(owner, 'createBook', {
      company: '虚构公司',
      name: '协作账',
      sample: false,
      start: periodId,
      shared: true,
      requestId: 'open'
    })
  )
  await grant(reviewer, 'review')
  await grant(alternate, 'review')
  await grant(preparer, 'prepare')
  await grant(poster, 'post')
  await commit(owner, { type: 'opening', entries: [], activate: false })
  await commit(reviewer, { type: 'opening', entries: [], activate: true })
  await commit(owner, { type: 'save', draft, submit: true })
  book = await store.saveClose(await row(), (b) => {
    b.monthCloseProjectId = projectId
    b.periods[0].monthClose = { work: [], corrections: [] }
  })
})

afterEach(async () => {
  vi.restoreAllMocks()
  if (db?.isInitialized) await db.destroy()
})

function stage(voucherId: string, previous?: FollowUpState) {
  return reconcileFollowUp(previous, {
    book,
    voucherId,
    period: book.periods[0],
    ownerCode: memberCode(owner),
    now: Date.now()
  })
}
async function ticket(index = 0) {
  const voucherId = current(index).id
  return tickets().save(
    tickets().create({
      ...owner,
      projectId,
      bookId: book.id,
      entityId: book.entityId,
      periodId,
      voucherId,
      instanceId: randomUUID(),
      round: 1,
      sourceRoundId: round,
      assistantId: randomUUID(),
      assistantRole: 'reviewer',
      maker: current(index).author,
      version: 1,
      state: stage(voucherId),
      history: [],
      runKey: '',
      pastRuns: []
    })
  )
}
async function saveState(ticket: FollowUpEntity, state: FollowUpState) {
  return (await tickets().update(scoped(ticket), { state, version: ticket.version + 1 })).affected
}
async function assign(item: FollowUpEntity, actor: FinanceScope) {
  const updated = claimFollowUp(item.state, memberCode(actor))
  if (!updated) throw Error('Candidate not eligible')
  expect(await saveState(item, updated)).toBe(1)
  return load(item.id)
}
async function refresh(t: FollowUpEntity) {
  expect(await saveState(t, stage(t.voucherId, t.state))).toBe(1)
  return load(t.id)
}

describe('shared month-end corrective work in the ledger command path', () => {
  it('keeps an existing pending voucher unsigned and blocks self-review before and after task creation', async () => {
    const initial = structuredClone(book)
    const command: Command = { type: 'approve', ids: [current().id] }
    expect(await act(owner, command)).toMatchObject({ ok: false })
    const item = await ticket()
    expect(item.state.candidates).toEqual([memberCode(reviewer), memberCode(alternate)].sort())
    expect(claimFollowUp(item.state, memberCode(owner))).toBeUndefined()
    expect(await wake.writable(owner, await row(), periodId, command)).toBe(false)
    expect(await act(owner, command)).toMatchObject({ ok: false })
    expect(await act(reviewer, command)).toMatchObject({ ok: false, code: 'forbidden' })
    expect(await act(alternate, { type: 'reject', ids: command.ids, reason: '退回' })).toMatchObject({
      ok: false,
      code: 'forbidden'
    })
    expect((await row()).book).toEqual(initial)
    expect(queued).toHaveLength(0)
  })

  it('accepts only one competing claim and rechecks actor, project and book authorization before signing', async () => {
    const item = await ticket()
    const before = book.revision
    const actors = [reviewer, alternate]
    const attempts = await Promise.all(
      actors.map((who) => saveState(item, claimFollowUp(item.state, memberCode(who))!))
    )
    expect([...attempts].sort()).toEqual([0, 1])
    const winner = actors[attempts.indexOf(1)],
      loser = actors[attempts.indexOf(0)]
    expect((await load(item.id)).state.claimedBy).toBe(memberCode(winner))
    const approve: Command = { type: 'approve', ids: [current().id] }
    expect(await act(loser, approve)).toMatchObject({ ok: false, code: 'forbidden' })
    denied.add(winner.userId)
    expect(await act(winner, approve)).toMatchObject({ ok: false, code: 'forbidden' })
    denied.clear()
    archived = true
    expect(await act(winner, approve)).toMatchObject({ ok: false, code: 'forbidden' })
    archived = false
    expect((await row()).revision).toBe(before)
    expect(queued).toEqual([])
    await grant(winner, 'revoke')
    expect(await act(winner, approve)).toMatchObject({ ok: false })
    expect((await refresh(await load(item.id))).state.claimedBy).toBe(memberCode(loser))
    await commit(loser, approve)
    expect(current()).toMatchObject({ reviewer: memberCode(loser), status: 'approved' })
  })

  it('tracks the original maker through rejection, resubmission, signature and posting with one task and truthful audit events', async () => {
    let t = await assign(await ticket(), reviewer)
    const id = current().id,
      ids = [id]
    const rejected = await commit(reviewer, { type: 'reject', ids, reason: '核对银行回单' })
    expect(rejected.map((e) => e.type)).toEqual(['finance.voucher.rejected'])
    expect(queued).toHaveLength(0)
    const amend: Command = {
      type: 'save',
      id,
      revision: current().revision,
      draft: { ...draft, evidence: '核过回单' },
      submit: true
    }
    expect(await act(owner, amend)).toMatchObject({ ok: false, code: 'forbidden' })
    t = await refresh(t)
    expect(t.state).toMatchObject({ stage: 'correct', claimedBy: memberCode(owner) })
    await expect(
      service.claim(owner, { id: t.id, version: t.version, entityId: book.entityId, bookId: book.id, periodId })
    ).rejects.toThrow('FINANCE_FOLLOW_UP_DENIED')
    expect(await act(preparer, amend)).toMatchObject({ ok: false, code: 'forbidden' })
    expect(await act(owner, { type: 'discard', id })).toMatchObject({ ok: false, code: 'forbidden' })
    const submitted = await commit(owner, amend)
    expect(submitted.map((e) => e.type)).toEqual(['finance.voucher.submitted'])
    t = await assign(await refresh(t), alternate)
    const revision = book.revision
    const approved = await commit(alternate, { type: 'approve', ids }, 'review-once')
    expect(approved).toEqual([
      { type: 'finance.voucher.approved', period: periodId, voucher: id, postingSeq: 0, revision: book.revision }
    ])
    expect(current()).toMatchObject({ status: 'approved', author: memberCode(owner), reviewer: memberCode(alternate) })
    expect(current().number).toBeUndefined()
    expect(book.logs[0]).toMatchObject({ action: 'approve', actor: memberCode(alternate), period: periodId })
    expect(queued).toHaveLength(1)
    expect(await act(alternate, { type: 'approve', ids }, 'review-once', revision)).toMatchObject({ ok: true })
    expect(queued).toHaveLength(1)
    t = await assign(await refresh(t), poster)
    expect(await act(owner, { type: 'post', ids })).toMatchObject({ ok: false, code: 'forbidden' })
    const events = await commit(poster, { type: 'post', ids })
    expect(events).toContainEqual({
      type: 'finance.voucher.posted',
      voucher: id,
      period: periodId,
      postingSeq: 1,
      revision: book.revision
    })
    expect(current()).toMatchObject({ postedBy: memberCode(poster), status: 'posted', number: '记-001' })
    expect(book.logs[0]).toMatchObject({ action: 'post', actor: memberCode(poster) })
    expect((await refresh(t)).state.stage).toBe('verify')
    expect(await tickets().count()).toBe(1)
    expect(queued).toHaveLength(1)
    for (const event of queued) {
      expect(event).toMatchObject({
        ...job,
        ...owner,
        payload: { periodId, bookId: book.id, entityId: book.entityId, round, probe: 0 }
      })
      expect(JSON.stringify(event)).not.toContain('测试客户')
    }
  })

  it('denies a paused or stale task and rejects an entire mixed-claim batch instead of posting a subset', async () => {
    await commit(owner, { type: 'save', draft, submit: true })
    const one = await assign(await ticket(), reviewer),
      two = await assign(await ticket(1), alternate)
    const approve: Command = { type: 'approve', ids: [one.voucherId] }
    expect(await act(reviewer, { type: 'approve', ids: [one.voucherId, two.voucherId] })).toMatchObject({
      ok: false,
      code: 'forbidden'
    })
    expect(await saveState(one, { ...one.state, paused: true })).toBe(1)
    expect(await act(reviewer, approve)).toMatchObject({ ok: false, code: 'forbidden' })
    expect(await saveState(await load(one.id), { ...one.state, voucherRevision: 0 })).toBe(1)
    expect(await act(reviewer, approve)).toMatchObject({ ok: false, code: 'forbidden' })
    expect((await row()).book.periods[0].vouchers.map((v) => v.status)).toEqual(['pending', 'pending'])
    expect(queued).toEqual([])
    await wake.changed(await row(), periodId, reviewer)
    expect(queued).toHaveLength(0)
    await wake.changed(await row(), periodId, owner)
    expect(queued).toHaveLength(1)
  })
})

describe('follow-up service authorization and atomic claim', () => {
  it('grants one review claim to a current eligible project member and replays without a second audit or wake', async () => {
    const item = await ticket()
    const request = { id: item.id, version: item.version, periodId, bookId: book.id, entityId: book.entityId }
    const initial = structuredClone(book)
    const deny = 'FINANCE_FOLLOW_UP_DENIED'
    const changed = 'FINANCE_FOLLOW_UP_REFRESH_REQUIRED'
    await expect(service.claim(owner, request)).rejects.toThrow(deny)
    await expect(service.claim(poster, request)).rejects.toThrow(deny)
    await expect(service.claim(reviewer, { ...request, bookId: randomUUID() })).rejects.toThrow(deny)
    await expect(service.claim({ ...reviewer, organizationId: 'elsewhere' }, request)).rejects.toThrow(deny)
    await expect(service.claim(reviewer, { ...request, version: item.version + 1 })).rejects.toThrow(changed)
    denied.add(reviewer.userId)
    await expect(service.claim(reviewer, request)).rejects.toThrow('FINANCE_PROJECT_ACCESS_REQUIRED')
    denied.clear()
    dispatchEnabled = false
    await expect(service.claim(reviewer, request)).rejects.toThrow(changed)
    dispatchEnabled = true
    expect(queued).toHaveLength(0)
    const actors = [reviewer, alternate]
    const results = await Promise.allSettled(actors.map((actor) => service.claim(actor, request)))
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    const winner = actors[results.findIndex((r) => r.status === 'fulfilled')]
    const loser = actors[results.findIndex((r) => r.status === 'rejected')]
    await expect(service.claim(winner, request)).resolves.toEqual({ ok: true, count: 1 })
    await expect(service.claim(loser, { ...request, version: item.version + 1 })).rejects.toThrow(changed)
    const saved = await load(item.id)
    expect(saved.version).toEqual(item.version + 1)
    expect(saved.history).toMatchObject([{ stage: 'review', event: 'claimed' }])
    expect(saved.state.claimedBy).toEqual(memberCode(winner))
    expect(refreshed).toHaveBeenCalledExactlyOnceWith({ actor: winner, projectId })
    // A reviewer cannot create a job under the manager's identity.
    expect(queued).toHaveLength(0)
    expect((await row()).book).toEqual(initial)
    const command: Command = { type: 'approve', ids: [item.voucherId] }
    expect(await act(loser, command)).toMatchObject({ ok: false, code: 'forbidden' })
    await commit(winner, command)
    expect(current()).toMatchObject({ status: 'approved', reviewer: memberCode(winner) })
  })
})

describe('follow-up cards from the ledger view projection', () => {
  const cards = async (actor: FinanceScope, project = '', books?: Book[]) =>
    (await service.cards(actor, books ?? (await store.list(actor, true)), 'reviewer', 'review', project)).get(
      book.id
    ) ?? []

  it('shows the correct shared ledger action without revealing project membership or signer codes', async () => {
    const task = await ticket()
    const visible = await store.list(reviewer, true)
    expect(visible[0]).not.toHaveProperty('monthCloseProjectId')
    const offered = await cards(reviewer, '', visible)
    expect(offered).toMatchObject([
      {
        id: task.id,
        stage: 'review',
        period: periodId,
        version: 1,
        claim: 'eligible',
        voucherId: task.voucherId,
        summary: draft.summary,
        amount: 500000,
        canResume: false
      }
    ])
    const serialized = JSON.stringify(offered)
    for (const privateValue of [
      memberCode(owner),
      memberCode(reviewer),
      memberCode(alternate),
      projectId,
      task.instanceId,
      task.sourceRoundId
    ]) {
      expect(serialized).not.toContain(privateValue)
    }
    expect(await cards(reviewer, projectId)).toEqual(offered)
    expect(await cards(owner, projectId)).toMatchObject([{ claim: 'self' }])
    expect(await service.cards(reviewer, visible, 'analyst', 'review', projectId)).toHaveProperty('size', 0)
    expect(await service.cards(reviewer, visible, 'reviewer', 'analysis', projectId)).toHaveProperty('size', 0)
    await service.claim(reviewer, {
      id: task.id,
      version: task.version,
      bookId: book.id,
      entityId: book.entityId,
      periodId
    })
    expect(await cards(reviewer)).toMatchObject([{ claim: 'mine', version: 2 }])
    expect(await cards(alternate)).toMatchObject([{ claim: 'taken', version: 2 }])
    await commit(reviewer, { type: 'approve', ids: [task.voucherId] })
    await refresh(await load(task.id))
    expect(await cards(poster)).toMatchObject([{ claim: 'eligible', stage: 'post', amount: 500000 }])
    expect(await cards(reviewer)).toMatchObject([{ claim: 'none', stage: 'post' }])
  })

  it('rechecks live book and project access for a previously readable task', async () => {
    await ticket()
    const stale = await store.list(reviewer, true)
    expect(await cards(reviewer, randomUUID())).toEqual([])
    expect(await cards(reviewer, projectId, [{ ...stale[0], entityId: randomUUID() }])).toEqual([])
    denied.add(reviewer.userId)
    expect(await cards(reviewer)).toEqual([])
    denied.clear()
    archived = true
    expect(await cards(reviewer)).toEqual([])
    archived = false
    expect(await cards(reviewer, projectId)).toHaveLength(1)
    await grant(reviewer, 'revoke')
    expect(await cards(reviewer, projectId, stale)).toEqual([])
    expect(await cards(reviewer, projectId)).toEqual([])
    expect(await cards(alternate)).toHaveLength(1)
    book = await store.saveClose(await row(), (b) => {
      b.monthCloseProjectId = randomUUID()
    })
    expect(await cards(alternate, projectId)).toEqual([])
  })

  it('returns a rejected item to the original non-owner preparer while keeping all other makers out of the action', async () => {
    await commit(preparer, { type: 'save', draft, submit: true })
    const task = await assign(await ticket(1), reviewer)
    await commit(reviewer, { type: 'reject', ids: [task.voucherId], reason: '核实回款' })
    await refresh(task)
    const asMaker = await service.cards(preparer, await store.list(preparer, true), 'accountant', 'journal', projectId)
    const asOwner = await service.cards(owner, await store.list(owner, true), 'accountant', 'journal', projectId)
    expect(asMaker.get(book.id)).toMatchObject([
      { id: task.id, voucherId: task.voucherId, stage: 'correct', claim: 'mine' }
    ])
    expect(asOwner.get(book.id)).toMatchObject([{ id: task.id, stage: 'correct', claim: 'taken' }])
    const change: Command = {
      type: 'save',
      id: task.voucherId,
      revision: current(1).revision,
      draft: { ...draft, evidence: '已查核回单' },
      submit: true
    }
    expect(await act(owner, change)).toMatchObject({ ok: false, code: 'forbidden' })
    await commit(preparer, change)
    const reissued = await refresh(await load(task.id))
    expect(reissued.state).toMatchObject({ stage: 'review' })
    expect(reissued.state.claimedBy).toBeUndefined()
    expect(await cards(reviewer)).toMatchObject([{ id: task.id, stage: 'review', claim: 'eligible' }])
  })
})

it.each(['normal', 'failed', 'unknown'])(
  'runs only on the managed queue, reconciles historical vouchers and requires independent new evidence (%s)',
  async (scenario) => {
    const target = { entityId: book.entityId, bookId: book.id, periodId }
    const instanceId = randomUUID(),
      runId = randomUUID()
    const selected = structuredClone(configuration)
    const assigned = Object.fromEntries(
      Object.entries(slots).map(([slot, roleKey]) => [
        slot,
        { roleKey, selectionKey: randomUUID(), appointmentId: randomUUID() }
      ])
    )
    for (const [slot, id] of Object.entries(assigned))
      selected.binding.executorBindings![slot] = { ...id, kind: 'assistant' }
    const refresh = vi.fn()
    const graph = {
      instance: { id: instanceId },
      roundId: round,
      historical: false,
      dispatchEnabled: true,
      runState: 'waiting',
      round: { state: 'awaiting_new_subject', sequence: 1, inputDigest: '' },
      attentions: [],
      nodes: ['prepare_accounts', 'check_journals', 'ready', 'rework'].map((nodeKey) => ({
        projection: {
          nodeKey,
          state: { applicability: 'selected', lifecycle: 'completed', runtime: 'succeeded' },
          evidence: new Array<{ producerOperationId: string; digest: string }>()
        }
      }))
    }
    vi.spyOn(RequestContext, 'currentUserId').mockReturnValue(owner.userId)
    vi.spyOn(RequestContext, 'currentTenantId').mockReturnValue(owner.tenantId)
    vi.spyOn(RequestContext, 'getOrganizationId').mockReturnValue(owner.organizationId)
    const start = vi.fn(async (input: AgentMiddlewareAssistantTaskInput) => ({
      status: 'running',
      executionId: input.executionId,
      conversationId: input.conversationId,
      executorXpertId: input.xpertId,
      executorPublishedVersion: input.expectedPublishedVersion,
      executorAgentKey: input.agentKey
    }))
    const inspect = vi.fn(async (input: AgentMiddlewareAssistantTaskStatusInput) => ({
      status: scenario === 'normal' ? 'succeeded' : scenario,
      executionId: input.executionId,
      conversationId: input.conversationId,
      executorXpertId: input.xpertId
    }))
    const publication = async (id: string) => {
      const role = Object.values(assigned).find((slot) => slot.selectionKey === id)?.roleKey
      if (!role) throw Error('Unexpected assistant')
      return {
        primaryAgentKey: bindings[role].agent,
        publishedVersion: 'v1',
        templateSource: { pluginName: PLUGIN, templateKey: 'finance-' + role },
        features: [FEATURE, bindings[role].feature]
      }
    }
    const manager = { ...projectType, projectId, archived: false, role: 'owner', canManage: true }
    const registry = new DefaultRuntimeCapabilityRegistry([
      [
        ProjectAccessRuntimeCapability,
        { assertManage: async () => manager, assertAssistant: async () => manager, listReadable: async () => [manager] }
      ],
      [AssistantTaskRuntimeCapability, { getPublishedContext: publication, startTask: start, getTaskStatus: inspect }],
      [ProjectTasksRuntimeCapability, { refresh }],
      [
        ProjectPipelineCatalogRuntimeCapability,
        { bindings: async () => ({ next: null, items: [{ configuration: selected }] }) }
      ],
      [
        ProjectPipelinesRuntimeCapability,
        {
          graph: async () => graph,
          list: async () => ({
            items: [
              {
                id: instanceId,
                authority: 'platform',
                sourceKey: JSON.stringify([configuration.template.key, subjectRef, objectKey(target)])
              }
            ],
            next: null
          })
        }
      ]
    ])
    const project = new CloseProject(store, registry)
    const assistant = new FollowUpAssistant(project, tickets())
    const runner = new FollowUps(tickets(), project, wake, assistant)
    async function auditRound(roundId: typeof round, generation: number) {
      const p = book.periods[0]
      const version = subject(book, p)
      const inputDigest = digest([version])
      const prepId = randomUUID()
      graph.roundId = roundId
      graph.round.sequence = generation
      graph.round.inputDigest = inputDigest
      const work: CloseWork[] = ['prepare_accounts', 'check_journals'].map((node, index) => {
        const who = index ? assigned.check_slot : assigned.accounting_slot
        const shared = { node, roundId, generation, inputDigest, target: targetDigest(p) }
        const accepted = {
          ...shared,
          period: periodId,
          revision: book.revision,
          summary: '核对意见',
          sources: index ? ['preparation', 'period_checks'] : ['period_checks'],
          amounts: {},
          blockers: generation === 1 ? ['posted'] : []
        }
        const operationId = index ? randomUUID() : prepId
        graph.nodes[index].projection.evidence = [{ producerOperationId: operationId, digest: digest(accepted) }]
        return {
          ...shared,
          instanceId,
          runId,
          nodeInstanceId: randomUUID(),
          operationId,
          portDigest: digest(node),
          subjectDigest: version.digest,
          inputs: index ? [prepId] : [],
          accepted,
          executor: {
            xpertId: who.selectionKey,
            appointmentId: who.appointmentId,
            executionId: randomUUID(),
            actor: memberCode(owner),
            conversationId: randomUUID()
          }
        }
      })
      book = await store.saveClose(await row(), (b) => {
        b.periods[0].monthClose!.work.push(...work)
      })
    }
    const route = graph.nodes[2].projection
    const provideBothInputs = () => {
      route.evidence = graph.nodes.slice(0, 2).flatMap((n) => n.projection.evidence)
    }
    const reconcile = () => runner.reconcile(owner, assigned.director_slot.selectionKey, target)
    const tick = () => runner.tick(owner, target, round, 0)
    await auditRound(round, 1)
    const firstReview = structuredClone(book)
    route.evidence = graph.nodes[0].projection.evidence
    await expect(reconcile()).resolves.toMatchObject({ count: 0 })
    expect(queued).toHaveLength(0)
    provideBothInputs()
    await expect(runner.reconcile(owner, assigned.check_slot.selectionKey, target)).rejects.toThrow(
      'FINANCE_FOLLOW_UP_DENIED'
    )
    await expect(reconcile()).resolves.toMatchObject({ count: 1 })
    expect(start).not.toHaveBeenCalled()
    expect(queued[0]).toMatchObject({ ...job, ...owner, payload: { ...target, round, probe: 0 } })
    await expect(reconcile()).resolves.toMatchObject({ count: 1 })
    expect((await row()).book).toEqual(firstReview)
    const items = await tickets().find()
    expect(items).toHaveLength(1)
    const original = items[0]
    expect(original).toMatchObject({
      assistantRole: 'reviewer',
      assistantId: assigned.check_slot.selectionKey,
      state: { stage: 'review' },
      history: [{ event: 'opened' }]
    })
    await tick()
    await tick()
    expect(start).toHaveBeenCalledOnce()
    expect(start.mock.calls[0][0]).toMatchObject({ xpertId: assigned.check_slot.selectionKey, projectId })
    expect(inspect).toHaveBeenCalledOnce()
    const read = () => load(original.id)
    if (scenario === 'unknown') {
      const afterThreeDays = new Date(original.state.since + 3 * 86400000)
      afterThreeDays.setUTCHours(4, 0, 0, 0)
      const now = vi.spyOn(Date, 'now').mockReturnValue(afterThreeDays.getTime())
      await tick()
      expect(start).toHaveBeenCalledOnce()
      expect((await read()).pastRuns).toHaveLength(0)
      now.mockRestore()
    }
    if (scenario !== 'normal') {
      const previous = await read()
      expect(previous.run?.status).toEqual(scenario)
      const retry = () =>
        runner.reconcile(owner, assigned.director_slot.selectionKey, {
          ...target,
          retry: { id: original.id, version: previous.version }
        })
      await reconcile()
      await tick()
      expect(start).toHaveBeenCalledOnce()
      if (scenario === 'unknown') {
        await expect(retry()).rejects.toThrow('FINANCE_FOLLOW_UP_REFRESH_REQUIRED')
        expect((await read()).pastRuns).toHaveLength(0)
        return
      }
      await expect(retry()).resolves.toMatchObject({ count: 1 })
      await expect(retry()).rejects.toThrow('FINANCE_FOLLOW_UP_REFRESH_REQUIRED')
      expect((await read()).pastRuns).toHaveLength(1)
      expect((await read()).history.at(-1)?.event).toEqual('retry')
      expect(start).toHaveBeenCalledOnce()
      await tick()
      expect(start).toHaveBeenCalledTimes(2)
      expect((await read()).executionId).not.toEqual(previous.executionId)
      expect(await tickets().count()).toBe(1)
      return
    }
    const claim = async (who: FinanceScope) =>
      runner.claim(who, { ...target, id: original.id, version: (await read()).version })
    const ids = [current().id]
    await claim(reviewer)
    await commit(reviewer, { type: 'approve', ids })
    await tick()
    expect((await read()).state).toMatchObject({ stage: 'post', ready: false })
    expect(start.mock.calls[1][0]).toMatchObject({ xpertId: assigned.check_slot.selectionKey, projectId })
    await claim(poster)
    await commit(poster, { type: 'post', ids })
    await tick()
    expect(await read()).toMatchObject({ assistantRole: 'director', state: { stage: 'verify', ready: true } })
    expect(start.mock.calls[2][0]).toMatchObject({ xpertId: assigned.director_slot.selectionKey, projectId })
    await auditRound(randomUUID(), 2)
    graph.runState = 'active'
    graph.round.state = 'active'
    await tick()
    expect((await read()).state.stage).toBe('verify')
    provideBothInputs()
    await tick()
    expect((await read()).state.stage).toBe('done')
    expect((await read()).history.at(-1)?.event).toBe('verified')
    expect(start).toHaveBeenCalledTimes(3)
    expect(await tickets().count()).toBe(1)
    expect(refresh).toHaveBeenCalled()
  }
)
