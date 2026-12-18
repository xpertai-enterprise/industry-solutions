import { MaterialGovernanceQueryService } from './material-governance-query.service'

describe('MaterialGovernanceQueryService', () => {
  it('returns exact material-number Canonical candidates for an explicit identity decision', async () => {
    const service = new MaterialGovernanceQueryService(
      { findOne: jest.fn().mockResolvedValue({ id: 'release-1', version: '1.1.1', status: 'published', revision: 1 }) } as never,
      { find: jest.fn().mockResolvedValue([]) } as never,
      { find: jest.fn().mockResolvedValue([{ id: 'batch-1', sourceKind: 'drawing_snapshot', status: 'review_required', counts: {} }]) } as never,
      { find: jest.fn().mockResolvedValue([{
        id: 'record-1',
        importBatchId: 'batch-1',
        externalKey: 'MAT-001',
        sourceObject: 'drawing_batch_snapshot',
        rawRecord: { material_no: 'MAT-001' },
        normalizedDraft: { canonicalName: '控制板', materialNo: 'MAT-001' },
        mappingStatus: 'staged',
        revision: 2
      }]) } as never,
      { find: jest.fn().mockResolvedValue([]) } as never,
      { find: jest.fn().mockResolvedValue([{
        id: 'canonical-1',
        materialNo: 'MAT-001',
        materialName: '控制板',
        primaryCategoryCode: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD',
        canonicalRevision: 4
      }]), count: jest.fn().mockResolvedValue(1) } as never,
      { count: jest.fn().mockResolvedValue(0) } as never
    )

    const result = await service.getWorkbench({ tenantId: 'tenant-1', organizationId: 'org-1' })

    expect(result.importReviews[0]?.records[0]?.identityCandidates).toEqual([{
      id: 'canonical-1',
      materialNo: 'MAT-001',
      materialName: '控制板',
      specification: undefined,
      primaryCategoryCode: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD',
      canonicalRevision: 4,
      matchBasis: 'exact_material_no'
    }])
    expect(result.indexSummary).toEqual({
      publishedMaterials: 1,
      expectedViews: 3,
      indexed: 0,
      failed: 0,
      notConfigured: 0,
      pending: 0
    })
  })
})
