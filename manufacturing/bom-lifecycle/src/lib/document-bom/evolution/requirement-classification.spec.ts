jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { emptySuperBomModel, upsertSuperBomFeature } from '../../domain/super-bom-model'
import { superBomFeatureSchema } from '../../domain/super-bom-characteristics'
import { featureGapSchema } from './contracts'
import { classifyFeatureGap } from './feature-candidate'
import { assertDiscoveredRequirement } from './requirement-classification'

const detail = { subject: '汽车电机涂装', condition: '适用于合同全部汽车电机', applicability: 'applies' as const,
  strength: 'mandatory' as const, relation: 'standalone' as const, relatedClause: '合同涂装条款', constraint: '外壳为蓝色', unresolved: [] }
const gap = featureGapSchema.parse({ label: '汽车电机涂装颜色', category: 'new_feature', value: '蓝色', explanation: '合同规定汽车电机外壳颜色',
  evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'color', quote: '全部汽车电机外壳为蓝色' }] })

it.each(['new_feature', 'business_info', 'structure_change'] as const)('keeps a clear %s in the same channel with or without qualification details', category => {
  const input = { ...gap, category }
  const classified = classifyFeatureGap(emptySuperBomModel(), { ...input, detail })
  expect(classified.category).toBe(classifyFeatureGap(emptySuperBomModel(), input).category)
  expect(classified.detail).toEqual(detail)
})

it.each([{ ...detail, applicability: 'unknown' as const }, { ...detail, unresolved: ['尚未明确适用车型'] }])('requires clarification when applicability or a question is unresolved', qualification => {
  expect(classifyFeatureGap(emptySuperBomModel(), { ...gap, detail: qualification }).category).toBe('clarification')
})

it('uses the same model-based enum, alias and unit rules for qualified requirements', () => {
  const model = emptySuperBomModel()
  upsertSuperBomFeature(model, superBomFeatureSchema.parse({ revision: 1, definitionRevision: 1, definitionRef: 'paint_color', key: 'paint_color',
    name: gap.label, aliases: ['汽车电机外壳颜色'], categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'],
    valueType: 'enum', options: [{ value: '白色' }], ownerKind: 'root', ownerRef: 'root' }))
  expect(classifyFeatureGap(model, { ...gap, detail })).toMatchObject({ category: 'enum_extension', featureKey: 'paint_color' })
  expect(classifyFeatureGap(model, { ...gap, value: '白色', detail })).toMatchObject({ category: 'alias', featureKey: 'paint_color' })
  expect(classifyFeatureGap(model, { ...gap, category: 'structure_change', detail }).category).toBe('structure_change')
  expect(classifyFeatureGap(model, { ...gap, category: 'business_info', detail }).category).toBe('business_info')
})

it('requires a concrete discovery category for a fully understood clause while retaining genuine uncertainty', () => {
  expect(() => assertDiscoveredRequirement({ ...gap, category: 'clarification', detail })).toThrow('没有未决问题')
  expect(() => assertDiscoveredRequirement({ ...gap, category: 'clarification', detail: { ...detail, unresolved: ['尚未确认适用车型'] } })).not.toThrow()
  expect(() => assertDiscoveredRequirement({ ...gap, category: 'clarification', value: null, detail })).not.toThrow()
  expect(() => assertDiscoveredRequirement({ ...gap, category: 'business_info', detail })).not.toThrow()
})
