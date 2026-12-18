import { MaterialPriceOntologyService } from './material-price-ontology.service'

describe('MaterialPriceOntologyService', () => {
  it('reuses exact canonical identities and publishes only missing price-row materials', async () => {
    const existing = { id: 'canonical-existing', materialNo: 'MAT-001' }
    const created = { id: 'canonical-created', materialNo: 'MAT-002' }
    const catalog = { ensureBaseline: jest.fn(async () => ({ version: '1.1.0' })) }
    const canonical = {
      resolveExactMany: jest.fn(async () => new Map([['MAT001', existing]])),
      publishDraft: jest.fn(async (_scope, _draft, materialId) => ({
        material: materialId ? existing : created,
        identifiers: [],
        attributes: []
      }))
    }
    const service = new MaterialPriceOntologyService(catalog as never, canonical as never)

    const result = await service.ensureCanonicalMaterials({}, [
      { materialNo: 'MAT-001', description: '已有物料', unit: 'PC' },
      { materialNo: 'MAT-002', description: '控制板组件_ZWF278D57A-VER1', unit: 'PC' }
    ])

    expect(canonical.publishDraft).toHaveBeenCalledWith({}, expect.objectContaining({
      materialNo: 'MAT-002',
      canonicalName: '控制板组件_ZWF278D57A-VER1',
      baseUnitCode: 'PC'
    }))
    expect(canonical.publishDraft).toHaveBeenCalledWith({}, expect.objectContaining({
      materialNo: 'MAT-001'
    }), 'canonical-existing')
    expect(result.canonicalCreatedCount).toBe(1)
    expect(result.canonicalMappedCount).toBe(2)
    expect(result.canonicalByMaterialNo.get('MAT002')).toBe(created)
  })
})
