import { CandidateRecallService, lexicalMaterialScore } from './candidate-recall.service'

describe('CandidateRecallService lexical fallback', () => {
  it('recalls near control-board model variants without raw-text vector indexing', () => {
    const score = lexicalMaterialScore({
      canonicalName: '控制板组件_ZWF278D57B-VER1',
      model: 'ZWF278D57B-VER1'
    }, {
      materialName: '控制板组件_ZWF278D57A-VER1',
      materialNo: 'STest0000017',
      aliases: ['控制板组件']
    })

    expect(score).toBeGreaterThan(0.75)
  })

  it('keeps zero-score catalog candidates for relaxed quotation recall', async () => {
    const material = {
      id: 'material-low-score',
      materialName: '塑料包装托盘',
      materialNo: 'PACK-001',
      aliases: []
    }
    const listPublished = jest.fn(async () => [material])
    const service = new CandidateRecallService(
      { recall: jest.fn(async () => ({ items: [], warnings: ['material_vector_index_not_configured'] })) } as never,
      {
        listPublished,
        getProfiles: jest.fn(async () => [{ material, attributes: [] }])
      } as never,
      { get: jest.fn(() => ({ identityTopK: 10, specificationTopK: 10, applicationTopK: 10 })) } as never
    )

    const result = await service.recall({}, { canonicalName: '定子铁芯' }, '1.3.0', {
      ignoreCategoryFilter: true,
      includeLowScoreCandidates: true
    })

    expect(listPublished).toHaveBeenCalledWith({}, undefined, 10_000)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({ lexicalScore: 0, vectorAvailable: false })
  })
})
