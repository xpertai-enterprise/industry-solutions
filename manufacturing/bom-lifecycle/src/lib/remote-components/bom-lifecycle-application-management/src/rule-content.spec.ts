import { parseRuleContent } from './rule-content'
import { normalizationArtifactSchema } from '../../../evolution/evolution-artifact.schemas'

it('reads only typed matching rules and preserves conversion factors without inference from titles', () => {
  const policy = normalizationArtifactSchema.parse({ kind: 'bom.normalization_policy', schemaVersion: '1.0.0', booleanTrueAliases: ['yes'], booleanFalseAliases: ['no'], unitMappings: [{ sourceUnit: 'W', targetUnit: 'kW', factor: 0.001 }], enumMatch: 'normalized_exact', unknownUnitPolicy: 'review', riskLevel: 'high' })
  expect(parseRuleContent(JSON.stringify(policy), policy.kind)).toEqual(policy)
  expect(parseRuleContent(JSON.stringify(policy), 'bom.feature_binding')).toBeUndefined()
  expect(parseRuleContent('{"name":"bom.normalization_policy"}', policy.kind)).toBeUndefined()
  expect(parseRuleContent('invalid json', policy.kind)).toBeUndefined()
  expect(parseRuleContent(null, policy.kind)).toBeUndefined()
})
