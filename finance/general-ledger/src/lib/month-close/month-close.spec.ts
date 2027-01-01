import { toolReceipt } from '../../testing/tool-receipt.js'
import 'reflect-metadata'
import { createHash, randomUUID as id } from 'node:crypto'
import { Logger } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  checkProjectPipelineConfiguration,
  projectPipelineContributionSchema,
  projectPipelineConfigurationSchema,
  type ProjectPipelineEvidenceRef
} from '@xpert-ai/contracts'
import {
  DefaultRuntimeCapabilityRegistry,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectProvisioningRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  ProjectPipelineEvidenceRuntimeCapability,
  type ProjectPipelineOperationContext,
  type ProjectPipelineAssistantContext
} from '@xpert-ai/plugin-sdk'
import { FinanceLedgerEntity, FinanceStore } from '../platform/index.js'
import { demoBook } from '../../simulation/actions.js'
import { memberCode, memberIndex } from '../platform/collaboration.js'
import { monthCloseStatus } from '../../domain/month-close.js'
import type { Command } from '../../domain/types.js'
import {
  MonthCloseContribution,
  configuration,
  soloConfiguration,
  nodes,
  slots,
  soloAssistantSlot,
  soloHumanRoles,
  soloSlots,
  nodeSpec,
  proposalNode,
  projectType
} from './configuration.js'
import { CloseDecisions } from './decisions.js'
import { CloseProject } from './project.js'
import { MonthCloseService } from './service.js'
import { monthCloseTool } from './tools.js'
import { digest, subject, outputSchema, type Target } from './facts.js'
import { adapters, recipientRolesForPolicy } from './adapters.js'

let db: DataSource
afterEach(async () => {
  if (db?.isInitialized) await db.destroy()
})

