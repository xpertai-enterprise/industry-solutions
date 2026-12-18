import { emptySuperBomModel, getSuperBomFeatures, parseSuperBomModel, upsertSuperBomFeature } from '../../domain/super-bom-model'
import { superBomFeatureSchema } from '../../domain/super-bom-characteristics'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { assertFeatureCandidateAgainstGap, buildFeatureCandidate, classifyFeatureGap, compactFeatureGapContext } from './feature-candidate'
import { featureCandidateArgumentSchema, featureChangeCandidateSchema, featureGapSchema } from './contracts'
import { documentHash } from '../runtime/document-bom.store'

function superBomFixture(input: { requirementCategories: Array<{ code: string; name: string }>; features: unknown[]; sourceEvidence?: []; featureBindings?: []; nodes?: []; rules?: [] }) {
  const model = emptySuperBomModel()
  model.requirementCategories = input.requirementCategories.map((item, position) => ({ code: item.code, name: item.name, position, evidenceIds: [] }))
  for (const feature of input.features) upsertSuperBomFeature(model, superBomFeatureSchema.parse(feature))
  return model
}

const baseline = () => parseSuperBomModel(superBomFixture({ sourceEvidence: [], requirementCategories: [{ code: 'engineering', name: 'Engineering' }], features: [
  {revision: 1, categoryKey: 'engineering', purposes: ['display'], definitionRef: 'rated_power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'rated_power', name: 'Rated power', aliases: ['功率'], requirementCategoryCode: 'engineering', valueType: 'number', unit: 'kW' },
  {revision: 1, categoryKey: 'engineering', purposes: ['display'], definitionRef: 'protection', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'protection', name: 'Protection', requirementCategoryCode: 'engineering', valueType: 'enum', options: [{ value: 'IP54' }] }
], featureBindings: [], nodes: [], rules: [] }))
const gap = () => featureGapSchema.parse({ label: 'Cooling', value: 'liquid', category: 'new_feature', engineeringImpact: true, explanation: 'Explicit source requirement', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'CH-1', quote: 'Cooling: liquid' }] })
const proposal = () => featureChangeCandidateSchema.parse({ kind: 'new_feature', feature: {revision: 1, categoryKey: 'engineering', purposes: ['display'], definitionRef: 'cooling', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'cooling', name: 'Cooling', valueType: 'string', requirementCategoryCode: 'engineering' }, bindings: [{ featureKey: 'cooling', sourceKind: 'document_attribute', sourceAttributeCode: 'Cooling' }] })
const evidence = [{ id: 'EV-1', sourceType: 'human' as const, evidenceText: 'TEST ONLY: reviewed feature definition', sourceBlockIds: [] }]

describe('evidence-backed feature candidates', () => {
  it('adds only an optional feature and bindings, preserving the baseline and not copying its contract value', () => {
    const base = baseline(); const before = documentHash(base)
    const result = buildFeatureCandidate(base, proposal(), evidence)
    expect(documentHash(base)).toBe(before)
    const feature = getSuperBomFeatures(result).find((item) => item.key === 'cooling')!
    expect(feature.required).toBe(false); expect(feature.matchPolicy.requiredForMatch).toBe(false)
    expect(JSON.stringify(feature)).not.toContain('liquid')
    expect(feature.evidenceIds).toEqual(['EV-1'])
    expect(getSuperBomFeatures(result).slice(0, 2)).toEqual(getSuperBomFeatures(base))
  })
  it('classifies a known alias and a unit normalization without creating duplicate fields', () => {
    expect(classifyFeatureGap(baseline(), { ...gap(), label: '功率', value: 150, unit: 'kW' }).category).toBe('alias')
    expect(classifyFeatureGap(baseline(), { ...gap(), label: '功率', value: 150000, unit: 'W' }).category).toBe('normalization')
  })
  it('does not let an Agent clear an unreviewed business classification', () => {
    expect(classifyFeatureGap(baseline(), { ...gap(), category: 'business_info', engineeringImpact: false }).engineeringImpact).toBe(true)
  })
  it('distinguishes an enum gap and expands only its values', () => {
    expect(classifyFeatureGap(baseline(), { ...gap(), label: 'Protection', value: 'IP67' }).category).toBe('enum_extension')
    const candidate = featureChangeCandidateSchema.parse({ kind: 'enum_extension', featureKey: 'protection', options: [{ value: 'IP67', label: 'IP67' }], bindings: [] })
    const result = buildFeatureCandidate(baseline(), candidate, evidence)
    expect(getSuperBomFeatures(result)[1].options).toEqual([{ value: 'IP54' }, { value: 'IP67', label: 'IP67' }])
    expect(getSuperBomFeatures(result)[1].valueType).toBe('enum')
  })
  it('rejects duplicate aliases, global constraints, defaults and unrelated bindings', () => {
    const candidate = proposal(); if (candidate.kind !== 'new_feature') throw new Error('fixture')
    expect(() => buildFeatureCandidate(baseline(), { ...candidate, feature: { ...candidate.feature, aliases: ['功率'] } }, evidence)).toThrow('existing feature')
    expect(() => buildFeatureCandidate(baseline(), { ...candidate, feature: { ...candidate.feature, required: true } }, evidence)).toThrow('optional')
    expect(() => featureChangeCandidateSchema.parse({ ...candidate, feature: { ...candidate.feature, defaultValue: 'liquid' } })).toThrow()
    expect(() => buildFeatureCandidate(baseline(), { ...candidate, bindings: [{ ...candidate.bindings[0], featureKey: 'rated_power' }] }, evidence)).toThrow('changed feature')
  })
  it.each(['equipment_tag', '设备位号', 'Tag No.'])('rejects evolution of order-specific equipment identity: %s', (label) => {
    const candidate = proposal(); if (candidate.kind !== 'new_feature') throw new Error('fixture')
    expect(() => buildFeatureCandidate(baseline(), { ...candidate, feature: { ...candidate.feature, name: label } }, evidence)).toThrow('product.equipmentTag')
  })
  it('does not discard engineering requirements for an equipment tag plate', () => {
    const candidate = proposal(); if (candidate.kind !== 'new_feature') throw new Error('fixture')
    const result = buildFeatureCandidate(baseline(), { ...candidate, feature: { ...candidate.feature, name: '位号牌材质' } }, evidence)
    expect(getSuperBomFeatures(result).at(-1)?.name).toBe('位号牌材质')
  })
  it('rejects type changes, removals and structural feature publication', () => {
    expect(() => featureChangeCandidateSchema.parse({ kind: 'change_type', featureKey: 'rated_power', valueType: 'string' })).toThrow()
    const candidate = proposal(); if (candidate.kind !== 'new_feature') throw new Error('fixture')
    expect(() => buildFeatureCandidate(baseline(), { ...candidate, feature: { ...candidate.feature, ownerKind: 'component_role', ownerRef: 'rotor' } }, evidence)).toThrow('structural')
  })
})

