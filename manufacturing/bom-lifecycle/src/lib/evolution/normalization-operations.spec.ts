import { buildRequirementExtractionContract, normalizeObservation } from '../domain/requirement-extraction'
import { normalizationArtifactSchema } from './evolution-artifact.schemas'
import { applyRuleChange } from './rule-changes'
const policy = normalizationArtifactSchema.parse({ kind: 'bom.normalization_policy', schemaVersion: '1.0.0', booleanTrueAliases: ['yes'], booleanFalseAliases: ['no'], unitMappings: [{ sourceUnit: 'w', targetUnit: 'kw', factor: 0.001 }], enumMatch: 'normalized_exact', unknownUnitPolicy: 'reject', riskLevel: 'high' })
it('uses a newly published value alias only for its declared feature', () => {
  const candidate = normalizationArtifactSchema.parse(applyRuleChange(policy, { operation: 'add_value_alias', featureKey: 'cooling_method', alias: 'automotive cooling A', canonicalValue: 'IC411' }))
  const contract = buildRequirementExtractionContract('automotive.motor')
  const observation = { rawAttribute: 'cooling method', rawValue: 'automotive cooling A' }
  expect(normalizeObservation(contract, observation, { normalization: policy }).status).toBe('invalid')
  expect(normalizeObservation(contract, observation, { normalization: candidate })).toMatchObject({ status: 'mapped', normalizedValue: 'IC411' })
  expect(normalizeObservation(contract, { ...observation, rawAttribute: 'rated power' }, { normalization: candidate }).normalizedValue).not.toBe('IC411')
})
it('does not fall back to a disabled unit conversion in the pinned policy', () => {
  const contract = buildRequirementExtractionContract('automotive.motor'), observation = { rawAttribute: 'rated power', rawValue: 1500, rawUnit: 'W' }
  expect(normalizeObservation(contract, observation, { normalization: policy })).toMatchObject({ status: 'mapped', normalizedValue: 1.5 })
  const candidate = normalizationArtifactSchema.parse(applyRuleChange(policy, { operation: 'disable_unit_mapping', sourceUnit: 'w', targetUnit: 'kw' }))
  expect(normalizeObservation(contract, observation, { normalization: candidate }).status).toBe('invalid')
})

it('replays value aliases using the same typed normalization as extraction', () => {
  const candidate = normalizationArtifactSchema.parse(applyRuleChange(policy, { operation: 'add_value_alias', featureKey: 'rated_power', alias: 'drive rating', canonicalValue: '1500' }))
  const input = { featureKey: 'rated_power', rawValue: 'drive rating', rawUnit: 'W', targetUnit: 'kW' }
  expect(executeBomEvolutionArtifact(candidate, input)).toMatchObject({ status: 'invalid', reason: 'value_alias_replay_requires_field_type' })
  expect(executeBomEvolutionArtifact(candidate, { ...input, valueType: 'number' })).toEqual({ normalizedValue: 1.5, unit: 'kW' })
  const enumPolicy = normalizationArtifactSchema.parse(applyRuleChange(policy, { operation: 'add_value_alias', featureKey: 'cooling_method', alias: 'automotive cooling A', canonicalValue: 'IC411' }))
  const enumInput = { featureKey: 'cooling_method', rawValue: 'automotive cooling A', valueType: 'enum', optionsJson: '["IC411","IC416"]' }
  expect(executeBomEvolutionArtifact(enumPolicy, enumInput)).toEqual({ normalizedValue: 'IC411' })
  expect(executeBomEvolutionArtifact(enumPolicy, { ...enumInput, optionsJson: '["IC416"]' })).toMatchObject({ status: 'invalid' })
})

it('keeps distinct physical units distinct during replay', () => {
  expect(executeBomEvolutionArtifact(policy, { rawValue: 10, rawUnit: 'm/s', targetUnit: 'ms' })).toEqual({ normalizedValue: 10, unit: 'm/s', status: 'reject' })
})
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `${ns}_${key}` }))
import { executeBomEvolutionArtifact } from './bom-evolution-artifact.service'
