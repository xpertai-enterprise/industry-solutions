import { applyRuleChange } from './rule-changes'
import { featureBindingArtifactSchema, normalizationArtifactSchema } from './evolution-artifact.schemas'
const binding = { sourceKind: 'document_attribute', sourceAttributeCode: 'Power', featureKey: 'power', productFamilyId: 'auto', superBomVersionId: 'v1', priority: 20, confirmationPolicy: 'manual', conflictPolicy: 'require_review', active: true }
const baseline = featureBindingArtifactSchema.parse({ kind: 'bom.feature_binding', schemaVersion: '1.0.0', generatedFrom: [{ familyId: 'auto', versionId: 'v1', contentHash: 'hash' }], bindings: [binding, { ...binding, sourceAttributeCode: 'Torque', featureKey: 'torque' }] })
const scope = { productFamilyId: 'auto', superBomVersionId: 'v1', featureKey: 'power', sourceAttributeCode: 'Power', sourceKind: 'document_attribute' }
const policy = normalizationArtifactSchema.parse({ kind: 'bom.normalization_policy', schemaVersion: '1.0.0', booleanTrueAliases: ['yes'], booleanFalseAliases: ['no'], unitMappings: [{ sourceUnit: 'w', targetUnit: 'kw', factor: 0.001 }], enumMatch: 'normalized_exact', unknownUnitPolicy: 'reject', riskLevel: 'high' })
it.each([
  ['retarget_binding', { targetFeatureKey: 'torque' }, { featureKey: 'torque' }],
  ['update_priority', { priority: 5 }, { priority: 5 }],
  ['disable_binding', {}, { active: false }]
] as const)('applies %s only to the exact frozen binding', (operation, fields, expected) => {
  const next = applyRuleChange(baseline, { ...scope, ...fields, operation })
  expect(next.kind === 'bom.feature_binding' && next.bindings[0]).toMatchObject(expected)
  expect(baseline.bindings[0]).toEqual(binding)
})
it('rejects scope errors and ambiguous edits', () => {
  expect(() => applyRuleChange(baseline, { ...scope, superBomVersionId: 'v2', operation: 'disable_binding' })).toThrow()
  expect(() => applyRuleChange({ ...baseline, bindings: [...baseline.bindings, baseline.bindings[0]] }, { ...scope, operation: 'disable_binding' })).toThrow()
})
it('requires explicit update and removes disabled conversions from the next version', () => {
  const change = { sourceUnit: 'w', targetUnit: 'kw', factor: 0.001 }
  expect(() => applyRuleChange(policy, { ...change, operation: 'add_unit_mapping' })).toThrow()
  expect(applyRuleChange(policy, { ...change, operation: 'update_unit_mapping' })).toMatchObject({ unitMappings: [change] })
  expect(applyRuleChange(policy, { ...change, operation: 'disable_unit_mapping' })).toMatchObject({ unitMappings: [] })
  expect(policy.unitMappings).toHaveLength(1)
})
it('does not let a boolean alias change meaning implicitly', () => {
  expect(() => applyRuleChange(policy, { operation: 'add_boolean_alias', alias: 'yes', booleanValue: 'false' })).toThrow()
  expect(applyRuleChange(policy, { operation: 'add_boolean_alias', alias: 'installed', booleanValue: 'true' })).toMatchObject({ booleanTrueAliases: ['yes', 'installed'] })
})
it('keeps value aliases scoped to a feature and preserves old artifacts', () => {
  const next = applyRuleChange(policy, { operation: 'add_value_alias', featureKey: 'cooling', alias: 'Liquid cooling', canonicalValue: 'liquid' })
  expect(next).toMatchObject({ valueAliases: [{ featureKey: 'cooling', alias: 'Liquid cooling', value: 'liquid' }] })
  expect(policy).not.toHaveProperty('valueAliases')
  expect(() => applyRuleChange(policy, { operation: 'replace_artifact', artifactJson: JSON.stringify(baseline) })).toThrow()
})
