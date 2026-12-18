import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { mergeFeatureObservations, validateConflictObservations } from './feature-observations'
import { featureDiagnostics } from './engineering'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import type { DocumentFeatureObservation } from './contracts'
const a: DocumentFeatureObservation = { featureKey: 'motor_sensor', value: 'NONE', confidence: 1, evidence: [{ sourceId: 'source', sourceRevision: 'r1', chunkId: 'c1', quote: '汽车驱动电机不带定子测温' }] }
const b: DocumentFeatureObservation = { ...a, value: 'PTC', evidence: [{ ...a.evidence[0], chunkId: 'c2', quote: '汽车驱动电机绕组带 PTC' }] }
it('keeps both conflicting values once across 20 repeated submissions and preserves order', () => {
  const other = { ...a, featureKey: 'protection', value: 'IP67' }
  let values = [a, other, b]
  for (let n = 0; n < 20; n++) values = mergeFeatureObservations(values, b, 'agent').observations
  expect(values).toEqual([a, b, other])
  expect(mergeFeatureObservations(values, b, 'agent')).toMatchObject({ changed: false, conflict: true })
})
it('merges new evidence for the same value but never lets the Agent overwrite the other side', () => {
  const result = mergeFeatureObservations([a, b], { ...b, evidence: [{ ...b.evidence[0], chunkId: 'c3' }] }, 'agent')
  expect(result.observations).toHaveLength(2); expect(result.observations[1].evidence).toHaveLength(2)
  expect(result.conflict).toBe(true)
  expect(mergeFeatureObservations(result.observations, b, 'view').observations).toEqual([b])
})
it('diagnoses only distinct values as conflicts; repeated identical values are not conflicts', () => {
  const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'motor', name: '汽车电机' }], features: [{revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'motor_sensor', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'motor_sensor', name: '汽车电机测温', requirementCategoryCode: 'motor', valueType: 'string' }], nodes: [], rules: [], featureBindings: [] }))
  expect(featureDiagnostics(model, [b,b])).not.toContain('feature_conflict:motor_sensor')
  expect(featureDiagnostics(model, [a,b])).toContain('feature_conflict:motor_sensor')
})

it('rejects an atomic conflict group with mixed keys, a single side or duplicate values', () => {
  expect(() => validateConflictObservations([a,b])).not.toThrow()
  for (const invalid of [[a], [a,a], [a,{ ...b, featureKey: 'other_feature' }]]) expect(() => validateConflictObservations(invalid)).toThrow('at least two different source observations')
})