/** Real SQL.js ledger + isolated host fixtures. No deployed API, live model or real account. */
async function harness(empty = false, soloExistingEntity = false) {
  db = await new DataSource({ type: 'sqljs', entities: [FinanceLedgerEntity], synchronize: true }).initialize()
  const repo = db.getRepository(FinanceLedgerEntity)
  const store = new FinanceStore(repo)
  const actor = { tenantId: id(), organizationId: id(), userId: id() }
  const reviewer = { ...actor, userId: id() }
  const viewer = { ...actor, userId: id() }
  const t: Target = { entityId: id(), bookId: id(), periodId: '2026-11' }
  async function zeroBook() {
    const created = await store.act(actor, 'createBook', {
      requestId: id(),
      name: '独立验收账',
      company: '无业务样例',
      sample: false,
      shared: true,
      start: t.periodId
    })
    if (!created.ok) throw Error(created.message)
    let b = created.book
    t.bookId = b.id
    t.entityId = b.entityId
    const run = async (who: typeof actor, command: Command) => {
      const result = await store.act(who, 'runCommand', {
        ...t,
        expectedRevision: b.revision,
        requestId: id(),
        command
      })
      if (result.ok) b = result.book
      return result
    }
    expect(
      await run(actor, { type: 'access', code: memberCode(reviewer), role: 'review', expires: '2099-12-31' })
    ).toMatchObject({ ok: true })
    expect(await run(actor, { type: 'opening', activate: false, entries: [] })).toMatchObject({ ok: true })
    expect(await run(actor, { type: 'opening', activate: true, entries: [] })).toMatchObject({
      ok: false,
      code: 'domain_rejected'
    })
    expect(await run(reviewer, { type: 'opening', activate: true, entries: [] })).toMatchObject({ ok: true })
    return (await store.closeRow(actor, t)).book
  }
  const book = empty
    ? await zeroBook()
    : demoBook('zh-CN', { id: t.bookId, entityId: t.entityId, name: '企业主账', company: '宁松设计' })
  if (soloExistingEntity) {
    book.workflowMode = 'solo'
    delete book.team
  }
  if (!empty || soloExistingEntity) {
    if (!soloExistingEntity)
      book.team = {
        members: [
          { code: memberCode(reviewer), role: 'review', expires: '2099-12-31' },
          { code: memberCode(viewer), role: 'viewer', expires: '2099-12-31' }
        ]
      }
    await repo.insert({
      ...actor,
      bookId: t.bookId,
      entityId: t.entityId,
      name: book.name,
      newCompany: soloExistingEntity ? null : book.company,
      createRequestId: id(),
      createFingerprint: 'synthetic',
      memberIndex: memberIndex(book),
      revision: book.revision,
      book,
      receipts: []
    })
  }
  const selectedSlots = soloExistingEntity ? soloSlots : slots
  const selectedTemplate = soloExistingEntity ? soloConfiguration : configuration
  const soloIdentity = soloExistingEntity ? { xpertId: id(), appointmentId: id() } : undefined
  const identities = Object.fromEntries(
    Object.keys(selectedSlots).map((k) => [k, soloIdentity ?? { xpertId: id(), appointmentId: id() }])
  )
  const selected = structuredClone(selectedTemplate)
  for (const [slot, identity] of Object.entries(identities))
    selected.binding.executorBindings![slot] = {
      kind: 'assistant',
      roleKey: selectedSlots[slot],
      selectionKey: identity.xpertId,
      appointmentId: identity.appointmentId
    }
  const saved = {
    id: id(),
    revision: 1,
    createdAt: new Date().toISOString(),
    configuration: projectPipelineConfigurationSchema.parse(selected)
  }
  const graph = {
    instance: { id: id(), revision: 1 },
    projectId: '',
    runId: id(),
    runState: 'active',
    roundId: id(),
    round: { generation: 1, inputDigest: '', state: 'active' },
    historical: false,
    definition: selectedTemplate.template,
    tasks: { executions: [] },
    attentions: new Array<{ state: string; kind: string }>(),
    nodes: selectedTemplate.template.nodes.map((n) => ({
      id: id(),
      projection: {
        nodeKey: n.key,
        kind: n.kind,
        state: {
          freshness: 'current',
          applicability: 'selected',
          readiness: 'ready',
          lifecycle: n.kind === 'human_gate' ? 'pending' : 'active'
        }
      }
    }))
  }
  const access = {
    ...projectType,
    role: 'owner',
    canManage: true,
    projectId: '',
    archived: false,
    applicationBindings: {
      coordinatorId: identities[soloExistingEntity ? soloAssistantSlot : 'director_slot'].xpertId
    },
    assistantIds: Object.values(identities).map((x) => x.xpertId)
  }
  const ensure = vi.fn(async ({ projectId }: { projectId: string }) => {
    access.projectId = graph.projectId = projectId
    return { projectId, xpertIds: access.assistantIds }
  })
  const decisions = new Map<string, unknown>()
  const start = vi.fn(async () => ({
    instanceId: graph.instance.id,
    runId: graph.runId,
    roundId: graph.roundId,
    revision: 1
  }))
  const nextRound = vi.fn(async () => ({ ...(await startReceipt()), roundId: id() }))
  function startReceipt() {
    return {
      instanceId: graph.instance.id,
      runId: graph.runId,
      roundId: graph.roundId,
      revision: graph.instance.revision
    }
  }
  const runtime = new DefaultRuntimeCapabilityRegistry([
    [
      ProjectAccessRuntimeCapability,
      {
        listReadable: async () => (access.projectId ? [access] : []),
        assertManage: async () => access,
        assertEdit: async () => access,
        assertAssistant: async () => access
      }
    ],
    [ProjectProvisioningRuntimeCapability, { ensure }],
    [
      ProjectPipelineCatalogRuntimeCapability,
      { bindings: async () => ({ items: [saved], next: null }), binding: async () => saved }
    ],
    [
      ProjectPipelinesRuntimeCapability,
      {
        list: async () => ({
          items: start.mock.calls.length
            ? [
                {
                  id: graph.instance.id,
                  authority: 'platform',
                  sourceKey: JSON.stringify([
                    selectedTemplate.template.key,
                    'finance.book_period@1',
                    [t.entityId, t.bookId, t.periodId].join('/')
                  ])
                }
              ]
            : [],
          next: null
        }),
        graph: async () => graph
      }
    ],
    [ProjectPipelineCommandsRuntimeCapability, { start, nextRound }],
    [
      ProjectPipelineEvidenceRuntimeCapability,
      { read: async (_: unknown, r: ProjectPipelineEvidenceRef) => decisions.get(r.objectKey) }
    ]
  ])
  const project = new CloseProject(store, runtime)
  const service = new MonthCloseService(project)
  const actions = new CloseDecisions(project)
  const primarySlot = soloExistingEntity ? soloAssistantSlot : 'director_slot'
  const director = identities[primarySlot].xpertId
  const binding = { entityId: t.entityId, bookId: t.bookId, expectedRevision: book.revision }
  const { projectId } = await service.bind(actor, director, binding)
  expect(await service.bind(actor, director, binding)).toEqual({ projectId })
  expect(ensure).toHaveBeenCalledTimes(1)
  await service.start(actor, director, { ...t, triggerKey: id() })
  const state = () => store.closeRow(actor, t)
  const period = async () => (await state()).book.periods.find((p) => p.id === t.periodId)!
  const context = { ...t, bindingId: saved.id }
  const s = await project.resolve({ actor, projectId }, context)
  graph.round.inputDigest = digest([s])
  const gateNode = (key: string) => graph.nodes.find((x) => x.projection.nodeKey === key)!
  const refs = new Map<string, ProjectPipelineEvidenceRef>()
  const scope = { actor, projectId }
  function work(node: string): ProjectPipelineOperationContext {
    const spec = selectedTemplate.template.nodes.find((n) => n.key === node)!
    if (!('inputBindings' in spec)) throw Error(node)
    const inputs: ProjectPipelineOperationContext['inputs'] = {}
    for (const [port, binding] of Object.entries(spec.inputBindings ?? {})) {
      if (binding.from === 'subject') inputs[port] = { kind: 'subjects', value: [s] }
      if (binding.from === 'node_output') inputs[port] = { kind: 'evidence', value: refs.get(binding.nodeKey)! }
    }
    return {
      ...scope,
      context,
      inputs,
      subjects: [s],
      parameters: {},
      idempotencyKey: id(),
      work: {
        instanceId: graph.instance.id,
        roundId: graph.roundId,
        runId: graph.runId,
        nodeInstanceId: gateNode(node).id,
        operationId: id(),
        generation: graph.round.generation,
        inputDigest: graph.round.inputDigest
      }
    }
  }
  async function assistant(node: string, exercise = false) {
    const op = work(node)
    const slot = nodeSpec(node, soloExistingEntity).executorSlot
    const who = identities[slot]
    const role = selectedSlots[slot]
    const c: ProjectPipelineAssistantContext = {
      ...op,
      executor: {
        executionId: op.work.operationId,
        conversationId: id(),
        xpertId: who.xpertId,
        userId: actor.userId,
        workspaceId: id(),
        publishedVersion: 'v1'
      }
    }
    await service.prepare(c, node)
    expect(await service.collect(c, node)).toBeNull()
    const readContext = { ...actor, ...c.executor, projectId }
    const live = { ...actor, appointmentId: who.appointmentId }
    const tool = monthCloseTool(role, service, readContext, async () => live)
    const r = toolReceipt(await tool.invoke({ op: 'read' }))
    expect(toolReceipt(await tool.invoke({ op: 'read', period: t.periodId }))).toMatchObject({ ok: true })
    expect(r).toMatchObject({
      ok: true,
      node,
      facts: {
        amounts: empty
          ? { profit: 0, cashChange: 0, cashProfitGap: 0 }
          : { profit: 300000, cashChange: 890000, cashProfitGap: 590000 }
      }
    })
    if (node === 'analyze') {
      expect(JSON.stringify(r)).not.toMatch(/领航信息|青禾文化|R03|voucherId|employee|postingSeq/)
      if (empty) expect(r.facts.previous).toBeNull()
      else expect(r.facts.previous.profit).toBe(500000)
    }
    const result = {
      sources: r.facts.sources,
      summary: '本期据账核对完毕',
      risk: '实际回款日期待确认',
      followUp: '由业务负责人核实合同进度',
      decision: '确定下月跟进计划'
    }
    const changeSummary = '提交本月核查意见'
    if (exercise) {
      expect(toolReceipt(await tool.invoke({ op: 'read', changeSummary }))).toMatchObject({ executed: false })
      expect(toolReceipt(await tool.invoke({ op: 'submit', result }))).toMatchObject({ executed: false })
      await expect(tool.invoke({ op: 'submit', result, changeSummary: ' ' })).rejects.toThrow()
      await expect(service.task(role, readContext, { ...live, appointmentId: id() })).rejects.toThrow(
        'WRONG_FINANCE_EXECUTOR'
      )
      await expect(service.task(role, { ...readContext, executionId: id() }, live)).rejects.toThrow(
        'MANAGED_TASK_REQUIRED'
      )
      expect(
        toolReceipt(await tool.invoke({ op: 'submit', changeSummary, result: { ...result, amounts: { profit: 1 } } }))
      ).toMatchObject({ ok: false, code: 'AMOUNT_MISMATCH' })
      expect(
        toolReceipt(await tool.invoke({ op: 'submit', changeSummary, result: { ...result, sources: ['made_up'] } }))
      ).toMatchObject({ ok: false, code: 'INVALID_OR_STALE_BASIS' })
    }
    expect(
      toolReceipt(await tool.invoke({ op: 'submit', changeSummary, result: { ...result, sources: [] } }))
    ).toMatchObject({
      ok: true,
      accepted: true,
      replayed: false
    })
    expect(toolReceipt(await tool.invoke({ op: 'submit', changeSummary: 'Resubmit review', result }))).toMatchObject({
      ok: true,
      replayed: true
    })
    if (exercise)
      expect(
        toolReceipt(
          await tool.invoke({ op: 'submit', changeSummary, result: { ...result, summary: '已更改原有建议' } })
        )
      ).toMatchObject({ ok: false, code: 'ALREADY_SUBMITTED_DIFFERENT_RESULT' })
    const ref = (await service.collect(c, node))!.result
    const accepted = await service.evidence(op, ref)
    expect(outputSchema(node).parse(accepted)).toEqual(accepted)
    expect(JSON.stringify(accepted)).not.toContain(changeSummary)
    refs.set(node, ref)
  }
  async function gate(node: string, human = actor, outcome = 'confirm') {
    const c = { ...work(node), actor: human }
    const candidateSelectionKey = selectedTemplate.template.nodes.find((n) => n.key === node && n.kind === 'human_gate')
    if (candidateSelectionKey?.kind !== 'human_gate') throw Error(node)
    const eligible = await actions.authorize(c, node, {
      candidateSelectionKey: candidateSelectionKey.candidateRoleKey,
      evidence: [],
      outcome,
      approval: { projectRoles: ['owner', 'manager', 'editor'] }
    })
    if (!eligible) return false
    gateNode(node).projection.state.lifecycle = 'completed'
    const d = {
      id: id(),
      kind: 'human',
      actorId: human.userId,
      policyRef: 'finance.' + node + '@1',
      outcome,
      inputDigest: c.work.inputDigest,
      generation: c.work.generation,
      nodeInstanceId: c.work.nodeInstanceId,
      roundId: graph.roundId,
      operationId: c.work.operationId,
      evidence: [refs.get(proposalNode(node))]
    }
    decisions.set(d.id, d)
    refs.set(node, {
      objectKey: d.id,
      schemaRef: 'platform.human-decision@1',
      resolverRef: 'platform.pipeline-decision@1',
      version: '1',
      producerOperationId: d.operationId,
      digest: digest(d)
    })
    return true
  }
  async function execute(node: string) {
    const c = work(node)
    const old = (await state()).revision
    expect((await actions.operation(c, node, false)).status).toBe('unknown')
    const receipt = await actions.operation(c, node, true)
    if (receipt.status !== 'succeeded') throw Error(node)
    refs.set(node, receipt.outputs.result)
    expect(await actions.operation(c, node, false)).toEqual(receipt)
    expect(await actions.operation(c, node, true)).toEqual(receipt)
    const delta = soloExistingEntity && node === 'apply_closing' ? 3 : soloExistingEntity && node === 'apply_close' ? 2 : 1
    expect((await state()).revision).toBe(old + delta)
    expect(await project.current(c, s)).toBe(true)
  }
  async function direct(command: Command, human = actor) {
    return store.act(human, 'runCommand', {
      ...t,
      requestId: id(),
      expectedRevision: (await state()).revision,
      command
    })
  }
  async function prepare() {
    expect(await actions.route(work('period_state'), 'period_state')).toMatchObject({ outcome: 'open' })
    await assistant('prepare_accounts', true)
    await assistant('check_journals')
    expect(await actions.route(work('ready'), 'ready')).toMatchObject({ outcome: 'transfer' })
    await assistant('propose_transfer')
    expect(await gate('confirm_closing')).toBe(true)
    await execute('apply_closing')
    await assistant('check_transfer')
  }
  return {
    project,
    store,
    service,
    actor,
    reviewer,
    viewer,
    gate,
    work,
    execute,
    prepare,
    assistant,
    actions,
    period,
    state,
    scope,
    refs,
    s,
    graph,
    t,
    direct,
    director,
    start,
    nextRound,
    identities,
    access
  }
}

