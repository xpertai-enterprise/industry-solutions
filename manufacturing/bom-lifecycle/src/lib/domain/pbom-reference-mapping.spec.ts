import { emptySuperBomModel, superBomFeatureSchema, upsertSuperBomFeature } from './super-bom-model'
import { mapReferenceFeatures, type MappedReferenceFeature } from './pbom-reference-mapping'
import { compareObjectFeatures } from './pbom-object-comparison'
import type { FeatureDerivation } from './feature-derivation'
import { compileDocumentPlan, engineeringMatchSchema } from '../document-bom/runtime/engineering'
import { validatePlanReview } from '../document-bom/runtime/plan-review'
import type { PlanReviewRecord } from '../document-bom/runtime/plan-review-contracts'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))

const pair: FeatureDerivation = { id: 'rotation-plate', name: '汽车电机方向映射', kind: 'value_mapping', bidirectional: true,
  sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', active: true, mappings: [{ from: '双', to: '双向' }], rationale: '汽车电机双向旋转对应双向标识', evidenceIds: ['auto-design'] }
function fixture(rules: FeatureDerivation[] = [pair]) {
  const model = emptySuperBomModel()
  model.requirementCategories = [{ code: 'auto', name: '汽车电驱', position: 0, evidenceIds: [] }]
  for (const key of ['rotation', 'plate', 'horsepower', 'power', 'market']) upsertSuperBomFeature(model, superBomFeatureSchema.parse({
    key, name: key, revision: 1, categoryKey: 'auto', requirementCategoryCode: 'auto', definitionRef: key, definitionRevision: 1,
    ownerKind: 'root', ownerRef: 'root', valueType: 'string', purposes: ['configuration_input'], ...(key === 'power' ? { unit: 'kW' } : {})
  }))
  const reference = structuredClone(model)
  model.featureDerivations = structuredClone(rules)
  return { model, reference }
}
const fact = (featureKey: string, normalizedValue: string, unit?: string): MappedReferenceFeature => ({ featureKey, featureName: featureKey, normalizedValue, ...(unit ? { unit } : {}), referenceEvidence: `汽车电机资料：${featureKey}=${normalizedValue}` })

it('applies the frozen case glossary to reference derivation without rewriting facts or rules', () => {
  const { model, reference } = fixture()
  model.terminology = [{ canonicalTerm: '双向', aliases: ['双'] }]
  reference.terminology = [{ canonicalTerm: '单向', aliases: ['双'] }]
  const raw = [fact('rotation', '双向')], before = JSON.stringify({ model, reference, raw })
  const result = mapReferenceFeatures(model, reference, raw)
  expect(result.find(f => f.featureKey === 'plate')).toMatchObject({ normalizedValue: '双向', referenceMappings: [{ status: 'derived', inputs: [{ value: '双向', evidence: raw[0].referenceEvidence }] }] })
  expect(compareObjectFeatures(model, [{ featureKey: 'plate', value: '双向' }], result, [], [], reference).find(r => r.featureKey === 'plate')?.status).toBe('matched')
  expect(mapReferenceFeatures(model, reference, [...raw, fact('plate', '双向')]).every(f => !f.referenceMappings)).toBe(true)
  expect(JSON.stringify({ model, reference, raw })).toBe(before)
})

it.each([
  ['rotation', '双', 'plate', '双向'], ['plate', '双向', 'rotation', '双']
])('maps reference %s in either direction with frozen rule and source evidence', (key, value, target, expected) => {
  const { model, reference } = fixture(), raw = [fact(key, value)]
  const before = JSON.stringify({ model, reference, raw })
  const result = mapReferenceFeatures(model, reference, raw)
  expect(result.find(f => f.featureKey === target)).toMatchObject({ normalizedValue: expected, referenceMappings: [{ status: 'derived', sourceFeatureKey: key, targetFeatureKey: target,
    rule: pair, inputs: [{ featureKey: key, value, evidence: raw[0].referenceEvidence }], proposedValue: expected }] })
  expect(JSON.stringify({ model, reference, raw })).toBe(before)
  expect(result.find(f => f.featureKey === key)?.referenceMappings).toBeUndefined()
})

it('does not guess unconfigured values, invert ambiguous pairs or use generated inputs', () => {
  const { model, reference } = fixture()
  expect(mapReferenceFeatures(model, reference, [fact('rotation', '单')]).find(f => f.featureKey === 'plate')).toMatchObject({ normalizedValue: null, referenceMappings: [{ status: 'unmapped' }] })
  model.featureDerivations = [{ ...pair, mappings: [{ from: '双', to: '双向' }, { from: '正反', to: '双向' }] }]
  expect(mapReferenceFeatures(model, reference, [fact('plate', '双向')]).find(f => f.featureKey === 'rotation')).toMatchObject({ normalizedValue: null, referenceMappings: [{ status: 'ambiguous' }] })
  const generated = mapReferenceFeatures(model, reference, [fact('rotation', '双')]).filter(f => f.featureKey === 'plate')
  expect(mapReferenceFeatures(model, reference, generated)).toEqual([])
  expect(mapReferenceFeatures(model, reference, [])).toEqual([])
})

it('retains existing conflicts instead of improving the match score', () => {
  const { model, reference } = fixture(), raw = [fact('rotation', '双'), fact('plate', '单向')]
  const mapped = mapReferenceFeatures(model, reference, raw)
  expect(mapped.find(f => f.featureKey === 'plate')).toMatchObject({ normalizedValue: '单向', referenceMappings: [{ status: 'value_conflict', proposedValue: '双向' }] })
  const rows = compareObjectFeatures(model, [{ featureKey: 'plate', value: '单向' }], mapped, [], [], reference)
  expect(rows.find(r => r.featureKey === 'plate')).toMatchObject({ status: 'reference_mapping_unresolved', referenceValue: '单向' })
  expect(mapReferenceFeatures(model, reference, [fact('rotation', '双'), fact('plate', '双向')]).every(f => !f.referenceMappings)).toBe(true)
  expect(mapReferenceFeatures(model, reference, [fact('rotation', '双'), fact('rotation', '单')]).find(f => f.featureKey === 'plate')).toMatchObject({ normalizedValue: null, referenceMappings: [{ status: 'source_conflict' }] })
})

it('checks reference conditions and feature contracts without borrowing product values', () => {
  const { model, reference } = fixture([{ ...pair, applicability: { all: [{ featureKey: 'market', operator: 'eq', value: 'auto' }] } }])
  const raw = [fact('rotation', '双')]
  expect(mapReferenceFeatures(model, reference, raw).find(f => f.featureKey === 'plate')).toMatchObject({ referenceMappings: [{ status: 'condition_unresolved' }] })
  expect(mapReferenceFeatures(model, reference, [...raw, fact('market', 'auto')]).find(f => f.featureKey === 'plate')).toMatchObject({ normalizedValue: '双向' })
  expect(mapReferenceFeatures(model, reference, [...raw, fact('market', 'other')]).some(f => f.featureKey === 'plate')).toBe(false)
  reference.featureAssignments.find(f => f.key === 'rotation')!.definitionRevision = 2
  reference.featureDefinitions.find(f => f.key === 'rotation')!.revision = 2
  expect(mapReferenceFeatures(model, reference, [...raw, fact('market', 'auto')]).find(f => f.featureKey === 'plate')).toMatchObject({ normalizedValue: null, referenceMappings: [{ status: 'contract_mismatch' }] })
  expect(mapReferenceFeatures(model, undefined, raw).find(f => f.featureKey === 'plate')).toMatchObject({ normalizedValue: null, referenceMappings: [{ status: 'contract_mismatch' }] })
})

it.each([
  ['hp', 0.7456999], ['PS', 0.7354988]
])('converts explicit %s in both directions and checks the actual reference unit', (unit, factor) => {
  const rule: FeatureDerivation = { id: 'power-conversion', name: '汽车电机功率换算', kind: 'numeric_mapping', bidirectional: true,
    sourceAssignmentRef: 'horsepower', targetAssignmentRef: 'power', sourceUnit: unit, targetUnit: 'kW', factor, offset: 0,
    decimals: 2, reverseDecimals: 2, active: true, rationale: '按明确单位换算汽车电机功率', evidenceIds: [] }
  const { model, reference } = fixture([rule])
  const kw = String(Number((100 * factor).toFixed(2)))
  expect(mapReferenceFeatures(model, reference, [fact('horsepower', '100', unit)]).find(f => f.featureKey === 'power')).toMatchObject({ normalizedValue: kw, unit: 'kW' })
  expect(mapReferenceFeatures(model, reference, [fact('power', String(100 * factor), 'kW')]).find(f => f.featureKey === 'horsepower')).toMatchObject({ normalizedValue: '100', unit })
  const numericFact = { ...fact('power', '', 'kW'), normalizedValue: 100 * factor }
  const mappedNumber = mapReferenceFeatures(model, reference, [numericFact])
  expect(mappedNumber.find(f => f.featureKey === 'horsepower')).toMatchObject({ normalizedValue: '100', unit })
  expect(mappedNumber.find(f => f.featureKey === 'power')).toEqual(numericFact)
  expect(mapReferenceFeatures(model, reference, [fact('power', '74.57', 'W')]).find(f => f.featureKey === 'horsepower')).toMatchObject({ normalizedValue: null, referenceMappings: [{ status: 'invalid_input' }] })
  expect(mapReferenceFeatures(model, reference, [fact('horsepower', '1', unit), fact('power', String(Number(factor.toFixed(2))), 'kW')]).every(f => !f.referenceMappings)).toBe(true)
})

it('keeps inactive and historical one-way behavior', () => {
  const { model, reference } = fixture([{ ...pair, active: false }])
  const raw = [fact('rotation', '双')]
  expect(mapReferenceFeatures(model, reference, raw)).toEqual(raw)
  model.featureDerivations = [{ id: 'legacy', name: '汽车电机旧规则', kind: 'rotation_plate', sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', active: true, mappings: [{ from: '双', to: '双向' }], rationale: '保留汽车电机原有单向规则', evidenceIds: [] }]
  expect(mapReferenceFeatures(model, reference, [fact('plate', '双向')])).toHaveLength(1)
  expect(mapReferenceFeatures(model, reference, raw).find(f => f.featureKey === 'plate')?.normalizedValue).toBe('双向')
  model.featureDerivations.push({ ...model.featureDerivations[0], id: 'legacy-other', sourceAssignmentRef: 'market', mappings: [{ from: 'auto', to: '单向' }] })
  expect(mapReferenceFeatures(model, reference, [...raw, fact('market', 'auto')]).find(f => f.featureKey === 'plate')).toMatchObject({ normalizedValue: null, referenceMappings: [{ status: 'derived' }, { status: 'ambiguous' }] })
})

it('requires a reference-value review for a mapping conflict before plan approval', () => {
  const { model, reference } = fixture(), observations = [{ featureKey: 'plate', value: '双向', confidence: 1, evidence: [] }]
  const values = mapReferenceFeatures(model, reference, [fact('rotation', '双'), fact('plate', '单向')])
  const rows = compareObjectFeatures(model, observations, values, [], [], reference)
  const id = '00000000-0000-4000-8000-000000000001'
  const lines = [{ key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR-001', name: '汽车电驱', quantity: 1, unit: 'SET', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' }]
  const features = values.map(({ featureKey, featureName, normalizedValue, unit, referenceMappings }) => ({ featureKey, featureName, normalizedValue, ...(unit ? { unit } : {}), ...(referenceMappings ? { referenceMappings } : {}) }))
  const match = engineeringMatchSchema.parse({ selectedRootId: id, rootContentHash: 'auto-hash', candidates: [{ id, code: 'AUTO-MOTOR-001', version: '1', score: 0, eligible: true, differences: [], reason: 'reference_data_unresolved', objectComparisons: rows, snapshot: { rootContentHash: 'auto-hash', lines, features } }], lines, features, evaluatedAt: '2026-09-01', algorithm: 'family-feature-structure-v3' })
  expect(compileDocumentPlan(model, observations, [], match).blockers).toContain('reference_mapping_review_required:plate')
  const review: PlanReviewRecord = { id, contextId: id, matchId: id, featuresId: id, featureKey: 'plate', reference: { mode: 'original' }, change: { mode: 'automatic' }, reason: '核实汽车电机标识', reviewedById: id, reviewedAt: '2026-09-01' }
  expect(() => validatePlanReview(model, observations, match, review)).toThrow('参考值与映射规则尚未核实')
  const confirmed = { ...review, reference: { mode: 'known' as const, value: '双向' } }
  expect(compileDocumentPlan(model, observations, [], match, [confirmed])).toMatchObject({ blockers: [], operations: [] })
})

it('does not hide an explicit disagreement behind a pending reference mapping', () => {
  const { model, reference } = fixture()
  const features = mapReferenceFeatures(model, reference, [fact('rotation', '双'), fact('plate', '单向')])
  const rows = compareObjectFeatures(model, [{ featureKey: 'plate', value: '双向' }], features, [], [], reference)
  expect(rows.find(r => r.featureKey === 'plate')).toMatchObject({ status: 'value_mismatch', referenceValue: '单向' })
})
