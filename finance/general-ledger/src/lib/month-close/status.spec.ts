import 'reflect-metadata'
import { randomUUID as id } from 'node:crypto'
import { DataSource } from 'typeorm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DefaultRuntimeCapabilityRegistry,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  ProjectTasksRuntimeCapability
} from '@xpert-ai/plugin-sdk'
import { FollowUpEntity } from '../follow-up/entity.js'
import type { AssistantRun } from '../follow-up/assistant-model.js'
import { assistantExecutions } from '../follow-up/assistant-model.js'
import { memberCode } from '../platform/collaboration.js'
import { FinanceLedgerEntity, FinanceStore } from '../platform/index.js'
import { demoBook } from '../../simulation/actions.js'
import type { Period } from '../../domain/types.js'
import { configuration, projectType, slots, subjectRef } from './configuration.js'
import { digest, objectKey, reference, subject, targetDigest } from './facts.js'
import { CloseProject } from './project.js'
import { MonthCloseService } from './service.js'
import type { DirectorContext } from './status.js'

let db: DataSource
afterEach(async () => {
  if (db?.isInitialized) await db.destroy()
})

async function fixture() {
  db = await new DataSource({
    type: 'sqljs',
    entities: [FinanceLedgerEntity, FollowUpEntity],
    synchronize: true
  }).initialize()
  const ledgers = db.getRepository(FinanceLedgerEntity)
  const tickets = db.getRepository(FollowUpEntity)
  const actor = { tenantId: id(), organizationId: id(), userId: id() }
  const identity = { ...actor, appointmentId: id() }
  const projectId = id(),
    instanceId = id(),
    roundId = id(),
    runId = id(),
    xpertId = id()
  const context: DirectorContext = { ...actor, xpertId, conversationId: id(), executionId: id(), callerType: 'xpert' }
  const book = demoBook('zh-CN', { name: '虚构主账', company: '测试主体', id: id(), entityId: id() })
  book.monthCloseProjectId = projectId
  book.team = { members: [] }
  book.revision = 54
  const author = memberCode(actor)
  const p: Period = {
    id: '2026-12',
    status: 'open',
    published: false,
    sources: [],
    vouchers: [
      {
        kind: 'regular',
        summary: '私密摘要',
        date: '2026-12-10',
        id: id(),
        status: 'pending',
        author,
        revision: 2,
        evidence: '私人依据',
        entries: [
          { code: '1002', debit: 300000, credit: 0, flow: 'sales' },
          { code: '1122', debit: 200000, credit: 0, aux: '隐私客户' },
          { code: '5001', debit: 0, credit: 500000 }
        ]
      }
    ]
  }
  book.periods[book.periods.length - 1] = p
  const target = { bookId: book.id, entityId: book.entityId, periodId: p.id }
  const key = objectKey(target)
  const snapshot = subject(book, p)
  const inputDigest = digest([snapshot])
  const chosen = structuredClone(configuration)
  const members = Object.fromEntries(
    Object.keys(slots).map((slot) => [
      slot,
      {
        xpertId: slot === 'director_slot' ? xpertId : id(),
        appointmentId: slot === 'director_slot' ? identity.appointmentId : id()
      }
    ])
  )
  for (const [slot, who] of Object.entries(members)) {
    chosen.binding.executorBindings![slot] = {
      kind: 'assistant',
      roleKey: slots[slot],
      selectionKey: who.xpertId,
      appointmentId: who.appointmentId
    }
  }
  const work = ['prepare_accounts', 'check_journals'].map((node, i) => {
    const executor = {
      ...members[i ? 'check_slot' : 'accounting_slot'],
      executionId: id(),
      conversationId: id(),
      actor: author
    }
    return {
      node,
      instanceId,
      roundId,
      runId,
      operationId: id(),
      nodeInstanceId: id(),
      generation: 1,
      inputDigest,
      subjectDigest: snapshot.digest,
      target: targetDigest(p),
      inputs: new Array<string>(),
      portDigest: id(),
      executor,
      accepted: {
        node,
        period: p.id,
        roundId,
        generation: 1,
        inputDigest,
        target: targetDigest(p),
        revision: 50 + i,
        summary: '不可直接传给模型的内容',
        sources: ['posted'],
        blockers: ['posted'],
        amounts: { revenue: 500000 }
      }
    }
  })
  work[1].inputs.push(work[0].operationId)
  p.monthClose = { work, corrections: [] }
  await ledgers.insert({
    ...actor,
    bookId: book.id,
    entityId: book.entityId,
    name: book.name,
    createRequestId: id(),
    createFingerprint: 'test',
    revision: book.revision,
    book,
    receipts: []
  })
  const instance = {
    id: instanceId,
    authority: 'platform',
    sourceKey: JSON.stringify([configuration.template.key, subjectRef, key]),
    revision: 9
  }
  const executions = work.map((w) => ({
    id: id(),
    agentExecutionId: w.executor.executionId,
    taskId: id(),
    xpertId: w.executor.xpertId,
    attempt: 1,
    status: 'succeeded'
  }))
  const nodes = [...work.map((w) => w.node), 'ready', 'rework'].map((nodeKey, i) => ({
    id: work[i]?.nodeInstanceId ?? id(),
    projection: {
      nodeKey,
      state: {
        applicability: 'selected',
        lifecycle: 'completed',
        freshness: 'current',
        runtime: i < 2 ? 'succeeded' : 'none'
      },
      evidence: i < 2 ? [reference(key, work[i])] : i === 2 ? work.map((w) => reference(key, w)) : []
    },
    executionIds: i < 2 ? [executions[i].id] : [],
    taskIds: i < 2 ? [executions[i].taskId] : []
  }))
  const graph = {
    projectId,
    instance,
    runId,
    runState: 'waiting',
    roundId,
    round: { generation: 1, sequence: 1, state: 'awaiting_new_subject', inputDigest },
    historical: false,
    permissions: { canEdit: true, canManage: true },
    definition: configuration.template,
    nodes,
    attentions: [],
    tasks: { projectId, executions },
    snapshotAt: new Date().toISOString(),
    cursor: 'live'
  }
  const reviewer = members.check_slot
  function run(ok: boolean): AssistantRun {
    return {
      ...reviewer,
      role: 'reviewer',
      key: id(),
      agentKey: 'review',
      publishedVersion: '1',
      actor: author,
      roundId,
      executionId: id(),
      conversationId: id(),
      operationId: id(),
      status: ok ? 'succeeded' : 'failed',
      startedAt: new Date().toISOString(),
      observed: true,
      ...(ok
        ? {
            readBasis: id(),
            submittedAt: new Date().toISOString(),
            submissionDigest: id(),
            advice: '此处不返回意见全文'
          }
        : {})
    }
  }
  const current = run(true)
  const ticket = await tickets.save(
    tickets.create({
      ...actor,
      ...target,
      projectId,
      instanceId,
      id: id(),
      sourceRoundId: roundId,
      round: 1,
      maker: author,
      voucherId: p.vouchers[0].id,
      version: 5,
      state: {
        stage: 'review',
        role: 'reviewer',
        since: Date.now(),
        paused: false,
        ready: false,
        voucherRevision: 2,
        candidates: ['other']
      },
      history: [],
      assistantRole: 'reviewer',
      assistantId: reviewer.xpertId,
      runKey: current.key,
      run: current,
      executionId: current.executionId,
      pastRuns: [run(false)]
    })
  )
  const task = {
    id: id(),
    sourceKey: ticket.id,
    providerKey: 'finance.close_follow_up',
    assigneeXpertId: reviewer.xpertId
  }
  const tasks = {
    projectId,
    cursor: 'current',
    tasks: [task],
    executions: assistantExecutions([...ticket.pastRuns, current]).map((r) => ({
      ...r,
      id: id(),
      taskId: task.id,
      sourceKey: r.key
    })),
    diagnostics: []
  }
  const access = {
    ...projectType,
    projectId,
    role: 'owner',
    canManage: true,
    assistantIds: [xpertId],
    archived: false,
    applicationBindings: { coordinatorId: xpertId }
  }
  const projected = vi.fn(async () => structuredClone(tasks))
  const readGraph = vi.fn(async () => structuredClone(graph))
  const list = vi.fn(async () => ({ items: [instance], next: null }))
  const refresh = vi.fn()
  const runtime = new DefaultRuntimeCapabilityRegistry([
    [
      ProjectAccessRuntimeCapability,
      { listReadable: async () => [access], assertManage: async () => access, assertAssistant: async () => access }
    ],
    [
      ProjectPipelineCatalogRuntimeCapability,
      { bindings: async () => ({ items: [{ configuration: chosen }], next: null }) }
    ],
    [ProjectPipelinesRuntimeCapability, { list, graph: readGraph, refresh }],
    [ProjectTasksRuntimeCapability, { graph: projected, refresh }]
  ])
  const project = new CloseProject(new FinanceStore(ledgers), runtime)
  const service = new MonthCloseService(project, undefined, undefined, tickets)
  const request = { ...target, revision: book.revision }
  const reauthorize = vi.fn(async () => identity)
  const read = () => service.status(context, identity, request, reauthorize)
  return {
    read,
    service,
    project,
    request,
    identity,
    context,
    access,
    graph,
    tasks,
    projected,
    readGraph,
    list,
    refresh,
    reauthorize,
    ledgers,
    tickets,
    book,
    ticket,
    work
  }
}

