// Atomic observation persistence is covered by the PostgreSQL integration suite.
jest.mock('../../../integration/project-pipeline/bom-pipeline-execution', () => ({ savePipelineExecution: (repository: { save(value: import('../../../infrastructure/entities').LifecycleAgentExecutionEntity): Promise<import('../../../infrastructure/entities').LifecycleAgentExecutionEntity> }, value: import('../../../infrastructure/entities').LifecycleAgentExecutionEntity) => repository.save(value) }))
jest.mock('@xpert-ai/plugin-sdk', () => ({
  AssistantTaskRuntimeCapability: { key: 'platform.assistant_task' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('XPERT_RUNTIME_CAPABILITIES_TOKEN'),
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { InquiryWorkbenchService } from './inquiry-workbench.service'
import { caseDispatchFixture } from '../../core/case-project/testing/case-agent-dispatch.fixture'

describe('InquiryWorkbenchService', () => {
  const sourceKnowledgebaseId = '33333333-3333-4333-8333-333333333333'

  function createSubject(extraction?: {
    beginExtraction: jest.Mock
    linkAssistantExecution: jest.Mock
    failRun: jest.Mock
    getLatestDiagnostics?: jest.Mock
    getRunByRequest?: jest.Mock
    supersedeRun?: jest.Mock
    classifyRunRequests?: jest.Mock
  }, supplement?: { startSupplement: jest.Mock }, dataSource?: object) {
    const caseKnowledgeScope = {
      listEffectiveSourceDocuments: jest.fn(async () => ({
        knowledgebaseId: sourceKnowledgebaseId,
        documents: [{ id: 'doc-1', name: 'agreement.pdf', knowledgebaseId: sourceKnowledgebaseId, status: 'finish', chunkNum: 18 }],
        total: 1, page: 1, pageSize: 20
      })),
      requireSourceDocumentReference: jest.fn(async () => ({
        knowledgebaseId: sourceKnowledgebaseId, knowledgeDocumentId: 'doc-1', name: 'agreement.pdf', status: 'recognized', chunkCount: 18
      })),
      knowledgeFoldersForRetrieval: jest.fn(async () => ({
        caseKnowledgeFolders: { source: 'customers/CUST-001/cases/CASE-001', requirement: 'customers/CUST-001/cases/CASE-001', domain: 'customers/CUST-001/cases/CASE-001', experience: 'customers/CUST-001/cases/CASE-001' },
        customerSharedKnowledgeFolders: { source: 'customers/CUST-001/shared', requirement: 'customers/CUST-001/shared', domain: 'customers/CUST-001/shared', experience: 'customers/CUST-001/shared' }
      }))
    }
    const assistant = {
      startTask: jest.fn(async () => ({ status: 'running', conversationId: 'conversation-1' })),
      getTaskStatus: jest.fn(async () => ({
        status: 'succeeded', conversationId: 'conversation-1', executionId: 'execution-1', threadId: 'thread-1'
      })),
      cancelTask: jest.fn(async () => ({ canceledExecutionIds: ['execution-old'] }))
    }
    const capabilities = {
      require: jest.fn(() => assistant)
    }
    return {
      service: new InquiryWorkbenchService(capabilities as never, caseKnowledgeScope as never, caseDispatchFixture(assistant as never, dataSource), dataSource as never, extraction as never, supplement as never),
      caseKnowledgeScope,
      assistant
    }
  }

  it('lists effective customer-shared and Case documents from the managed source knowledgebase', async () => {
    const { service, caseKnowledgeScope } = createSubject()

    const result = await service.listSourceDocuments({
      caseId: 'case-1', scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }, search: 'agreement'
    })

    expect(result).toMatchObject({ knowledgebaseId: sourceKnowledgebaseId, total: 1 })
    expect(caseKnowledgeScope.listEffectiveSourceDocuments).toHaveBeenCalledWith(expect.objectContaining({
      caseId: 'case-1', search: 'agreement', scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    }))
  })

  it('projects platform status without leaking file locations', async () => {
    const { service } = createSubject()

    const result = await service.requireDocumentReference({
      caseId: 'case-1', scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' },
      knowledgebaseId: sourceKnowledgebaseId, knowledgeDocumentId: 'doc-1'
    })

    expect(result).toMatchObject({
      knowledgebaseId: sourceKnowledgebaseId, knowledgeDocumentId: 'doc-1', status: 'recognized', chunkCount: 18
    })
    expect(result).not.toHaveProperty('filePath')
    expect(result).not.toHaveProperty('fileUrl')
  })

  it('starts the current inquiry Agent with the shared middleware workflow contract', async () => {
    const { service, assistant } = createSubject()

    const result = await service.startAgentExtraction({
      xpertId: 'xpert-1', agentKey: 'Agent_InquiryEngineer', caseId: 'case-1', caseNo: 'CASE-001',
      baselineId: 'baseline-1', requestId: '55555555-5555-4555-8555-555555555555', expectedPublishedVersion: 'pinned-7',
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    })

    expect(result.status).toBe('running')
    expect(assistant.startTask).toHaveBeenCalledWith(expect.objectContaining({
      xpertId: 'xpert-1', agentKey: 'Agent_InquiryEngineer', expectedPublishedVersion: 'pinned-7',
      clientMessageId: 'bom-lifecycle-inquiry:55555555-5555-4555-8555-555555555555',
      prompt: expect.stringContaining('不得自行重新执行 OCR'),
      context: { workflow: 'bom_lifecycle_inquiry_extraction', caseId: 'case-1', baselineId: 'baseline-1' },
      humanInput: {
        caseKnowledgeFolders: expect.objectContaining({ source: 'customers/CUST-001/cases/CASE-001' }),
        customerSharedKnowledgeFolders: expect.objectContaining({ source: 'customers/CUST-001/shared' })
      }
    }))
  })

  it('starts a governed extraction run and instructs the Assistant to persist observations instead of direct requirements', async () => {
    const extraction = {
      beginExtraction: jest.fn(async () => ({
        disposition: 'created',
        run: { id: 'run-1', contractId: 'contract-1', status: 'collecting', targetRequirementKeys: [] }
      })),
      linkAssistantExecution: jest.fn(async () => undefined),
      failRun: jest.fn(async () => undefined)
    }
    const { service, assistant } = createSubject(extraction)

    await service.startAgentExtraction({
      xpertId: 'xpert-1', agentKey: 'Agent_InquiryEngineer', caseId: 'case-1', caseNo: 'CASE-001',
      baselineId: 'baseline-1', requestId: '77777777-7777-4777-8777-777777777777', scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    })

    expect(extraction.beginExtraction).toHaveBeenCalledWith(expect.objectContaining({
      caseId: 'case-1', baselineId: 'baseline-1'
    }))
    expect(assistant.startTask).toHaveBeenCalledWith(expect.objectContaining({
      prompt: expect.stringContaining('upsert_requirement_observation'),
      context: expect.objectContaining({ extractionRunId: 'run-1', extractionContractId: 'contract-1' })
    }))
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('search_requirement_source_evidence')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('search_requirement_scope_evidence')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('服务端负责规划字段和来源覆盖')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('以下底层能力只允许 Agent_RequirementEvidenceSpecialist 使用，主智能体不得直接调用')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('原样交给 Agent_RequirementEvidenceSpecialist')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('每组最多 8 个字段、2 份来源')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('visualCandidates')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('visualExtractionRules')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('knowledge_document_view_images')
    expect(assistant.startTask.mock.calls[0][0].prompt).not.toContain('output_shaft_radius')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('OCR-only')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('实际看过的 visualAssetId')
    expect(assistant.startTask.mock.calls[0][0].prompt).not.toContain('prepare_requirement_visual_review')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('视觉查看只允许调用 knowledge_document_view_images')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('文件夹命中只是覆盖与路由信息')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('所有写入保持 finalizeSource=false')
    expect(assistant.startTask.mock.calls[0][0].prompt).toContain('严禁批量提交')
    expect(assistant.startTask.mock.calls[0][0].prompt).not.toContain('begin_requirement_source')
    expect(extraction.linkAssistantExecution).toHaveBeenCalledWith(expect.objectContaining({
      runId: 'run-1', conversationId: 'conversation-1'
    }))
  })

  it('creates a supplemental child run and delegates targeted gaps after the active run is completed', async () => {
    const extraction = {
      getLatestDiagnostics: jest.fn(async () => ({ run: { id: 'base-run-1', status: 'completed' } })),
      getRunByRequest: jest.fn(async () => ({
        id: 'supplement-run-2', contractId: 'contract-1', status: 'collecting', mode: 'production',
        baseRunId: 'base-run-1', sequence: 2,
        targetRequirementKeys: ['power_factor', 'ambient_temperature']
      })),
      beginExtraction: jest.fn(),
      linkAssistantExecution: jest.fn(async () => undefined),
      failRun: jest.fn(async () => undefined)
    }
    const supplement = {
      startSupplement: jest.fn(async () => ({
        id: 'supplement-run-2', contractId: 'contract-1', baseRunId: 'base-run-1', sequence: 2,
        runId: 'supplement-run-2', requestId: '88888888-8888-4888-8888-888888888888',
        status: 'collecting', mode: 'production', kind: 'supplemental', disposition: 'created', resumable: true,
        targetRequirementKeys: ['power_factor', 'ambient_temperature'], targetSourceDocumentIds: ['source-1']
      }))
    }
    const { service, assistant } = createSubject(extraction, supplement)

    await service.startAgentExtraction({
      xpertId: 'xpert-1', agentKey: 'Agent_LifecycleOrchestrator', caseId: 'case-1', caseNo: 'CASE-001',
      baselineId: 'baseline-1', requestId: '88888888-8888-4888-8888-888888888888',
      targetRequirementKeys: ['power_factor', 'ambient_temperature'],
      userGuidance: '优先检索技术协议的性能参数表。',
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    })

    expect(extraction.beginExtraction).not.toHaveBeenCalled()
    expect(supplement.startSupplement).toHaveBeenCalledWith(expect.objectContaining({
      baseRunId: 'base-run-1', reason: 'missing',
      targetRequirementKeys: ['power_factor', 'ambient_temperature']
    }))
    const prompt = assistant.startTask.mock.calls[0][0].prompt
    expect(prompt).toContain('supplemental Run R2')
    expect(prompt).toContain('Agent_RequirementEvidenceSpecialist')
    expect(prompt).toContain('get_requirement_supplement_diff')
    expect(prompt).toContain('<user-guidance>优先检索技术协议的性能参数表。</user-guidance>')
    expect(extraction.linkAssistantExecution).toHaveBeenCalledWith(expect.objectContaining({
      runId: 'supplement-run-2', conversationId: 'conversation-1'
    }))
  })

  it('reuses an existing supplemental Run and its Assistant task', async () => {
    const extraction = {
      getLatestDiagnostics: jest.fn(async () => ({ run: { id: 'base-run-1', status: 'completed' } })),
      getRunByRequest: jest.fn(async () => ({
        id: 'supplement-active', contractId: 'contract-1', status: 'collecting', mode: 'production',
        baseRunId: 'base-run-1', sequence: 2, targetRequirementKeys: ['power_factor'],
        taskId: 'task-active', executionId: 'execution-active', conversationId: 'conversation-active',
        requestId: 'request-active'
      })),
      beginExtraction: jest.fn(),
      linkAssistantExecution: jest.fn(),
      failRun: jest.fn()
    }
    const supplement = {
      startSupplement: jest.fn(async () => ({
        id: 'supplement-active', runId: 'supplement-active', requestId: 'request-active',
        disposition: 'existing_pending', resumable: true, message: 'Resume the existing supplemental Run.',
        contractId: 'contract-1', status: 'collecting', mode: 'production', kind: 'supplemental',
        baseRunId: 'base-run-1', sequence: 2, targetRequirementKeys: ['power_factor'], targetSourceDocumentIds: ['source-1']
      }))
    }
    const { service, assistant, caseKnowledgeScope } = createSubject(extraction, supplement)
    assistant.getTaskStatus.mockResolvedValueOnce({
      status: 'running', taskId: 'task-active', executionId: 'execution-active', conversationId: 'conversation-active'
    })

    const result = await service.startAgentExtraction({
      xpertId: 'xpert-1', caseId: 'case-1', caseNo: 'CASE-001', baselineId: 'baseline-1',
      requestId: '99999999-9999-4999-8999-999999999998', targetRequirementKeys: ['power_factor'],
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    })

    expect(result).toMatchObject({
      status: 'running', disposition: 'existing_active', extractionRunId: 'supplement-active'
    })
    expect(assistant.startTask).not.toHaveBeenCalled()
    expect(caseKnowledgeScope.knowledgeFoldersForRetrieval).not.toHaveBeenCalled()
    expect(extraction.failRun).not.toHaveBeenCalled()
  })

  it('replays the same supplemental start without launching another Assistant task', async () => {
    const extraction = {
      getLatestDiagnostics: jest.fn(async () => ({ run: { id: 'base-run-1', status: 'completed' } })),
      getRunByRequest: jest.fn(async () => ({
        id: 'supplement-replay', contractId: 'contract-1', status: 'collecting', mode: 'production',
        baseRunId: 'base-run-1', sequence: 2, targetRequirementKeys: ['power_factor'], requestId: 'request-replay'
      })),
      beginExtraction: jest.fn(),
      linkAssistantExecution: jest.fn(),
      failRun: jest.fn()
    }
    const supplement = {
      startSupplement: jest.fn(async () => ({
        id: 'supplement-replay', runId: 'supplement-replay', requestId: 'request-replay',
        disposition: 'idempotent_replay', resumable: true, message: 'The start request was already accepted.',
        contractId: 'contract-1', status: 'collecting', mode: 'production', kind: 'supplemental',
        baseRunId: 'base-run-1', sequence: 2, targetRequirementKeys: ['power_factor'], targetSourceDocumentIds: ['source-1']
      }))
    }
    const { service, assistant } = createSubject(extraction, supplement)

    const result = await service.startAgentExtraction({
      xpertId: 'xpert-1', caseId: 'case-1', caseNo: 'CASE-001', baselineId: 'baseline-1',
      requestId: '99999999-9999-4999-8999-999999999997', targetRequirementKeys: ['power_factor'],
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    })

    expect(result).toMatchObject({ status: 'unknown', disposition: 'replayed', extractionRunId: 'supplement-replay' })
    expect(assistant.startTask).not.toHaveBeenCalled()
  })

  it('reconciles a terminal supplemental task before creating one replacement Run', async () => {
    const extraction = {
      getLatestDiagnostics: jest.fn(async () => ({ run: { id: 'base-run-1', status: 'completed' } })),
      getRunByRequest: jest.fn()
        .mockResolvedValueOnce({
          id: 'supplement-stale', contractId: 'contract-1', status: 'collecting', mode: 'production',
          baseRunId: 'base-run-1', sequence: 2, targetRequirementKeys: ['power_factor'],
          taskId: 'task-stale', executionId: 'execution-stale', requestId: 'request-stale'
        })
        .mockResolvedValueOnce({
          id: 'supplement-new', contractId: 'contract-1', status: 'collecting', mode: 'production',
          baseRunId: 'base-run-1', sequence: 2, targetRequirementKeys: ['power_factor'], requestId: 'request-new'
        }),
      beginExtraction: jest.fn(),
      linkAssistantExecution: jest.fn(async () => undefined),
      failRun: jest.fn(async () => undefined)
    }
    const supplement = {
      startSupplement: jest.fn()
        .mockResolvedValueOnce({
          id: 'supplement-stale', runId: 'supplement-stale', requestId: 'request-stale',
          disposition: 'existing_pending', resumable: true, message: 'Resume.',
          contractId: 'contract-1', status: 'collecting', mode: 'production', kind: 'supplemental',
          baseRunId: 'base-run-1', sequence: 2, targetRequirementKeys: ['power_factor'], targetSourceDocumentIds: ['source-1']
        })
        .mockResolvedValueOnce({
          id: 'supplement-new', runId: 'supplement-new', requestId: 'request-new',
          disposition: 'created', resumable: true, message: 'Created.',
          contractId: 'contract-1', status: 'collecting', mode: 'production', kind: 'supplemental',
          baseRunId: 'base-run-1', sequence: 2, targetRequirementKeys: ['power_factor'], targetSourceDocumentIds: ['source-1']
        })
    }
    const { service, assistant } = createSubject(extraction, supplement)
    assistant.getTaskStatus.mockResolvedValueOnce({
      status: 'failed', taskId: 'task-stale', executionId: 'execution-stale', errorMessage: 'worker interrupted'
    })

    const result = await service.startAgentExtraction({
      xpertId: 'xpert-1', caseId: 'case-1', caseNo: 'CASE-001', baselineId: 'baseline-1',
      requestId: '99999999-9999-4999-8999-999999999996', targetRequirementKeys: ['power_factor'],
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    })

    expect(extraction.failRun).toHaveBeenCalledWith(expect.objectContaining({
      runId: 'supplement-stale', message: 'worker interrupted'
    }))
    expect(supplement.startSupplement).toHaveBeenCalledTimes(2)
    expect(assistant.startTask).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ disposition: 'created', extractionRunId: 'supplement-new' })
  })

  it('reuses an active initial Run without starting a second Assistant task', async () => {
    const extraction = {
      beginExtraction: jest.fn(async () => ({
        disposition: 'existing_active',
        run: {
          id: 'run-active', contractId: 'contract-1', status: 'collecting', targetRequirementKeys: [],
          taskId: 'task-active', executionId: 'execution-active', conversationId: 'conversation-active'
        }
      })),
      linkAssistantExecution: jest.fn(),
      failRun: jest.fn()
    }
    const { service, assistant } = createSubject(extraction)
    assistant.getTaskStatus.mockResolvedValueOnce({
      status: 'running', taskId: 'task-active', executionId: 'execution-active', conversationId: 'conversation-active'
    })

    const result = await service.startAgentExtraction({
      xpertId: 'xpert-1', caseId: 'case-1', caseNo: 'CASE-001', baselineId: 'baseline-1',
      requestId: '99999999-9999-4999-8999-999999999999', scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    })

    expect(result).toMatchObject({ status: 'running', disposition: 'existing_active', extractionRunId: 'run-active' })
    expect(assistant.startTask).not.toHaveBeenCalled()
    expect(extraction.failRun).not.toHaveBeenCalled()
  })

  it.each([{ canceledExecutionIds: [] }, { canceledExecutionIds: ['another-execution'] }])('keeps cancellation unconfirmed and refuses replacement without the exact native receipt %j', async ({ canceledExecutionIds }) => {
    const entity = { id: 'record-old', caseId: 'case-1', requestId: 'request-old', status: 'running', executionId: 'execution-old', completedAt: undefined }
    const repository = { findOne: jest.fn(async () => entity), save: jest.fn(async value => value) }
    const extraction = { beginExtraction: jest.fn(), linkAssistantExecution: jest.fn(), failRun: jest.fn(),
      supersedeRun: jest.fn(async () => ({ run: { requestId: 'request-old', executionId: 'execution-old', kind: 'initial' } })) }
    const { service, assistant } = createSubject(extraction, undefined, { getRepository: () => repository })
    assistant.cancelTask.mockResolvedValue({ canceledExecutionIds })
    await expect(service.restartAgentExtraction({ xpertId: 'xpert-1', caseId: 'case-1', caseNo: 'CASE-001', baselineId: 'baseline-1',
      runId: 'run-old', requestId: 'request-new', scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' } })).rejects.toThrow('not been confirmed stopped')
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'unknown', completedAt: undefined }))
    expect(assistant.startTask).not.toHaveBeenCalled()
  })

  it('supersedes and best-effort cancels the old task before explicit restart', async () => {
    const extraction = {
      supersedeRun: jest.fn(async () => ({
        disposition: 'superseded',
        run: {
          id: 'run-old', requestId: 'request-old', taskId: 'task-old', executionId: 'execution-old',
          conversationId: 'conversation-old', threadId: 'thread-old', kind: 'initial', mode: 'test',
          targetRequirementKeys: []
        }
      })),
      beginExtraction: jest.fn(async () => ({
        disposition: 'created',
        run: { id: 'run-new', contractId: 'contract-1', status: 'collecting', targetRequirementKeys: [] }
      })),
      linkAssistantExecution: jest.fn(async () => undefined),
      failRun: jest.fn(async () => undefined)
    }
    const { service, assistant } = createSubject(extraction)

    const result = await service.restartAgentExtraction({
      xpertId: 'xpert-1', caseId: 'case-1', caseNo: 'CASE-001', baselineId: 'baseline-1',
      runId: 'run-old', requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    })

    expect(extraction.supersedeRun).toHaveBeenCalledWith(expect.objectContaining({ runId: 'run-old' }))
    expect(extraction.beginExtraction).toHaveBeenCalledWith(expect.objectContaining({ mode: 'test' }))
    expect(assistant.cancelTask).toHaveBeenCalledWith(expect.objectContaining({
      taskId: 'task-old', executionId: 'execution-old', xpertId: 'xpert-1'
    }))
    expect(assistant.startTask).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({
      supersededRunId: 'run-old', restartedRunKind: 'initial', restartedRunMode: 'test',
      canceledExecutionIds: ['execution-old']
    })
  })

  it('restarts a supplemental Run with its server-owned targets instead of creating an initial Run', async () => {
    const extraction = {
      supersedeRun: jest.fn(async () => ({
        disposition: 'superseded',
        run: {
          id: 'supplement-old', requestId: 'request-old', taskId: 'task-old', executionId: 'execution-old',
          conversationId: 'conversation-old', threadId: 'thread-old', kind: 'supplemental', mode: 'production',
          targetRequirementKeys: ['power_factor'], baseRunId: 'base-run-1'
        }
      })),
      getLatestDiagnostics: jest.fn(async () => ({ run: { id: 'base-run-1', status: 'completed' } })),
      getRunByRequest: jest.fn(async () => ({
        id: 'supplement-new', contractId: 'contract-1', status: 'collecting', mode: 'production',
        kind: 'supplemental', baseRunId: 'base-run-1', sequence: 2,
        targetRequirementKeys: ['power_factor'], requestId: 'request-new'
      })),
      beginExtraction: jest.fn(),
      linkAssistantExecution: jest.fn(async () => undefined),
      failRun: jest.fn(async () => undefined)
    }
    const supplement = {
      startSupplement: jest.fn(async () => ({
        id: 'supplement-new', runId: 'supplement-new', requestId: 'request-new',
        disposition: 'created', resumable: true, message: 'Created.',
        contractId: 'contract-1', status: 'collecting', mode: 'production', kind: 'supplemental',
        baseRunId: 'base-run-1', sequence: 2, targetRequirementKeys: ['power_factor'], targetSourceDocumentIds: ['source-1']
      }))
    }
    const { service, assistant } = createSubject(extraction, supplement)

    const result = await service.restartAgentExtraction({
      xpertId: 'xpert-1', caseId: 'case-1', caseNo: 'CASE-001', baselineId: 'baseline-1',
      runId: 'supplement-old', requestId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', scope: { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'assistant-1' }
    })

    expect(extraction.beginExtraction).not.toHaveBeenCalled()
    expect(supplement.startSupplement).toHaveBeenCalledWith(expect.objectContaining({
      baseRunId: 'base-run-1', targetRequirementKeys: ['power_factor']
    }))
    expect(assistant.startTask).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({
      supersededRunId: 'supplement-old', restartedRunKind: 'supplemental', restartedRunMode: 'production'
    })
  })

  it('queries extraction status through the platform assistant task capability', async () => {
    const { service, assistant } = createSubject()

    const result = await service.getAgentExtractionStatus({
      conversationId: 'conversation-1', executionId: 'execution-1', threadId: 'thread-1', xpertId: 'xpert-1'
    })

    expect(result.status).toBe('succeeded')
    expect(assistant.getTaskStatus).toHaveBeenCalledWith({
      conversationId: 'conversation-1', executionId: 'execution-1', threadId: 'thread-1', xpertId: 'xpert-1'
    })
  })

  it('lists every requirement extraction execution newest first with stable paging metadata', async () => {
    const repository = {
      findAndCount: jest.fn(async () => [[
        {
          id: 'execution-row-2', caseId: 'case-1', baselineId: 'baseline-1', workflow: 'requirement_extraction',
          requestId: 'request-2', status: 'succeeded', createdAt: new Date('2026-08-17T02:00:00.000Z'),
          updatedAt: new Date('2026-08-17T02:05:00.000Z'), completedAt: new Date('2026-08-17T02:05:00.000Z')
        },
        {
          id: 'execution-row-1', caseId: 'case-1', baselineId: 'baseline-1', workflow: 'requirement_extraction',
          requestId: 'request-1', status: 'interrupted', createdAt: new Date('2026-08-17T01:00:00.000Z'),
          updatedAt: new Date('2026-08-17T01:03:00.000Z'), completedAt: new Date('2026-08-17T01:03:00.000Z')
        }
      ], 2])
    }
    const { service } = createSubject(undefined, undefined, { getRepository: jest.fn(() => repository) })

    const result = await service.listAgentExecutions({
      caseId: 'case-1', workflow: 'requirement_extraction', page: 1, pageSize: 20,
      scope: { tenantId: 'tenant-1', organizationId: 'org-1', xpertId: 'xpert-1' }
    })

    expect(result).toMatchObject({
      items: [{ id: 'execution-row-2', status: 'succeeded' }, { id: 'execution-row-1', status: 'interrupted' }],
      total: 2,
      page: 1,
      pageSize: 20
    })
    expect(repository.findAndCount).toHaveBeenCalledWith(expect.objectContaining({
      order: { createdAt: 'DESC', id: 'DESC' }, skip: 0, take: 20
    }))
  })

})