describe('Governed monthly close', () => {
  it('resolves shared and Solo human candidates from the active selection key', () => {
    const approval = { projectRoles: ['owner'] as const }
    expect(recipientRolesForPolicy('signer', 'signer', approval)).toEqual(['owner', 'manager', 'editor'])
    expect(recipientRolesForPolicy('signer', 'owner', approval)).toEqual(['owner'])
    expect(recipientRolesForPolicy('maker', 'owner', approval)).toEqual(['owner'])
    expect(recipientRolesForPolicy('signer', 'checker', approval)).toEqual([])
    expect(recipientRolesForPolicy(undefined, 'owner', approval)).toEqual([])
    expect(recipientRolesForPolicy('signer', 'owner')).toEqual([])
  })

  it('binds a Solo month-close project for a book under an existing entity', async () => {
    const h = await harness(false, true)
    const row = await h.store.closeRow(h.actor, { bookId: h.t.bookId, entityId: h.t.entityId })
    expect(row.book.workflowMode).toBe('solo')
    expect(row.book.team).toBeUndefined()
    expect(row.newCompany).toBeNull()
    expect(
      await h.service.bind(h.actor, h.director, {
        entityId: h.t.entityId,
        bookId: h.t.bookId,
        expectedRevision: row.revision
      })
    ).toEqual({
      projectId: h.scope.projectId
    })
  })

  it('returns readable Finance Projects as binding candidates without exposing project contents', async () => {
    const h = await harness(false, true)
    Object.assign(h.access, { name: '当前月结项目' })
    const options = await h.project.readableOptions(h.actor, h.director)
    expect(options).toEqual([
      {
        id: h.scope.projectId,
        name: '当前月结项目',
        role: 'owner',
        canManage: true,
        assistantBound: true,
        applicationReady: true
      }
    ])
    expect(JSON.stringify(options)).not.toContain('applicationBindings')
    expect(JSON.stringify(options)).not.toContain('assistantIds')
  })

  it('marks a readable Finance Project as unavailable for binding when its application is not ready', async () => {
    const h = await harness(false, true)
    Object.assign(h.access, { applicationBindings: undefined })
    const options = await h.project.readableOptions(h.actor, h.director)
    expect(options[0]).toMatchObject({
      id: h.scope.projectId,
      canManage: true,
      assistantBound: true,
      applicationReady: false
    })
  })

  it('registers one Solo Assistant lane, one owner lane and a live adapter for each descriptor', () => {
    const defs = projectPipelineContributionSchema.parse(new MonthCloseContribution())
    expect(
      checkProjectPipelineConfiguration(configuration, [
        ...defs.descriptors,
        { kind: 'schema', ref: 'platform.human-decision@1' },
        { kind: 'completion', ref: 'platform.output-validated@1' }
      ]).issues
    ).toEqual([])
    expect(
      checkProjectPipelineConfiguration(soloConfiguration, [
        ...defs.descriptors,
        { kind: 'schema', ref: 'platform.human-decision@1' },
        { kind: 'completion', ref: 'platform.output-validated@1' }
      ]).issues
    ).toEqual([])
    expect(nodes).toHaveLength(26)
    expect(nodes.filter((n) => n.kind === 'human_gate')).toHaveLength(5)
    expect(soloConfiguration.template.nodes.filter((n) => n.kind === 'human_gate')).toHaveLength(2)
    expect(soloConfiguration.template.nodes.filter((n) => n.kind === 'human_gate').map((n) => n.label)).toEqual([
      '确认结转并记账',
      '确认关账并签发'
    ])
    expect(soloConfiguration.template.stages.map((stage) => stage.label)).toEqual([
      '月末准备',
      '自查',
      '结转并记账',
      '关账并签发',
      '经营汇报'
    ])
    expect(defs.forms![0].assistantSlots).toHaveLength(4)
    expect(defs.forms![1].assistantSlots).toHaveLength(1)
    expect(defs.configurations).toHaveLength(2)
    expect(defs.configurations[1].binding.templateRef).toBe('finance.month_close_solo@1.0.0')
    expect(defs.configurations[1].binding.executorBindings?.[soloAssistantSlot]).toMatchObject({
      kind: 'assistant',
      roleKey: 'solo',
      appointmentId: null,
      selectionKey: null
    })
    expect(Object.keys(defs.configurations[1].binding.executorBindings ?? {})).toEqual([
      soloAssistantSlot,
      'ledger_slot'
    ])
    expect(soloConfiguration.template.lanes.map((lane) => lane.key)).toEqual([
      'solo_assistant_lane',
      'solo_human_lane',
      'ledger_lane'
    ])
    expect(soloConfiguration.template.lanes.filter((lane) => lane.roleKey === 'solo')).toHaveLength(1)
    expect(soloConfiguration.template.lanes.filter((lane) => lane.roleKey === 'owner')).toHaveLength(1)
    expect(soloConfiguration.binding.roleBindings).toEqual({
      owner: {
        kind: 'human',
        selectionKey: 'owner',
        approval: { projectRoles: [...soloHumanRoles] }
      }
    })
    expect(defs.configurations[0].binding.executorBindings?.check_slot).toMatchObject({
      kind: 'assistant',
      appointmentId: null,
      selectionKey: null
    })
    const registered = adapters.map((a) => Reflect.getMetadata('PROJECT_PIPELINE_RUNTIME_ADAPTER', a))
    expect(new Set(registered).size).toBe(registered.length)
    for (const d of defs.descriptors) expect(registered.some((v) => v.endsWith(':' + d.ref))).toBe(true)
  })
  it('requires another human for even an empty opening, then skips just the transfer branch', async () => {
    const h = await harness(true)
    await h.assistant('prepare_accounts')
    await h.assistant('check_journals')
    expect(await h.actions.route(h.work('ready'), 'ready')).toMatchObject({ outcome: 'clear' })
    await h.assistant('final_check')
    expect(await h.gate('confirm_close')).toBe(true)
    await h.execute('apply_close')
    await h.execute('load_reports')
    expect(await h.gate('confirm_publish')).toBe(true)
    await h.execute('apply_publish')
    await h.execute('load_signed')
    await h.assistant('analyze')
    await h.assistant('brief')
    expect((await h.period()).vouchers).toEqual([])
    expect(monthCloseStatus(await h.period()).delivered).toBe(true)
    expect((await h.state()).receipts.map((r) => r.command)).toEqual([
      'access',
      'opening',
      'opening',
      'close',
      'publish'
    ])
  })
  it('locates one active month, refusing duplicate rounds and unknown outcomes before a corrected restart', async () => {
    const h = await harness()
    const start = () => h.service.start(h.actor, h.director, { ...h.t, triggerKey: id() })
    const active = await start()
    expect(active.instanceId).toBe(h.graph.instance.id)
    expect(h.start).toHaveBeenCalledTimes(1)
    await expect(h.service.start(h.actor, id(), { ...h.t, triggerKey: id() })).rejects.toThrow(
      'FINANCE_PROJECT_ACCESS_REQUIRED'
    )
    h.graph.round.state = 'awaiting_new_subject'
    await expect(start()).rejects.toThrow('RECTIFICATION_REQUIRED')
    expect(
      await h.direct({ type: 'account', account: { code: '1999', name: '模拟待查项', category: 'asset' } })
    ).toMatchObject({ ok: true })
    h.graph.attentions.push({ kind: 'unknown', state: 'open' })
    await expect(start()).rejects.toThrow('INSPECT_PREVIOUS_RECEIPT_FIRST')
    h.graph.attentions = []
    const next = await start()
    expect(next.instanceId).toBe(active.instanceId)
    expect(next.roundId).not.toBe(active.roundId)
    expect(h.nextRound).toHaveBeenCalledTimes(1)
    expect(h.start).toHaveBeenCalledTimes(1)
  })
  it('runs the signed path, separating creator and checker, preserving figures and hiding raw work', async () => {
    const h = await harness()
    expect(await h.direct({ type: 'closing' })).toMatchObject({ ok: false, code: 'domain_rejected' })
    await h.prepare()
    const v = (await h.period()).vouchers.at(-1)!
    expect(v.status).toBe('pending')
    expect(await h.direct({ type: 'approve', ids: [v.id] }, h.reviewer)).toMatchObject({ ok: false })
    expect(await h.gate('confirm_approve')).toBe(false)
    expect(await h.gate('confirm_approve', h.reviewer)).toBe(true)
    await h.execute('apply_approve')
    await h.execute('load_approved')
    expect(await h.gate('confirm_post')).toBe(true)
    await h.execute('apply_post')
    await h.assistant('final_check')
    expect(await h.gate('confirm_close')).toBe(true)
    await h.execute('apply_close')
    expect(await h.direct({ type: 'publish' })).toMatchObject({ ok: false })
    expect((await h.period()).published).toBe(false)
    await h.execute('load_reports')
    expect(await h.gate('confirm_publish')).toBe(true)
    await h.execute('apply_publish')
    expect(monthCloseStatus(await h.period())).toEqual({ delivered: false })
    await h.execute('load_signed')
    await h.assistant('analyze')
    expect(monthCloseStatus(await h.period())).toEqual({ delivered: false })
    await h.assistant('brief')
    const p = await h.period()
    expect(p.reportRun?.statement).toMatchObject({ profit: 300000, bank: 5590000, assets: 6140000 })
    expect(monthCloseStatus(p)).toMatchObject({ delivered: true, summary: expect.stringContaining('待决策') })
    for (const who of [h.actor, h.reviewer, h.viewer]) {
      const [book] = await h.store.list(who, true)
      expect(book.periods[1].monthClose).toBeUndefined()
      expect(book.periods[1].monthCloseStatus?.delivered).toBe(true)
      expect(JSON.stringify(book)).not.toMatch(/operationId|appointmentId|executionId/)
    }
    const receipts = (await h.state()).receipts
    expect(receipts.map((r) => r.command)).toEqual(['closing', 'approve', 'post', 'close', 'publish'])
    expect(receipts[1].actorId).toBe(memberCode(h.reviewer))
    expect(receipts[0].actorId).toBe(memberCode(h.actor))
  })
  it('runs the Solo two-confirmation pipeline with command-level audit receipts', async () => {
    const h = await harness(false, true)
    await h.assistant('prepare_accounts')
    await h.assistant('check_journals')
    expect(await h.actions.route(h.work('ready'), 'ready')).toMatchObject({ outcome: 'transfer' })
    await h.assistant('propose_transfer')
    expect(await h.gate('confirm_closing', h.actor)).toBe(true)
    await h.execute('apply_closing')
    expect((await h.period()).vouchers.at(-1)?.status).toBe('posted')
    expect((await h.state()).receipts.map((r) => r.command)).toEqual(['closing', 'approve', 'post'])
    await h.assistant('final_check')
    expect(await h.gate('confirm_close', h.actor)).toBe(true)
    await h.execute('apply_close')
    await h.execute('load_reports')
    await h.execute('load_signed')
    expect((await h.period()).published).toBe(true)
    expect((await h.state()).receipts.map((r) => r.command)).toEqual(['closing', 'approve', 'post', 'close', 'publish'])
  })
  it('rechecks a human reviewer after decision and rejects a different command from that decision', async () => {
    const h = await harness()
    await h.prepare()
    expect(await h.gate('confirm_approve', h.reviewer)).toBe(true)
    const bad = h.work('apply_reject')
    await expect(h.actions.operation(bad, 'apply_reject', true)).rejects.toThrow('DECISION_MISMATCH')
    expect(await h.direct({ type: 'access', code: memberCode(h.reviewer), role: 'revoke', expires: '' })).toMatchObject(
      { ok: true }
    )
    await expect(h.actions.operation(h.work('apply_approve'), 'apply_approve', true)).rejects.toThrow(
      'LEDGER_DUTY_REQUIRED'
    )
    expect((await h.period()).vouchers.at(-1)?.status).toBe('pending')
    expect((await h.state()).receipts.map((r) => r.command)).toEqual(['closing', 'access'])
  })
  it('withdraws only a returned, unsigned transfer by the original maker and invalidates its round', async () => {
    const h = await harness()
    await h.prepare()
    expect(await h.gate('confirm_approve', h.reviewer, 'decline')).toBe(true)
    await h.execute('apply_reject')
    const v = (await h.period()).vouchers.at(-1)!
    expect(v.status).toBe('returned')
    const command = { type: 'withdrawReturnedClosing', id: v.id, revision: v.revision } as const
    expect(await h.direct({ ...command, revision: v.revision + 1 })).toMatchObject({ ok: false })
    expect(await h.direct(command, h.reviewer)).toMatchObject({ ok: false })
    expect(await h.direct(command)).toMatchObject({ ok: true })
    expect((await h.period()).monthClose?.corrections[0].voucher).toEqual(v)
    expect((await h.period()).vouchers).toHaveLength(10)
    expect(await h.project.current(h.scope, h.s)).toBe(false)
    expect(await h.direct(command)).toMatchObject({ ok: false })
  })
  it('fails closed when evidence, execution, project or appointment changes before accepting results', async () => {
    const h = await harness()
    await h.assistant('prepare_accounts')
    const ref = h.refs.get('prepare_accounts')!
    await expect(h.service.evidence(h.scope, { ...ref, digest: '0'.repeat(64) })).rejects.toThrow(
      'INVALID_FINANCE_EVIDENCE'
    )
    await expect(h.service.evidence({ ...h.scope, projectId: id() }, ref)).rejects.toThrow(
      'FINANCE_PROJECT_ACCESS_REQUIRED'
    )
    await expect(h.service.evidence({ ...h.scope, actor: h.viewer }, ref)).rejects.toThrow(
      'SHARED_LEDGER_ACCESS_REQUIRED'
    )
    const old = h.work('check_journals')
    h.graph.round.generation++
    await expect(h.project.active(h.scope, old.work, 'check_journals')).rejects.toThrow('INACTIVE_MONTH_CLOSE_WORK')
    const b = (await h.state()).book
    const p = b.periods[1]
    expect(subject(b, p)).toEqual(h.s)
    p.vouchers[0].entries[0].debit++
    expect(subject(b, p)).not.toEqual(h.s)
  })
})

