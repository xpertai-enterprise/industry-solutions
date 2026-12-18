import { CanonicalMaterialService, mergeCanonicalProfile } from './canonical-material.service'

describe('CanonicalMaterialService exact identity safety', () => {
  it('does not auto-resolve a material number mapped to different Canonical Materials across sources', async () => {
    const materialRepository = { findOne: jest.fn(), find: jest.fn(async () => []) }
    const identifierRepository = {
      find: jest.fn(async () => [
        { materialMasterId: 'canonical-a' },
        { materialMasterId: 'canonical-b' }
      ])
    }
    const service = new CanonicalMaterialService(
      materialRepository as never,
      identifierRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )

    await expect(service.resolveExact({ tenantId: 'tenant-1', organizationId: 'org-1' }, { materialNo: '10001' }))
      .resolves.toBeNull()
    expect(materialRepository.findOne).not.toHaveBeenCalled()
  })

  it('resolves a source-scoped approved identity when it points to exactly one Canonical Material', async () => {
    const material = { id: 'canonical-a', governanceStatus: 'published' }
    const materialRepository = { findOne: jest.fn(async () => material), find: jest.fn(async () => []) }
    const identifierRepository = { find: jest.fn(async () => [{ materialMasterId: 'canonical-a' }]) }
    const service = new CanonicalMaterialService(
      materialRepository as never,
      identifierRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    )

    await expect(service.resolveExact({}, { materialNo: '10001', sourceSystemId: 'source-a' })).resolves.toBe(material)
    expect(identifierRepository.find).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ sourceSystemId: 'source-a' })
    }))
  })

  it('enriches an existing Canonical profile without deleting prior identifiers or attributes', () => {
    const merged = mergeCanonicalProfile({
      material: {
        materialNo: 'MOTOR-001',
        materialName: '电机',
        primaryCategoryCode: 'ASSEMBLY.SUBASSEMBLY',
        materialKind: 'semi_finished',
        baseUnitCode: 'PC',
        aliases: ['马达'],
        classificationAssignments: []
      },
      identifiers: [{
        materialMasterId: 'canonical-1',
        type: 'drawing_no',
        value: 'DRAWING-001',
        normalizedValue: 'DRAWING001',
        primary: false,
        status: 'approved'
      }],
      attributes: [{
        materialMasterId: 'canonical-1',
        attributeDefinitionId: 'attribute-voltage',
        attributeCode: 'voltage',
        valueKind: 'number',
        normalizedValue: { kind: 'number', value: 220, unitCode: 'V' },
        evidenceIds: [],
        confidence: 1,
        revision: 1
      }]
    } as never, {
      canonicalName: '永磁直流电机',
      primaryCategoryCode: 'motor_assembly_bom',
      model: 'Z4-310',
      identifiers: [{ type: 'material_no', value: 'SOURCE-MOTOR-001', sourceSystemId: 'drawing-source' }],
      attributes: [
        { attributeCode: 'voltage', value: { kind: 'number', value: 310, unitCode: 'V' } },
        { attributeCode: 'power', value: { kind: 'number', value: 310, unitCode: 'W' } }
      ]
    })

    expect(merged).toMatchObject({
      materialNo: 'MOTOR-001',
      canonicalName: '永磁直流电机',
      primaryCategoryCode: 'motor_assembly_bom',
      baseUnitCode: 'PC',
      drawingNo: 'DRAWING-001',
      model: 'Z4-310'
    })
    expect(merged.identifiers).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'drawing_no', value: 'DRAWING-001' }),
      expect.objectContaining({ type: 'material_no', value: 'SOURCE-MOTOR-001', sourceSystemId: 'drawing-source' })
    ]))
    expect(merged.attributes).toEqual(expect.arrayContaining([
      expect.objectContaining({ attributeCode: 'voltage', value: { kind: 'number', value: 310, unitCode: 'V' } }),
      expect.objectContaining({ attributeCode: 'power', value: { kind: 'number', value: 310, unitCode: 'W' } })
    ]))
  })
})
