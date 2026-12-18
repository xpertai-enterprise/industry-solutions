import { MaterialMatchEngineService } from './material-match-engine.service'

describe('MaterialMatchEngineService quotation recall', () => {
  it('keeps category and attribute hard-filter conflicts as quotation review warnings', async () => {
    const runRepository = {
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => {
        if (Array.isArray(value)) return value
        if (!value.id) value.id = 'run-1'
        return value
      })
    }
    const candidateRepository = {
      create: jest.fn((value) => ({ ...value })),
      save: jest.fn(async (value) => value)
    }
    const score = jest.fn(() => ({
      candidateMaterialId: 'priced-1',
      canonicalName: '相似磁瓦',
      materialNo: 'MAGNET-1',
      categoryCode: 'RAW_METAL.MAGNETIC_MATERIAL',
      rank: 0,
      score: 0.31,
      nameScore: 0.31,
      identityScore: 0,
      specificationScore: 0,
      applicationScore: 0,
      structuredScore: 0.31,
      categoryScore: 0,
      hardFilterPassed: false,
      differences: [],
      warnings: ['category_not_in_allowed_analog_group']
    }))
    const recall = jest.fn(async () => ({
      items: [{ profile: { material: { id: 'priced-1' }, attributes: [] } }],
      warnings: []
    }))
    const service = new MaterialMatchEngineService(
      runRepository as never,
      candidateRepository as never,
      {} as never,
      { resolveExact: jest.fn(async () => null) } as never,
      { getPublishedContext: jest.fn(async () => ({ categories: [], attributes: [], policies: [] })) } as never,
      { normalize: jest.fn(async (_scope, draft) => ({ draft, fingerprint: 'fingerprint-1', ontologyVersion: '1.3.0' })) } as never,
      { recall } as never,
      { score } as never,
      { get: jest.fn(() => ({ recallThreshold: 0.55, reviewThreshold: 0.7, embeddingProfileVersion: 'v1' })) } as never
    )

    const result = await service.match({}, {
      purpose: 'price_estimation',
      normalizedDraft: {
        canonicalName: 'S51 磁瓦',
        baseUnitCode: 'PC',
        primaryCategoryCode: 'ASSEMBLY.SUBASSEMBLY'
      },
      topK: 20,
      minimumScore: 0.2,
      ignoreHardFilters: true,
      projectId: 'project-1',
      technicalBomLineId: 'line-1'
    })

    expect(result.status).toBe('review_required')
    expect(result.candidates).toEqual([
      expect.objectContaining({
        candidateMaterialId: 'priced-1',
        score: 0.31,
        hardFilterPassed: true,
        warnings: ['category_not_in_allowed_analog_group', 'quotation_hard_filters_ignored']
      })
    ])
    expect(recall).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ primaryCategoryCode: 'ASSEMBLY.SUBASSEMBLY' }),
      '1.3.0',
      { ignoreCategoryFilter: true, includeLowScoreCandidates: true }
    )
    expect(candidateRepository.save).toHaveBeenCalled()
  })
})
