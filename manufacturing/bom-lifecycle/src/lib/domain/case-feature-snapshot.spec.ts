import { superBomFixture } from '../../../scripts/super-bom-import/model-fixture'
import { buildCaseFeatureProjection } from './case-feature-snapshot'

describe('Case Feature snapshot projection', () => {
  const model = superBomFixture({
    requirementCategories: [{ code: 'electrical_performance', name: '电气性能', position: 100 }, { code: 'product_configuration', name: '产品与配置', position: 200 }],
    features: [{revision: 1, categoryKey: 'electrical_performance', purposes: ['display'], definitionRef: 'rated_power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
      key: 'rated_power', name: '额定功率', requirementCategoryCode: 'electrical_performance', valueType: 'number' as const, required: true, position: 0, options: [],
      matchPolicy: { mode: 'exact' as const, requiredForMatch: true, weight: 3, missingPolicy: 'block' as const }
    }, {revision: 1, categoryKey: 'product_configuration', purposes: ['display'], definitionRef: 'platform', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
      key: 'platform', name: '平台', requirementCategoryCode: 'product_configuration', valueType: 'enum' as const, required: true, position: 1,
      options: [{ value: 'S46' }],
      matchPolicy: { mode: 'exact' as const, requiredForMatch: true, weight: 2, missingPolicy: 'block' as const }
    }],
    featureBindings: [], nodes: [], rules: []
  })

  it('projects confirmed Requirements and keeps required gaps explicit', () => {
    const result = buildCaseFeatureProjection(model, [{
      id: 'req-1', scopeId: 'line-01', requirementKey: 'rated_power', normalizedValue: 315,
      unit: 'kW', status: 'confirmed', confidence: 0.96, confidenceBand: 'high', evidenceCount: 2
    }])
    expect(result).toMatchObject({ featureCount: 2, confirmedCount: 1, missingRequiredForMatchCount: 1 })
    expect(result.items.find((item) => item.featureKey === 'rated_power')).toMatchObject({
      scopeId: 'line-01', status: 'confirmed', normalizedValue: 315, requirementIds: ['req-1'], evidenceCount: 2
    })
    expect(result.items.find((item) => item.featureKey === 'platform')).toMatchObject({ status: 'missing', normalizedValue: null })
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'required_match_feature_missing', target: 'line-01:platform' }))
    expect(result.contentHash).toHaveLength(64)
  })

  it('marks a confirmed value outside the published code set as invalid', () => {
    const result = buildCaseFeatureProjection(model, [{
      id: 'req-2', scopeId: 'case', requirementKey: 'platform', normalizedValue: 'UNKNOWN',
      status: 'confirmed', evidenceCount: 1
    }])
    expect(result.items.find((item) => item.featureKey === 'platform')?.status).toBe('invalid')
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'feature_value_invalid', target: 'case:platform' }))
  })
})
