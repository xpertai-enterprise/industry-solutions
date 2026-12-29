import { describe, expect, it, vi } from 'vitest'
import {
  createErpEntityRef,
  createErpPipelineExecutionReceipt,
  erpDigest,
  erpScopeSchema,
  ErpCoreError,
} from '@xpert-ai/erp-core'
import { ProcurementErpRuntimeService } from './procurement-erp-runtime.service.js'

const scope = erpScopeSchema.parse({
  tenantId: 'tenant-1',
  organizationId: 'organization-1',
  projectId: 'project-1',
})

function receipt() {
  return createErpPipelineExecutionReceipt({
    schemaVersion: 'erp.pipeline-receipt.v1',
    receiptId: 'receipt-1',
    idempotencyKey: 'operation-1',
    plugin: 'procurement',
    adapterRef: 'procurement.review_comparison@1',
    operationRef: 'procurement.review_comparison@1',
    scope,
    subject: createErpEntityRef({
      plugin: 'procurement',
      kind: 'comparison-case',
      id: 'case-1',
      revision: 1,
      scope,
    }),
    execution: {
      instanceId: 'instance-1',
      runId: 'run-1',
      roundId: 'round-1',
      nodeInstanceId: 'node-1',
      operationId: 'operation-1',
      generation: 1,
      attempt: 1,
    },
    status: 'succeeded',
    outcome: 'succeeded',
    outputs: {
      result: {
        resolverRef: 'procurement.comparison_evidence@1',
        objectKey: 'case-1~1~ledger-1~1',
        version: 'operation-1',
        digest: 'a'.repeat(64),
        schemaRef: 'procurement.comparison_projection@1',
        producerOperationId: 'operation-1',
      },
    },
    evidence: [],
    observedAt: '2026-12-28T05:00:00.000Z',
    completedAt: '2026-12-28T05:00:01.000Z',
  })
}

function fixture() {
  const repository = {
    findOne: vi.fn(),
    create: vi.fn((value) => value),
    save: vi.fn(async (value) => ({ ...value, createdAt: new Date('2026-12-28T05:00:01.000Z') })),
  }
  const registry = {
    registerDescriptors: vi.fn(),
    snapshot: vi.fn(() => ({
      schemaVersion: 'erp.registry.v1',
      generatedAt: '2026-12-28T05:00:01.000Z',
      adapters: [],
    })),
  }
  const service = new ProcurementErpRuntimeService(repository as never, registry as never)
  return { service, repository, registry }
}

describe('ProcurementErpRuntimeService receipt persistence', () => {
  it('persists a receipt once and returns the existing row for the same idempotency key', async () => {
    const { service, repository, registry } = fixture()
    const value = receipt()
    repository.findOne.mockResolvedValueOnce(undefined)

    const first = await service.saveReceipt(scope, value, 'case-1')
    expect(first.persisted).toBe(true)
    expect(repository.save).toHaveBeenCalledTimes(1)
    expect(registry.registerDescriptors).toHaveBeenCalledTimes(1)

    repository.findOne.mockResolvedValueOnce({ receipt: value, digest: first.digest })
    const repeated = await service.saveReceipt(scope, value, 'case-1')
    expect(repeated).toEqual({ receipt: value, digest: first.digest, persisted: false })
    expect(repository.save).toHaveBeenCalledTimes(1)
  })

  it('rejects a different receipt under an existing idempotency key', async () => {
    const { service, repository } = fixture()
    const value = receipt()
    repository.findOne.mockResolvedValue({ receipt: value, digest: 'different-digest' })

    await expect(service.saveReceipt(scope, value, 'case-1')).rejects.toMatchObject<Partial<ErpCoreError>>({
      code: 'receipt_conflict',
    })
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('reconciles a concurrent duplicate-key write to the already committed receipt', async () => {
    const { service, repository } = fixture()
    const value = receipt()
    repository.findOne
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ receipt: value, digest: erpDigest(value) })
    repository.save.mockRejectedValueOnce(new Error('duplicate key value violates unique constraint'))

    await expect(service.saveReceipt(scope, value, 'case-1')).resolves.toEqual({
      receipt: value,
      digest: erpDigest(value),
      persisted: false,
    })
    expect(repository.save).toHaveBeenCalledTimes(1)
    expect(repository.findOne).toHaveBeenCalledTimes(2)
  })

  it('does not turn an unrelated persistence failure into an idempotent replay', async () => {
    const { service, repository } = fixture()
    repository.findOne.mockResolvedValueOnce(undefined)
    repository.save.mockRejectedValueOnce(new Error('database unavailable'))

    await expect(service.saveReceipt(scope, receipt(), 'case-1')).rejects.toThrow('database unavailable')
    expect(repository.findOne).toHaveBeenCalledTimes(1)
  })

  it('reads a receipt only when its stored digest matches the evidence reference', async () => {
    const { service, repository } = fixture()
    const value = receipt()
    const storedDigest = erpDigest(value)
    repository.findOne.mockResolvedValue({ receipt: value, digest: storedDigest })

    await expect(service.readReceipt(scope, value.idempotencyKey, storedDigest)).resolves.toEqual(value)
    await expect(service.readReceipt(scope, value.idempotencyKey, 'wrong-digest')).rejects.toMatchObject<Partial<ErpCoreError>>({
      code: 'receipt_conflict',
    })
  })

  it('returns stable not-found errors for unknown receipt evidence', async () => {
    const { service, repository } = fixture()
    repository.findOne.mockResolvedValue(undefined)

    await expect(service.readReceipt(scope, 'missing-operation')).rejects.toMatchObject<Partial<ErpCoreError>>({
      code: 'receipt_not_found',
    })
  })

  it('keeps receipt links explicitly empty before a case has a receipt', async () => {
    const { service, repository } = fixture()
    repository.findOne.mockResolvedValue(undefined)

    const status = await service.readWorkbenchStatus(scope, 'case-1')

    expect(status.latestReceipt).toBeNull()
    expect(status.receiptLinks).toBeNull()
  })

  it('exposes receipt evidence and Project Pipeline event links in Workbench status', async () => {
    const { service, repository } = fixture()
    const value = receipt()
    const storedDigest = erpDigest(value)
    repository.findOne.mockResolvedValue({ receipt: value, digest: storedDigest })

    const status = await service.readWorkbenchStatus(scope, 'case-1')

    expect(status.latestReceipt).toEqual({ receipt: value, digest: storedDigest })
    expect(status.receiptLinks).toMatchObject({
      schemaVersion: 'erp.receipt-link.v1',
      receiptId: value.receiptId,
    })
    expect(status.receiptLinks.links).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'evidence', relation: 'receipt', digest: storedDigest }),
      expect.objectContaining({ kind: 'event', relation: 'pipeline_run', correlationId: 'instance-1' }),
      expect.objectContaining({ kind: 'event', relation: 'pipeline_operation', causationId: 'operation-1' }),
    ]))
  })
})
