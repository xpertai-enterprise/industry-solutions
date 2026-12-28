jest.mock('@xpert-ai/plugin-sdk', () => {
  const contributors: string[] = []
  const adapters: Array<{ kind: string; ref: string }> = []
  return {
    __mockContributors: contributors,
    __mockAdapters: adapters,
    pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
    ProjectPipelineContributor: (key: string) => () => {
      contributors.push(key)
    },
    ProjectPipelineRuntimeAdapterProvider: (kind: string, ref: string) => () => {
      adapters.push({ kind, ref })
    },
    ProjectAccessRuntimeCapability: { id: 'platform.project.access' },
    ProjectPipelinesRuntimeCapability: { id: 'platform.project.pipelines' },
    ProjectPipelineEvidenceRuntimeCapability: { id: 'platform.project.pipeline_evidence' },
    XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('XPERT_RUNTIME_CAPABILITIES_TOKEN')
  }
})

import {
  canReadProjectPipelineConfiguration,
  checkProjectPipelineHostCompatibility,
  projectPipelineConfigurationFormSchema,
  projectPipelineConfigurationSchema,
  validateProjectPipelineDefinition,
  type ProjectPipelineDefinition,
  type ProjectPipelineEvidenceRef,
  type ProjectPipelineHostCapabilities
} from '@xpert-ai/contracts'
import { getMetadataArgsStorage } from 'typeorm'
import { BOM_PROJECT_TYPES, BOM_SOP_PROJECT_TYPE } from '../project-type'
import { BomSopReceiptEntity } from './sop-receipt.entity'
import { bomLifecycleApp } from '../bom-lifecycle.app'
import { BOM_SOP_ADAPTERS, BOM_SOP_PROVIDERS } from './adapters'
import {
  BOM_SOP_CONFIGURATIONS,
  BOM_SOP_DESCRIPTORS,
  BOM_SOP_FORMS,
  BomSopPipelineContribution
} from './configuration'
import {
  BOM_SOP_CONTRIBUTION_KEY,
  BOM_SOP_POLICIES,
  BOM_SOP_SPECS,
  BOM_SOP_WORK_NODES
} from './definition'
import { BOM_LIFECYCLE_PROJECT_PIPELINES } from './directory'
import { BomSopPipelineService } from './service'
import { createSubmitSopWorkTool } from './submit-sop-work.tool'

const HOST_CAPABILITIES: ProjectPipelineHostCapabilities = {
  protocols: [1],
  features: {
    'pipeline.core': [1],
    'pipeline.managed': [1],
    'pipeline.approval_assignments': [1],
    'pipeline.assistant': [1]
  }
}

function assertAcyclicAndReachable(definition: Extract<ProjectPipelineDefinition, { executionAuthority: 'platform' }>) {
  const nodeIds = new Set(definition.nodes.map((node) => node.key))
  const adjacency = new Map<string, string[]>()
  for (const edge of definition.edges) {
    expect(nodeIds.has(edge.from)).toBe(true)
    expect(nodeIds.has(edge.to)).toBe(true)
    const next = adjacency.get(edge.from) ?? []
    next.push(edge.to)
    adjacency.set(edge.from, next)
  }

  const state = new Map<string, 'visiting' | 'visited'>()
  const visit = (nodeKey: string) => {
    const current = state.get(nodeKey)
    if (current === 'visiting') throw new Error(`Cycle detected at ${nodeKey}`)
    if (current === 'visited') return
    state.set(nodeKey, 'visiting')
    for (const next of adjacency.get(nodeKey) ?? []) visit(next)
    state.set(nodeKey, 'visited')
  }
  const entry = definition.roundPolicy?.entryNodeKey
  expect(entry).toBeDefined()
  visit(entry!)
  expect(state.size).toBe(definition.nodes.length)
}

