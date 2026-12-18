import type { ManagedQueueService } from '@xpert-ai/plugin-sdk'
import type { DataSource } from 'typeorm'
import {
  BomEvolutionOutboxService,
  buildBomEvolutionOutboxJobId
} from './bom-evolution-outbox.service'
import { BomEvolutionOutboxEntity } from './evolution.entities'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  MANAGED_QUEUE_SERVICE_TOKEN: 'MANAGED_QUEUE_SERVICE',
  pluginArtifactTableName: (_namespace: string, key: string) => `test_${key}`
}))

describe('BomEvolutionOutboxService', () => {
  const outboxId = 'dd3015ca-5fca-43a1-9a49-178eb51844d0'

  it('uses a deterministic BullMQ-safe custom job ID', async () => {
    const event = createPendingEvent(outboxId)
    const { dataSource, update } = createDataSource(event)
    const enqueue = jest.fn(async (input: { jobId?: string }) => ({
      jobId: input.jobId ?? 'missing-job-id'
    }))
    const service = new BomEvolutionOutboxService(
      dataSource,
      { enqueue } as unknown as ManagedQueueService,
      { scopeKey: 'system:global' } as never
    )

    await service.dispatchPending()

    const expectedJobId = buildBomEvolutionOutboxJobId(outboxId)
    expect(expectedJobId).toBe(`bom-evolution-outbox-${outboxId}`)
    expect(expectedJobId).not.toContain(':')
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({
      jobId: expectedJobId,
      scopeKey: 'system:global',
      tenantId: 'TENANT-AUTO-001',
      organizationId: 'ORG-AUTO-001'
    }))
    expect(update).toHaveBeenCalledWith(
      { id: outboxId, status: 'queued' },
      { queueJobId: expectedJobId }
    )
  })

  it('persists a stable error code when a queue rejects an invalid job ID', async () => {
    const event = createPendingEvent(outboxId)
    event.attemptCount = 4
    const { dataSource, save } = createDataSource(event)
    const enqueue = jest.fn(async () => {
      throw new Error('Custom Id cannot contain :')
    })
    const service = new BomEvolutionOutboxService(
      dataSource,
      { enqueue } as unknown as ManagedQueueService,
      { scopeKey: 'system:global' } as never
    )

    await service.dispatchPending()

    expect(event.status).toBe('failed')
    expect(event.attemptCount).toBe(5)
    expect(event.lastErrorCode).toBe('queue_job_id_invalid')
    expect(save).toHaveBeenLastCalledWith(event)
  })
})

function createPendingEvent(id: string) {
  return Object.assign(new BomEvolutionOutboxEntity(), {
    id,
    tenantId: 'TENANT-AUTO-001',
    organizationId: 'ORG-AUTO-001',
    scopeKey: 'tenant:TENANT-AUTO-001:organization:ORG-AUTO-001',
    caseId: 'CASE-AUTO-001',
    targetId: 'bom.feature_binding',
    idempotencyKey: 'AUTO-MOTOR-001:protection-grade:reviewed',
    event: {},
    status: 'pending' as const,
    attemptCount: 0,
    availableAt: new Date('2026-08-14T00:00:00.000Z'),
    createdAt: new Date('2026-08-14T00:00:00.000Z'),
    updatedAt: new Date('2026-08-14T00:00:00.000Z')
  })
}

function createDataSource(event: BomEvolutionOutboxEntity) {
  const save = jest.fn(async (value: BomEvolutionOutboxEntity) => value)
  const update = jest.fn(async (
    _criteria: { id: string; status: string },
    patch: Partial<BomEvolutionOutboxEntity>
  ) => {
    Object.assign(event, patch)
    return { affected: 1, generatedMaps: [], raw: [] }
  })
  const repository = {
    find: jest.fn(async () => [event]),
    save,
    update
  }
  const dataSource = {
    getRepository: jest.fn(() => repository)
  } as unknown as DataSource

  return { dataSource, save, update }
}
