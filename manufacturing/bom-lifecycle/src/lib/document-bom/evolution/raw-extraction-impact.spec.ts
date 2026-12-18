jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { emptySuperBomModel, superBomFeatureSchema, superBomFeatureBindingSchema, upsertSuperBomFeature } from '../../domain/super-bom-model'
import { extractionCheckImpact } from './raw-extraction-impact'
import { runRawExtractionEvaluation, type RawExtractionInput } from './raw-extraction-evaluation'

const feature = superBomFeatureSchema.parse({ key: 'cooling', revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', purposes: ['display'], definitionRef: 'cooling', definitionRevision: 1, name: '汽车电机冷却方式', valueType: 'string', ownerKind: 'root', ownerRef: 'root' })
const baseline = emptySuperBomModel()
upsertSuperBomFeature(baseline, feature)
const input: RawExtractionInput = { product: { name: '汽车电机', model: 'AUTO-MOTOR-A' }, feature: { key: 'cooling', name: 'Cooling', valueType: 'string', aliases: [], options: [] }, chunks: [{ sourceId: 'source', chunkId: 'clause', text: 'AUTO-MOTOR-A liquid cooling' }] }

it('requires actual baseline equality and keeps unknown or changed definitions blocking', () => {
  const candidate = structuredClone(baseline)
  expect(extractionCheckImpact('model_regression', 'cooling', { baseline, candidate })).toMatchObject({ blocking: false, reason: 'unchanged_feature_definition_and_bindings' })
  upsertSuperBomFeature(candidate, { ...feature, name: '汽车电机冷却要求' })
  expect(extractionCheckImpact('model_regression', 'cooling', { baseline, candidate }).blocking).toBe(true)
  expect(extractionCheckImpact('model_regression', 'missing', { baseline, candidate }).blocking).toBe(true)
  expect(extractionCheckImpact('model_regression', 'cooling').blocking).toBe(true)
  expect(extractionCheckImpact('requested_change', 'cooling', { baseline, candidate: baseline }).blocking).toBe(true)
})

it('keeps source failure blocking and records unrelated failures honestly without making them approval prerequisites', async () => {
  const result = await runRawExtractionEvaluation(input, { value: 'liquid' }, async () => ({ status: 'not_found', reason: 'No value extracted', observations: [] }),
    [{ id: 'feedback_auto', input, expected: { status: 'identified', value: 'liquid' } }], { baseline, candidate: baseline })
  expect(result.checks.find(c => c.checkId === 'raw_source_reextraction')).toMatchObject({ passed: false, blocking: true })
  expect(result.checks.find(c => c.checkId === 'raw_feedback_auto')).toMatchObject({ passed: false, blocking: false })
  expect(result.checks.find(c => c.checkId === 'raw_automotive_conditional')).toMatchObject({ passed: false, blocking: false })
  const record = result.records.find(r => r.id === 'feedback_auto')!
  expect(record.impact.baselineHash).toBe(record.impact.candidateHash)
  expect(record.impact.baselineHash).toBeTruthy()
})

it('keeps changed extraction bindings in the release gate', () => {
  const candidate = structuredClone(baseline)
  candidate.featureBindings.push(superBomFeatureBindingSchema.parse({ featureKey: 'cooling', sourceKind: 'document_attribute', sourceAttributeCode: 'cooling', evidenceIds: [] }))
  expect(extractionCheckImpact('model_regression', 'cooling', { baseline, candidate }).blocking).toBe(true)
})
