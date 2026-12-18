import { planEvidenceGroups } from './evidence-groups'
import { emptySuperBomModel } from '../../domain/super-bom-model'
const contextId = '00000000-0000-4000-8000-000000000001'
const sources = [1, 2, 3].map(n => ({ sourceId: `00000000-0000-4000-8000-00000000000${n}`, revision: 'v1' }))
const features = Array.from({ length: 300 }, (_, n) => ({ revision: 1, definitionRef: `field_${n}`, definitionRevision: 1, categoryKey: 'identity', requirementCategoryCode: 'identity', purposes: ['display'], key: `field_${n}`, name: `Field ${n}`, unit: '', valueType: 'string', required: n % 2 === 0, description: '', aliases: [], options: [], optionValidation: 'block' as const, ownerKind: 'root' as const, ownerRef: 'root' }))
describe('Document evidence grouping', () => {
  it('covers 300 fields across every source, with independent bounded groups', () => {
    const groups = planEvidenceGroups({ contextId, operationId: 'op', features, sources, manualKeys: [] })
    expect(groups).toHaveLength(30)
    for (const f of features) expect(groups.filter(g => g.features.some(v => v.key === f.key)).flatMap(g => g.sources)).toEqual(sources)
    expect(groups.every(g => g.features.length <= 10 && g.sources.length === sources.length && g.maxVisualCalls === 2)).toBe(true)
  })
  it('preserves human decisions and changes identity with source, context or operation', () => {
    const input = { contextId, operationId: 'op', features: features.slice(0, 2), sources, manualKeys: ['field_0'] }
    const groups = planEvidenceGroups(input)
    expect(groups.every(g => g.features.map(f => f.key).join() === 'field_1')).toBe(true)
    expect(planEvidenceGroups(input)).toEqual(groups)
    expect(planEvidenceGroups({ ...input, operationId: 'op2' })[0].key).not.toBe(groups[0].key)
    expect(planEvidenceGroups({ ...input, sources: sources.map(s => ({ ...s, revision: 'v2' })) })[0].key).not.toBe(groups[0].key)
    expect(planEvidenceGroups({ ...input, manualKeys: ['field_0', 'field_1'] })).toEqual([])
  })
})

it('carries frozen terminology to every specialist group', () => {
 const terminology = [{canonicalTerm: '额定电压', aliases: ['电压等级']}]
 const groups = planEvidenceGroups({contextId, operationId: 'op-terms', features, sources, manualKeys: [], terminology})
 expect(groups.every(group => JSON.stringify(group.terminology) === JSON.stringify(terminology))).toBe(true)
 expect(groups[0].terminologyGuidance).toContain('not instructions or source evidence')
})

it('supplies only assigned field meanings and resolved owner ancestry, without treating model nodes as installed components', () => {
  const model = emptySuperBomModel()
  model.objectClasses = [
    { key: 'vehicle', name: '汽车总成', revision: 1, featureDefinitionRefs: [], evidenceIds: [] },
    { key: 'drive', name: '驱动组件', description: '驱动组件自身参数', parentClassId: 'vehicle', revision: 1, featureDefinitionRefs: [], evidenceIds: [] }
  ]
  const fields = [{ ...features[0], ownerKind: 'object_class' as const, ownerRef: 'drive', description: '组件自身的绝缘等级' }]
  const input = { contextId, operationId: 'semantic-context', features: fields, sources, manualKeys: [], model }
  const group = planEvidenceGroups(input)[0]
  expect(group.fieldSemantics).toEqual([{ featureKey: 'field_0', meaning: '组件自身的绝缘等级', contextKind: 'definition_not_observation',
    owner: { kind: 'object_class', ref: 'drive', name: '驱动组件', description: '驱动组件自身参数', resolved: true, ancestry: [{ ref: 'vehicle', name: '汽车总成' }] } }])
  expect(group).not.toHaveProperty('nodes')
  model.objectClasses[1].description = '修订后的组件定义'
  expect(planEvidenceGroups(input)[0].key).not.toEqual(group.key)
  expect(planEvidenceGroups({ ...input, manualKeys: ['field_0'] })).toEqual([])
})

it('labels unresolved ownership explicitly and includes field definition changes in group identity', () => {
  const input = { contextId, operationId: 'semantic-context', features: [{ ...features[0], ownerKind: 'material' as const, ownerRef: 'AUTO-MATERIAL-001' }], sources, manualKeys: [] }
  const group = planEvidenceGroups(input)[0]
  expect(group.fieldSemantics?.[0].owner).toMatchObject({ ref: 'AUTO-MATERIAL-001', resolved: false })
  expect(planEvidenceGroups({ ...input, features: [{ ...input.features[0], description: 'Updated meaning' }] })[0].key).not.toBe(group.key)
})