/** End-to-end ledger fixtures retain the historical v1 Work shape, without any recovery-only fields. */
async function failedBrief(saved = false) {
  const h = await harness(true)
  await h.assistant('prepare_accounts')
  await h.assistant('check_journals')
  await h.assistant('final_check')
  await h.gate('confirm_close')
  await h.execute('apply_close')
  await h.execute('load_reports')
  await h.gate('confirm_publish')
  await h.execute('apply_publish')
  await h.execute('load_signed')
  await h.assistant('analyze')
  const op = h.work('brief')
  const executor = {
    executionId: op.work.operationId,
    conversationId: id(),
    xpertId: h.director,
    userId: h.actor.userId,
    workspaceId: id(),
    publishedVersion: 'original'
  }
  const task = { ...op, executor }
  await h.service.prepare(task, 'brief')
  const submit = () =>
    h.service.task(
      'director',
      { ...h.actor, ...executor, projectId: h.scope.projectId },
      {
        ...h.actor,
        appointmentId: h.identities.director_slot.appointmentId
      },
      {
        summary: '签发结果已核实',
        risk: '无客户资料',
        followUp: '核对账龄',
        decision: '确认收款计划',
        sources: ['signed_report', 'analysis']
      }
    )
  if (saved) await submit()
  const node = (key: string) => h.graph.nodes.find((n) => n.projection.nodeKey === key)!
  const brief = node('brief')
  for (const key of ['load_signed', 'analyze']) {
    const item = node(key)
    item.projection.state.lifecycle = 'completed'
    Object.assign(item.projection, { evidence: [h.refs.get(key)] })
  }
  const attempt = {
    id: id(),
    taskId: id(),
    agentExecutionId: executor.executionId,
    conversationId: executor.conversationId,
    xpertId: executor.xpertId,
    status: 'failed',
    runtimeStatus: 'interrupted',
    sourceKey: op.work.operationId,
    completedAt: new Date(),
    attempt: 1,
    error: 'ASSISTANT_OWNER_LOST_UNCONFIRMED'
  }
  Object.assign(brief, { taskIds: [attempt.taskId], executionIds: [attempt.id] })
  Object.assign(brief.projection, { evidence: [] })
  Object.assign(brief.projection.state, { lifecycle: 'failed', readiness: 'blocked', runtime: 'waiting' })
  Object.assign(h.graph.instance, {
    authority: 'platform',
    sourceKey: JSON.stringify([configuration.template.key, 'finance.book_period@1', h.s.objectKey])
  })
  Object.assign(h.graph, {
    actions: { retries: [] },
    tasks: { projectId: h.scope.projectId, executions: [attempt] },
    attentions: [
      {
        kind: 'blocked',
        nodeInstanceId: brief.id,
        state: 'open',
        generation: op.work.generation,
        inputDigest: op.work.inputDigest
      }
    ]
  })
  const inspect = () => h.service.briefRecovery(h.actor, h.director, h.t, h.scope.projectId)
  const supplement = (raw: unknown) => h.service.supplementBrief(h.actor, h.director, raw, h.scope.projectId)
  const original = await inspect()
  const raw = {
    ...h.t,
    requestId: id(),
    basis: original.basis,
    expectedRevision: original.revision,
    summary: '核对本月利润和现金变化',
    risk: '尚需核对',
    followUp: '跟进回款',
    decision: '确认后安排付款',
    responsible: '财务负责人',
    dueDate: '2027-01-15',
    reason: '简报缺失且已确认执行中断'
  }
  return { ...h, raw, inspect, supplement, attempt, submit, node, task, original }
}

