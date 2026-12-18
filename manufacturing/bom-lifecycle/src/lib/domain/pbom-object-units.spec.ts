import { emptySuperBomModel, superBomModelSchema, type SuperBomModel } from './super-bom-model'
import { compareObjectFeatures } from './pbom-object-comparison'

function model(unit: string) {
  return superBomModelSchema.parse({ ...emptySuperBomModel(),
    requirementCategories: [{ code: 'electrical', name: '汽车电驱性能' }],
    featureDefinitions: [{ key: 'drive_power', name: '汽车驱动功率', revision: 1, valueType: 'number', ...(unit ? { unit } : {}),
      categoryKey: 'electrical', requirementCategoryCode: 'electrical', purposes: ['display'] }],
    featureAssignments: [{ key: 'drive_power', definitionRef: 'drive_power', definitionRevision: 1,
      ownerKind: 'root', ownerRef: 'root', required: true, matchPolicy: { requiredForMatch: true, mode: 'exact', weight: 10 } }]
  })
}
function compare(caseModel: SuperBomModel, referenceModel: SuperBomModel, caseUnit?: string, referenceUnit?: string, referenceValue = 80) {
  return compareObjectFeatures(caseModel, [{ featureKey: 'drive_power', value: 80, unit: caseUnit }],
    [{ featureKey: 'drive_power', featureName: '汽车驱动功率', normalizedValue: referenceValue, unit: referenceUnit }], [], [], referenceModel)[0]
}

it.each([['', 'kW'], ['kW', '']])('reconciles a missing numeric definition unit (%s, %s) using two explicit agreeing facts', (a, b) => {
  const oldModel = model(a), newModel = model(b), before = JSON.stringify({ oldModel, newModel })
  expect(compare(oldModel, newModel, 'kW', 'kW')).toMatchObject({ status: 'matched', caseValue: '80', referenceValue: '80', required: true })
  expect(compare(oldModel, newModel, ' kW ', 'kW', 90)).toMatchObject({ status: 'value_mismatch', referenceValue: '90' })
  expect(JSON.stringify({ oldModel, newModel })).toBe(before)
})

it.each([
  [undefined, 'kW'], ['kW', undefined], ['', ''], ['W', 'kW'], ['W', 'W']
])('does not infer or convert missing/conflicting fact units (%s, %s)', (a, b) => {
  expect(compare(model(''), model('kW'), a, b).status).toBe('contract_mismatch')
})

it('keeps explicit definition disagreements and normal unit mismatches blocked', () => {
  expect(compare(model('W'), model('kW'), 'kW', 'kW').status).toBe('contract_mismatch')
  expect(compare(model('kW'), model('kW'), 'W', 'kW').status).toBe('unit_mismatch')
  expect(compare(model(''), model(''), 'kW', undefined).status).toBe('unit_mismatch')
})

it.each(['definition', 'revision', 'owner', 'type'] as const)('preserves the %s contract boundary even when explicit units agree', boundary => {
  const reference = model('kW')
  if (boundary === 'definition') {
    reference.featureDefinitions[0].key = 'other_power'
    reference.featureAssignments[0].definitionRef = 'other_power'
  } else if (boundary === 'revision') {
    reference.featureDefinitions[0].revision = 2
    reference.featureAssignments[0].definitionRevision = 2
  } else if (boundary === 'owner') {
    reference.featureAssignments[0].ownerKind = 'structure_node'
    reference.featureAssignments[0].ownerRef = 'drive'
  } else reference.featureDefinitions[0].valueType = 'string'
  expect(compare(model(''), reference, 'kW', 'kW').status).toBe('contract_mismatch')
})
