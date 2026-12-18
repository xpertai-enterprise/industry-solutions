import { parseSuperBomModel } from './super-bom-model'
import { superBomFixture } from '../../../scripts/super-bom-import/model-fixture'
import { applyComponentMapping, componentMappingTargets, componentMappingWorkspace, suggestComponentMappings } from './pbom-component-mapping'

function model() {
  return parseSuperBomModel(superBomFixture({ nodes: [
    { nodeKey: 'front-cover', description: '汽车前端盖', nodeType: 'assembly', position: 1, quantity: 1, unit: 'PC', baseIncluded: true, objectClassRef: 'cover', metadata: {}, evidenceIds: [] },
    { nodeKey: 'rear-cover', description: '汽车后端盖', nodeType: 'assembly', position: 2, quantity: 1, unit: 'PC', baseIncluded: true, objectClassRef: 'cover', metadata: {}, evidenceIds: [] },
  ], objectClasses: [{ key: 'cover', revision: 1, name: '汽车端盖', featureDefinitionRefs: [], evidenceIds: [] }],
    features: [{ key: 'power', name: '驱动功率', valueType: 'string', ownerKind: 'root', ownerRef: 'root', requirementCategoryCode: 'configuration' }],
    featureUsages: [{ key: 'cover-power', sourceAssignmentRef: 'power', targetOwnerKind: 'structure_node', targetOwnerRef: 'front-cover', purposes: ['selection'], evidenceIds: [] }],
    requirementCategories: [{ code: 'configuration', name: '汽车配置', position: 0, evidenceIds: [] }], rules: [] }))
}

test('maps an occurrence to a super BOM node and limits reviewed evidence to referenced root features', () => {
  const m = model(), target = componentMappingTargets(m).find(t => t.nodeKey === 'front-cover')!
  expect(target.rootReferences).toEqual([{ featureKey: 'power', name: '驱动功率' }])
  const node = { nodeKey: 'P', level: 1, name: '汽车前端盖加工件', attributes: {} }
  const suggestions = suggestComponentMappings(node, [target])
  expect(suggestions[0]).toMatchObject({ nodeKey: 'front-cover' })
  const attrs = applyComponentMapping(m, node, { nodeKey: 'P', status: 'mapped', superBomNodeKey: 'front-cover', evidenceFeatureKeys: ['power'], reason: '' }, 'hash', 'now')
  expect(attrs).toMatchObject({ superBomNodeKey: 'front-cover', objectClassRef: 'cover', pbomComponentMapping: { status: 'mapped', modelHash: 'hash' } })
  expect(componentMappingWorkspace(m, [{ ...node, attributes: attrs }], 'hash').summary).toMatchObject({ mapped: 1, unmapped: 0 })
})

test('does not suggest a casting node for a machined or opposite-side component', () => {
  const m = model(), targets = componentMappingTargets(m)
  expect(suggestComponentMappings({ nodeKey: 'P', level: 1, name: '汽车后端盖铸件', attributes: {} }, targets.filter(t => t.nodeKey === 'front-cover'))).toEqual([])
})
