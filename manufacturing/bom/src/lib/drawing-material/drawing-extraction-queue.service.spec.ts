jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  AssistantTaskRuntimeCapability: { id: 'platform.assistant_task' },
  MANAGED_QUEUE_SERVICE_TOKEN: 'XPERT_MANAGED_QUEUE_SERVICE',
  resolveTenantGlobalScopeKey: jest.fn((tenantId?: string) => `tenant:${tenantId}:global`),
  XPERT_RUNTIME_CAPABILITIES_TOKEN: 'XPERT_RUNTIME_CAPABILITIES',
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1'),
    currentUserId: jest.fn(() => 'user-1')
  }
}))

import { AssistantTaskRuntimeCapability } from '@xpert-ai/plugin-sdk'
import {
  buildAutonomousDrawingExtractionPrompt,
  buildDrawingExtractionPrompt,
  DrawingExtractionQueueService
} from './drawing-extraction-queue.service'

describe('DrawingExtractionQueueService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1', xpertId: 'xpert-1' }

  it('defers extraction stages to the category-specific classification result', () => {
    const prompt = buildDrawingExtractionPrompt('document-1', 'run-1', [
      { categoryCode: 'part', name: 'Part', version: '1.0.0', classificationHints: ['hint'] }
    ])

    expect(prompt).toContain('category-specific crop plan')
    expect(prompt).toContain('assemblyPartsLayout')
    expect(prompt).toContain('标量字段省略 componentPath')
    expect(prompt).not.toContain('六个互不混合的阶段')
    expect(prompt).not.toContain('四个 geometry 细节裁剪')
  })

  it('adds a backend Quick Quotation continuation after managed drawing extraction', () => {
    const prompt = buildDrawingExtractionPrompt('document-1', 'run-1', [], 'project-1')

    expect(prompt).toContain('projectId=project-1')
    expect(prompt).toContain('bom_auto_quick_quotation_sync_sources')
    expect(prompt).toContain('bom_auto_quick_quotation_export_excel')
    expect(prompt).toContain('download.url')
    expect(prompt).toContain('不得输出 workspacePath')
    expect(prompt).toContain('发送文件工具')
  })

  it('locks a human-corrected run to the selected category in the worker prompt', () => {
    const prompt = buildDrawingExtractionPrompt(
      'document-1',
      'run-2',
      [{ categoryCode: 'lead_wire_assembly', name: '引出线组件', version: '1.2.0', classificationHints: [] }],
      undefined,
      { categoryCode: 'lead_wire_assembly' }
    )

    expect(prompt).toContain('已由人工审核并锁定为 lead_wire_assembly')
    expect(prompt).toContain('不得重新选择或改写类别')
  })

  it('uses only the compact autonomous drawing namespace in autonomous background prompts', () => {
    const prompt = buildAutonomousDrawingExtractionPrompt('run-1', [
      { categoryCode: 'part', name: 'Part', version: '1.0.0', classificationHints: ['hint'] }
    ])

    expect(prompt).toContain('bom_auto_drawing_material_*')
    expect(prompt).toContain('[page,x,y,width,height,occurrenceIndex]')
    expect(prompt).toContain('lead_parts')
    expect(prompt).toContain('segment[1]')
    expect(prompt).toContain('tolerance_standard')
    expect(prompt).toContain('evidenceText')
    expect(prompt).toContain('rawValue 必须是 evidenceText 中逐字存在')
    expect(prompt).toContain('物料名称中的型号不能充当图号')
    expect(prompt).toContain('当前自主流程只返回经过验证的安全字段')
    expect(prompt).toContain('自由文本 notes/wire.special_requirement，在接入结构化表格/OCR复核器前不自动返回也不落库')
    expect(prompt).toContain('rows_4_6 必须记录空检查')
    expect(prompt).toContain('wire.total_length 只保存清晰总长且 componentPath=null')
    expect(prompt).not.toContain('未知属性也保存')
    expect(prompt).toContain('不得向聊天用户发送过程结果')
    expect(prompt).not.toContain('bom_begin_drawing_extraction')
    expect(prompt).not.toContain('bom_classify_drawing_material')
  })

  it('enqueues a portable dispatch job once with the managed retry policy', async () => {
    const extraction = {
      prepareManagedQueue: jest.fn(async (_documentId, _runId, _scope, input) => ({
        id: 'run-1',
        status: 'queued',
        ...input
      }))
    }
    const queue = {
      getJob: jest.fn(async () => null),
      enqueue: jest.fn(async (input) => ({ jobId: input.jobId })),
      cancel: jest.fn(),
      getRedis: jest.fn()
    }
    const service = new DrawingExtractionQueueService(extraction as never, {} as never, queue, undefined)

    await service.enqueueDispatch({ documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' }, scope)

    expect(queue.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        pluginName: '@xpert-ai/plugin-bom',
        queueName: 'drawing-material',
        jobName: 'dispatch-extraction',
        scopeKey: 'tenant:tenant-1:global',
        jobId: 'bom-drawing-dispatch-run-1',
        attempts: 3,
        backoffMs: { type: 'exponential', delay: 5_000 },
        payload: { documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' }
      })
    )
    const payload = queue.enqueue.mock.calls[0][0].payload
    expect(JSON.stringify(payload)).not.toMatch(/buffer|base64/i)
  })

  it('does not silently reuse a failed physical dispatch job', async () => {
    const extraction = {
      prepareManagedQueue: jest.fn(async (_documentId, _runId, _scope, input) => ({
        id: 'run-1',
        status: 'queued',
        ...input
      }))
    }
    const queue = {
      getJob: jest.fn(async () => ({ state: 'failed', failedReason: 'handler missing' })),
      enqueue: jest.fn()
    }
    const service = new DrawingExtractionQueueService(extraction as never, {} as never, queue as never)

    await expect(service.enqueueDispatch(
      { documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' },
      scope
    )).rejects.toThrow(/handler missing.*new extraction run/i)
    expect(queue.enqueue).not.toHaveBeenCalled()
  })

  it('preserves the real assistant dispatch failure for the user', async () => {
    const failed = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'failed',
      errorCode: 'assistant_dispatch_failed',
      errorMessage: 'Membership points limit exceeded.'
    }
    const extraction = {
      reportFailure: jest.fn(async () => failed)
    }
    const service = new DrawingExtractionQueueService(extraction as never, {} as never)

    await service.reportDispatchFailure(
      { documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' },
      new Error('Membership points limit exceeded.')
    )

    expect(extraction.reportFailure).toHaveBeenCalledWith(
      'document-1',
      'run-1',
      expect.objectContaining(scope),
      'assistant_dispatch_failed',
      'Membership points limit exceeded.'
    )
  })

  it('dispatches with stable conversation/execution ids and schedules monitoring', async () => {
    const run = {
      id: 'run-1',
      status: 'queued',
      current: true,
      assistantConversationId: 'conversation-1',
      assistantExecutionId: 'execution-1'
    }
    const extraction = {
      getRun: jest.fn(async () => run),
      markManagedQueueStarted: jest.fn(async () => ({ ...run, status: 'classifying' })),
      getDocument: jest.fn(async () => ({
        fileName: 'drawing.pdf',
        mimeType: 'application/pdf',
        fileSize: 100,
        understoodFileId: 'understood-1',
        fileAssetId: 'asset-1'
      })),
      listClassificationTargets: jest.fn(async () => [
        { code: 'part', name: 'Part', activeVersion: '1.0.0', classificationHints: ['hint'] }
      ]),
      recordAssistantTask: jest.fn(async () => ({ ...run, status: 'classifying' })),
      recordManagedQueueJob: jest.fn(async () => ({ ...run, status: 'classifying', queueJobId: 'monitor-1' }))
    }
    const startTask = jest.fn(async () => ({
      status: 'running',
      taskId: 'task-1',
      conversationId: 'conversation-1',
      threadId: 'thread-1',
      executionId: 'execution-1'
    }))
    const runtime = { get: jest.fn((capability) => (capability === AssistantTaskRuntimeCapability ? { startTask } : null)) }
    const queue = {
      enqueue: jest.fn(async () => ({ jobId: 'monitor-1' })),
      getJob: jest.fn(),
      cancel: jest.fn(),
      getRedis: jest.fn()
    }
    const service = new DrawingExtractionQueueService(extraction as never, {} as never, queue, runtime as never)

    await service.dispatch({ documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' })

    expect(startTask).toHaveBeenCalledWith(
      expect.objectContaining({
        xpertId: 'xpert-1',
        conversationId: 'conversation-1',
        executionId: 'execution-1',
        clientMessageId: 'drawing-extraction:run-1'
      })
    )
    expect(queue.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        jobName: 'monitor-extraction',
        scopeKey: 'tenant:tenant-1:global',
        delayMs: 5_000,
        payload: { documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' }
      })
    )
    expect(extraction.recordManagedQueueJob).toHaveBeenCalledWith(
      'document-1',
      'run-1',
      expect.objectContaining(scope),
      'monitor-1'
    )
  })

  it('reconciles a failed physical queue job into business and request terminal state', async () => {
    const run = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'queued',
      queueJobId: 'dispatch-1',
      queuedAt: new Date()
    }
    const failed = {
      ...run,
      status: 'failed',
      errorCode: 'drawing_queue_dispatch_failed',
      errorMessage: 'No managed queue handler registered'
    }
    const extraction = {
      getRunById: jest.fn(async () => run),
      reportFailure: jest.fn(async () => failed)
    }
    const queue = {
      getJob: jest.fn(async () => ({
        state: 'failed',
        failedReason: 'No managed queue handler registered'
      }))
    }
    const request = { completeRun: jest.fn(async () => undefined) }
    const service = new DrawingExtractionQueueService(
      extraction as never,
      {} as never,
      queue as never,
      undefined,
      undefined,
      request as never
    )

    await expect(service.reconcileRun('run-1', scope)).resolves.toBe(true)
    expect(extraction.reportFailure).toHaveBeenCalledWith(
      'document-1',
      'run-1',
      scope,
      'drawing_queue_dispatch_failed',
      'No managed queue handler registered'
    )
    expect(request.completeRun).toHaveBeenCalledWith(scope, failed)
  })

  it('fails a non-finalized business run after the assistant succeeds', async () => {
    const run = {
      id: 'run-1',
      status: 'extracting',
      startedAt: new Date(),
      assistantConversationId: 'conversation-1',
      assistantThreadId: 'thread-1',
      assistantExecutionId: 'execution-1'
    }
    const extraction = {
      getRun: jest.fn(async () => run),
      reportFailure: jest.fn(async () => ({ ...run, status: 'failed' }))
    }
    const getTaskStatus = jest.fn(async () => ({ status: 'succeeded' }))
    const runtime = {
      get: jest.fn((capability) =>
        capability === AssistantTaskRuntimeCapability ? { startTask: jest.fn(), getTaskStatus } : null
      )
    }
    const service = new DrawingExtractionQueueService(extraction as never, {} as never, {} as never, runtime as never)

    await service.monitor({ documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' })

    expect(extraction.reportFailure).toHaveBeenCalledWith(
      'document-1',
      'run-1',
      expect.objectContaining(scope),
      'assistant_completed_without_finalize',
      expect.any(String)
    )
  })

  it('closes autonomous request tracking when a monitor observes a terminal run', async () => {
    const run = { id: 'run-1', documentId: 'document-1', status: 'needs_review' }
    const extraction = { getRun: jest.fn(async () => run) }
    const request = { completeRun: jest.fn(async () => undefined) }
    const service = new DrawingExtractionQueueService(
      extraction as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      request as never
    )

    await service.monitor({
      documentId: 'document-1',
      runId: 'run-1',
      xpertId: 'xpert-1',
      mode: 'autonomous_drawing_material',
      autonomousRequestId: 'request-1',
      autonomousRequestItemId: 'item-1'
    })

    expect(request.completeRun).toHaveBeenCalledWith(expect.objectContaining(scope), run)
  })

  it('records an autonomous timeout as failed so the batch cannot remain processing', async () => {
    const run = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'extracting',
      startedAt: new Date(Date.now() - 31 * 60 * 1_000)
    }
    const failed = { ...run, status: 'failed', errorCode: 'assistant_task_timeout' }
    const extraction = {
      getRun: jest.fn(async () => run),
      reportFailure: jest.fn(async () => failed)
    }
    const request = { completeRun: jest.fn(async () => undefined) }
    const service = new DrawingExtractionQueueService(
      extraction as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      request as never
    )

    await service.monitor({
      documentId: 'document-1',
      runId: 'run-1',
      xpertId: 'xpert-1',
      mode: 'autonomous_drawing_material'
    })

    expect(extraction.reportFailure).toHaveBeenCalledWith(
      'document-1',
      'run-1',
      expect.objectContaining(scope),
      'assistant_task_timeout',
      expect.any(String)
    )
    expect(request.completeRun).toHaveBeenCalledWith(expect.objectContaining(scope), failed)
  })
})
