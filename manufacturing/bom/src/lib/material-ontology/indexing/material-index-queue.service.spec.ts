import type { ManagedQueueService } from '@xpert-ai/plugin-sdk'
import { MaterialIndexQueueService } from './material-index-queue.service'

describe('MaterialIndexQueueService', () => {
  it('creates a fresh job namespace for every operator-requested full rebuild', async () => {
    const enqueue = jest.fn().mockResolvedValue({ jobId: 'queued' })
    const queue = {
      getJob: jest.fn().mockResolvedValue(null),
      enqueue
    } as unknown as ManagedQueueService
    const materials = [
      { id: '11111111-1111-4111-8111-111111111111' },
      { id: '22222222-2222-4222-8222-222222222222' }
    ]
    const materialService = {
      listPublished: jest.fn().mockResolvedValue(materials),
      getProfile: jest.fn().mockResolvedValue({ material: { canonicalRevision: 3 } })
    }
    const service = new MaterialIndexQueueService(
      { indexMaterial: jest.fn() } as never,
      materialService as never,
      queue
    )
    const scope = { tenantId: 'tenant-1', organizationId: 'organization-1', userId: 'user-1' }

    const first = await service.enqueueAll(scope, 'xpert-1')
    const second = await service.enqueueAll(scope, 'xpert-1')

    expect(first.queuedCount).toBe(2)
    expect(second.queuedCount).toBe(2)
    expect(first.rebuildId).not.toBe(second.rebuildId)
    const jobIds = enqueue.mock.calls.map(([input]) => input.jobId)
    expect(new Set(jobIds).size).toBe(4)
    expect(jobIds.every((jobId) => jobId.includes('-r3-rebuild-'))).toBe(true)
  })

  it('keeps ordinary single-material indexing idempotent by material revision', async () => {
    const enqueue = jest.fn().mockResolvedValue({ jobId: 'queued' })
    const queue = {
      getJob: jest.fn().mockResolvedValue(null),
      enqueue
    } as unknown as ManagedQueueService
    const materialService = {
      getProfile: jest.fn().mockResolvedValue({ material: { canonicalRevision: 7 } })
    }
    const service = new MaterialIndexQueueService(
      { indexMaterial: jest.fn() } as never,
      materialService as never,
      queue
    )

    await service.enqueueMaterial(
      { tenantId: 'tenant-1', organizationId: 'organization-1' },
      { materialId: '11111111-1111-4111-8111-111111111111', xpertId: 'xpert-1' }
    )

    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'bom-material-index-11111111-1111-4111-8111-111111111111-r7'
    }))
  })
})
