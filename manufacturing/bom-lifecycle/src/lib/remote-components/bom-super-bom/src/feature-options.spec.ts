import { availableValuesText, parseOptionLines, featureValuesTemplate, importFeatureValues } from './feature-options'
import { superBomModelSchema } from '../../../domain/super-bom-model'
import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'
const definition: JsonObject = { key: 'motor_type', revision: 1, name: '汽车电动机型号', valueType: 'string', categoryKey: 'identity', requirementCategoryCode: 'identity', purposes: ['display'], options: [{ value: 'AUTO, A', label: '汽车 A', evidenceIds: ['source-1'], active: true }, { value: 'AUTO-B', active: false }] }
const model = (): JsonObject => JSON.parse(JSON.stringify(superBomModelSchema.parse({ schemaVersion: 2, featureDefinitions: [definition], objectClasses: [], componentRoles: [], featureAssignments: [], importDatasetRefs: [], requirementCategories: [{code: 'identity', name: '身份'}], nodes: [], rules: [] })))
it('lists active values and keeps commas inside individual values', () => {
  expect(availableValuesText(definition)).toBe('AUTO, A')
  expect(parseOptionLines('AUTO, A\nAUTO-C\nAUTO-C', definition)).toEqual([(definition['options'] as JsonObject[])[0], { value: 'AUTO-C', active: true, position: 1 }])
})
it('keeps numeric and boolean types and rejects invalid input', () => {
  expect(parseOptionLines('0\n75.5', { valueType: 'number' }).map(o => o['value'])).toEqual([0, 75.5])
  expect(parseOptionLines('false\ntrue', { valueType: 'boolean' }).map(o => o['value'])).toEqual([false, true])
  expect(() => parseOptionLines('abc', { valueType: 'number' })).toThrow()
  expect(() => parseOptionLines('yes', { valueType: 'boolean' })).toThrow()
})
it('round trips template, preserves option metadata and accepts clearing values', () => {
  const initial = model()
  expect(importFeatureValues(JSON.stringify(featureValuesTemplate(initial)), initial)).toEqual(initial)
  const template = featureValuesTemplate(initial)
  template.features[0].values = []
  expect(availableValuesText((importFeatureValues(JSON.stringify(template), initial)['featureDefinitions'] as JsonObject[])[0])).toBe('')
})
it('rejects unknown and duplicate definitions atomically', () => {
  const initial = model(), before = JSON.stringify(initial), template = featureValuesTemplate(initial)
  template.features.push(template.features[0])
  expect(() => importFeatureValues(JSON.stringify(template), initial)).toThrow()
  template.features = [{ ...template.features[0], key: 'unknown' }]
  expect(() => importFeatureValues(JSON.stringify(template), initial)).toThrow()
  expect(JSON.stringify(initial)).toBe(before)
})

it('ignores product family and version metadata while applying values to the current model', () => {
  const initial = model(), input = { ...featureValuesTemplate(initial), familyCode: 'OTHER-AUTO-FAMILY', version: 'other-version' }
  input.features[0].values = ['AUTO-NEW']
  const updated = importFeatureValues(JSON.stringify(input), initial)
  expect(availableValuesText((updated['featureDefinitions'] as JsonObject[])[0])).toBe('AUTO-NEW')
  expect(updated['familyCode']).toBeUndefined()
  expect(updated['version']).toBeUndefined()
  expect(availableValuesText((initial['featureDefinitions'] as JsonObject[])[0])).toBe('AUTO, A')
})
it('reports unknown feature codes separately from duplicate rows', () => {
  const initial = model(), input = featureValuesTemplate(initial)
  input.features.push(input.features[0])
  expect(() => importFeatureValues(JSON.stringify(input), initial)).toThrow('duplicate_features')
  input.features = [{ ...input.features[0], key: 'other_feature' }]
  expect(() => importFeatureValues(JSON.stringify(input), initial)).toThrow('unknown_features')
})
