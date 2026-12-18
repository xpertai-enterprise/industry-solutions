import { MaterialImportService } from './material-import.service'

describe('MaterialImportService identity safety', () => {
  it('blocks silent creation when the material number already has a Canonical candidate', async () => {
    const sourceRecord = {
      id: 'record-1',
      sourceSystemId: 'source-1',
      revision: 2,
      normalizedDraft: {
        canonicalName: '控制板',
        materialNo: 'MAT-001',
        primaryCategoryCode: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD'
      }
    }
    const service = new MaterialImportService(
      {} as never,
      {} as never,
      { findOne: jest.fn().mockResolvedValue(sourceRecord) } as never,
      { find: jest.fn().mockResolvedValue([]) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        resolveExact: jest.fn().mockResolvedValue({ id: 'canonical-1' }),
        publishDraft: jest.fn()
      } as never
    )

    await expect(service.approveSourceRecord(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'record-1',
      { baseRevision: 2 }
    )).rejects.toThrow('Exact material number already exists as Canonical Material canonical-1')
  })

  it('enriches the selected Canonical Material after an explicit source identity approval', async () => {
    const sourceRecord = {
      id: 'record-1',
      sourceSystemId: 'source-1',
      importBatchId: 'batch-1',
      revision: 2,
      mappingConfidence: 0.99,
      normalizedDraft: {
        canonicalName: '永磁直流电机',
        materialNo: 'MOTOR-001',
        primaryCategoryCode: 'motor_assembly_bom',
        attributes: [{ attributeCode: 'power', value: { kind: 'number', value: 310, unitCode: 'W' } }]
      }
    }
    const sourceRecordRepository = {
      findOne: jest.fn().mockResolvedValue(sourceRecord),
      save: jest.fn(async (value) => value),
      find: jest.fn().mockResolvedValue([{ ...sourceRecord, mappingStatus: 'mapped' }])
    }
    const batchRepository = {
      findOne: jest.fn().mockResolvedValue({ id: 'batch-1', counts: {} }),
      save: jest.fn(async (value) => value)
    }
    const entityRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: 'saved-entity', ...value }))
    }
    const canonicalMaterialService = {
      enrichFromApprovedSource: jest.fn().mockResolvedValue({ material: { id: 'canonical-1', canonicalRevision: 5 } })
    }
    const service = new MaterialImportService(
      {} as never,
      batchRepository as never,
      sourceRecordRepository as never,
      { find: jest.fn().mockResolvedValue([]) } as never,
      entityRepository as never,
      entityRepository as never,
      entityRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      canonicalMaterialService as never
    )

    await service.approveSourceRecord(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'record-1',
      { baseRevision: 2, canonicalMaterialId: 'canonical-1' }
    )

    expect(canonicalMaterialService.enrichFromApprovedSource).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }),
      'canonical-1',
      sourceRecord.normalizedDraft
    )
    expect(sourceRecordRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      materialMasterId: 'canonical-1',
      mappedMaterialRevision: 5,
      mappingStatus: 'mapped'
    }))
  })
})
