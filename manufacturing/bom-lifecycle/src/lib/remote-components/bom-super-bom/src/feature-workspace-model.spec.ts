import { featureOwnerTargets, featureDisplayTargets, relatedFeatureRows, replaceAssignments, featureTreeRows, visibleFeatureTreeRows } from './feature-workspace-model'
import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'

const model: JsonObject = {
  featureDefinitions: [{ key: 'poles', name: '极数', categoryKey: 'electrical' }, { key: 'grade', name: '材料牌号', categoryKey: 'material' }],
  featureAssignments: [
    { key: 'p', definitionRef: 'poles', ownerKind: 'root', ownerRef: 'root' },
    { key: 'g', definitionRef: 'grade', ownerKind: 'object_class', ownerRef: 'metal' }
  ],
  objectClasses: [{ key: 'metal', name: '金属件' }, { key: 'rotor', name: '转子', parentClassId: 'metal' }],
  componentRoles: [{ key: 'front', name: '前端转子', allowedClassRefs: ['rotor'] }],
  nodes: [
    { nodeKey: 'assembly', description: '汽车总成' },
    { nodeKey: 'front_rotor', description: '前转子', parentNodeKey: 'assembly', objectClassRef: 'rotor', componentRoleRef: 'front' },
    { nodeKey: 'rear_rotor', description: '后转子', parentNodeKey: 'assembly', objectClassRef: 'rotor' },
    { nodeKey: 'shaft', description: '转轴', parentNodeKey: 'front_rotor' }
  ],
  featureUsages: [
    { key: 'u1', sourceAssignmentRef: 'p', targetOwnerKind: 'structure_node', targetOwnerRef: 'front_rotor', purposes: ['selection'], applicability: { all: [{ featureKey: 'series', operator: 'eq', value: 'AUTO-A' }] }, evidenceIds: ['e1'] },
    { key: 'u2', sourceAssignmentRef: 'p', targetOwnerKind: 'structure_node', targetOwnerRef: 'front_rotor', purposes: ['selection'], applicability: { all: [{ featureKey: 'series', operator: 'eq', value: 'AUTO-B' }] }, evidenceIds: ['e2'] },
    { key: 'u3', sourceAssignmentRef: 'p', targetOwnerKind: 'structure_node', targetOwnerRef: 'front_rotor', purposes: ['change_impact'], evidenceIds: ['e3'] }
  ]
}
const node = (ref: string) => featureOwnerTargets(model).find(t => t.kind === 'structure_node' && t.ref === ref)!

it('defaults to assembly objects without duplicating classes, roles or the assembly root', () => {
  const before = JSON.stringify(model)
  const targets = featureDisplayTargets(model)
  expect(targets.map(t => t.ref)).toEqual(['root', 'front_rotor', 'shaft', 'rear_rotor'])
  expect(targets[0].name).toBe('整机 · 汽车总成')
  expect(targets[1].parent).toBe('root:root')
  expect(targets[2].parent).toBe('structure_node:front_rotor')
  expect(JSON.stringify(model)).toBe(before)
  expect(featureDisplayTargets(model, 'classes').map(t => t.ref)).toEqual(['root', 'metal', 'rotor'])
  expect(featureDisplayTargets(model, 'roles').map(t => t.ref)).toEqual(['root', 'front'])
})

it('deduplicates referenced features while preserving every conditional rule and evidence', () => {
  const rows = relatedFeatureRows(model, node('front_rotor'))
  expect(rows).toHaveLength(2)
  expect(rows[0].inherited).toBe(true)
  const reference = rows[1]
  expect(reference.assignment?.['ownerKind']).toBe('root')
  expect(reference.usages).toEqual(model['featureUsages'])
  expect(reference.usages?.map(u => u['key'])).toEqual(['u1', 'u2', 'u3'])
  expect(featureTreeRows(model).filter(r => r.feature && r.target.ref === 'front_rotor')).toHaveLength(2)
})

it('does not transfer requirements to the rear instance or inherit through composition', () => {
  expect(relatedFeatureRows(model, node('rear_rotor')).map(r => r.definition['key'])).toEqual(['grade'])
  expect(relatedFeatureRows(model, node('shaft'))).toEqual([])
})

