import { KnowledgebaseMaterialVectorIndexAdapter } from './knowledgebase-vector-index.adapter'

describe('KnowledgebaseMaterialVectorIndexAdapter', () => {
  it('persists all deterministic views as failed when the knowledgebase rejects indexing', async () => {
    const save = jest.fn(async (value) => value)
    const stateRepository = {
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((value) => value),
      save
    }
    const materialService = {
      getProfile: jest.fn().mockResolvedValue({
        material: {
          id: 'material-1',
          materialNo: 'MAT-001',
          materialName: '永磁直流电机',
          primaryCategoryCode: 'ELECTRICAL_ELECTRONIC.MOTOR',
          materialKind: 'purchased_part',
          ontologyVersion: '1.3.0',
          canonicalRevision: 2,
          status: 'active',
          governanceStatus: 'published'
        },
        identifiers: [],
        attributes: []
      })
    }
    const configService = {
      get: jest.fn().mockReturnValue({
        enabled: true,
        knowledgebaseId: 'knowledgebase-1',
        embeddingProfileVersion: 'material-ontology:v2'
      })
    }
    const knowledgebase = {
      deleteChunks: jest.fn().mockResolvedValue(undefined),
      writeChunk: jest.fn().mockRejectedValue(new Error('embedding model unavailable'))
    }
    const runtimeCapabilities = { get: jest.fn().mockReturnValue(knowledgebase) }
    const adapter = new KnowledgebaseMaterialVectorIndexAdapter(
      stateRepository as never,
      materialService as never,
      configService as never,
      runtimeCapabilities as never
    )

    await expect(adapter.indexMaterial(
      { tenantId: 'tenant-1', organizationId: 'org-1' },
      'material-1',
      'xpert-1'
    )).rejects.toThrow('embedding model unavailable')

    expect(save).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ view: 'identity', status: 'failed', errorMessage: 'embedding model unavailable' }),
      expect.objectContaining({ view: 'specification', status: 'failed', errorMessage: 'embedding model unavailable' }),
      expect.objectContaining({ view: 'application', status: 'failed', errorMessage: 'embedding model unavailable' })
    ]))
  })
})
