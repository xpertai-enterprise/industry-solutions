import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { projectStudioFeatureGroups } from './studio-feature-groups'
import type { DocumentFeatureObservation } from './contracts'

const model = () => parseSuperBomModel(superBomFixture({
  requirementCategories: [{ code: 'b', name: '配置要求', position: 20 }, { code: 'a', name: '性能要求', position: 10 }],
  features: [
    {revision: 1, categoryKey: 'a', purposes: ['display'], definitionRef: 'voltage', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'voltage', name: '额定电压', requirementCategoryCode: 'a', valueType: 'number', unit: 'V', position: 2, required: true },
    {revision: 1, categoryKey: 'b', purposes: ['display'], definitionRef: 'enabled', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'enabled', name: '辅助功能', requirementCategoryCode: 'b', valueType: 'boolean' },
    {revision: 1, categoryKey: 'a', purposes: ['display'], definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'power', name: '额定功率', requirementCategoryCode: 'a', valueType: 'number', unit: 'kW', position: 1, matchPolicy: { requiredForMatch: true } }
  ], nodes: [], featureBindings: [], rules: []
}))
const observation = (featureKey: string, value: DocumentFeatureObservation['value'], unit?: string): DocumentFeatureObservation => ({
  featureKey, value, unit, confidence: 1, evidence: [{ sourceId: 'source-001', sourceRevision: 'r1', chunkId: 'c1', quote: '汽车产品参数' }]
})

it('projects the complete frozen contract even before extraction, preserving category and field order', () => {
  const result = projectStudioFeatureGroups(model(), [])
  expect(result.map((group) => group.code)).toEqual(['a', 'b'])
  expect(result[0].name).toEqual({ en_US: '性能要求', zh_Hans: '性能要求' })
  expect(result[0].fields.map((field) => field.key)).toEqual(['power', 'voltage'])
  expect(result[0].fields.every((field) => field.required && field.issues.includes('required_feature_missing'))).toBe(true)
  expect(result[1].fields[0].issues).toEqual([])
})

it('uses real engineering diagnostics for conflicting, invalid and missing values without changing the model', () => {
  const frozen = model(); const before = JSON.stringify(frozen)
  const result = projectStudioFeatureGroups(frozen, [observation('voltage', 400, 'V'), observation('voltage', 800, 'V'), observation('enabled', 'yes')])
  expect(result[0].fields.find((field) => field.key === 'voltage')!.issues).toContain('feature_conflict')
  expect(result[1].fields[0].issues).toContain('feature_boolean_required')
  expect(JSON.stringify(frozen)).toBe(before)
})

it('never merges separate categories by similar names or leaks another product’s definitions', () => {
  const frozen = model(); frozen.requirementCategories[0].name = '配置要求'; frozen.requirementCategories[1].name = '配置要求'
  expect(projectStudioFeatureGroups(frozen, [])).toHaveLength(2)
  const another = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'body', name: '车身要求' }], features: [{revision: 1, categoryKey: 'body', purposes: ['display'], definitionRef: 'finish', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'finish', name: '表面处理', requirementCategoryCode: 'body', valueType: 'string' }], nodes: [], rules: [] }))
  expect(projectStudioFeatureGroups(another, []).flatMap((group) => group.fields.map((field) => field.key))).toEqual(['finish'])
  expect(projectStudioFeatureGroups(undefined, [])).toEqual([])
})

it('keeps unclassified and out-of-contract observations visible without inventing group labels', () => {
  const frozen = model(); frozen.featureDefinitions[0].requirementCategoryCode = 'unavailable'
  const result = projectStudioFeatureGroups(frozen, [observation('unmapped', 'x'), observation('unmapped', 'y')])
  const fallback = result.find((group) => group.code === null)!
  expect(fallback.name).toBeNull()
  expect(fallback.fields.map((field) => field.key)).toEqual(['voltage', 'unmapped'])
  expect(fallback.fields[1].issues).toEqual(['feature_not_in_contract'])
})