describe('BOM SOP native project pipelines', () => {
  it('defines four valid platform-authoritative SOP configurations and forms', () => {
    const contribution = new BomSopPipelineContribution()
    expect(contribution.key).toBe(BOM_SOP_CONTRIBUTION_KEY)
    expect(contribution.configurations).toHaveLength(4)
    expect(contribution.forms).toHaveLength(4)

    for (let i = 0; i < BOM_SOP_SPECS.length; i += 1) {
      const spec = BOM_SOP_SPECS[i]
      const cfg = projectPipelineConfigurationSchema.parse(BOM_SOP_CONFIGURATIONS[i])
      const form = projectPipelineConfigurationFormSchema.parse(BOM_SOP_FORMS[i])

      expect(cfg.template.executionAuthority).toBe('platform')
      expect(cfg.template.topology).toEqual({ source: 'definition' })
      expect(cfg.template.projectTypes).toEqual([BOM_SOP_PROJECT_TYPE])
      expect(cfg.template.hostRequirements).toEqual({
        protocol: 1,
        features: { 'pipeline.approval_assignments': 1 }
      })

      expect(validateProjectPipelineDefinition(cfg.template)).toEqual([])
      expect(canReadProjectPipelineConfiguration(cfg, { protocol: 3 }, form)).toBe(true)
      expect(checkProjectPipelineHostCompatibility(cfg.template, cfg.binding, HOST_CAPABILITIES)).toEqual([])

      expect(form.templateRef).toBe(spec.templateRef)
      expect(form.runtimeSlots).toBeUndefined()
      expect(form.parameters).toEqual([])
      expect(form.assistantSlots.map((slot) => slot.slot)).toEqual(spec.assistantSlots.map((slot) => slot.slot))

      for (const slot of spec.assistantSlots) {
        expect(cfg.binding.executorBindings?.[slot.slot]).toEqual({
          kind: 'assistant',
          roleKey: slot.roleKey,
          selectionKey: null,
          appointmentId: null
        })
      }
      expect(cfg.binding.executorBindings?.bom_system_slot).toEqual({
        kind: 'service',
        roleKey: 'bom_system',
        selectionKey: 'bom-sop'
      })
      for (const gateKey of spec.humanGates) {
        expect(cfg.binding.roleBindings?.[gateKey]).toEqual({
          kind: 'human',
          selectionKey: gateKey,
          approval: { projectRoles: ['owner', 'manager'] }
        })
      }

      assertAcyclicAndReachable(cfg.template)

      const gates = new Set(cfg.template.nodes.filter((n) => n.kind === 'human_gate').map((n) => n.key))
      const folded = cfg.template.nodes.filter((n) => n.kind === 'work' && n.presentation?.foldIntoApproval)
      expect(folded.length).toBeGreaterThanOrEqual(gates.size)
      for (const node of folded) {
        if (node.kind !== 'work') continue
        const gateKey = node.presentation!.foldIntoApproval!
        expect(gates.has(gateKey)).toBe(true)
        expect(node.executorSlot).toBe('bom_system_slot')
        expect(node.inputBindings?.decision).toEqual({
          from: 'node_output',
          nodeKey: gateKey,
          port: 'decision'
        })
      }
    }
  })

  it('registers unique descriptors and runtime adapters for every ref', () => {
    const descriptorKeys = BOM_SOP_DESCRIPTORS.map((d) => `${d.kind}:${d.ref}`)
    expect(new Set(descriptorKeys).size).toBe(descriptorKeys.length)

    // 3 base adapters + result schema per work node + operation/assistant_operation per work node + policy per router/gate
    expect(BOM_SOP_ADAPTERS).toHaveLength(3 + BOM_SOP_WORK_NODES.length * 2 + BOM_SOP_POLICIES.length)
    expect(BOM_SOP_PROVIDERS).toHaveLength(BOM_SOP_ADAPTERS.length + 2)
    const sdkMock = jest.requireMock('@xpert-ai/plugin-sdk') as {
      __mockContributors: string[]
      __mockAdapters: Array<{ kind: string; ref: string }>
    }
    expect(sdkMock.__mockContributors).toEqual([BOM_SOP_CONTRIBUTION_KEY])
    expect(sdkMock.__mockAdapters).toHaveLength(BOM_SOP_ADAPTERS.length)
    expect(new Set(sdkMock.__mockAdapters.map((a) => `${a.kind}:${a.ref}`)).size).toBe(sdkMock.__mockAdapters.length)
    for (const descriptor of BOM_SOP_DESCRIPTORS) {
      if (descriptor.kind === 'operation') {
        expect(
          sdkMock.__mockAdapters.some(
            (a) => (a.kind === 'operation' || a.kind === 'assistant_operation') && a.ref === descriptor.ref
          )
        ).toBe(true)
      } else {
        expect(sdkMock.__mockAdapters.some((a) => a.kind === descriptor.kind && a.ref === descriptor.ref)).toBe(true)
      }
    }
  })

  it('matches platform project-directory validation rules and project type definitions', () => {
    const suite = bomLifecycleApp.appConfig.assistantSuite
    const memberKeys = [
      ...suite.roles.map((r) => r.key),
      ...(suite.standaloneAssistants?.map((r) => r.key) ?? [])
    ]
    const projectTypeKeys = BOM_PROJECT_TYPES.map((type) => type.key)
    expect(projectTypeKeys).toEqual(['case', 'sop_delivery'])

    const sopKeys = new Set<string>()
    for (const scenario of BOM_LIFECYCLE_PROJECT_PIPELINES.scenarios) {
      expect(scenario.sopKey).toMatch(/@[1-9][0-9]*$/)
      expect(sopKeys.has(scenario.sopKey)).toBe(false)
      sopKeys.add(scenario.sopKey)
      expect(scenario.launchAssistant).toEqual({ primary: true })
      expect(
        BOM_LIFECYCLE_PROJECT_PIPELINES.entrypoints.some((entry) => entry.sopKeys.includes(scenario.sopKey))
      ).toBe(true)
      for (const target of scenario.targets) {
        expect(target.contributionKey).toBe(BOM_SOP_CONTRIBUTION_KEY)
        expect(BOM_SOP_CONFIGURATIONS.some((cfg) => cfg.binding.templateRef === target.templateRef)).toBe(true)
      }
    }

    const seenEntrypoints = new Set<string>()
    for (const entrypoint of BOM_LIFECYCLE_PROJECT_PIPELINES.entrypoints) {
      expect(projectTypeKeys).toContain(entrypoint.projectTypeKey)
      const assistantId = 'primary' in entrypoint.assistant ? 'primary' : `role:${entrypoint.assistant.memberKey}`
      if ('memberKey' in entrypoint.assistant) {
        expect(memberKeys.filter((k) => k === entrypoint.assistant.memberKey)).toHaveLength(1)
      }
      const id = `${assistantId}/${entrypoint.projectTypeKey}`
      expect(seenEntrypoints.has(id)).toBe(false)
      seenEntrypoints.add(id)
      expect(new Set(entrypoint.sopKeys).size).toBe(entrypoint.sopKeys.length)
      for (const sopKey of entrypoint.sopKeys) {
        expect(sopKeys.has(sopKey)).toBe(true)
      }
    }
  })

  it('enforces project scope, idempotent receipts, and human decision checks in BomSopPipelineService', async () => {
    const service = new BomSopPipelineService()
    const baseCtx = {
      actor: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      projectId: 'project-1'
    }
    const subject = await service.resolveSubject(baseCtx, { subjectKey: 'CASE-001', version: '1', routeHint: 'change_approved' })
    expect(await service.checkCurrentSubject(baseCtx, subject)).toBe(true)
    expect(await service.checkCurrentSubject({ ...baseCtx, projectId: 'other' }, subject)).toBe(false)

    const proposalRef: ProjectPipelineEvidenceRef = {
      objectKey: subject.objectKey,
      version: 'op-proposal',
      schemaRef: 'bom_sop.contract_to_bom.extract_and_match_result@1',
      resolverRef: 'bom_sop.evidence@1',
      digest: subject.digest,
      producerOperationId: 'op-proposal'
    }
    const decisionRef: ProjectPipelineEvidenceRef = {
      objectKey: '11111111-1111-4111-8111-111111111111',
      version: '1',
      schemaRef: 'platform.human-decision@1',
      resolverRef: 'platform.pipeline-decision@1',
      digest: subject.digest,
      producerOperationId: 'op-gate'
    }

    const routerResult = await service.evaluatePolicy(
      {
        ...baseCtx,
        work: {
          instanceId: 'inst-1',
          runId: 'run-1',
          roundId: 'round-1',
          nodeInstanceId: 'node-1',
          generation: 1,
          operationId: 'op-router',
          inputDigest: subject.digest
        },
        idempotencyKey: 'idem-router',
        inputs: { subject: { kind: 'evidence', value: proposalRef } },
        context: { routeHint: 'change_approved' },
        parameters: {},
        subjects: [subject]
      },
      'bom_sop.contract_to_bom.change_or_reuse_router@1'
    )
    expect(routerResult).toEqual({ status: 'decided', outcome: 'change_approved', evidence: [proposalRef] })

    const receiptOpCtx = {
      ...baseCtx,
      work: {
        instanceId: 'inst-1',
        runId: 'run-1',
        roundId: 'round-1',
        nodeInstanceId: 'node-receipt',
        generation: 1,
        operationId: 'op-receipt-1',
        inputDigest: subject.digest
      },
      idempotencyKey: 'idem-receipt-1',
      inputs: {
        decision: { kind: 'evidence' as const, value: decisionRef },
        proposal: { kind: 'evidence' as const, value: proposalRef }
      },
      context: {},
      parameters: {},
      subjects: [subject]
    }
    const first = await service.executeServiceOperation(receiptOpCtx, 'bom_sop.contract_to_bom.record_bom_change_approved@1')
    const second = await service.executeServiceOperation(receiptOpCtx, 'bom_sop.contract_to_bom.record_bom_change_approved@1')
    const inspected = await service.inspectServiceOperation(receiptOpCtx, 'bom_sop.contract_to_bom.record_bom_change_approved@1')
    expect(first.status).toBe('succeeded')
    expect(second).toEqual(first)
    expect(inspected).toEqual(first)

    const authorized = await service.authorizeDecision(
      {
        ...receiptOpCtx,
        work: { ...receiptOpCtx.work, operationId: 'op-gate' },
        inputs: { proposal: { kind: 'evidence', value: proposalRef } }
      },
      'bom_sop.contract_to_bom.approve_bom_change@1',
      {
        candidateSelectionKey: 'approve_bom_change',
        approval: { projectRoles: ['owner', 'manager'] },
        outcome: 'approved',
        evidence: [proposalRef]
      }
    )
    expect(authorized).toBe(true)
  })

  it('persists assistant reservations, enforces routing outcomes, replays idempotently, and routes from upstream evidence', async () => {
    const service = new BomSopPipelineService()
    const baseCtx = {
      actor: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      projectId: 'project-1'
    }
    const subject = await service.resolveSubject(baseCtx, { subjectKey: 'CASE-002', version: '1' })
    const matchCtx = {
      ...baseCtx,
      work: {
        instanceId: 'inst-2',
        runId: 'run-2',
        roundId: 'round-2',
        nodeInstanceId: 'node-match',
        generation: 1,
        operationId: 'op-match-1',
        inputDigest: subject.digest
      },
      executor: { xpertId: 'xpert-bom', executionId: 'exec-bom-1', conversationId: 'conv-1' },
      inputs: { subject: { kind: 'evidence' as const, value: { objectKey: subject.objectKey, version: '1', schemaRef: 'bom_sop.subject_identity@1', resolverRef: 'bom_sop.subject@1', digest: subject.digest } } },
      context: {},
      parameters: {},
      subjects: [subject]
    }

    const prepared = await service.prepareAssistantWork(matchCtx, 'bom_sop.contract_to_bom.extract_and_match@1')
    expect(prepared.prompt).toContain('bom_lifecycle_submit_sop_work')
    expect(prepared.prompt).toContain('op-match-1')
    expect(prepared.context).toMatchObject({
      operationId: 'op-match-1',
      requiredTool: 'bom_lifecycle_submit_sop_work',
      allowedOutcomes: ['reuse_approved', 'change_approved']
    })
    expect(await service.collectAssistantWork(matchCtx, 'bom_sop.contract_to_bom.extract_and_match@1')).toBeNull()

    await expect(
      service.submitAssistantWork({
        scope: { tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'xpert-other' },
        operationId: 'op-match-1',
        summary: 'Matched existing PBOM',
        outcome: 'reuse_approved'
      })
    ).rejects.toThrow('BOM_SOP_EXECUTOR_MISMATCH')

    await expect(
      service.submitAssistantWork({
        scope: { tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'xpert-bom' },
        operationId: 'op-match-1',
        summary: 'Matched existing PBOM'
      })
    ).rejects.toThrow('BOM_SOP_ROUTING_OUTCOME_REQUIRED:reuse_approved|change_approved')

    await expect(
      service.submitAssistantWork({
        scope: { tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'xpert-bom' },
        operationId: 'op-match-1',
        summary: 'Matched existing PBOM',
        outcome: 'invalid_route'
      })
    ).rejects.toThrow('BOM_SOP_ROUTING_OUTCOME_REQUIRED:reuse_approved|change_approved')

    const submitted = await service.submitAssistantWork({
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'xpert-bom', userId: 'user-1' },
      operationId: 'op-match-1',
      summary: 'Matched existing PBOM',
      outcome: 'reuse_approved'
    })
    expect(submitted.replayed).toBe(false)

    const replayed = await service.submitAssistantWork({
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'xpert-bom', userId: 'user-1' },
      operationId: 'op-match-1',
      summary: 'Matched existing PBOM',
      outcome: 'reuse_approved'
    })
    expect(replayed).toEqual({ ...submitted, replayed: true })

    await expect(
      service.submitAssistantWork({
        scope: { tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'xpert-bom', userId: 'user-1' },
        operationId: 'op-match-1',
        summary: 'Different summary',
        outcome: 'reuse_approved'
      })
    ).rejects.toThrow('BOM_SOP_RECEIPT_ALREADY_ACCEPTED')

    const collected = await service.collectAssistantWork(matchCtx, 'bom_sop.contract_to_bom.extract_and_match@1')
    expect(collected).toEqual({ result: submitted.ref })
    expect(await service.readEvidence(baseCtx, submitted.ref)).toEqual(submitted.output)

    const routerResult = await service.evaluatePolicy(
      {
        ...baseCtx,
        work: { ...matchCtx.work, nodeInstanceId: 'node-router', operationId: 'op-router-2' },
        idempotencyKey: 'idem-router-2',
        inputs: { match: { kind: 'evidence', value: submitted.ref } },
        context: {},
        parameters: {},
        subjects: [subject]
      },
      'bom_sop.contract_to_bom.change_or_reuse_router@1'
    )
    expect(routerResult).toEqual({ status: 'decided', outcome: 'reuse_approved', evidence: [submitted.ref] })
  })

  it('persists and reloads SOP receipts across service instances via TypeORM repository', async () => {
    const rows = new Map<string, Record<string, unknown>>()
    let seq = 0
    const repo = {
      findOne: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        for (const row of rows.values()) {
          if (Object.entries(where).every(([k, v]) => row[k] === v)) return { ...row }
        }
        return null
      }),
      create: jest.fn((data: Record<string, unknown>) => ({ ...data })),
      save: jest.fn(async (entity: Record<string, unknown>) => {
        const id = typeof entity['id'] === 'string' ? entity['id'] : `receipt-${++seq}`
        const saved = { ...entity, id }
        rows.set(id, saved)
        return { ...saved }
      })
    }
    const dataSource = { getRepository: jest.fn(() => repo) }

    const replicaA = new BomSopPipelineService(undefined, dataSource as never)
    const replicaB = new BomSopPipelineService(undefined, dataSource as never)

    const baseCtx = {
      actor: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      projectId: 'project-pg-1'
    }
    const subject = await replicaA.resolveSubject(baseCtx, { subjectKey: 'CASE-PG', version: '1' })
    const workCtx = {
      ...baseCtx,
      work: {
        instanceId: 'inst-pg',
        runId: 'run-pg',
        roundId: 'round-pg',
        nodeInstanceId: 'node-intake',
        generation: 1,
        operationId: 'op-pg-1',
        inputDigest: subject.digest
      },
      executor: { xpertId: 'xpert-inq', executionId: 'exec-inq-1' },
      inputs: {},
      context: {},
      parameters: {},
      subjects: [subject]
    }

    await replicaA.prepareAssistantWork(workCtx, 'bom_sop.contract_to_bom.intake_sources@1')
    expect(rows.size).toBe(1)

    const accepted = await replicaB.submitAssistantWork({
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'xpert-inq', userId: 'user-1' },
      operationId: 'op-pg-1',
      summary: 'Registered contract package'
    })
    expect(rows.size).toBe(1)

    const collected = await replicaA.collectAssistantWork(workCtx, 'bom_sop.contract_to_bom.intake_sources@1')
    expect(collected).toEqual({ result: accepted.ref })
    expect(await replicaB.readEvidence(baseCtx, accepted.ref)).toEqual(accepted.output)

    const serviceOpCtx = {
      ...baseCtx,
      work: { ...workCtx.work, nodeInstanceId: 'node-svc', operationId: 'op-svc-1' },
      idempotencyKey: 'idem-svc-1',
      inputs: {
        decision: {
          kind: 'evidence' as const,
          value: {
            objectKey: '11111111-1111-4111-8111-111111111111',
            version: '1',
            schemaRef: 'platform.human-decision@1',
            resolverRef: 'platform.pipeline-decision@1',
            digest: subject.digest,
            producerOperationId: 'op-gate-1'
          }
        },
        proposal: { kind: 'evidence' as const, value: accepted.ref }
      },
      context: {},
      parameters: {},
      subjects: [subject]
    }
    const executed = await replicaA.executeServiceOperation(serviceOpCtx, 'bom_sop.contract_to_bom.record_bom_change_approved@1')
    expect(executed.status).toBe('succeeded')
    expect(await replicaB.inspectServiceOperation(serviceOpCtx, 'bom_sop.contract_to_bom.record_bom_change_approved@1')).toEqual(executed)
  })

  it('declares matching TypeORM @Check constraints on BomSopReceiptEntity so schema sync preserves them', () => {
    const checks = getMetadataArgsStorage().checks.filter((item) => item.target === BomSopReceiptEntity)
    const names = checks.map((item) => item.name).sort()
    expect(names).toEqual(['bom_sop_pipeline_receipt_kind', 'bom_sop_pipeline_receipt_status'])
    const byName = new Map(checks.map((item) => [item.name, item.expression]))
    expect(byName.get('bom_sop_pipeline_receipt_kind')).toBe(`"kind" IN ('assistant', 'service')`)
    expect(byName.get('bom_sop_pipeline_receipt_status')).toBe(`"status" IN ('pending', 'accepted')`)
  })

  it('binds tool execution identity, supports assistant_operation reconcile recovery, and survives multi-replica 23505 insert races', async () => {
    const rows = new Map<string, Record<string, unknown>>()
    let seq = 0
    let injectDuplicateOnFirstInsert = true
    const repo = {
      findOne: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        for (const row of rows.values()) {
          if (Object.entries(where).every(([k, v]) => row[k] === v)) return { ...row }
        }
        return null
      }),
      find: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const out: Record<string, unknown>[] = []
        for (const row of rows.values()) {
          if (Object.entries(where).every(([k, v]) => row[k] === v)) out.push({ ...row })
        }
        return out
      }),
      create: jest.fn((data: Record<string, unknown>) => ({ ...data })),
      save: jest.fn(async (entity: Record<string, unknown>) => {
        if (!entity['id'] && injectDuplicateOnFirstInsert) {
          injectDuplicateOnFirstInsert = false
          const winnerId = `receipt-${++seq}`
          rows.set(winnerId, { ...entity, id: winnerId })
          const err = Object.assign(new Error('duplicate key value violates unique constraint "bom_sop_pipeline_receipt_identity"'), {
            code: '23505'
          })
          throw err
        }
        const id = typeof entity['id'] === 'string' ? entity['id'] : `receipt-${++seq}`
        const saved = { ...entity, id }
        rows.set(id, saved)
        return { ...saved }
      })
    }
    const dataSource = { getRepository: jest.fn(() => repo) }
    const service = new BomSopPipelineService(undefined, dataSource as never)

    const baseCtx = {
      actor: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      projectId: 'project-race-1'
    }
    const subject = await service.resolveSubject(baseCtx, { subjectKey: 'CASE-RACE', version: '1' })
    const workCtx = {
      ...baseCtx,
      work: {
        instanceId: 'inst-race',
        runId: 'run-race',
        roundId: 'round-race',
        nodeInstanceId: 'node-intake',
        generation: 1,
        operationId: 'op-race-1',
        inputDigest: subject.digest
      },
      executor: { xpertId: 'xpert-inq', executionId: 'exec-race-1', conversationId: 'conv-race-1' },
      inputs: {},
      context: {},
      parameters: {},
      subjects: [subject]
    }

    const AssistantAdapterClass = BOM_SOP_ADAPTERS.find((Cls) => {
      const instance = new (Cls as new (s: BomSopPipelineService) => { kind?: string; ref?: string })(service)
      return instance.kind === 'assistant_operation' && instance.ref === 'bom_sop.contract_to_bom.intake_sources@1'
    }) as new (s: BomSopPipelineService) => {
      prepare: (c: typeof workCtx) => Promise<unknown>
      collect: (c: typeof workCtx) => Promise<Record<string, ProjectPipelineEvidenceRef> | null>
      reconcile?: (c: typeof workCtx) => Promise<Record<string, ProjectPipelineEvidenceRef> | null>
    }
    expect(AssistantAdapterClass).toBeDefined()
    const adapter = new AssistantAdapterClass(service)
    expect(typeof adapter.reconcile).toBe('function')

    // Survives simulated multi-replica 23505 unique-constraint race on initial prepare insert
    await adapter.prepare(workCtx)
    expect(await adapter.reconcile!(workCtx)).toBeNull()

    // Tool constructed with mismatched executionId or conversationId or projectId must be rejected
    const wrongExecTool = createSubmitSopWorkTool(service, {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1',
      projectId: 'project-race-1',
      xpertId: 'xpert-inq',
      executionId: 'exec-other',
      conversationId: 'conv-race-1'
    } as never)
    await expect(
      wrongExecTool.invoke({ operationId: 'op-race-1', summary: 'Spoofed execution attempt' })
    ).rejects.toThrow('BOM_SOP_EXECUTOR_MISMATCH')

    const wrongConvTool = createSubmitSopWorkTool(service, {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1',
      projectId: 'project-race-1',
      xpertId: 'xpert-inq',
      executionId: 'exec-race-1',
      conversationId: 'conv-other'
    } as never)
    await expect(
      wrongConvTool.invoke({ operationId: 'op-race-1', summary: 'Spoofed conversation attempt' })
    ).rejects.toThrow('BOM_SOP_EXECUTOR_MISMATCH')

    const rightTool = createSubmitSopWorkTool(service, {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      userId: 'user-1',
      projectId: 'project-race-1',
      xpertId: 'xpert-inq',
      executionId: 'exec-race-1',
      conversationId: 'conv-race-1'
    } as never)
    const raw = await rightTool.invoke({ operationId: 'op-race-1', summary: 'Verified contract intake sources' })
    expect(JSON.parse(String(raw))).toMatchObject({
      recorded: true,
      status: 'accepted',
      operationId: 'op-race-1'
    })

    const collected = await adapter.collect(workCtx)
    expect(collected).toEqual({ result: expect.objectContaining({ producerOperationId: 'op-race-1' }) })
    expect(await adapter.reconcile!(workCtx)).toEqual(collected)
  })
})
