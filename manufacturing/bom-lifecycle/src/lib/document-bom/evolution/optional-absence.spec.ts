import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { getSuperBomFeatures, parseSuperBomModel, upsertSuperBomFeature } from '../../domain/super-bom-model'
import { optionalFeatureAbsence, requirementIdentity } from './optional-absence'
import { featureGapSchema } from './contracts'
const fixture = () => parseSuperBomModel(superBomFixture({ sourceEvidence: [], requirementCategories: [{ code: 'engineering', name: 'Engineering' }], nodes: [], rules: [], featureBindings: [], features: [{ key: 'lead_count', categoryKey: 'engineering', requirementCategoryCode: 'engineering', name: 'Automotive motor lead count', valueType: 'number', required: false }] }))
const missing = () => featureGapSchema.parse({ label: 'Lead count unspecified', featureKey: 'lead_count', category: 'alias', value: null, engineeringImpact: true, explanation: 'No value found in targeted retrieval', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'CH1', quote: 'Automotive motor' }] })
it('recognizes legacy optional null gaps without dismissing real values or unknown requirements', () => {
  expect(optionalFeatureAbsence(fixture(), missing())).toBe(true)
  for (const value of [0, false, '', [], 'six']) expect(optionalFeatureAbsence(fixture(), { ...missing(), value })).toBe(false)
  expect(optionalFeatureAbsence(fixture(), { ...missing(), featureKey: 'unknown' })).toBe(false)
  for (const category of ['source_conflict', 'structure_change', 'business_info', 'new_feature'] as const) expect(optionalFeatureAbsence(fixture(), { ...missing(), category })).toBe(false)
})
it.each(['required', 'requiredForMatch', 'missingPolicy'])('retains the %s gate', (policy) => {
  const model = fixture(), feature = getSuperBomFeatures(model)[0]
  upsertSuperBomFeature(model, { ...feature, required: policy === 'required', matchPolicy: { ...feature.matchPolicy, requiredForMatch: policy === 'requiredForMatch', missingPolicy: policy === 'missingPolicy' ? 'block' : feature.matchPolicy.missingPolicy } })
  expect(optionalFeatureAbsence(model, missing())).toBe(false)
})
it('deduplicates only the same value and source revision', () => {
  const gap = missing()
  expect(requirementIdentity(gap)).toBe(requirementIdentity({ ...gap, label: 'Another display name' }))
  expect(requirementIdentity(gap)).not.toBe(requirementIdentity({ ...gap, value: 6 }))
  expect(requirementIdentity(gap)).not.toBe(requirementIdentity({ ...gap, evidence: [{ ...gap.evidence[0], sourceRevision: 'R2' }] }))
})
