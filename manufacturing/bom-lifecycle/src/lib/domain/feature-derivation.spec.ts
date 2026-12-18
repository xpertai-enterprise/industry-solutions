import { emptySuperBomModel, getSuperBomFeatures, superBomModelSchema } from './super-bom-model'
import { decodeSuperBomModelV3, encodeSuperBomModelV3 } from './super-bom-exchange'
import { evaluateFeatureDerivations, featureDerivationSchema, type FeatureDerivation } from './feature-derivation'

const rotation: FeatureDerivation = { id: 'rotation-plate', name: '汽车电机方向牌', kind: 'rotation_plate', sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', active: true, mappings: [{ from: '双', to: '双向' }, { from: '顺时针', to: '顺时针' }], rationale: '汽车电机标识设计依据', evidenceIds: [] }
const power: FeatureDerivation = { id: 'horsepower-power', name: '汽车电机功率', kind: 'horsepower_power', sourceAssignmentRef: 'horsepower', targetAssignmentRef: 'power', direction: 'horsepower_to_power', horsepowerUnit: 'PS', powerUnit: 'kW', decimals: 3, active: true, rationale: '采用 NIST 单位换算系数', evidenceIds: [] }
function model(rules: FeatureDerivation[] = [rotation, power]) {
  return superBomModelSchema.parse({ ...emptySuperBomModel(), requirementCategories: [{ code: 'motor', name: '汽车电机' }],
    featureDefinitions: ['rotation', 'plate', 'horsepower', 'power'].map(key => ({ key, name: key, revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', valueType: 'string', purposes: ['configuration_input'], ...(key === 'power' ? { unit: 'kW' } : {}) })),
    featureAssignments: ['rotation', 'plate', 'horsepower', 'power'].map(key => ({ key, definitionRef: key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' })), featureDerivations: rules })
}
const evaluate = (rules: FeatureDerivation[], value: string | number, unit?: string) => evaluateFeatureDerivations(rules, getSuperBomFeatures(model(rules)), [{ featureKey: rules[0].sourceAssignmentRef, value, ...(unit ? { unit } : {}) }])[0]

it('keeps old model serialization unchanged and roundtrips optional rules through V3', () => {
  const old = emptySuperBomModel()
  expect(old).not.toHaveProperty('featureDerivations')
  expect(encodeSuperBomModelV3(old)).not.toHaveProperty('featureDerivations')
  expect(decodeSuperBomModelV3(encodeSuperBomModelV3(model()))).toEqual(model())
})
it('maps explicit rotation values only and never chains inferred values', () => {
  expect(evaluate([rotation], '双')).toMatchObject({ status: 'derived', value: '双向' })
  expect(evaluate([rotation], '双向')).toMatchObject({ status: 'unmapped' })
  const features = getSuperBomFeatures(model())
  expect(evaluateFeatureDerivations([rotation], features, [{ featureKey: 'rotation', value: '双', derivation: {} }])[0].status).toBe('source_missing')
  expect(evaluateFeatureDerivations([rotation], features, [{ featureKey: 'rotation', value: '双' }, { featureKey: 'rotation', value: '顺时针' }])[0].status).toBe('source_conflict')
})
it('converts both directions, preserves numeric text and requires the horsepower system', () => {
  expect(evaluate([power], '100')).toMatchObject({ status: 'derived', value: '73.55', unit: 'kW' })
  expect(evaluate([{ ...power, horsepowerUnit: 'hp' }], '100', 'hp')).toMatchObject({ status: 'derived', value: '74.57' })
  const reverse = { ...power, direction: 'power_to_horsepower' as const, sourceAssignmentRef: 'power', targetAssignmentRef: 'horsepower' }
  expect(evaluate([reverse], '73.54988', 'kW')).toMatchObject({ status: 'derived', value: '100', unit: 'PS' })
  expect(featureDerivationSchema.safeParse({ ...power, horsepowerUnit: undefined }).success).toBe(false)
  for (const value of ['S1', '100 kW', '', -1, 0]) expect(evaluate([power], value).status).not.toBe('derived')
  expect(evaluate([power], '100', 'hp').status).toBe('invalid_input')
})
it('handles numeric targets, precision and target constraints', () => {
  const m = model([power]); m.featureDefinitions.find(f => f.key === 'power')!.valueType = 'number'
  const inputs = [{ featureKey: 'horsepower', value: '100' }]
  expect(evaluateFeatureDerivations([power], getSuperBomFeatures(m), inputs)[0]).toMatchObject({ value: 73.55 })
  m.featureAssignments.find(f => f.key === 'power')!.valueConstraint = { maximum: 50 }
  expect(evaluateFeatureDerivations([power], getSuperBomFeatures(m), inputs)[0].status).toBe('invalid_output')
})
it('evaluates explicit conditions and leaves missing or conflicting conditions unresolved', () => {
  const rule = { ...rotation, applicability: { all: [{ featureKey: 'power', operator: 'eq' as const, value: '100' }] } }
  const features = getSuperBomFeatures(model([rule])), input = { featureKey: 'rotation', value: '双' }
  expect(evaluateFeatureDerivations([rule], features, [input])[0].status).toBe('condition_unresolved')
  expect(evaluateFeatureDerivations([rule], features, [input, { featureKey: 'power', value: '20' }])[0].status).toBe('inapplicable')
  expect(evaluateFeatureDerivations([rule], features, [input, { featureKey: 'power', value: '100' }])[0].status).toBe('derived')
})
it('rejects dangling references, duplicate mappings, incompatible units, absent evidence, chains and cycles', () => {
  const invalid: FeatureDerivation[][] = [
    [{ ...rotation, targetAssignmentRef: 'missing' }], [rotation, rotation],
    [{ ...rotation, mappings: [{ from: '双', to: '双向' }, { from: '双', to: '顺时针' }] }],
    [{ ...power, powerUnit: 'W' }], [{ ...rotation, evidenceIds: ['missing'] }],
    [rotation, { ...rotation, id: 'reverse', sourceAssignmentRef: 'plate', targetAssignmentRef: 'rotation' }],
    [power, { ...rotation, applicability: { all: [{ featureKey: 'power', operator: 'exists' }] } }]
  ]
  for (const rules of invalid) expect(() => model(rules)).toThrow()
})

const pair = () => featureDerivationSchema.parse({ ...rotation, kind: 'value_mapping', bidirectional: true })
it('uses either independent side of one bidirectional mapping and detects consistent pairs', () => {
  const rule = pair(), features = getSuperBomFeatures(model([rule]))
  const run = (inputs: { featureKey: string; value: string; derivation?: object }[]) => evaluateFeatureDerivations([rule], features, inputs)
  expect(run([{ featureKey: 'plate', value: '双向' }])).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'derived', targetFeatureKey: 'rotation', value: '双' })]))
  expect(run([{ featureKey: 'rotation', value: '双' }, { featureKey: 'plate', value: '双向' }]).map(r => r.status)).toEqual(['consistent', 'consistent'])
  expect(run([{ featureKey: 'plate', value: '双向', derivation: {} }]).every(r => r.status === 'source_missing')).toBe(true)
})
it('leaves ambiguous reverse mappings and unknown values unresolved', () => {
  const rule = featureDerivationSchema.parse({ ...pair(), mappings: [{ from: '左', to: '单向' }, { from: '右', to: '单向' }] })
  const features = getSuperBomFeatures(model([rule]))
  expect(evaluateFeatureDerivations([rule], features, [{ featureKey: 'plate', value: '单向' }])).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'ambiguous', targetFeatureKey: 'rotation' })]))
  expect(evaluateFeatureDerivations([rule], features, [{ featureKey: 'plate', value: '未知' }])).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'unmapped', targetFeatureKey: 'rotation' })]))
})
it('converts a numeric mapping both ways and does not create round-trip rounding conflicts', () => {
  const rule = featureDerivationSchema.parse({ id: 'automotive-power', name: '汽车电机功率换算', kind: 'numeric_mapping', bidirectional: true,
    sourceAssignmentRef: 'horsepower', targetAssignmentRef: 'power', sourceUnit: 'PS', targetUnit: 'kW', factor: 0.7354988, offset: 0,
    decimals: 2, reverseDecimals: 2, active: true, rationale: '明确的功率单位', evidenceIds: [] })
  const features = getSuperBomFeatures(model([rule]))
  expect(evaluateFeatureDerivations([rule], features, [{ featureKey: 'power', value: '73.55', unit: 'kW' }])).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'derived', targetFeatureKey: 'horsepower', value: '100', unit: 'PS' })]))
  expect(evaluateFeatureDerivations([rule], features, [{ featureKey: 'horsepower', value: '1' }, { featureKey: 'power', value: '0.74' }]).map(r => r.status)).toEqual(['consistent', 'consistent'])
  expect(featureDerivationSchema.safeParse({ ...rule, factor: 0 }).success).toBe(false)
  expect(() => model([{ ...rule, factor: 1 }])).toThrow()
})

