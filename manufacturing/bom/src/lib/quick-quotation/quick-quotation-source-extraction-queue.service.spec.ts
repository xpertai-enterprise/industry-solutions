jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AssistantTaskRuntimeCapability: { id: 'platform.assistant_task' },
  MANAGED_QUEUE_SERVICE_TOKEN: 'XPERT_MANAGED_QUEUE_SERVICE',
  resolveTenantGlobalScopeKey: jest.fn((tenantId?: string) => `tenant:${tenantId}:global`),
  XPERT_RUNTIME_CAPABILITIES_TOKEN: 'XPERT_RUNTIME_CAPABILITIES',
  PluginJobProcessor: () => () => undefined,
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1'),
    currentUserId: jest.fn(() => 'user-1')
  }
}))

import { AssistantTaskRuntimeCapability } from '@xpert-ai/plugin-sdk'
import {
  buildAutonomousQuickQuotationSourceExtractionPrompt,
  buildQuickQuotationSourceExtractionPrompt,
  QuickQuotationSourceExtractionQueueService
} from './quick-quotation-source-extraction-queue.service'
import { QuickQuotationSourceExtractionMonitorProcessor } from './quick-quotation-source-extraction-queue.processor'

describe('QuickQuotationSourceExtractionQueueService', () => {
  const sourceId = '4bc05b94-fc67-487c-bac8-e169892198fe'
  const executionId = '26b244fc-9b02-49eb-a4c7-7c98ce9c595e'
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }
  const targets = [{
    featureKey: 'arbitrary_feature',
    featureName: 'Arbitrary feature',
    featureDescription: 'A configured test target',
    valueType: 'string' as const,
    required: false,
    sourceKind: 'document_attribute' as const,
    sourceAttributeCode: 'external.attribute',
    options: []
  }]

  it('builds a binding-driven visual prompt without product-specific hardcoding', () => {
    const prompt = buildQuickQuotationSourceExtractionPrompt(sourceId, targets, executionId)

    expect(prompt).toContain('external.attribute')
    expect(prompt).toContain(`executionId=${executionId}`)
    expect(prompt).toContain('每次调用本任务的快速报价来源工具都必须原样携带')
    expect(prompt).toContain('FeatureBinding')
    expect(prompt).toContain('不得使用文件名')
    expect(prompt).toContain('原生非空 JSON 数组')
    expect(prompt).toContain('禁止对 observations 调用 JSON.stringify')
    expect(prompt).toContain('Expected array, received string')
    expect(prompt).toContain('不得使用完全相同的参数重复调用')
    expect(prompt).not.toContain('bearing_brand')
    expect(prompt).not.toContain('lead_wire_count')
  })

  it('builds a separate compact prompt for autonomous quotation extraction', () => {
    const prompt = buildAutonomousQuickQuotationSourceExtractionPrompt(
      sourceId,
      targets,
      executionId,
      [{ code: 'custom', name: 'Custom', classificationHints: [], activeVersion: '1.0.0' }],
      'project-1'
    )

    expect(prompt).toContain('bom_auto_quick_quotation_source_context')
    expect(prompt).toContain('bom_auto_quick_quotation_save_source_observation')
    expect(prompt).toContain('[page,x,y,width,height,occurrenceIndex]')
    expect(prompt).toContain('一次只保存一条')
    expect(prompt).toContain('projectId=project-1')
    expect(prompt).toContain('bom_auto_quick_quotation_export_excel')
    expect(prompt).toContain('download.url')
    expect(prompt).toContain('不得输出 workspacePath')
    expect(prompt).not.toContain('bom_upsert_quick_quotation_source_observations')
  })

  it('enqueues a portable image extraction job with retries', async () => {
    const queue = {
      getJob: jest.fn(async () => null),
      enqueue: jest.fn(async (input) => ({ jobId: input.jobId }))
    }
    const service = new QuickQuotationSourceExtractionQueueService({} as never, {} as never, queue as never, undefined)

    await service.enqueueDispatch({ sourceId, xpertId: 'xpert-1' }, scope)

    expect(queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      pluginName: '@xpert-ai/plugin-bom',
      queueName: 'quick-quotation-source-extraction',
      jobName: 'dispatch-source-extraction',
      scopeKey: 'tenant:tenant-1:global',
      attempts: 3,
      payload: { sourceId, xpertId: 'xpert-1' }
    }))
    expect(JSON.stringify(queue.enqueue.mock.calls[0][0].payload)).not.toMatch(/buffer|base64/i)
  })

  it('dispatches the understood image and schedules source-status monitoring', async () => {
    const getExtractionContext = jest.fn(async () => ({
      source: {
        id: sourceId,
        projectId: 'project-1',
        type: 'image',
        name: 'case.jpg',
        status: 'processing',
        understoodFileId: 'understood-1',
        fileAssetId: 'asset-1',
        file: { source: 'platform.workspace.files', filePath: 'files/case.jpg', workspacePath: '/workspace/files/case.jpg', mimeType: 'image/jpeg', size: 100 }
      },
      projectId: 'project-1',
      categories: [{ code: 'custom_material', name: 'Custom material', classificationHints: [], activeVersion: '1.0.0' }],
      featureMappings: targets
    }))
    const startTask = jest.fn(async () => ({
      status: 'running',
      taskId: 'task-1',
      conversationId: 'conversation-1',
      threadId: 'thread-1',
      executionId: 'execution-1'
    }))
    const runtime = {
      get: jest.fn((capability) => capability === AssistantTaskRuntimeCapability ? { startTask } : null)
    }
    const queue = { enqueue: jest.fn(async () => ({ jobId: 'monitor-1' })) }
    const recordAssistantTask = jest.fn(async () => undefined)
    const service = new QuickQuotationSourceExtractionQueueService(
      {} as never,
      { getExtractionContext, recordAssistantTask, reportMaterialFailure: jest.fn(async () => undefined) } as never,
      queue as never,
      runtime as never
    )

    await service.dispatch({ sourceId, xpertId: 'xpert-1' })

    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({
      xpertId: 'xpert-1',
      clientMessageId: `quick-quotation-source:${sourceId}`,
      prompt: expect.stringContaining('bom_upsert_quick_quotation_source_observations'),
      files: [expect.objectContaining({ fileAssetId: 'asset-1', mimeType: 'image/jpeg' })]
    }))
    expect(queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      jobName: 'monitor-source-extraction',
      scopeKey: 'tenant:tenant-1:global',
      delayMs: 5_000,
      payload: expect.objectContaining({ sourceId, taskId: 'task-1', threadId: 'thread-1' })
    }))
    expect(recordAssistantTask).toHaveBeenCalledWith(
      scope,
      sourceId,
      undefined,
      expect.objectContaining({
        taskId: 'task-1',
        conversationId: 'conversation-1',
        threadId: 'thread-1',
        executionId: 'execution-1',
        status: 'running'
      })
    )
  })

  it('converges a failed assistant conversation to a failed source', async () => {
    const getExtractionContext = jest.fn(async () => ({
      source: { id: sourceId, projectId: 'project-1', type: 'image', name: 'case.jpg', status: 'processing' },
      projectId: 'project-1',
      categories: [{ code: 'custom_material', name: 'Custom material', classificationHints: [], activeVersion: '1.0.0' }],
      featureMappings: targets
    }))
    const reportSourceExtractionFailure = jest.fn(async () => undefined)
    const getTaskStatus = jest.fn(async () => ({ status: 'failed', errorMessage: 'Repetitive tool calls detected' }))
    const runtime = {
      get: jest.fn((capability) => capability === AssistantTaskRuntimeCapability ? { getTaskStatus } : null)
    }
    const service = new QuickQuotationSourceExtractionQueueService(
      { reportSourceExtractionFailure } as never,
      { getExtractionContext, reportMaterialFailure: jest.fn(async () => undefined) } as never,
      {} as never,
      runtime as never
    )

    await service.monitor({
      sourceId,
      xpertId: 'xpert-1',
      executionId: 'execution-1',
      startedAt: new Date().toISOString()
    })

    expect(reportSourceExtractionFailure).toHaveBeenCalledWith(
      scope,
      sourceId,
      'assistant_task_failed',
      'Repetitive tool calls detected',
      'execution-1'
    )
  })

  it('records a logical stop, cancels the Assistant execution, and cancels a waiting dispatch job', async () => {
    const stoppedSource = { id: sourceId, status: 'failed', errorCode: 'user_stopped', extractionExecutionId: executionId }
    const stopSourceExtraction = jest.fn(async () => stoppedSource)
    const getAssistantTaskReference = jest.fn(async () => ({
      taskId: 'task-1',
      conversationId: 'conversation-1',
      threadId: 'thread-1',
      executionId: 'assistant-execution-1'
    }))
    const cancelTask = jest.fn(async () => ({ canceledExecutionIds: ['assistant-execution-1'] }))
    const runtime = {
      get: jest.fn((capability) => capability === AssistantTaskRuntimeCapability ? { cancelTask } : null)
    }
    const cancel = jest.fn(async ({ jobId }) => ({ success: true, jobId }))
    const service = new QuickQuotationSourceExtractionQueueService(
      { stopSourceExtraction } as never,
      { getAssistantTaskReference, reportMaterialFailure: jest.fn(async () => undefined) } as never,
      { cancel } as never,
      runtime as never
    )

    const result = await service.stopSourceExtraction(scope, 'project-1', sourceId)

    expect(stopSourceExtraction).toHaveBeenCalledWith(scope, sourceId, 'project-1')
    expect(getAssistantTaskReference).toHaveBeenCalledWith(scope, sourceId)
    expect(cancelTask).toHaveBeenCalledWith({
      taskId: 'task-1',
      conversationId: 'conversation-1',
      threadId: 'thread-1',
      executionId: 'assistant-execution-1'
    })
    expect(cancel).toHaveBeenCalledWith({ jobId: expect.stringContaining(sourceId) })
    expect(result).toEqual(expect.objectContaining({
      source: stoppedSource,
      assistantCancellation: { canceledExecutionIds: ['assistant-execution-1'] }
    }))
  })

  it('restarts extraction with a fresh execution and queue job identity', async () => {
    const restartedSource = { id: sourceId, status: 'processing' }
    const restartSourceExtraction = jest.fn(async () => restartedSource)
    const queue = {
      getJob: jest.fn(async () => null),
      enqueue: jest.fn(async (input) => ({ jobId: input.jobId }))
    }
    const service = new QuickQuotationSourceExtractionQueueService(
      { restartSourceExtraction } as never,
      { restartMaterialRun: jest.fn(async () => undefined) } as never,
      queue as never,
      undefined
    )

    const result = await service.restartSourceExtraction(scope, 'project-1', sourceId, 'xpert-1')

    expect(queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      jobName: 'dispatch-source-extraction',
      payload: expect.objectContaining({ sourceId, xpertId: 'xpert-1', executionId: expect.any(String) })
    }))
    expect(result).toEqual(expect.objectContaining({ source: restartedSource, executionId: expect.any(String) }))
  })

  it('marks the source failed when monitor status lookup throws', async () => {
    const monitor = jest.fn(async () => { throw new Error('status service unavailable') })
    const reportFailure = jest.fn(async () => undefined)
    const processor = new QuickQuotationSourceExtractionMonitorProcessor(
      { monitor, reportFailure } as never
    )

    await expect(processor.handle({
      name: 'monitor-source-extraction',
      data: { sourceId, xpertId: 'xpert-1', executionId: 'execution-1' },
      attemptsMade: 0
    })).rejects.toThrow('status service unavailable')

    expect(reportFailure).toHaveBeenCalledWith(
      scope,
      sourceId,
      'assistant_monitor_failed',
      expect.stringContaining('status service unavailable'),
      'execution-1'
    )
  })
})
