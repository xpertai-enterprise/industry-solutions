jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  MANAGED_QUEUE_SERVICE_TOKEN: 'MANAGED_QUEUE_SERVICE',
  resolveTenantGlobalScopeKey: jest.fn((tenantId?: string) => `tenant:${tenantId}:global`),
  RequestContext: {
    currentTenantId: jest.fn(),
    getOrganizationId: jest.fn(),
    currentUserId: jest.fn()
  }
}))

import { DrawingLibraryQueueService } from './drawing-library-queue.service'
import type { DrawingLibraryService } from './drawing-library.service'

const scope = {
  tenantId: 'tenant-1',
  organizationId: 'org-1',
  userId: 'user-1',
  xpertId: 'xpert-1'
}

describe('DrawingLibraryQueueService', () => {
  it('enqueues an idempotent index job without file bytes', async () => {
    const library = {
      settleUnconfiguredIndex: jest.fn(async () => false),
      markIndexQueued: jest.fn(async () => undefined)
    }
    const queue = {
      getJob: jest.fn(async () => null),
      enqueue: jest.fn(async () => undefined)
    }
    const service = new DrawingLibraryQueueService(library as unknown as DrawingLibraryService, queue as never)

    await service.enqueueIndex({ documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' }, scope)

    expect(queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      jobName: 'index-drawing-library-document',
      scopeKey: 'tenant:tenant-1:global',
      jobId: 'bom-drawing-index-v2-document-1-run-1',
      attempts: 3,
      removeOnComplete: true,
      removeOnFail: true,
      payload: { documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' }
    }))
    expect(JSON.stringify(queue.enqueue.mock.calls[0]?.[0])).not.toMatch(/buffer|base64/i)
  })

  it('settles an unconfigured knowledgebase without creating a queue job', async () => {
    const library = {
      settleUnconfiguredIndex: jest.fn(async () => true)
    }
    const queue = {
      getJob: jest.fn(),
      enqueue: jest.fn()
    }
    const service = new DrawingLibraryQueueService(library as unknown as DrawingLibraryService, queue as never)

    await expect(
      service.enqueueIndex({ documentId: 'document-1', runId: 'run-1', xpertId: 'xpert-1' }, scope)
    ).resolves.toEqual({ jobId: 'bom-drawing-index-v2-document-1-run-1', skipped: true })

    expect(queue.getJob).not.toHaveBeenCalled()
    expect(queue.enqueue).not.toHaveBeenCalled()
  })

  it('enqueues a stable similarity job and persists its queue id', async () => {
    const library = {
      markSearchQueued: jest.fn(async () => undefined)
    }
    const queue = {
      getJob: jest.fn(async () => null),
      enqueue: jest.fn(async () => undefined)
    }
    const service = new DrawingLibraryQueueService(library as unknown as DrawingLibraryService, queue as never)

    await service.enqueueMatch(
      { documentId: 'document-1', runId: 'run-1', searchId: 'search-1', xpertId: 'xpert-1' },
      scope,
      5_000
    )

    expect(library.markSearchQueued).toHaveBeenCalledWith(scope, 'search-1', 'bom-drawing-match-search-1')
    expect(queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      jobName: 'match-similar-drawings',
      scopeKey: 'tenant:tenant-1:global',
      jobId: 'bom-drawing-match-search-1',
      delayMs: 5_000,
      attempts: 3
    }))
  })
})
