import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { compareObjectFeatures } from '../../domain/pbom-object-comparison'
import { buildConfigurationProjection } from '../../domain/configuration-projection'
import { compileDocumentPlan, type EngineeringMatch } from './engineering'
import type { PlanReviewRecord } from './plan-review-contracts'
import { effectiveDocumentPlan } from './effective-plan'

const model = parseSuperBomModel(superBomFixture({
  requirementCategories: [{ code: 'drive', name: '汽车电驱' }],
  features: ['power', 'direction', 'outlet', 'thermal'].map(key => ({ key, name: key, valueType: 'string', ownerKind: 'root', ownerRef: 'root', requirementCategoryCode: 'drive', revision: 1, definitionRef: key, definitionRevision: 1, categoryKey: 'drive', purposes: ['display'] })),
  terminology: [{ canonicalTerm: '双向', aliases: ['双'] }, { canonicalTerm: '顶部右出线', aliases: ['顶右'] }],
  nodes: [], rules: [], featureBindings: []
}))
const evidence = [{ sourceId: '00000000-0000-4000-8000-000000000001', sourceRevision: '1', chunkId: 'auto-drive', quote: '汽车驱动电机要求' }]
const observations = [
  { featureKey: 'power', value: '11', unit: 'kW', confidence: 1, evidence },
  { featureKey: 'direction', value: '双向', confidence: 1, evidence },
  { featureKey: 'outlet', value: '顶部右出线', confidence: 1, evidence },
  { featureKey: 'thermal', value: '155(F)', confidence: 1, evidence }
]
const match: EngineeringMatch = {
  selectedRootId: '00000000-0000-4000-8000-000000000002', rootContentHash: 'auto-reference', evaluatedAt: '2026-09-29', algorithm: 'feature-contract-v1', candidates: [],
  features: [{ featureKey: 'power', featureName: 'power', normalizedValue: 11, unit: 'kW' }, { featureKey: 'direction', featureName: 'direction', normalizedValue: '双' }, { featureKey: 'outlet', featureName: 'outlet', normalizedValue: '顶右' }, { featureKey: 'thermal', featureName: 'thermal', normalizedValue: '１５５（Ｆ）' }],
  lines: [{ key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR', name: '汽车驱动电机', quantity: 1, unit: 'EA', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' }]
}
const review: PlanReviewRecord = { id: evidence[0].sourceId, contextId: evidence[0].sourceId, matchId: match.selectedRootId!, featuresId: evidence[0].sourceId, featureKey: 'power', reference: { mode: 'original' }, change: { mode: 'root_attribute' }, reason: '已核对汽车电机要求', reviewedById: evidence[0].sourceId, reviewedAt: '2026-09-29' }

it('agrees with reference matching on scalar formats and governed aliases without changing evidence', () => {
  expect(compareObjectFeatures(model, observations, match.features, [], [], model).every(row => row.status === 'matched')).toBe(true)
  const before = JSON.stringify({ model, observations, match })
  const plan = compileDocumentPlan(model, observations, [], match)
  expect(plan.blockers).toEqual([])
  expect(plan.operations).toEqual([])
  expect(JSON.stringify({ model, observations, match })).toBe(before)
  const projection = buildConfigurationProjection({ superBomModel: model, pbomFeatures: match.features, pbomNodes: [], caseFeatures: observations.map(o => ({ featureKey: o.featureKey, featureName: o.featureKey, normalizedValue: o.value, confidence: 1, requiredForMatch: false, requirementIds: [], evidenceCount: 1 })) })
  expect(projection.differences).toEqual([])
})

it('retains the human audit record without generating a no-op attribute update', () => {
  const plan = compileDocumentPlan(model, observations, [], match, [review])
  expect(plan.operations).toEqual([])
  expect(plan.reviews).toEqual([review])
})

it('preserves missing-unit checks, unknown references and real value changes', () => {
  const changed = observations.map(o => o.featureKey === 'power' ? { ...o, value: '12' } : o)
  const plan = compileDocumentPlan(model, changed, [], match)
  expect(plan.operations.map(o => o.featureKey)).toEqual(['power'])
  const missingUnit = { ...match, features: match.features.map(({ unit, ...f }) => f) }
  expect(compileDocumentPlan(model, observations, [], missingUnit, [review]).blockers).toContain('reference_unit_mismatch:power')
  expect(compileDocumentPlan(model, observations, [], { ...match, features: [] }).blockers).toContain('reference_feature_unknown:power')
})

it('does not treat undeclared aliases or mixed source fields as equivalent', () => {
  const changed = observations.map(o => o.featureKey === 'direction' ? { ...o, value: '双向制动' } : o.featureKey === 'thermal' ? { ...o, value: '155(F) SKF' } : o)
  expect(compileDocumentPlan(model, changed, [], match).operations.map(o => o.featureKey).sort()).toEqual(['direction', 'thermal'])
})

it('filters historical no-op operations while retaining real structural actions and immutable audit data', () => {
  const base = { id: 'old', targetNodeKey: 'root', featureKey: 'power', oldValue: 11, newValue: '11', status: 'pending' as const, origin: 'feature_delta' as const, evidence }
  const stored = { operations: [{ ...base, type: 'update_root_attribute' as const }, { ...base, id: 'component', type: 'update_component_attribute' as const }, { ...base, id: 'structure', type: 'replace_component' as const, materialName: '汽车电机新部件' }, { ...base, id: 'unknown', type: 'update_root_attribute' as const, oldValue: null }], blockers: ['reference_unit_mismatch:power'], evaluationComplete: false, reviews: [review] }
  const before = JSON.stringify(stored)
  const effective = effectiveDocumentPlan(model, stored)
  expect(effective.operations.map(o => o.id)).toEqual(['structure', 'unknown'])
  expect(effective.blockers).toEqual(stored.blockers)
  expect(effective.reviews).toEqual([review])
  expect(JSON.stringify(stored)).toBe(before)
})
