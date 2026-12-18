jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { emptySuperBomModel, upsertSuperBomFeature, getSuperBomFeatures } from '../../domain/super-bom-model'
import { superBomFeatureSchema } from '../../domain/super-bom-characteristics'
import { buildFeatureCandidate } from './feature-candidate'
import { featureRevisionSchema } from './feature-revision-contracts'
import { featureDiagnostics } from '../runtime/engineering'
import { requirementRoute } from './requirement-route'
import { revisionProductCheck, revisionRuleCheck } from './feature-revision-impact'
function fixture() {
  const model = emptySuperBomModel()
  model.requirementCategories = [{ code: 'automotive', name: 'Automotive', position: 0, evidenceIds: [] }]
  upsertSuperBomFeature(model, superBomFeatureSchema.parse({ key: 'power', definitionRef: 'power', definitionRevision: 1, revision: 1,
    name: 'Rated power', categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'], valueType: 'number', unit: 'kW', ownerKind: 'root', ownerRef: 'root' }))
  upsertSuperBomFeature(model, superBomFeatureSchema.parse({ key: 'cooling', definitionRef: 'cooling', definitionRevision: 1, revision: 1,
    name: 'Cooling', categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'], valueType: 'enum', optionValidation: 'warn', options: [{ value: 'air' }, { value: 'liquid' }], ownerKind: 'root', ownerRef: 'root' }))
  return model
}
const base = { featureKey: 'power', definitionRevision: 1 }
const observation = { featureKey: 'power', value: 150, unit: 'kW', confidence: 1, evidence: [] }
it('versions a definition without mutating the baseline and checks values against tightened ranges', () => {
  const baseline = fixture(), before = JSON.stringify(baseline)
  const candidate = featureRevisionSchema.parse({ ...base, kind: 'feature_definition_update', change: { field: 'valueDomain', valueDomain: { minimum: 200, maximum: 500 } } })
  const next = buildFeatureCandidate(baseline, candidate, [])
  expect(getSuperBomFeatures(next)[0].definitionRevision).toBe(2)
  expect(featureDiagnostics(next, [observation])).toContain('feature_value_outside_domain:power')
  expect(JSON.stringify(baseline)).toBe(before)
  const check = revisionProductCheck([{ id: 'auto', revision: 1, lineNo: '1', model: 'AUTO-MOTOR-001', phase: 'locked', observations: [observation] }], baseline, next)
  expect(check).toMatchObject({ blocking: false, passed: false })
  expect(check.details).toContain('1 个采用后仍需处理')
})
it('preserves definition revisions for changes to one assignment and reports missing required values', () => {
  const candidate = featureRevisionSchema.parse({ ...base, kind: 'feature_assignment_update', change: { field: 'required', required: true } })
  const next = buildFeatureCandidate(fixture(), candidate, [])
  expect(getSuperBomFeatures(next)[0].definitionRevision).toBe(1)
  expect(featureDiagnostics(next, [])).toContain('required_feature_missing:power')
})
it('retires only existing options, blocks them even in warning mode, and keeps the old version readable', () => {
  const baseline = fixture()
  const candidate = featureRevisionSchema.parse({ ...base, featureKey: 'cooling', kind: 'enum_option_retire', values: ['air'] })
  const next = buildFeatureCandidate(baseline, candidate, [])
  expect(getSuperBomFeatures(next)[1].options).toEqual([{ value: 'liquid' }])
  expect(featureDiagnostics(next, [{ ...observation, featureKey: 'cooling', value: 'air', unit: undefined }])).toContain('feature_option_retired:cooling')
  expect(getSuperBomFeatures(baseline)[1].options).toHaveLength(2)
  expect(() => buildFeatureCandidate(baseline, { ...candidate, values: ['absent'] }, [])).toThrow()
  expect(() => buildFeatureCandidate(next, { kind: 'enum_extension', featureKey: 'cooling', options: [{ value: 'air', label: 'Air' }], bindings: [] }, [])).toThrow('retired')
})
it('rejects stale revisions, no-op changes and empty enum types', () => {
  const candidate = featureRevisionSchema.parse({ ...base, kind: 'feature_definition_update', change: { field: 'valueType', valueType: 'number', unit: 'kW', options: [] } })
  expect(() => buildFeatureCandidate(fixture(), candidate, [])).toThrow('unchanged')
  expect(() => buildFeatureCandidate(fixture(), { ...candidate, definitionRevision: 5 }, [])).toThrow('revision')
  expect(() => buildFeatureCandidate(fixture(), featureRevisionSchema.parse({ ...candidate, change: { field: 'valueType', valueType: 'enum', unit: null, options: [] } }), [])).toThrow()
})
it.each([['alias', 'feedback'], ['normalization', 'feedback'], ['new_feature', 'model'], ['enum_extension', 'model'], ['feature_definition_update', 'model'], ['feature_assignment_update', 'model'], ['enum_option_retire', 'model'], ['business_info', 'business'], ['structure_change', 'engineering'], ['source_conflict', 'conflict'], ['clarification', 'clarification']] as const)('routes %s by its type', (category, channel) => {
  expect(requirementRoute(category).channel).toBe(channel)
})

it('updates all uses of a shared definition without changing their individual policies', () => {
  const baseline = fixture()
  baseline.featureAssignments.push({ ...baseline.featureAssignments[0], key: 'aux_power', required: true })
  const change = featureRevisionSchema.parse({ ...base, kind: 'feature_definition_update', change: { field: 'valueDomain', valueDomain: { maximum: 300 } } })
  const next = buildFeatureCandidate(baseline, change, [])
  expect(next.featureAssignments.filter(item => item.definitionRef === 'power').map(item => [item.key, item.definitionRevision, item.required])).toEqual([['power', 2, false], ['aux_power', 2, true]])
})
it('keeps historical product validation unchanged until it adopts the revised model', () => {
  const baseline = fixture(); baseline.featureDefinitions[0].valueDomain = { maximum: 100, minimumInclusive: true, maximumInclusive: true }
  expect(featureDiagnostics(baseline, [observation])).toEqual([])
  const next = buildFeatureCandidate(baseline, featureRevisionSchema.parse({ ...base, kind: 'feature_definition_update', change: { field: 'valueDomain', valueDomain: { maximum: 120 } } }), [])
  expect(featureDiagnostics(next, [observation])).toContain('feature_value_outside_domain:power')
  expect(featureDiagnostics(baseline, [observation])).toEqual([])
})

it('blocks publication when a structured configuration condition still uses a retired option', () => {
  const baseline = fixture()
  baseline.nodes.push({ nodeKey: 'root', nodeType: 'assembly', description: 'Automotive drive', quantity: 1, unit: 'EA', baseIncluded: true, position: 0, metadata: {}, evidenceIds: [] })
  baseline.rules.push({ code: 'cooling_rule', name: 'Cooling rule', priority: 1, targetNodeKey: 'root', action: 'include', condition: { all: [{ featureKey: 'cooling', operator: 'eq', value: 'air' }] }, active: true, evidenceIds: [] })
  const candidate = featureRevisionSchema.parse({ ...base, featureKey: 'cooling', kind: 'enum_option_retire', values: ['air'] })
  const model = buildFeatureCandidate(baseline, candidate, [])
  expect(revisionRuleCheck(baseline, model, candidate)).toMatchObject({ passed: false, blocking: true })
})
it('cannot submit a model revision through an ordinary discovery tool', () => {
  const { discoveredFeatureGapSchema } = jest.requireActual<typeof import('./contracts')>('./contracts')
  expect(discoveredFeatureGapSchema.safeParse({ label: 'Power', value: 150, category: 'feature_assignment_update', explanation: 'Request', evidence: [] }).success).toBe(false)
})

it('enforces a revised inherited constraint at child feature uses without changing the frozen model', () => {
  const baseline = fixture()
  baseline.objectClasses.push(
    { key: 'drive', name: 'Automotive drive', revision: 1, featureDefinitionRefs: [], evidenceIds: [] },
    { key: 'aux_drive', name: 'Auxiliary drive', revision: 1, parentClassId: 'drive', featureDefinitionRefs: [], evidenceIds: [] }
  )
  Object.assign(baseline.featureAssignments[0], { ownerKind: 'object_class', ownerRef: 'drive' })
  baseline.featureAssignments.push({ ...baseline.featureAssignments[0], key: 'aux_power', ownerRef: 'aux_drive' })
  const change = featureRevisionSchema.parse({ ...base, kind: 'feature_assignment_update', change: { field: 'valueConstraint', valueConstraint: { maximum: 100 } } })
  const next = buildFeatureCandidate(baseline, change, [])
  expect(getSuperBomFeatures(next).find(item => item.key === 'aux_power')).toMatchObject({ constraintValidationVersion: 1, valueConstraint: { maximum: 100 } })
  expect(featureDiagnostics(next, [{ ...observation, featureKey: 'aux_power' }])).toContain('feature_value_outside_assignment_constraint:aux_power')
  expect(featureDiagnostics(baseline, [{ ...observation, featureKey: 'aux_power' }])).toEqual([])
})
