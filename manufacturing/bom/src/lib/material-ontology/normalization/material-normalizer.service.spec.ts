import { MaterialNormalizerService } from './material-normalizer.service'
import { MaterialOntologyValidatorService } from './material-ontology-validator.service'
import { UnitNormalizerService } from './unit-normalizer.service'

describe('material enum normalization and validation', () => {
  const context = {
    release: { version: '1.0.0' },
    categories: [
      { id: 'ring', code: 'MECHANICAL_COMPONENT.RETAINING_RING', nameZh: '挡圈', nameEn: 'Retaining ring', synonyms: ['卡簧'], leaf: true },
      { id: 'bearing', code: 'MECHANICAL_COMPONENT.BEARING', nameZh: '轴承', nameEn: 'Bearing', synonyms: ['滚动轴承'], leaf: true },
      { id: 'board', code: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD', nameZh: '控制板', nameEn: 'Control board', synonyms: ['电控板'], leaf: true },
      { id: 'assembly', code: 'ASSEMBLY.SUBASSEMBLY', nameZh: '半成品组件', nameEn: 'Subassembly', synonyms: ['组件'], leaf: true }
    ],
    attributes: [{
      id: 'surface', code: 'surface_treatment', nameZh: '表面处理', nameEn: 'Surface treatment',
      synonyms: ['表处'], dataType: 'enum', codeSetId: 'surface-set'
    }, {
      id: 'model', code: 'model', nameZh: '型号', nameEn: 'Model', synonyms: [], dataType: 'text'
    }],
    policies: [],
    synonyms: [{ kind: 'enum_value', normalizedTerm: '发黑', targetCode: 'BLACK_OXIDE', attributeScope: 'surface_treatment', priority: 100 }],
    codeSets: [{ id: 'surface-set', code: 'SURFACE_TREATMENT' }],
    codeValues: [{ codeSetId: 'surface-set', code: 'BLACK_OXIDE', labelZh: '发黑', labelEn: 'Black oxide' }]
  }
  const catalog = { getPublishedContext: jest.fn(async () => context) }
  const normalizer = new MaterialNormalizerService(catalog as never, new UnitNormalizerService())
  const validator = new MaterialOntologyValidatorService(catalog as never)

  it('maps a localized enum synonym to its stable ontology code', async () => {
    const result = await normalizer.normalize({}, {
      canonicalName: '开口挡圈',
      primaryCategoryCode: '卡簧',
      attributes: [{ attributeCode: '表处', value: { kind: 'enum', code: '发黑' } }]
    })

    expect(result.draft.primaryCategoryCode).toBe('MECHANICAL_COMPONENT.RETAINING_RING')
    expect(result.draft.attributes?.[0]?.value).toEqual({ kind: 'enum', code: 'BLACK_OXIDE' })
    await expect(validator.validate({}, result.draft)).resolves.toEqual(expect.objectContaining({ valid: true }))
  })

  it('rejects an enum code outside the released code set', async () => {
    const result = await validator.validate({}, {
      canonicalName: '开口挡圈',
      primaryCategoryCode: 'MECHANICAL_COMPONENT.RETAINING_RING',
      attributes: [{ attributeCode: 'surface_treatment', value: { kind: 'enum', code: 'INVENTED' } }]
    })
    expect(result.valid).toBe(false)
    expect(result.errors).toContain('attribute_enum_value_not_found:surface_treatment:INVENTED')
  })

  it('infers a unique leaf category from the normalized material name', async () => {
    const result = await normalizer.normalize({}, {
      canonicalName: '深沟球轴承 6002ZZ'
    })

    expect(result.draft.primaryCategoryCode).toBe('MECHANICAL_COMPONENT.BEARING')
    expect(result.warnings).not.toContain('primary_category_unresolved')
  })

  it('normalizes a control-board price row into category, model, alias and material kind', async () => {
    const result = await normalizer.normalize({}, {
      canonicalName: '控制板组件_ZWF278D57A-VER1',
      materialNo: 'STest0000017',
      baseUnitCode: 'PC'
    })

    expect(result.draft).toMatchObject({
      primaryCategoryCode: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD',
      materialKind: 'purchased_part',
      model: 'ZWF278D57A-VER1',
      aliases: ['控制板组件']
    })
    expect(result.draft.attributes).toContainEqual(expect.objectContaining({
      attributeCode: 'model', value: { kind: 'text', value: 'ZWF278D57A-VER1' }
    }))
  })

  it('uses the enterprise subassembly leaf as a safe governance fallback', async () => {
    const result = await normalizer.normalize({}, { canonicalName: '端盖组件_ZWC088D09A' })
    expect(result.draft.primaryCategoryCode).toBe('ASSEMBLY.SUBASSEMBLY')
  })
})