it('resolves explicit class and role usages for a node, keeping their original scopes', () => {
  const scoped = { ...model, featureUsages: [
    { key: 'class-use', sourceAssignmentRef: 'p', targetOwnerKind: 'object_class', targetOwnerRef: 'metal' },
    { key: 'role-use', sourceAssignmentRef: 'p', targetOwnerKind: 'component_role', targetOwnerRef: 'front' }
  ] }
  expect(relatedFeatureRows(scoped, node('front_rotor')).find(r => r.usage)?.usages?.map(u => u['key'])).toEqual(['class-use', 'role-use'])
  expect(relatedFeatureRows(scoped, node('rear_rotor')).find(r => r.usage)?.usages?.map(u => u['key'])).toEqual(['class-use'])
  expect(relatedFeatureRows(scoped, { kind: 'component_role', ref: 'front', name: '' }).some(r => r.inherited)).toBe(false)
})

it('lets nearer node constraints override inherited attributes without rewriting source assignments', () => {
  const custom = { ...model, featureAssignments: [...model['featureAssignments'] as JsonObject[], { key: 'node-grade', definitionRef: 'grade', ownerKind: 'structure_node', ownerRef: 'front_rotor' }] }
  const rows = relatedFeatureRows(custom, node('front_rotor')).filter(r => r.definition['key'] === 'grade')
  expect(rows).toHaveLength(1)
  expect(rows[0].assignment?.['key']).toBe('node-grade')
  expect(rows[0].inherited).toBe(false)
})

it('keeps root-node owned features under the merged visual root with their original ownership', () => {
  const merged = { ...model, featureAssignments: [...model['featureAssignments'] as JsonObject[], { key: 'root-node', definitionRef: 'grade', ownerKind: 'structure_node', ownerRef: 'assembly' }] }
  const row = featureTreeRows(merged).find(r => r.feature?.assignment?.['key'] === 'root-node')!
  expect(row.parent).toBe('root:root')
  expect(row.feature?.assignment?.['ownerRef']).toBe('assembly')
})

it('keeps multiple top assemblies separate', () => {
  const targets = featureDisplayTargets({ ...model, featureUsages: [], nodes: [{ nodeKey: 'a', description: '前驱总成' }, { nodeKey: 'b', description: '后驱总成' }] })
  expect(targets.map(t => t.ref)).toEqual(['root', 'a', 'b'])
  expect(targets.slice(1).every(t => t.parent === 'root:root')).toBe(true)
})

it('searches referenced features and retains their assembly ancestors', () => {
  const rows = featureTreeRows(model, '极数')
  expect(rows.filter(r => !r.feature).map(r => r.target.ref)).toEqual(['root', 'front_rotor'])
  expect(rows.filter(r => r.feature)).toHaveLength(2)
  expect(new Set(rows.map(r => r.id)).size).toBe(rows.length)
  const filtered = featureTreeRows(model, '', 'electrical', new Set(['poles']))
  expect(filtered.filter(r => r.feature)).toHaveLength(2)
  expect(featureTreeRows(model, '', 'all', new Set())).toEqual([])
})

it('collapses a complete subtree and reveals filtered results without changing the collapsed state', () => {
  const rows = featureTreeRows(model), closed = new Set(['structure_node:front_rotor'])
  const visible = visibleFeatureTreeRows(rows, closed)
  expect(visible.some(r => r.target.ref === 'shaft')).toBe(false)
  expect(visible.some(r => r.target.ref === 'front_rotor' && r.feature)).toBe(false)
  expect(visibleFeatureTreeRows(rows, closed, true)).toEqual(rows)
})

it('keeps categories available for models without configuration nodes and unassigned definitions visible', () => {
  expect(featureDisplayTargets({ ...model, nodes: [], featureUsages: [] }).some(t => t.ref === 'metal')).toBe(true)
  const result = featureTreeRows({ ...model, featureAssignments: [] })
  expect(result.filter(r => r.feature).map(r => r.parent)).toEqual(['unassigned:unassigned', 'unassigned:unassigned'])
})

it('preserves assignment order when editing a source definition', () => {
  const all = [{ key: 'a', definitionRef: 'x' }, { key: 'b', definitionRef: 'y' }, { key: 'c', definitionRef: 'x' }]
  expect(replaceAssignments(all, 'x', [{ ...all[0], required: true }, all[2], { key: 'd', definitionRef: 'x' }]).map(a => a['key'])).toEqual(['a', 'b', 'c', 'd'])
})