it('supports typed value pairs and generic reversible affine conversions', () => {
  const table = featureDerivationSchema.parse({ ...pair(), mappings: [{ from: false, to: 0 }, { from: true, to: 1 }] })
  const m = model([pair()]); m.featureDefinitions.find(f => f.key === 'rotation')!.valueType = 'boolean'; m.featureDefinitions.find(f => f.key === 'plate')!.valueType = 'number'; m.featureDerivations = [table]
  superBomModelSchema.parse(m)
  const result = evaluateFeatureDerivations([table], getSuperBomFeatures(m), [{ featureKey: 'plate', value: 0 }])
  expect(result).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'derived', value: false, targetFeatureKey: 'rotation' })]))
  const numeric = featureDerivationSchema.parse({ id: 'temperature', name: '汽车电机温度', kind: 'numeric_mapping', bidirectional: true, sourceAssignmentRef: 'rotation', targetAssignmentRef: 'plate', sourceUnit: 'C', targetUnit: 'F', factor: 1.8, offset: 32, decimals: 2, reverseDecimals: 2, active: true, rationale: '汽车电机温度单位换算', evidenceIds: [] })
  m.featureDefinitions.find(f => f.key === 'rotation')!.valueType = 'number'; m.featureDerivations = [numeric]
  superBomModelSchema.parse(m)
  expect(evaluateFeatureDerivations([numeric], getSuperBomFeatures(m), [{ featureKey: 'plate', value: 32 }])).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'derived', value: 0, unit: 'C' })]))
})