describe('Director month-close progress', () => {
  it('reads only management facts, distinguishes two executions from a human signature and leaves both stores untouched', async () => {
    const h = await fixture()
    const before = await Promise.all([h.ledgers.find(), h.tickets.find()])
    const value = await h.read()
    expect(value).toMatchObject({
      ok: true,
      period: '2026-12',
      revision: 54,
      round: 1,
      stage: 'awaiting_new_subject',
      route: 'rework',
      stageLabel: '待更正后重新核验',
      checks: {
        totalVouchers: 1,
        posted: 0,
        pendingReview: 1,
        draft: 0,
        returned: 0,
        awaitingPosting: 0,
        otherUnposted: 0,
        currentBlockers: ['存在未记账凭证'],
        transferPending: true
      },
      work: [
        { node: 'prepare_accounts', role: 'accountant', accepted: true, usedByRoute: true, attempts: ['succeeded'] },
        { node: 'check_journals', role: 'reviewer', accepted: true, usedByRoute: true, attempts: ['succeeded'] }
      ],
      followUp: {
        stage: 'review',
        version: 5,
        attempts: ['failed', 'succeeded'],
        opinionAccepted: true,
        humanReview: 'pending',
        posted: false,
        currentUserIsMaker: true
      },
      canContinue: false,
      sources: ['ledger_check', 'current_round', 'accepted_evidence', 'follow_up_task'],
      unverified: []
    })
    expect(value).toHaveProperty('followUp.executionHistory', expect.stringContaining('第1次失败、第2次成功'))
    expect(value).toHaveProperty('work.1.evidenceUse', expect.stringContaining('已采纳并用于本轮'))
    expect(value).toHaveProperty('followUp.actorType', 'assistant')
    expect(value).toHaveProperty('work.0.actorType', 'assistant')
    expect(value).toHaveProperty(
      'briefing.independentTasks.0',
      expect.stringContaining('第1次失败、第2次成功，跟进意见已提交并采纳，仍待真人复核签字')
    )
    expect(value).toHaveProperty('briefing.decision', expect.stringContaining('本轮判断已采纳'))
    expect(value).toHaveProperty('briefing.resumption', expect.stringContaining('启动新一轮核验'))
    expect(value).not.toHaveProperty('checks.unposted')
    expect(value).toHaveProperty('followUp.nextAction', expect.stringContaining('您（正在提问的真人）是制单人'))
    expect(value).toHaveProperty('followUp.task', expect.stringContaining('独立整改'))
    expect(value).toHaveProperty('work.1.task', '独立复核凭证与账务')
    const serialized = JSON.stringify(value)
    expect(serialized).not.toMatch(
      /隐私|私密|私人|不可直接|全文|500000|300000|200000|1002|5001|[a-f0-9]{8}-[a-f0-9]{4}-/
    )
    expect(h.reauthorize).toHaveBeenCalledOnce()
    expect(h.refresh).not.toHaveBeenCalled()
    expect(await Promise.all([h.ledgers.find(), h.tickets.find()])).toEqual(before)
  })

  it('denies a mismatched explicit project, revoked appointment or unauthorized user before reporting any facts', async () => {
    const h = await fixture()
    h.context.projectId = id()
    const denied = { ok: false, code: 'CLOSE_STATUS_DENIED', executed: false }
    expect(await h.read()).toMatchObject(denied)
    h.context.projectId = h.graph.projectId
    h.access.canManage = false
    expect(await h.read()).toMatchObject(denied)
    expect(h.readGraph).not.toHaveBeenCalled()
    h.access.canManage = true
    h.reauthorize.mockResolvedValueOnce({ ...h.identity, appointmentId: id() })
    const value = await h.read()
    expect(value).toMatchObject(denied)
    expect(value).not.toHaveProperty('checks')
    h.identity.appointmentId = id()
    expect(await h.read()).toMatchObject(denied)
    h.identity.userId = id()
    h.context.userId = h.identity.userId
    expect(await h.read()).toMatchObject(denied)
  })

  it('does not let event delivery, a managed node or a supplied project identifier access private progress', async () => {
    const h = await fixture()
    const denied = { ok: false, code: 'CLOSE_STATUS_DENIED', executed: false }
    expect(
      await h.service.status({ ...h.context, eventReceiptId: id() }, h.identity, h.request, h.reauthorize)
    ).toMatchObject(denied)
    h.context.executionId = h.work[0].executor.executionId
    expect(await h.read()).toMatchObject(denied)
    h.context.executionId = id()
    const forged = { ...h.request, projectId: h.graph.projectId }
    expect(await h.service.status(h.context, h.identity, forged, h.reauthorize)).toMatchObject({
      ok: false,
      code: 'INVALID_CLOSE_SCOPE'
    })
    expect(h.readGraph).not.toHaveBeenCalled()
  })

  it('pins ledger revision and rechecks project access after reading the tasks', async () => {
    const h = await fixture()
    h.request.revision--
    expect(await h.read()).toMatchObject({ ok: false, code: 'REVISION_CHANGED' })
    h.request.revision++
    h.projected.mockImplementationOnce(async () => {
      h.access.archived = true
      return h.tasks
    })
    expect(await h.read()).toMatchObject({ ok: false, code: 'CLOSE_STATUS_DENIED' })
  })

  it('checks the exact SOP execution without granting that capability to ordinary or incomplete contexts', async () => {
    const h = await fixture()
    expect(await h.service.isManaged(h.context, 'director', h.identity)).toBe(false)
    expect(await h.service.canStart(h.context, h.identity)).toBe(false)
    h.context.projectId = h.graph.projectId
    expect(await h.service.canStart(h.context, h.identity)).toBe(true)
    expect(await h.service.isManaged(h.context, 'director', h.identity)).toBe(false)
    const { executor } = h.work[1]
    const context = { ...h.context, ...executor }
    const identity = { ...h.identity, appointmentId: executor.appointmentId }
    expect(await h.service.isManaged(context, 'reviewer', identity)).toBe(false)
    h.graph.runState = h.graph.round.state = h.graph.nodes[1].projection.state.lifecycle = 'active'
    expect(await h.service.isManaged(context, 'reviewer', identity)).toBe(true)
    expect(await h.service.isManaged({ ...context, conversationId: undefined }, 'reviewer', identity)).toBe(false)
    expect(await h.service.isManaged({ ...context, executionId: id() }, 'reviewer', identity)).toBe(false)
    expect(await h.service.isManaged(context, 'director', identity)).toBe(false)
    expect(await h.service.isManaged(context, 'reviewer', { ...identity, appointmentId: id() })).toBe(false)
    expect(await h.service.isManaged({ ...context, eventReceiptId: id() }, 'reviewer', identity)).toBe(false)
  })

  it('does not equate a successful execution with an accepted recommendation', async () => {
    const h = await fixture()
    const run = h.ticket.run!
    delete run.submittedAt
    delete run.submissionDigest
    await h.tickets.save(h.ticket)
    expect(await h.read()).toMatchObject({
      ok: true,
      followUp: { attempts: ['failed', 'succeeded'], opinionAccepted: false, humanReview: 'pending' }
    })
  })

  it('marks a reassigned execution or mismatched voucher version as unverified', async () => {
    const h = await fixture()
    h.tasks.executions[1].agentExecutionId = id()
    expect(await h.read()).toMatchObject({ ok: true, unverified: ['follow_up_execution'], canContinue: false })
    h.ticket.state.voucherRevision = 1
    await h.tickets.save(h.ticket)
    const result = await h.read()
    expect(result).toMatchObject({ ok: true, unverified: expect.arrayContaining(['follow_up_version']) })
    expect(result).not.toHaveProperty('followUp')
  })

  it('rejects stale evidence and unmatched attempts without copying execution output', async () => {
    const h = await fixture()
    h.graph.nodes[2].projection.evidence[0].digest = 'stale'
    h.graph.nodes[0].executionIds = [id()]
    h.tasks.tasks[0].sourceKey = id()
    const result = await h.read()
    expect(result).toMatchObject({
      ok: true,
      canContinue: false,
      unverified: expect.arrayContaining(['route_evidence', 'node_execution', 'follow_up_task'])
    })
    expect(result).not.toHaveProperty('briefing.independentTasks')
    expect(result).not.toHaveProperty('followUp.attempts')
    expect(result).not.toHaveProperty('followUp.opinionAccepted')
  })

  it('treats historical, ambiguous and changing graphs as unverified, never as a fresh round', async () => {
    const h = await fixture()
    const unknown = { ok: true, stage: 'unknown', canContinue: false, unverified: ['current_round'] }
    h.graph.historical = true
    expect(await h.read()).toMatchObject(unknown)
    h.graph.historical = false
    h.list.mockResolvedValueOnce({ items: [h.graph.instance, h.graph.instance], next: null })
    expect(await h.read()).toMatchObject(unknown)
    h.readGraph.mockResolvedValueOnce({ ...h.graph, cursor: 'earlier' })
    expect(await h.read()).toMatchObject(unknown)
    h.list.mockRejectedValueOnce(new Error('internal reason'))
    expect(await h.read()).toMatchObject(unknown)
  })

  it('keeps verified facts when the independent task graph is unavailable or its version changed', async () => {
    const h = await fixture()
    h.projected.mockRejectedValueOnce(new Error('internal reason'))
    expect(await h.read()).toMatchObject({
      ok: true,
      stage: 'awaiting_new_subject',
      unverified: ['follow_up_task'],
      canContinue: false
    })
    h.projected.mockImplementationOnce(async () => {
      await h.tickets.update({ id: h.ticket.id }, { version: 6 })
      return h.tasks
    })
    const result = await h.read()
    expect(result).toMatchObject({ ok: true, unverified: expect.arrayContaining(['follow_up_version']) })
    expect(result).not.toHaveProperty('followUp')
  })

  it('distinguishes an unstarted month from an unbound ledger with no provisioning attempt', async () => {
    const h = await fixture()
    delete h.book.periods.at(-1)!.monthClose
    await h.ledgers.update({ bookId: h.book.id }, { book: h.book })
    h.list.mockResolvedValue({ items: [], next: null })
    expect(await h.read()).toMatchObject({ ok: true, stage: 'not_started' })
    delete h.book.monthCloseProjectId
    await h.ledgers.update({ bookId: h.book.id }, { book: h.book })
    expect(await h.read()).toMatchObject({ ok: true, stage: 'unbound' })
    expect(h.refresh).not.toHaveBeenCalled()
    expect(h.projected).not.toHaveBeenCalled()
  })
})
