import { DrawingStandardizationOrchestratorService } from './drawing-standardization-orchestrator.service'
import { DrawingMaterialSourceAdapter } from './drawing-material-source.adapter'

describe('DrawingStandardizationOrchestratorService', () => {
  it('creates a standardization case and stages source records instead of writing Canonical Material directly', async () => {
    const batch = {
      id: 'batch-1', tenantId: 'tenant-1', organizationId: 'org-1', status: 'sealed',
      snapshotId: 'snapshot-1', sealedAt: new Date(), revision: 2
    }
    const snapshot = {
      id: 'snapshot-1', tenantId: 'tenant-1', organizationId: 'org-1', batchId: 'batch-1',
      contentHash: 'sha256', payload: {
        schemaVersion: 1, snapshotId: 'snapshot-1', batchId: 'batch-1', batchRevision: 2,
        batchName: '验收批次', confirmedAt: '2026-08-01T00:00:00.000Z', materials: [{
          materialNo: 'DWG-001', categoryCode: 'MECHANICAL_COMPONENT.RETAINING_RING', registryVersion: '1.0.0',
          sourceDocumentIds: ['document-1'], sourceRunIds: ['run-1'], characteristics: [{
            attributeCode: 'nominal_diameter', displayValue: '6', normalizedValue: { kind: 'number', value: 6 },
            unit: 'mm', sourceCharacteristicIds: ['characteristic-1'], sourceObservationIds: ['observation-1']
          }]
        }]
      }
    }
    const cases: Record<string, unknown>[] = []
    const caseRepository = {
      findOne: jest.fn(async () => null),
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => {
        if (!value.id) value.id = 'case-1'
        const index = cases.findIndex((item) => item.id === value.id)
        if (index >= 0) cases[index] = { ...value }
        else cases.push({ ...value })
        return value
      })
    }
    const importService = {
      registerSourceSystem: jest.fn(async () => ({ id: 'source-system-1', kind: 'drawing_snapshot' })),
      stageEnvelopes: jest.fn(async (_scope, input) => ({
        batch: { id: 'import-batch-1' },
        records: input.envelopes.map((_item: unknown, index: number) => ({ id: `source-record-${index + 1}` }))
      }))
    }
    const service = new DrawingStandardizationOrchestratorService(
      { findOne: jest.fn(async () => batch) } as never,
      { findOne: jest.fn(async () => snapshot) } as never,
      caseRepository as never,
      new DrawingMaterialSourceAdapter(),
      importService as never
    )

    const result = await service.submit(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'batch-1'
    )

    expect(importService.stageEnvelopes).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      expect.objectContaining({ sourceKind: 'drawing_snapshot', sourceReference: 'snapshot-1' })
    )
    expect(result).toMatchObject({
      id: 'case-1', status: 'review_required', importBatchId: 'import-batch-1',
      sourceRecordIds: ['source-record-1'], materialCount: 1, evidenceCount: 2
    })
  })

  it('rejects an unsealed drawing batch', async () => {
    const service = new DrawingStandardizationOrchestratorService(
      { findOne: jest.fn(async () => ({ id: 'batch-1', status: 'review' })) } as never,
      {} as never,
      {} as never,
      new DrawingMaterialSourceAdapter(),
      {} as never
    )
    await expect(service.submit(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'batch-1'
    )).rejects.toThrow('Seal the material library batch before submitting material standardization')
  })
})