it('matches frozen terminology aliases in both directions and preserves configured outputs', () => {
  const rule = pair(), m = model([rule]), terms = [{ canonicalTerm: '双向', aliases: ['双'] }]
  const run = (inputs: { featureKey: string; value: string }[]) => evaluateFeatureDerivations([rule], getSuperBomFeatures(m), inputs, terms)
  const before = JSON.stringify({ rule, terms })
  expect(run([{ featureKey: 'rotation', value: '双向' }])).toEqual(expect.arrayContaining([expect.objectContaining({ targetFeatureKey: 'plate', status: 'derived', value: '双向' })]))
  expect(run([{ featureKey: 'plate', value: '双' }])).toEqual(expect.arrayContaining([expect.objectContaining({ targetFeatureKey: 'rotation', status: 'derived', value: '双' })]))
  expect(run([{ featureKey: 'rotation', value: '双向' }, { featureKey: 'plate', value: '双向' }]).map(r => r.status)).toEqual(['consistent', 'consistent'])
  expect(run([{ featureKey: 'rotation', value: '未知' }])).toEqual(expect.arrayContaining([expect.objectContaining({ targetFeatureKey: 'plate', status: 'unmapped' })]))
  expect(run([{ featureKey: 'rotation', value: '双' }, { featureKey: 'rotation', value: '双向' }])).toEqual(expect.arrayContaining([expect.objectContaining({ targetFeatureKey: 'plate', status: 'derived', value: '双向' })]))
  expect(JSON.stringify({ rule, terms })).toBe(before)
})

it('does not choose an arbitrary output when normalization merges configured inputs', () => {
  const rule = featureDerivationSchema.parse({ ...pair(), mappings: [{ from: '双', to: '标牌甲' }, { from: '双向', to: '标牌乙' }] })
  const m = model([rule]), terms = [{ canonicalTerm: '双向', aliases: ['双'] }]
  expect(evaluateFeatureDerivations([rule], getSuperBomFeatures(m), [{ featureKey: 'rotation', value: '双向' }], terms)[0].status).toBe('ambiguous')
  const inverse = featureDerivationSchema.parse({ ...pair(), mappings: [{ from: '左', to: '双' }, { from: '右', to: '双向' }] })
  expect(evaluateFeatureDerivations([inverse], getSuperBomFeatures(m), [{ featureKey: 'plate', value: '双向' }], terms)[1].status).toBe('ambiguous')
})

it('collapses equivalent pairs deterministically and still validates target constraints', () => {
  const mappings = [{ from: '双', to: '双向' }, { from: '双向', to: '双' }]
  const rule = featureDerivationSchema.parse({ ...pair(), mappings })
  const m = model([rule]), terms = [{ canonicalTerm: '双向', aliases: ['双'] }], inputs = [{ featureKey: 'rotation', value: '双向' }]
  const run = (candidate: FeatureDerivation) => evaluateFeatureDerivations([candidate], getSuperBomFeatures(m), inputs, terms)[0]
  expect(run(rule)).toMatchObject({ status: 'derived', value: '双向' })
  expect(run(featureDerivationSchema.parse({ ...rule, mappings: [...mappings].reverse() }))).toMatchObject({ status: 'derived', value: '双向' })
  m.featureAssignments.find(f => f.key === 'plate')!.valueConstraint = { allowedValues: ['专用标识'] }
  expect(run(rule).status).toBe('invalid_output')
})

it('does not apply text aliases to numeric conversion values or units', () => {
  const m = model([power])
  expect(evaluateFeatureDerivations([power], getSuperBomFeatures(m), [{ featureKey: 'horsepower', value: '100', unit: 'PS' }],
    [{ canonicalTerm: '200', aliases: ['100'] }, { canonicalTerm: 'hp', aliases: ['PS'] }])[0]).toMatchObject({ status: 'derived', value: '73.55', unit: 'kW' })
})
