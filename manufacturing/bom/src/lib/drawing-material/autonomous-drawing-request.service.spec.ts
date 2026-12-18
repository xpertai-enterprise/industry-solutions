import { AssistantTaskRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { AutonomousDrawingRequestService, buildAutonomousDrawingSummaryPrompt } from './autonomous-drawing-request.service'
import { AutonomousDrawingRequest } from './autonomous-drawing-material.entities'

describe('AutonomousDrawingRequestService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }

  it('claims and dispatches the final conversation summary only once', async () => {
    const request = {
      id: 'request-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      xpertId: 'xpert-1',
      conversationId: 'conversation-1',
      status: 'processing',
      totalCount: 1,
      completedCount: 0,
      summaryExecutionId: 'execution-1'
    }
    const item = {
      id: 'item-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      requestId: 'request-1',
      ordinal: 1,
      fileName: 'drawing.pdf',
      runId: 'run-1',
      status: 'processing',
      characteristicCount: 0,
      issueCount: 0
    }
    const itemRepository = {
      findOne: jest.fn(async () => item),
      find: jest.fn(async () => [item]),
      save: jest.fn(async (value) => value)
    }
    const requestRepository = {
      findOne: jest.fn(async () => request),
      save: jest.fn(async (value) => value),
      manager: {
        transaction: jest.fn(async (handler) => handler({
          getRepository: (entity) => entity === AutonomousDrawingRequest ? requestRepository : itemRepository
        }))
      }
    }
    const startTask = jest.fn(async () => ({ status: 'running', taskId: 'summary-task-1' }))
    const runtime = {
      get: jest.fn((capability) => capability === AssistantTaskRuntimeCapability ? { startTask } : undefined)
    }
    const service = new AutonomousDrawingRequestService(
      requestRepository as never,
      itemRepository as never,
      runtime as never
    )
    const run = {
      id: 'run-1',
      documentId: 'document-1',
      status: 'validated',
      categoryCode: 'lead_wire_assembly',
      characteristicCount: 5,
      issueCount: 0
    }

    await service.completeRun(scope, run as never)
    await service.completeRun(scope, run as never)

    expect(startTask).toHaveBeenCalledTimes(1)
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({
      xpertId: 'xpert-1',
      conversationId: 'conversation-1',
      executionId: 'execution-1'
    }))
    expect(item.status).toBe('validated')
    expect(request.status).toBe('completed')
    expect(request.summaryTaskId).toBe('summary-task-1')
  })

  it('does not dispatch a background summary for an agent_poll request', async () => {
    const request = {
      id: 'request-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      xpertId: 'xpert-1',
      conversationId: 'conversation-1',
      status: 'processing',
      totalCount: 1,
      completedCount: 0,
      completionMode: 'agent_poll',
      summaryExecutionId: 'execution-1'
    }
    const item = {
      id: 'item-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      requestId: 'request-1',
      ordinal: 1,
      fileName: 'drawing.pdf',
      runId: 'run-1',
      status: 'processing',
      characteristicCount: 0,
      issueCount: 0
    }
    const itemRepository = {
      findOne: jest.fn(async () => item),
      find: jest.fn(async () => [item]),
      save: jest.fn(async (value) => value)
    }
    const requestRepository = {
      findOne: jest.fn(async () => request),
      save: jest.fn(async (value) => value),
      manager: {
        transaction: jest.fn(async (handler) => handler({
          getRepository: (entity) => entity === AutonomousDrawingRequest ? requestRepository : itemRepository
        }))
      }
    }
    const startTask = jest.fn()
    const runtime = {
      get: jest.fn((capability) => capability === AssistantTaskRuntimeCapability ? { startTask } : undefined)
    }
    const service = new AutonomousDrawingRequestService(
      requestRepository as never,
      itemRepository as never,
      runtime as never
    )

    await expect(service.completeRun(scope, {
      id: 'run-1',
      documentId: 'document-1',
      status: 'validated',
      categoryCode: 'lead_wire_assembly',
      characteristicCount: 5,
      issueCount: 0
    } as never)).resolves.toMatchObject({
      status: 'completed',
      validatedCount: 1
    })

    expect(startTask).not.toHaveBeenCalled()
    expect(request.summaryDispatchStartedAt).toBeUndefined()
    expect(request.summaryTaskId).toBeUndefined()
  })

  it('builds a mobile summary prompt without internal identifiers or paths', () => {
    const prompt = buildAutonomousDrawingSummaryPrompt({
      requestId: 'request-1',
      status: 'completed',
      totalCount: 2,
      completedCount: 2,
      queuedCount: 0,
      processingCount: 0,
      validatedCount: 1,
      needsReviewCount: 1,
      skippedCount: 0,
      unsupportedCount: 0,
      failedCount: 0,
      characteristicCount: 8,
      issueCount: 1,
      reviewItems: [{ fileName: 'drawing-b.pdf', issueCount: 1, summary: '1 个必填特性问题待复核' }],
      failedFiles: []
    })

    expect(prompt).toContain('最多回复两个短句')
    expect(prompt).toContain('待审核文件：drawing-b.pdf（1 个必填特性问题待复核）')
    expect(prompt).toContain('不要输出 JSON、UUID、workspacePath')
    expect(prompt).not.toContain('request-1')
  })

  it('aggregates partial failures and unsupported drawings without exposing full entities', async () => {
    const requestRepository = {
      findOne: jest.fn(async () => ({
        id: 'request-1',
        status: 'completed',
        totalCount: 3,
        completedCount: 3
      }))
    }
    const itemRepository = {
      find: jest.fn(async () => [
        {
          fileName: 'ok.pdf',
          status: 'validated',
          characteristicCount: 5,
          issueCount: 0
        },
        {
          fileName: 'drawing.dwg',
          status: 'unsupported',
          characteristicCount: 0,
          issueCount: 1
        },
        {
          fileName: 'broken.pdf',
          status: 'failed',
          characteristicCount: 0,
          issueCount: 0,
          errorCode: 'file_understanding_failed',
          errorMessage: 'parser unavailable'
        }
      ])
    }
    const service = new AutonomousDrawingRequestService(
      requestRepository as never,
      itemRepository as never,
      undefined
    )

    await expect(service.getRequestSummary(scope, 'request-1')).resolves.toEqual({
      requestId: 'request-1',
      status: 'completed',
      totalCount: 3,
      completedCount: 3,
      queuedCount: 0,
      processingCount: 0,
      validatedCount: 1,
      needsReviewCount: 0,
      skippedCount: 0,
      unsupportedCount: 1,
      failedCount: 1,
      characteristicCount: 5,
      issueCount: 1,
      reviewItems: [],
      failedFiles: [{
        fileName: 'broken.pdf',
        errorCode: 'file_understanding_failed',
        errorMessage: 'parser unavailable'
      }]
    })
  })
})