it('decodes nested JSON tool arguments without relaxing candidate validation', () => {
  expect(featureCandidateArgumentSchema.parse(JSON.stringify(proposal()))).toEqual(proposal())
  expect(() => featureCandidateArgumentSchema.parse('{invalid')).toThrow()
  expect(() => featureCandidateArgumentSchema.parse(JSON.stringify({ kind: 'delete_feature', featureKey: 'rated_power' }))).toThrow()
})

it('does not generate an enum expansion from an optional null value', () => {
  const result = classifyFeatureGap(baseline(), { ...gap(), label: 'Protection', value: null })
  expect(result).toMatchObject({ featureKey: 'protection', category: 'alias', engineeringImpact: false })
  expect(classifyFeatureGap(baseline(), { ...gap(), label: 'Protection', value: 'IP67' })).toMatchObject({ category: 'enum_extension', engineeringImpact: true })
})

it('rejects invented requirement categories before the candidate is persisted', () => {
  const candidate = proposal(); if (candidate.kind !== 'new_feature') throw new Error('fixture')
  expect(() => assertFeatureCandidateAgainstGap(baseline(), { ...candidate, feature: { ...candidate.feature, requirementCategoryCode: 'contractual' } }, gap())).toThrow(/existing model category code/)
  expect(() => assertFeatureCandidateAgainstGap(baseline(), { ...candidate, feature: { ...candidate.feature, requirementCategoryCode: 'quality' } }, gap())).toThrow('engineering')
})

it.each(['N/A', '-', '天'])('rejects a unit that the source gap does not carry: %s', (unit) => {
  const candidate = proposal(); if (candidate.kind !== 'new_feature') throw new Error('fixture')
  expect(() => assertFeatureCandidateAgainstGap(baseline(), { ...candidate, feature: { ...candidate.feature, unit } }, gap())).toThrow(/omit feature.unit/i)
})

it.each(['N/A', '-'])('rejects placeholder units in the model candidate: %s', (unit) => {
  const candidate = proposal(); if (candidate.kind !== 'new_feature') throw new Error('fixture')
  expect(() => buildFeatureCandidate(baseline(), { ...candidate, feature: { ...candidate.feature, unit } }, evidence)).toThrow(/omit unit/i)
})

it('accepts an optional string feature that uses an existing category and omits unit', () => {
  const candidate = proposal()
  expect(() => assertFeatureCandidateAgainstGap(baseline(), candidate, gap())).not.toThrow()
  const feature = getSuperBomFeatures(buildFeatureCandidate(baseline(), candidate, evidence)).at(-1)
  expect(feature?.key).toBe('cooling')
  expect(feature?.unit).toBeUndefined()
})

it('requires a numeric feature unit to copy the gap unit', () => {
  const candidate = proposal(); if (candidate.kind !== 'new_feature') throw new Error('fixture')
  const numbered = { ...candidate, feature: { ...candidate.feature, key: 'rated_current', definitionRef: 'rated_current', name: 'Rated current', valueType: 'number' as const, unit: 'A' } }
  expect(() => assertFeatureCandidateAgainstGap(baseline(), numbered, { ...gap(), unit: 'A', value: 12 })).not.toThrow()
  expect(() => assertFeatureCandidateAgainstGap(baseline(), numbered, { ...gap(), unit: 'kW', value: 12 })).toThrow('kW')
})

it('returns category codes and omits the frozen Super BOM model from draft context', () => {
  const model = baseline()
  const payload = compactFeatureGapContext({
    gap: { id: 'gap', status: 'open', input: gap() },
    product: { id: 'product', input: { lineNo: '1', model: 'YBX5' } },
    baseline: { versionId: '11111111-1111-4111-8111-111111111111', familyId: '22222222-2222-4222-8222-222222222222', version: '0.1', contentHash: 'frozen' },
    model
  })
  expect(payload.requirementCategories).toEqual([{ code: 'engineering', name: 'Engineering' }])
  expect(payload.existingFeatures.some((item) => item.key === 'rated_power' && item.unit === 'kW')).toBe(true)
  expect(payload).not.toHaveProperty('model')
  expect(JSON.stringify(payload)).not.toContain('featureDefinitions')
})
