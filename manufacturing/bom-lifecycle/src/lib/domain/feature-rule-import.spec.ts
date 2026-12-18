import { prepareFeatureRuleImport } from './feature-rule-import'
import { emptySuperBomModel, getSuperBomFeatures, superBomModelSchema } from './super-bom-model'
import { evaluateFeatureDerivations, type FeatureDerivation } from './feature-derivation'
import { decodeSuperBomModelV3, encodeSuperBomModelV3 } from './super-bom-exchange'

const rule: FeatureDerivation = { id: 'AUTO-POWER', name: '汽车电机功率与马力', kind: 'numeric_mapping', bidirectional: true,
  sourceAssignmentRef: 'power', targetAssignmentRef: 'hp', sourceUnit: 'kW', targetUnit: 'hp', factor: 1000 / 745.6999,
  offset: 0, decimals: 2, reverseDecimals: 2, active: true, rationale: '机械马力标准换算', evidenceIds: [] }
function model(keys: string[]) {
  return superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{ code: 'electrical', name: '电气' }],
    featureDefinitions: keys.map(key => ({ key, name: key, revision: 1, categoryKey: 'electrical', requirementCategoryCode: 'electrical', valueType: 'number', unit: key === 'power' ? 'kW' : 'hp', purposes: ['configuration_input'] })),
    featureAssignments: keys.map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' })) })
}
it.each(['power', 'hp'])('imports either existing endpoint %s and stores a valid complete model', key => {
  const current = model([key]), before = JSON.stringify(current)
  const imported = prepareFeatureRuleImport({ ...current, featureDerivations: [rule] })
  expect(imported.featureAssignments).toHaveLength(2)
  expect(superBomModelSchema.parse(imported)).toEqual(imported)
  expect(imported.featureAssignments.find(a => a.key !== key)).toMatchObject({ required: false, matchPolicy: { missingPolicy: 'ignore', requiredForMatch: false } })
  expect(JSON.stringify(current)).toBe(before)
  const results = evaluateFeatureDerivations([rule], getSuperBomFeatures(imported), [{ featureKey: key, value: key === 'power' ? 11 : 14.75, unit: key === 'power' ? 'kW' : 'hp' }])
  expect(results).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'derived', value: key === 'power' ? 14.75 : 11 })]))
})
it('rejects both missing even when file hints define both, and does not mutate input', () => {
  const raw = { ...model([]), featureDerivations: [rule] }, before = JSON.stringify(raw)
  expect(() => prepareFeatureRuleImport(raw, { features: model(['power', 'hp']).featureDefinitions })).toThrow('两端特征都不存在')
  expect(JSON.stringify(raw)).toBe(before)
})
it('preserves complete models and checks conflicting units', () => {
  const raw = { ...model(['power', 'hp']), featureDerivations: [rule] }
  expect(prepareFeatureRuleImport(raw)).toEqual(superBomModelSchema.parse(raw))
  expect(() => prepareFeatureRuleImport({ ...raw, featureDerivations: [{ ...rule, targetUnit: 'W' }] })).toThrow('单位')
})
it('does not let rule order bootstrap a rule with neither endpoint originally present', () => {
  const next = { ...rule, id: 'AUTO-NEXT', sourceAssignmentRef: 'hp', targetAssignmentRef: 'other', active: false }
  expect(() => prepareFeatureRuleImport({ ...model(['power']), featureDerivations: [rule, next] })).toThrow('两端特征都不存在')
})
it('retains one-way source requirements', () => {
  const legacy: FeatureDerivation = { id: 'AUTO-LEGACY', name: '汽车电机旧功率', kind: 'horsepower_power', sourceAssignmentRef: 'power', targetAssignmentRef: 'hp',
    direction: 'power_to_horsepower', horsepowerUnit: 'hp', powerUnit: 'kW', decimals: 2, active: true, rationale: '旧版单向换算', evidenceIds: [] }
  expect(prepareFeatureRuleImport({ ...model(['power']), featureDerivations: [legacy] }).featureDerivations).toEqual([legacy])
  expect(() => prepareFeatureRuleImport({ ...model(['hp']), featureDerivations: [legacy] })).toThrow('单向规则的来源')
})
it('uses file names, checks evidence content and leaves unrelated evidence out', () => {
  const raw = { ...model(['power']), featureDerivations: [{ ...rule, evidenceIds: ['design'] }] }
  const evidence = { id: 'design', sourceType: 'human' as const, evidenceText: '机械马力工程说明', sourceBlockIds: [] }
  expect(() => prepareFeatureRuleImport(raw)).toThrow('不存在的证据')
  const imported = prepareFeatureRuleImport(raw, { features: [{ key: 'hp', name: '马力', valueType: 'number', unit: 'hp' }], evidence: [evidence, { ...evidence, id: 'unrelated' }] })
  expect(imported.featureDefinitions.find(d => d.key === 'hp')?.name).toBe('马力')
  expect(imported.sourceEvidence).toHaveLength(1)
  expect(() => prepareFeatureRuleImport(imported, { evidence: [{ ...evidence, evidenceText: '不同依据' }] })).toThrow('内容冲突')
})
it.each(['power', 'hp'])('validates the SBOM decoder with only %s, and still roundtrips', key => {
  const exchange = { ...encodeSuperBomModelV3(model([key])), featureDerivations: [rule] }
  const imported = decodeSuperBomModelV3(exchange)
  expect(imported.featureAssignments).toHaveLength(2)
  expect(decodeSuperBomModelV3(encodeSuperBomModelV3(imported))).toEqual(imported)
  expect(() => decodeSuperBomModelV3({ ...exchange, features: [], assignmentOrder: [] })).toThrow('两端特征都不存在')
})
