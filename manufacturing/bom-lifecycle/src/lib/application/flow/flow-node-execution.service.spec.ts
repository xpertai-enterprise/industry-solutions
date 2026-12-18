// Persistence transaction invariants are exercised by bom-pipeline-execution.postgres.spec.ts.
jest.mock('../../integration/project-pipeline/bom-pipeline-execution', () => ({ savePipelineExecution: (repository: { save(value: import('../../infrastructure/entities').LifecycleAgentExecutionEntity): Promise<import('../../infrastructure/entities').LifecycleAgentExecutionEntity> }, value: import('../../infrastructure/entities').LifecycleAgentExecutionEntity) => repository.save(value) }))
jest.mock('@xpert-ai/plugin-sdk', () => ({
  AssistantTaskRuntimeCapability: { key: 'platform.assistant_task' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('XPERT_RUNTIME_CAPABILITIES_TOKEN'),
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { DomainRuleViolation } from '../../domain/errors'
import { FlowExecutionProfileRegistry } from './flow-execution-profile.registry'
import { FlowAccessPolicyService } from './flow-access-policy.service'
import { FlowNodeExecutionService } from './flow-node-execution.service'
import { caseDispatchFixture } from '../core/case-project/testing/case-agent-dispatch.fixture'

describe('FlowNodeExecutionService', () => {
  const caseId = '11111111-1111-4111-8111-111111111111'
  const operationId = '22222222-2222-4222-8222-222222222222'
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }

  function overview(node: Record<string, unknown>) {
    return {
      id: caseId,
      caseNo: 'AUTO-CASE-001',
      revision: 7,
      references: {
        baselineId: '33333333-3333-4333-8333-333333333333',
        technicalBomId: '44444444-4444-4444-8444-444444444444'
      },
      flow: {
        templateKey: 'full_lifecycle', templateVersion: 1, routeRevision: 2,
        nodes: [{
          visible: true,
          executable: true,
          executionMode: 'agent_assisted',
          allowedActions: [],
          requiredFeatureKeys: [],
          ...node
        }],
        lanes: [],
        executableNodes: []
      }
    }
  }

  function createSubject(currentOverview: object, options: {
    startTask?: jest.Mock
    listCorrelatedExecutions?: jest.Mock
    dataSource?: object
    refreshedOverview?: object
    activateInterpretation?: jest.Mock
    cancelTask?: jest.Mock | null
  } = {}) {
    const assistant = {
      startTask: options.startTask ?? jest.fn(async () => ({ status: 'running', taskId: 'task-1', executionId: 'execution-1' })),
      getTaskStatus: jest.fn(),
      cancelTask: options.cancelTask === null ? undefined : options.cancelTask ?? jest.fn(),
      listCorrelatedExecutions: options.listCorrelatedExecutions
    }
    const capabilities = { require: jest.fn(() => assistant) }
    const query = {
      getCaseOverview: options.refreshedOverview
        ? jest.fn().mockResolvedValueOnce(currentOverview).mockResolvedValue(options.refreshedOverview)
        : jest.fn(async () => currentOverview),
      getCaseSummary: jest.fn(async () => ({ revision: 8 }))
    }
    const workbench = {
      startAgentExtraction: jest.fn(async () => ({ status: 'running', taskId: 'task-inquiry' })),
      linkRequirementExtractionExecution: jest.fn()
    }
    const technicalNoticeInterpretation = {
      activate: options.activateInterpretation ?? jest.fn(async () => ({ id: 'interpretation-1' }))
    }
    return {
      service: new FlowNodeExecutionService(
        capabilities as never,
        query as never,
        new FlowExecutionProfileRegistry(),
        new FlowAccessPolicyService(),
        workbench as never,
        caseDispatchFixture(assistant as never, options.dataSource),
        options.dataSource as never
      ),
      assistant,
      query,
      workbench,
      technicalNoticeInterpretation
    }
  }

  const input = (overrides: Record<string, unknown> = {}) => ({
    xpertId: 'assistant-1', activeAgentKey: 'Agent_LifecycleOrchestrator', caseId,
    availableFeatureKeys: [],
    nodeKey: 'technical-bom-draft', expectedCaseRevision: 7, flowRouteRevision: 2,
    operationId, scope, ...overrides
  })

  const externalAssistant = (templateKey: string, primaryAgentKey: string) => ({
    title: `${primaryAgentKey} Assistant`,
    name: templateKey,
    status: 'available' as const,
    primaryAgentKey,
    publishedVersion: '1',
    templateSource: {
      templateId: `@xpert-ai/plugin-bom-lifecycle:${templateKey}`,
      templateKey,
      pluginName: '@xpert-ai/plugin-bom-lifecycle'
    }
  })

  const replacementExecutionStore = () => {
    const entity = {
      id: 'execution-record-1',
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      caseId,
      workflow: 'flow_node',
      nodeKey: 'technical-notice-bom-review',
      executionProfileKey: 'bom_engineering',
      operationId,
      requestId: operationId,
      xpertId: 'bom-assistant-1',
      requestingXpertId: 'assistant-1',
      executorXpertId: 'bom-assistant-1',
      agentKey: 'Agent_BomEngineer',
      taskId: 'platform-task-1',
      executionId: 'platform-execution-1',
      conversationId: 'platform-conversation-1',
      threadId: 'platform-thread-1',
      status: 'running' as const,
      createdAt: new Date('2026-08-31T01:00:00.000Z'),
      updatedAt: new Date('2026-08-31T01:01:00.000Z')
    }
    const repository = {
      findOne: jest.fn(async () => entity),
      save: jest.fn(async (value) => ({ ...value, updatedAt: new Date('2026-08-31T01:02:00.000Z') }))
    }
    return { entity, repository, dataSource: { getRepository: jest.fn(() => repository) } }
  }

  it('does not start an Assistant for deterministic Technical BOM materialization', async () => {
    const { service, assistant } = createSubject(overview({
      nodeKey: 'technical-bom-draft', executionProfileKey: 'bom_engineering', executorAgentKey: 'Agent_BomEngineer', assistantTemplateKey: 'bom-lifecycle-bom-engineer', allowedActions: ['create_technical_bom']
    }))

    await expect(service.start(input({
      availableAssistants: [externalAssistant('bom-lifecycle-bom-engineer', 'Agent_BomEngineer')]
    }))).rejects.toMatchObject({ code: 'flow_action_not_available' })
    expect(assistant.startTask).not.toHaveBeenCalled()
  })

  it('rejects execution when the active role Assistant does not own the target lane', async () => {
    const { service, workbench } = createSubject(overview({
      nodeKey: 'technical-bom-draft', executionProfileKey: 'bom_engineering', allowedActions: ['create_technical_bom']
    }))

    await expect(service.start(input({ activeAgentKey: 'Agent_CommercialEngineer' }))).rejects.toMatchObject({
      code: 'flow_action_not_available'
    })
    expect(workbench.startAgentExtraction).not.toHaveBeenCalled()
  })

  it('rejects stale Case or Router revisions before launching an Agent', async () => {
    const { service, workbench } = createSubject(overview({
      nodeKey: 'technical-bom-draft', executionProfileKey: 'bom_engineering', allowedActions: ['create_technical_bom']
    }))

    await expect(service.start(input({ flowRouteRevision: 1 }))).rejects.toMatchObject({
      code: 'stale_flow_revision'
    } satisfies Partial<DomainRuleViolation>)
    expect(workbench.startAgentExtraction).not.toHaveBeenCalled()
  })

  it('never creates an Agent task for Router or terminal nodes', async () => {
    const { service, assistant } = createSubject(overview({
      nodeKey: 'new-material-router', executionProfileKey: 'flow_system', executionMode: 'system', executable: false
    }))

    await expect(service.start(input({ nodeKey: 'new-material-router' }))).rejects.toMatchObject({ code: 'flow_action_not_available' })
    expect(assistant.startTask).not.toHaveBeenCalled()
  })

  it('starts a generic Commercial node with the complete structured flow contract', async () => {
    const repository = {
      findOne: jest.fn(async () => undefined),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const dataSource = { getRepository: jest.fn(() => repository) }
    const { service, assistant } = createSubject(overview({
      nodeKey: 'quotation', executionProfileKey: 'commercial_engineering', executorAgentKey: 'Agent_CommercialEngineer', assistantTemplateKey: 'bom-lifecycle-commercial-engineer', allowedActions: ['create_costing', 'create_quotation']
    }), { dataSource })

    const result = await service.start(input({
      nodeKey: 'quotation',
      availableAssistants: [externalAssistant('bom-lifecycle-commercial-engineer', 'Agent_CommercialEngineer')]
    }))

    expect(result).toMatchObject({ disposition: 'started', executorAgentKey: 'Agent_CommercialEngineer' })
    expect(assistant.startTask).toHaveBeenCalledWith(expect.objectContaining({
      agentKey: 'Agent_CommercialEngineer',
      target: expect.objectContaining({ kind: 'external_assistant' }),
      humanInput: {
        flowExecution: expect.objectContaining({ contractVersion: 'flow-node-execution@1', caseId, nodeKey: 'quotation', operationId }),
        executionCorrelation: expect.objectContaining({ namespace: 'bom_lifecycle.flow_node', operationId, subjectId: caseId })
      },
      prompt: expect.stringContaining(`caseId=${caseId}`),
      context: expect.objectContaining({
        workflow: 'bom_lifecycle_flow_node', caseId, flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 1,
        nodeKey: 'quotation', expectedCaseRevision: 7, flowRouteRevision: 2, operationId,
        bomLifecycleFlow: {
          currentCase: { caseId, caseNo: 'AUTO-CASE-001', revision: 7 },
          currentView: { selectedNodeId: 'quotation', activeWorkspaceId: undefined }
        },
        env: { bomLifecycleCaseId: caseId, bomLifecycleCaseNo: 'AUTO-CASE-001' },
        bomLifecycle: { caseId }
      })
    }))
    expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({
      workflow: 'flow_node', nodeKey: 'quotation', executionProfileKey: 'commercial_engineering', operationId
    }))
  })

  it('gives PBOM execution a one-shot protocol that forbids autonomous development override and selection', async () => {
    const repository = {
      findOne: jest.fn(async () => undefined),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const dataSource = { getRepository: jest.fn(() => repository) }
    const { service, assistant } = createSubject(overview({
      nodeKey: 'pbom-selection', executionProfileKey: 'bom_engineering', executorAgentKey: 'Agent_BomEngineer',
      assistantTemplateKey: 'bom-lifecycle-bom-engineer', allowedActions: ['run_pbom_match', 'select_pbom_candidate']
    }), { dataSource })

    await service.start(input({
      nodeKey: 'pbom-selection',
      availableAssistants: [externalAssistant('bom-lifecycle-bom-engineer', 'Agent_BomEngineer')]
    }))

    expect(assistant.startTask).toHaveBeenCalledWith(expect.objectContaining({
      prompt: expect.stringMatching(/run_pbom_match 最多调用一次[\s\S]*developmentOverride 必须为 false[\s\S]*禁止调用 select_pbom_candidate/)
    }))
  })

  it.each(['technical-notice-interpretation', 'technical-notice-bom-review'])(
    'rejects dispatch for a retired notice node %s', async nodeKey => {
      const current = overview({ nodeKey, executionProfileKey: 'bom_engineering', executorAgentKey: 'Agent_BomEngineer' })
      const { service, assistant } = createSubject(current)
      await expect(service.start(input({ nodeKey }))).rejects.toMatchObject({ code: 'flow_action_not_available' })
      expect(assistant.startTask).not.toHaveBeenCalled()
    })

  it('allows an Agent-assisted blocked node to run again for remediation', async () => {
    const { service, assistant } = createSubject(overview({
      nodeKey: 'quotation', status: 'blocked', executable: false,
      executionProfileKey: 'commercial_engineering', executorAgentKey: 'Agent_CommercialEngineer',
      assistantTemplateKey: 'bom-lifecycle-commercial-engineer', allowedActions: ['create_costing']
    }))

    await expect(service.start(input({
      nodeKey: 'quotation', activeAgentKey: 'Agent_CommercialEngineer'
    }))).resolves.toMatchObject({ disposition: 'started', nodeKey: 'quotation' })
    expect(assistant.startTask).toHaveBeenCalledTimes(1)
  })

  it('retains an unknown receipt when task startup cannot be confirmed', async () => {
    const repository = { findOne: jest.fn(async () => undefined), create: jest.fn((value) => value), save: jest.fn(async (value) => value) }
    const dataSource = { getRepository: jest.fn(() => repository) }
    const startTask = jest.fn(async () => { throw new Error('runtime offline') })
    const { service } = createSubject(overview({
      nodeKey: 'quotation', executionProfileKey: 'commercial_engineering', executorAgentKey: 'Agent_CommercialEngineer', assistantTemplateKey: 'bom-lifecycle-commercial-engineer', allowedActions: ['create_costing']
    }), { dataSource, startTask })

    await expect(service.start(input({
      nodeKey: 'quotation',
      availableAssistants: [externalAssistant('bom-lifecycle-commercial-engineer', 'Agent_CommercialEngineer')]
    }))).resolves.toMatchObject({ task: { status: 'unknown' } })
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({
      workflow: 'flow_node', nodeKey: 'quotation', status: 'unknown', errorMessage: 'dispatch_result_unknown'
    }))
  })

  it.each([
    'assistant_binding_missing',
    'assistant_binding_ambiguous',
    'assistant_binding_incompatible',
    'assistant_unpublished'
  ])('does not classify an untyped %s dispatch exception as proof that execution never started', async (reason) => {
    const repository = { findOne: jest.fn(async () => undefined), create: jest.fn((value) => value), save: jest.fn(async (value) => value) }
    const dataSource = { getRepository: jest.fn(() => repository) }
    const startTask = jest.fn(async () => { throw new Error(reason) })
    const { service } = createSubject(overview({
      nodeKey: 'quotation', executionProfileKey: 'commercial_engineering', executorAgentKey: 'Agent_CommercialEngineer', assistantTemplateKey: 'bom-lifecycle-commercial-engineer', allowedActions: ['create_costing']
    }), { dataSource, startTask })

    await expect(service.start(input({
      nodeKey: 'quotation',
      availableAssistants: [externalAssistant('bom-lifecycle-commercial-engineer', 'Agent_CommercialEngineer')]
    }))).resolves.toMatchObject({
      disposition: 'started', task: { status: 'unknown' }, nodeKey: 'quotation', executionProfileKey: 'commercial_engineering'
    })
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'unknown' }))
  })

  it('preserves unknown execution and blocks replacement when platform cancellation is unavailable', async () => {
    const { entity, repository, dataSource } = replacementExecutionStore()
    const { service } = createSubject(overview({
      nodeKey: 'technical-notice-bom-review', executionProfileKey: 'bom_engineering'
    }), { dataSource, cancelTask: null })

    const result = await service.interruptForReplacement({
      executionRecordId: entity.id,
      xpertId: 'assistant-1',
      reason: 'notice_review_retry_requested',
      scope
    })

    expect(result).toMatchObject({
      disposition: 'confirmation_pending',
      platformCancellation: 'unavailable',
      errorCode: 'assistant_task_cancellation_unavailable',
      reason: 'notice_review_retry_requested',
      execution: { status: 'unknown' }
    })
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({
      status: 'unknown',
      errorMessage: expect.stringMatching(/notice_review_retry_requested.*platform_cancellation_unavailable.*assistant_task_cancellation_unavailable/),
      completedAt: undefined
    }))
  })

  it('records failed platform cancellation without claiming execution has stopped', async () => {
    const { entity, repository, dataSource } = replacementExecutionStore()
    const cancelTask = jest.fn(async () => { throw new Error('platform task handle no longer exists') })
    const { service } = createSubject(overview({
      nodeKey: 'technical-notice-bom-review', executionProfileKey: 'bom_engineering'
    }), { dataSource, cancelTask })

    const result = await service.interruptForReplacement({
      executionRecordId: entity.id,
      xpertId: 'assistant-1',
      reason: 'notice_review_reparse_requested',
      scope
    })

    expect(cancelTask).toHaveBeenCalledWith(expect.objectContaining({
      taskId: 'platform-task-1',
      executionId: 'platform-execution-1',
      xpertId: 'bom-assistant-1'
    }))
    expect(result).toMatchObject({
      disposition: 'confirmation_pending',
      platformCancellation: 'failed',
      errorCode: 'assistant_task_cancellation_failed',
      reason: 'notice_review_reparse_requested',
      execution: {
        status: 'unknown',
        errorMessage: expect.stringContaining('platform task handle no longer exists')
      }
    })
    expect(repository.save).toHaveBeenCalledTimes(1)
  })

  it('retains unknown execution when a cancellation receipt does not confirm the stored execution', async () => {
    const { entity, repository, dataSource } = replacementExecutionStore()
    const cancelTask = jest.fn(async () => ({ canceledExecutionIds: [] }))
    const { service } = createSubject(overview({
      nodeKey: 'technical-notice-bom-review', executionProfileKey: 'bom_engineering'
    }), { dataSource, cancelTask })

    const result = await service.interruptForReplacement({
      executionRecordId: entity.id,
      xpertId: 'assistant-1',
      reason: 'notice_review_retry_requested',
      scope
    })

    expect(result).toMatchObject({
      disposition: 'confirmation_pending',
      platformCancellation: 'failed',
      errorCode: 'assistant_task_cancellation_failed',
      execution: {
        status: 'unknown',
        errorMessage: expect.stringContaining('did not confirm the stored execution')
      }
    })
    expect(repository.save).toHaveBeenCalledTimes(1)
  })

  it('imports chat external executions once by correlation and projects the real executor Assistant', async () => {
    const stored: any[] = []
    const repository = {
      findOne: jest.fn(async ({ where }) => stored.find((value) => value.operationId === where.operationId)),
      find: jest.fn(async () => stored),
      create: jest.fn((value) => ({ id: `execution-${stored.length + 1}`, createdAt: new Date('2026-08-28T08:00:00Z'), updatedAt: new Date('2026-08-28T08:05:00Z'), ...value })),
      save: jest.fn(async (value) => {
        const index = stored.findIndex((candidate) => candidate.id === value.id)
        const saved = { updatedAt: new Date('2026-08-28T08:05:00Z'), ...value }
        if (index >= 0) stored[index] = saved
        else stored.push(saved)
        return saved
      })
    }
    const dataSource = { getRepository: jest.fn(() => repository) }
    const listCorrelatedExecutions = jest.fn(async () => [{
      executionId: 'platform-execution-1',
      parentExecutionId: 'orchestrator-parent-1',
      threadId: 'thread-external-1',
      status: 'succeeded',
      operationId,
      namespace: 'bom_lifecycle.flow_node',
      subjectId: caseId,
      attributes: {
        nodeKey: 'technical-bom-draft', flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 3,
        flowRouteRevision: 2, expectedCaseRevision: 7
      },
      executorXpertId: 'bom-assistant-1',
      executorAgentKey: 'Agent_BomEngineer',
      executorAssistantTemplateKey: 'bom-lifecycle-bom-engineer',
      executorAssistantTitle: 'BOM 工程助手（组织实例）',
      executorPublishedVersion: '10',
      startedAt: '2026-08-28T08:00:00Z',
      updatedAt: '2026-08-28T08:05:00Z'
    }])
    const { service } = createSubject(overview({
      nodeKey: 'technical-bom-draft', executionProfileKey: 'bom_engineering'
    }), { dataSource, listCorrelatedExecutions })

    const first = await service.listLatest({ caseId, xpertId: 'assistant-1', requesterAgentKey: 'Agent_LifecycleOrchestrator', scope })
    const second = await service.listLatest({ caseId, xpertId: 'assistant-1', requesterAgentKey: 'Agent_LifecycleOrchestrator', scope })

    expect(first).toEqual([expect.objectContaining({
      nodeKey: 'technical-bom-draft', executionProfileKey: 'bom_engineering',
      executorAssistantTitle: 'BOM 工程助手（组织实例）', executorPublishedVersion: '10',
      dispatchMode: 'chat_external', runtimeBinding: 'external_assistant', parentExecutionId: 'orchestrator-parent-1',
      status: 'succeeded', resultCaseRevision: 8
    })])
    expect(second).toHaveLength(1)
    expect(stored).toHaveLength(1)
    expect(listCorrelatedExecutions).toHaveBeenCalledWith(expect.objectContaining({
      requesterXpertId: 'assistant-1', requesterAgentKey: 'Agent_LifecycleOrchestrator',
      namespace: 'bom_lifecycle.flow_node', subjectId: caseId
    }))
  })

  it('queries canonical flow-node history for the selected baseline node and persists terminal status', async () => {
    const entity = {
      id: 'execution-1', caseId, workflow: 'flow_node', nodeKey: 'technical-notice-baseline',
      executionProfileKey: 'bom_engineering', requestId: operationId, operationId,
      xpertId: 'bom-assistant-1', requestingXpertId: 'assistant-1', executorXpertId: 'bom-assistant-1',
      status: 'running', taskId: 'task-1', executionId: 'platform-execution-1',
      tenantId: 'tenant-1', organizationId: 'org-1', createdAt: new Date('2026-08-28T08:00:00Z'),
      updatedAt: new Date('2026-08-28T08:00:00Z')
    }
    const repository = {
      find: jest.fn(async () => [entity]),
      save: jest.fn(async (value) => ({ ...value, updatedAt: new Date('2026-08-28T08:05:00Z') }))
    }
    const dataSource = { getRepository: jest.fn(() => repository) }
    const { service, assistant, workbench } = createSubject(overview({
      nodeKey: 'technical-notice-baseline', executionProfileKey: 'bom_engineering'
    }), { dataSource })
    assistant.getTaskStatus.mockResolvedValue({
      status: 'succeeded', taskId: 'task-1', executionId: 'platform-execution-1', threadId: 'thread-1'
    })

    const result = await service.listNodeExecutions({
      caseId,
      nodeKey: 'technical-notice-baseline',
      xpertId: 'assistant-1',
      requesterAgentKey: 'Agent_LifecycleOrchestrator',
      page: 1,
      pageSize: 10,
      scope
    })

    expect(result).toMatchObject({
      total: 1,
      items: [expect.objectContaining({ nodeKey: 'technical-notice-baseline', status: 'succeeded', threadId: 'thread-1' })]
    })
    expect(assistant.getTaskStatus).toHaveBeenCalledWith(expect.objectContaining({ xpertId: 'bom-assistant-1' }))
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'succeeded', completedAt: expect.any(Date) }))
    expect(workbench.linkRequirementExtractionExecution).toHaveBeenCalledWith(
      expect.objectContaining({ nodeKey: 'technical-notice-baseline' }),
      expect.objectContaining({ status: 'succeeded' }),
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' })
    )
  })
})