describe('Monthly briefing recovery', () => {
  it('advertises read-only recovery exclusively on brief', () => {
    const operations = adapters.filter((a) =>
      Reflect.getMetadata('PROJECT_PIPELINE_RUNTIME_ADAPTER', a).startsWith('assistant_operation:')
    )
    const recoveryAdapters = operations.filter((a) => 'reconcile' in a.prototype)
    expect(recoveryAdapters).toHaveLength(1)
    expect(Reflect.getMetadata('PROJECT_PIPELINE_RUNTIME_ADAPTER', recoveryAdapters[0])).toBe(
      'assistant_operation:finance.brief@1'
    )
  })

  it('recovers an existing accepted result without resubmitting, changing the ledger or invoking the Assistant', async () => {
    const h = await failedBrief(true)
    const before = await h.state()
    expect(h.original).toMatchObject({ state: 'accepted', source: 'assistant', reportVersion: 1 })
    const receipt = await h.service.reconcileBrief(h.task)
    expect(receipt).toEqual(await h.service.reconcileBrief(h.task))
    expect(receipt).toEqual(await h.service.collect(h.task, 'brief'))
    expect(await h.service.evidence(h.scope, receipt!.result)).toMatchObject({
      summary: expect.stringContaining('签发结果已核实'),
      sources: ['signed_report', 'analysis']
    })
    await expect(h.supplement(h.raw)).rejects.toThrow('BRIEF_RECOVERY_CONFLICT')
    h.node('brief').projection.state.lifecycle = 'completed'
    Object.assign(h.node('brief').projection, { evidence: [receipt!.result] })
    h.node('delivered').projection.state.lifecycle = 'completed'
    h.graph.round.state = h.graph.runState = 'completed'
    h.graph.attentions = []
    expect(await h.inspect()).toMatchObject({ state: 'delivered', source: 'assistant' })
    expect(await h.state()).toEqual(before)
  })

  it('allows a single attributed human record and leaves the original failure intact until host delivery', async () => {
    const h = await failedBrief()
    const before = await h.state()
    const prior = await h.period()
    expect(h.original).toMatchObject({
      state: 'missing',
      analysis: expect.stringContaining('据账核对'),
      reportVersion: 1
    })
    expect(await h.service.reconcileBrief(h.task)).toBeNull()
    expect((await h.state()).revision).toBe(before.revision)
    expect(await h.supplement(h.raw)).toEqual({ registered: true, replayed: false })
    expect(await h.supplement(h.raw)).toEqual({ registered: true, replayed: true })
    await expect(h.supplement({ ...h.raw, reason: '已改动原因' })).rejects.toThrow('BRIEF_RECOVERY_CONFLICT')
    await expect(h.supplement({ ...h.raw, requestId: id() })).rejects.toThrow('BRIEF_RECOVERY_CONFLICT')
    await expect(h.submit()).rejects.toThrow()
    const saved = await h.period()
    const logs = (await h.state()).book.logs.filter((entry) => entry.action === 'supplementBrief')
    expect(logs).toEqual([expect.objectContaining({ actor: memberCode(h.actor), period: saved.id })])
    expect(logs[0].detail).toBe('V1 · ' + saved.monthClose?.work.at(-1)?.manualBrief?.submittedAt)
    expect(saved.monthClose?.work.at(-1)?.manualBrief).toMatchObject({
      actor: memberCode(h.actor),
      requestId: h.raw.requestId,
      basis: h.raw.basis,
      reason: h.raw.reason,
      responsible: h.raw.responsible,
      dueDate: h.raw.dueDate,
      result: { node: 'brief', sources: ['signed_report', 'analysis'], reportVersion: 1 }
    })
    expect(saved.monthClose?.work.at(-1)?.accepted).toBeUndefined()
    expect(saved.monthClose?.work.at(-1)?.executor).toEqual(prior.monthClose?.work.at(-1)?.executor)
    expect(saved.reportRun).toEqual(prior.reportRun)
    expect(saved.closeRun).toEqual(prior.closeRun)
    expect(saved.vouchers).toEqual(prior.vouchers)
    expect(monthCloseStatus(saved).delivered).toBe(false)
    expect(await h.service.collect(h.task, 'brief')).toBeNull()
    const receipt = await h.service.reconcileBrief(h.task)
    const result = await h.service.evidence(h.scope, receipt!.result)
    expect(result.summary).toContain('真人补交')
    expect(result.summary).toContain('2027-01-15')
    expect(JSON.stringify(result)).not.toContain(h.raw.reason)
    expect(JSON.stringify(result)).not.toContain(memberCode(h.actor))
    expect(await h.inspect()).toMatchObject({ state: 'registered', source: 'human' })
    h.node('brief').projection.state.lifecycle = 'completed'
    Object.assign(h.node('brief').projection, { evidence: [receipt!.result] })
    expect(await h.inspect()).toMatchObject({ state: 'registered' })
    h.node('delivered').projection.state.lifecycle = 'completed'
    h.graph.round.state = h.graph.runState = 'completed'
    expect((await h.inspect()).state).toBe('registered')
    h.graph.attentions = []
    expect(await h.inspect()).toMatchObject({ state: 'delivered', source: 'human', summary: result.summary })
    expect((await h.state()).revision).toBe(before.revision + 1)
    expect((await h.state()).receipts).toEqual(before.receipts)
    expect(h.attempt.status).toBe('failed')
    await expect(h.service.start(h.actor, h.director, { ...h.t, triggerKey: id() })).resolves.toMatchObject({
      roundId: h.graph.roundId
    })
    expect(h.start).toHaveBeenCalledTimes(1)
    expect(h.nextRound).not.toHaveBeenCalled()
  })

  it('deduplicates concurrent identical requests without replay and rejects a changed receipt on all read paths', async () => {
    const h = await failedBrief()
    const before = await h.state()
    const outcomes = await Promise.all([h.supplement(h.raw), h.supplement(h.raw)])
    expect(outcomes.map((r) => r.replayed).sort()).toEqual([false, true])
    expect((await h.state()).revision).toBe(before.revision + 1)
    const receipt = await h.service.reconcileBrief(h.task)
    await h.store.saveClose(await h.state(), (b) => {
      const p = b.periods.find((p) => p.id === h.t.periodId)!
      p.monthClose!.work.at(-1)!.manualBrief!.reason = '原补交原因被篡改'
    })
    await expect(h.service.evidence(h.scope, receipt!.result)).rejects.toThrow('BRIEF_RECOVERY_CONFLICT')
    await expect(h.service.reconcileBrief(h.task)).rejects.toThrow('BRIEF_RECOVERY_CONFLICT')
  })

  it('rejects stale requests, unprivileged operators, external amounts, unconfirmed attempts and conflicting input evidence', async () => {
    const h = await failedBrief()
    const before = await h.state()
    await expect(h.service.supplementBrief(h.reviewer, h.director, h.raw)).rejects.toThrow()
    await expect(h.service.supplementBrief(h.actor, id(), h.raw)).rejects.toThrow()
    await expect(h.service.supplementBrief(h.actor, h.director, h.raw, id())).rejects.toThrow()
    await expect(h.supplement({ ...h.raw, expectedRevision: h.raw.expectedRevision - 1 })).rejects.toThrow('STALE_BOOK')
    await expect(h.supplement({ ...h.raw, basis: '0'.repeat(64) })).rejects.toThrow()
    await expect(h.supplement({ ...h.raw, amounts: { profit: 20 } })).rejects.toThrow()
    await expect(h.supplement({ ...h.raw, summary: '利润为 10' })).rejects.toThrow('USE_STRUCTURED_AMOUNTS_ONLY')
    await expect(h.supplement({ ...h.raw, dueDate: '2027-02-31' })).rejects.toThrow()
    await expect(h.supplement({ ...h.raw, reason: '' })).rejects.toThrow()
    h.access.canManage = false
    await expect(h.supplement(h.raw)).rejects.toThrow('FINANCE_PROJECT_ACCESS_REQUIRED')
    h.access.canManage = true
    h.attempt.runtimeStatus = 'unknown'
    await expect(h.supplement(h.raw)).rejects.toThrow('BRIEF_RECOVERY_UNAVAILABLE')
    h.attempt.runtimeStatus = 'running'
    await expect(h.supplement(h.raw)).rejects.toThrow('BRIEF_RECOVERY_UNAVAILABLE')
    h.attempt.runtimeStatus = 'interrupted'
    h.graph.historical = true
    await expect(h.supplement(h.raw)).rejects.toThrow()
    h.graph.historical = false
    h.graph.attentions.push({ kind: 'unknown', state: 'open' })
    await expect(h.supplement(h.raw)).rejects.toThrow()
    h.graph.attentions.pop()
    Object.assign(h.node('analyze').projection, { evidence: [] })
    await expect(h.supplement(h.raw)).rejects.toThrow('BRIEF_RECOVERY_CONFLICT')
    expect(await h.state()).toEqual(before)
  })

  it('fences an in-flight Assistant save behind a completed manual registration and correlates diagnostics without disclosing content', async () => {
    const h = await failedBrief()
    const before = await h.state()
    const state = h.node('brief').projection.state
    const save = h.store.saveClose.bind(h.store)
    let signal!: () => void, resume!: () => void
    const entered = new Promise<void>((resolve) => {
      signal = resolve
    })
    const released = new Promise<void>((resolve) => {
      resume = resolve
    })
    const writer = vi.spyOn(h.store, 'saveClose').mockImplementationOnce(async (...params) => {
      signal()
      await released
      return save(...params)
    })
    const log = vi.spyOn(Logger, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(Logger, 'warn').mockImplementation(() => {})
    try {
      // Admit the submission while the original operation is still active, then simulate losing its lease before commit.
      state.lifecycle = 'active'
      const submission = h.submit()
      await entered
      state.lifecycle = 'failed'
      expect(await h.supplement(h.raw)).toEqual({ registered: true, replayed: false })
      resume()
      await expect(submission).rejects.toThrow('MONTH_CLOSE_RELOAD_REQUIRED')
      const after = await h.state()
      expect(after.revision).toBe(before.revision + 1)
      const registered = await h.inspect()
      expect(registered).toMatchObject({ state: 'registered', source: 'human' })
      const trace = [...log.mock.calls, ...warn.mock.calls].map((args) => args[0]).join(' ')
      const key = createHash('sha256').update(h.task.executor.executionId).digest('hex').slice(0, 16)
      expect(trace).toContain('submit stale execution=' + key + ' affected=0')
      expect(trace).toContain('supplement saved execution=' + key + ' affected=1')
      for (const field of [h.task.executor.executionId, h.actor.userId, h.raw.reason, h.raw.summary, h.raw.requestId])
        expect(trace).not.toContain(field)
    } finally {
      resume()
      writer.mockRestore()
      log.mockRestore()
      warn.mockRestore()
    }
  })

  it('accepts exactly one concurrent supplement and refuses stale or altered recovery identities', async () => {
    const h = await failedBrief()
    const saved = await Promise.allSettled([h.supplement(h.raw), h.supplement({ ...h.raw, requestId: id() })])
    expect(saved.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    const before = await h.state()
    for (const replacement of [
      { work: { ...h.task.work, roundId: id() } },
      { executor: { ...h.task.executor, executionId: id() } },
      { inputs: { ...h.task.inputs, analysis: h.task.inputs.report } },
      { executor: { ...h.task.executor, conversationId: id() } }
    ]) {
      await expect(h.service.reconcileBrief({ ...h.task, ...replacement })).rejects.toThrow()
    }
    expect((await h.state()).revision).toBe(before.revision)
    await h.store.saveClose(before, (b) => {
      const p = b.periods.find((p) => p.id === h.t.periodId)!
      p.monthClose!.work.at(-1)!.manualBrief!.result.summary = '修改简报'
    })
    await expect(h.service.reconcileBrief(h.task)).rejects.toThrow('BRIEF_RECOVERY_CONFLICT')
  })
})

describe('Private director brief commitments', () => {
  it('reports only delivered, verified follow-up facts, including legacy human receipts', async () => {
    const h = await failedBrief()
    const raw = {
      ...h.raw,
      responsible: '业务负责人',
      dueDate: '2027-01-08',
      followUp: '核对应收明细、客户付款计划与预计到账日期'
    }
    await h.supplement(raw)
    const identity = { ...h.actor, appointmentId: h.identities.director_slot.appointmentId }
    const context = { ...h.actor, xpertId: h.director, conversationId: id(), executionId: id() }
    const target = { ...h.t, revision: (await h.state()).revision }
    const read = () => h.service.status(context, identity, target, async () => identity)
    const unknown = { managementFollowUp: { status: 'unverified' } }
    const expected = {
      managementFollowUp: {
        status: 'verified',
        responsible: raw.responsible,
        dueDate: raw.dueDate,
        action: raw.followUp,
        reportVersion: 1,
        taskStatus: 'unverified'
      }
    }
    expect(await read()).toMatchObject(unknown)
    const receipt = await h.service.reconcileBrief(h.task)
    h.node('brief').projection.state.lifecycle = 'completed'
    Object.assign(h.node('brief').projection, { evidence: [receipt!.result] })
    h.node('delivered').projection.state.lifecycle = 'completed'
    h.graph.round.state = h.graph.runState = 'completed'
    h.graph.attentions = []
    const before = await h.state()
    const outcome = await read()
    expect(outcome).toMatchObject(expected)
    expect(JSON.stringify(outcome)).not.toMatch(
      /核对本月利润和现金变化|简报缺失且已确认执行中断|确认后安排付款|receiptDigest/
    )
    const original = h.project.directorLedger.bind(h.project)
    let altered = false
    vi.spyOn(h.project, 'directorLedger').mockImplementation(async (...args) => {
      const row = await original(...args)
      const brief = row.book.periods.find((p) => p.id === target.periodId)!.monthClose!.work.at(-1)!.manualBrief!
      delete brief.followUp
      const { receiptDigest, ...rest } = brief
      brief.receiptDigest = digest(rest)
      if (altered) brief.dueDate = '2027-01-15'
      return row
    })
    expect(await read()).toMatchObject(expected)
    altered = true
    expect(await read()).toMatchObject(unknown)
    altered = false
    Object.assign(h.node('analyze').projection, { evidence: [] })
    expect(await read()).toMatchObject(unknown)
    expect((await h.state()).book).toEqual(before.book)
  })
})
