import { MaterialOntologyProjectorService } from './material-ontology-projector.service'

describe('MaterialOntologyProjectorService', () => {
  it('projects normalized Canonical Materials and identity mappings without quotation data', async () => {
    const materialRepository = repository([{
      id: 'material-1',
      materialNo: 'MAT-001',
      materialName: '开口挡圈',
      specification: 'DIN 6799 6 mm',
      materialKind: 'purchased_part',
      primaryCategoryId: 'category-1',
      primaryCategoryCode: 'MECHANICAL_COMPONENT.RETAINING_RING',
      baseUnitCode: 'PC',
      governanceStatus: 'published',
      canonicalRevision: 2,
      ontologyVersion: '1.1.1',
      normalizedFingerprint: 'fingerprint-1',
      aliases: ['卡簧'],
      classificationAssignments: []
    }])
    const attributeRepository = repository([{
      materialMasterId: 'material-1',
      attributeCode: 'nominal_diameter',
      normalizedValue: { kind: 'number', value: 6, unitCode: 'mm' }
    }])
    const sourceRepository = repository([{
      id: 'source-1',
      sourceSystemId: 'source-system-1',
      sourceObject: 'MARA',
      externalKey: 'MAT-001',
      contentHash: 'source-hash',
      rawRecord: { confidentialFreeText: 'must not be projected' },
      materialMasterId: 'material-1',
      mappingStatus: 'mapped',
      mappingConfidence: 1,
      revision: 1
    }])
    const category = {
      id: 'category-1',
      code: 'MECHANICAL_COMPONENT.RETAINING_RING',
      path: 'MECHANICAL_COMPONENT.RETAINING_RING',
      nameZh: '挡圈',
      nameEn: 'Retaining ring',
      depth: 1,
      leaf: true,
      synonyms: ['卡簧']
    }
    const attribute = {
      id: 'attribute-1',
      code: 'nominal_diameter',
      nameZh: '公称直径',
      nameEn: 'Nominal diameter',
      groupCode: 'physical',
      dataType: 'number',
      dimensionCode: 'length',
      standardUnitCode: 'mm',
      synonyms: ['直径']
    }
    const catalogService = {
      getPublishedContext: jest.fn(async () => ({
        release: { id: 'release-1', version: '1.1.1', contentHash: 'release-hash' },
        categories: [category],
        attributes: [attribute],
        policies: [{
          categoryId: 'category-1',
          attributeDefinitionId: 'attribute-1',
          required: true,
          matchRole: 'hard_filter',
          operator: 'numeric_tolerance',
          weight: 2,
          missingPolicy: 'block',
          embeddingViews: ['specification']
        }],
        synonyms: [],
        codeSets: [],
        codeValues: []
      }))
    }
    const service = new MaterialOntologyProjectorService(
      materialRepository as never,
      attributeRepository as never,
      sourceRepository as never,
      repository([]) as never,
      repository([]) as never,
      catalogService as never,
      {} as never
    )

    const first = await service.buildProjection({ tenantId: 'tenant-1', organizationId: 'org-1' })
    const second = await service.buildProjection({ tenantId: 'tenant-1', organizationId: 'org-1' })
    const canonical = first.request.entities.find((item) => item.entityTypeCode === 'canonical_material')
    const source = first.request.entities.find((item) => item.entityTypeCode === 'source_material_record')

    expect(first.request.sourceVersion).toBe(second.request.sourceVersion)
    expect(first.domainCounts).toEqual({
      canonicalMaterials: 1,
      categories: 1,
      attributeDefinitions: 1,
      sourceRecords: 1,
      identityDecisions: 0,
      priceConditions: 0,
      matchDecisions: 0
    })
    expect(canonical).toMatchObject({
      externalKey: 'material-1',
      aliases: ['卡簧'],
      attributes: {
        material_no: 'MAT-001',
        canonical_name: '开口挡圈',
        nominal_diameter: 6
      }
    })
    expect(source?.attributes).not.toHaveProperty('rawRecord')
    expect(JSON.stringify(first.request)).not.toContain('must not be projected')
    expect(first.request.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ relationTypeCode: 'classified_as' }),
      expect.objectContaining({ relationTypeCode: 'governs_attribute' }),
      expect.objectContaining({ relationTypeCode: 'represents' })
    ]))
    expect(first.request.relations).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ relationTypeCode: 'priced_by' })
    ]))
  })
})

function repository(items: unknown[]) {
  return { find: jest.fn(async () => items) }
}
