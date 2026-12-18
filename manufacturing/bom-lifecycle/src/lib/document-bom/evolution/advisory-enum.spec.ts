import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { featureDiagnostics, featureValidation } from '../runtime/engineering'
import { documentHash } from '../runtime/document-bom.store'
import { projectStudioFeatureGroups } from '../runtime/studio-feature-groups'
import type { DocumentFeatureObservation } from '../runtime/contracts'
import type { FeatureGapInput } from './contracts'
import { advisoryEnumRequirement } from './advisory-enum'

const model = () => parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: '汽车电机' }], features: [
  {revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'protection', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'protection', name: '防护等级', requirementCategoryCode: 'motor', valueType: 'enum', required: true, options: [{ value: 'IP54' }] }
], nodes: [], featureBindings: [], rules: [] }))
const evidence = [{ sourceId: 'source', sourceRevision: 'r1', chunkId: 'chunk', quote: '汽车电机防护等级 IP67' }]
const observation: DocumentFeatureObservation = { featureKey: 'protection', value: 'IP67', confidence: 1, evidence }
const gap: FeatureGapInput = { category: 'enum_extension', featureKey: 'protection', label: '防护等级缺项', value: 'IP67', engineeringImpact: true, explanation: '原文要求 IP67', evidence }

it('retains the blocking default and the frozen hash when parsing models without the policy', () => {
  const baseline = model()
  expect(getSuperBomFeatures(baseline)[0]).toHaveProperty('optionValidation', 'block')
  expect(documentHash(parseSuperBomModel(baseline))).toBe(documentHash(baseline))
  expect(featureDiagnostics(baseline, [observation])).toEqual(['feature_option_invalid:protection'])
  expect(advisoryEnumRequirement(baseline, gap, [observation])).toBe(false)
})

it('warns without replacing a source value and keeps the exception local to its frozen model', () => {
  const relaxed = model(); relaxed.featureDefinitions[0].optionValidation = 'warn'
  const before = JSON.stringify(observation)
  expect(featureValidation(relaxed, [observation])).toEqual({ blockers: [], warnings: ['feature_option_unlisted:protection'] })
  expect(advisoryEnumRequirement(relaxed, gap, [observation])).toBe(true)
  expect(projectStudioFeatureGroups(relaxed, [observation])[0].fields[0]).toMatchObject({ issues: [], warnings: ['feature_option_unlisted'] })
  expect(featureDiagnostics(model(), [observation])).toContain('feature_option_invalid:protection')
  expect(JSON.stringify(observation)).toBe(before)
})

it('does not relax missing, wrong-type, low-confidence, unit or conflicting values', () => {
  const relaxed = model(); relaxed.featureDefinitions[0].optionValidation = 'warn'
  expect(featureDiagnostics(relaxed, [])).toContain('required_feature_missing:protection')
  expect(featureDiagnostics(relaxed, [{ ...observation, value: 67 }])).toContain('feature_string_required:protection')
  expect(featureDiagnostics(relaxed, [{ ...observation, confidence: 0.4 }])).toContain('feature_confidence_low:protection')
  expect(advisoryEnumRequirement(relaxed, gap, [observation, { ...observation, value: 'IP68' }])).toBe(false)
  relaxed.featureDefinitions[0].unit = 'code'
  expect(featureDiagnostics(relaxed, [observation])).toContain('feature_unit_mismatch:protection:code')
})

it('still rejects non-string multi-enum members', () => {
  const relaxed = model(); Object.assign(relaxed.featureDefinitions[0], { optionValidation: 'warn', valueType: 'multi_enum' })
  expect(featureDiagnostics(relaxed, [{ ...observation, value: ['IP67', 3] }])).toContain('feature_string_items_required:protection')
})

it('never exempts different values, sources, revisions, quotes or other kinds of engineering gap', () => {
  const relaxed = model(); relaxed.featureDefinitions[0].optionValidation = 'warn'
  for (const changed of [{ value: 'IP68' }, { featureKey: 'another' }, { category: 'structure_change' as const },
    ...['sourceId', 'sourceRevision', 'chunkId', 'quote'].map(key => ({ evidence: [{ ...evidence[0], [key]: 'different' }] }))]) {
    expect(advisoryEnumRequirement(relaxed, { ...gap, ...changed }, [observation])).toBe(false)
  }
})
