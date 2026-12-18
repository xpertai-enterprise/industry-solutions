import { superBomFixture } from '../../../scripts/super-bom-import/model-fixture'
import { parseSuperBomModel } from './super-bom-model'
import { buildPbomExtractionPlan } from './pbom-extraction-plan'
import { pbomFeatureTargets, pbomFeatureReferences } from './pbom-feature-targets'
import { extractionSources } from './pbom-extraction-batch'

function fixture() {
  const model = parseSuperBomModel(superBomFixture({
    nodes: [], rules: [], requirementCategories: [{ code: 'geometry', name: '汽车参数' }],
    features: [{ key: 'power', name: '总成功率', valueType: 'number', requirementCategoryCode: 'geometry', ownerKind: 'root', ownerRef: 'root' },
      { key: 'bore', name: '轴承内径', valueType: 'number', requirementCategoryCode: 'geometry', ownerKind: 'object_class', ownerRef: 'bearing' }],
    objectClasses: [{ key: 'bearing', revision: 1, name: '汽车轴承', featureDefinitionRefs: [] }, { key: 'front-bearing', revision: 1, parentClassId: 'bearing', name: '前轴承', featureDefinitionRefs: [] }],
    featureUsages: [{ key: 'ref-power', sourceAssignmentRef: 'power', targetOwnerKind: 'object_class', targetOwnerRef: 'bearing', purposes: ['selection'] }],
  }))
  return { model, root: { name: '汽车驱动总成', superBomContentHash: 'pinned' }, nodes: [
    { nodeKey: 'F', level: 1, name: '前轴承', attributes: { objectClassRef: 'front-bearing' } },
    { nodeKey: 'B', level: 1, name: '后轴承', attributes: { objectClassRef: 'bearing' } },
    { nodeKey: 'U', level: 1, name: '待分类汽车组件', attributes: {} },
  ], values: [], candidates: [] }
}
it('extracts a root assignment once and each owned component occurrence independently; references add no facts', () => {
  const input = fixture(), plan = buildPbomExtractionPlan(input)
  expect(plan.summary).toMatchObject({ rootMissing: 1, componentMissing: 2, referenceCount: 2, classificationRequired: [{ nodeKey: 'U', name: '待分类汽车组件' }] })
  expect(pbomFeatureTargets(input.model, input.nodes).map(t => [t.nodeKey ?? '', t.definition.key])).toEqual([['', 'power'], ['F', 'bore'], ['B', 'bore']])
  expect(plan.batches.flatMap(b => b.objects.flatMap(o => b.definitions.map(f => [o.owner?.nodeKey ?? '', f.key])))).toEqual([['', 'power'], ['F', 'bore'], ['B', 'bore']])
  expect(pbomFeatureReferences(input.model, input.nodes, []).every(r => r.sourceResolved && r.sourceNodeKey === '')).toBe(true)
})
it('skips zero, pending candidates and false applicability; unresolved applicability remains explicit', () => {
  const input = fixture()
  input.model.featureAssignments.find(f => f.key === 'bore')!.applicability = { all: [{ featureKey: 'power', operator: 'gte', value: 100 }] }
  const plan = buildPbomExtractionPlan({ ...input, values: [{ featureKey: 'power', normalizedValue: 0 }], candidates: [{ nodeKey: 'F', featureKey: 'bore', status: 'pending' }] })
  expect(plan.summary).toMatchObject({ rootMissing: 0, componentMissing: 0, inapplicableCount: 2, pendingCandidateCount: 1 })
  expect(plan.batches).toHaveLength(0)
  expect(buildPbomExtractionPlan({ ...fixture(), candidates: [{ nodeKey: '', featureKey: 'power', status: 'pending' }] }).summary.rootMissing).toBe(0)
})
it('does not arbitrarily select a value from multiple source occurrences', () => {
  const input = fixture()
  input.model.featureUsages.push({ key: 'ref-bore', sourceAssignmentRef: 'bore', targetOwnerKind: 'node_instance', targetOwnerRef: 'U', purposes: ['selection'], evidenceIds: [] })
  expect(pbomFeatureReferences(input.model, input.nodes, []).find(r => r.nodeKey === 'U')).toMatchObject({ sourceResolved: false, sourceNodeKey: null })
})
it('identifies unavailable evidence before calling the Agent', () => {
  const input = fixture(); input.root.name = ''; input.nodes = []
  expect(buildPbomExtractionPlan(input).summary).toMatchObject({ rootMissing: 1, batchCount: 0, noEvidence: [{ featureKey: 'power', hasSource: false }] })
})
it('includes component text in the root evidence set only after an explicit reviewed mapping', () => {
  const input = fixture()
  input.model.nodes.push({ nodeKey: 'bearing-slot', description: '汽车前轴承位', nodeType: 'assembly', position: 1, quantity: 1, unit: 'PC', baseIncluded: true, objectClassRef: 'bearing', metadata: {}, evidenceIds: [] })
  input.model.featureUsages.push({ key: 'slot-power', sourceAssignmentRef: 'power', targetOwnerKind: 'structure_node', targetOwnerRef: 'bearing-slot', purposes: ['selection'], evidenceIds: [] })
  input.nodes[0].name = '汽车前轴承 6312/C3 人本'
  input.nodes[0].attributes = { superBomNodeKey: 'bearing-slot', pbomComponentMapping: { nodeKey: 'F', status: 'mapped', superBomNodeKey: 'bearing-slot', evidenceFeatureKeys: ['power'], modelHash: 'pinned', reason: '' } }
  const sources = extractionSources(input.root, input.nodes.map(n => ({ ...n, description: n.name, remark: '', material: '', dimension: '' })), input.model, 'pinned')
  expect(sources.find(s => s.id === 'node:F:name')).toMatchObject({ text: expect.stringContaining('6312/C3'), rootFeatureKeys: ['power'], nodeKey: 'F' })
  expect(sources.some(s => s.id === 'component-evidence:F')).toBe(false)
})
it('resolves structure, role and material ownership consistently for coverage and extraction', () => {
  const input = fixture()
  input.nodes[0].attributes = { objectClassRef: 'front-bearing', superBomNodeKey: 'bearing-slot', componentRole: 'bearing-role', materialRef: 'AUTO-BEARING' } as typeof input.nodes[0]['attributes']
  for (const [ownerKind, ownerRef] of [['structure_node', 'bearing-slot'], ['component_role', 'bearing-role'], ['material', 'AUTO-BEARING']] as const) {
    Object.assign(input.model.featureAssignments.find(f => f.key === 'bore')!, { ownerKind, ownerRef })
    expect(pbomFeatureTargets(input.model, input.nodes).filter(t => t.nodeKey).map(t => t.nodeKey)).toEqual(['F'])
    expect(buildPbomExtractionPlan(input).summary.componentMissing).toBe(1)
  }
})
