import { text, type StudioBomNode } from '../../document-bom/contracts'
import { projectPlanOperation } from '../../document-bom/runtime/plan-view'
import { buildChangeTree, filteredChangeRows, selectedChangeRow } from './change-tree-model'

const node = (key: string, parentKey: string | null): StudioBomNode => ({ key, parentKey, name: text(`汽车组件 ${key}`, `Automotive component ${key}`), materialNo: `AUTO-${key}`, quantity: 1, unit: 'EA', change: 'unchanged' })
const referenceTree = [node('motor', null), node('stator', 'motor'), node('winding', 'stator'), node('rotor', 'motor'), node('bearing', 'rotor')]
const base = { evidence: [], status: 'pending' as const, origin: 'feature_delta' as const }

it('renders unapproved additions under their actual parent even when no proposed tree exists, without modifying the reference', () => {
  const input = { referenceTree: structuredClone(referenceTree), operations: [projectPlanOperation({ ...base, id: 'sensor', type: 'add_component', targetNodeKey: 'motor', parentNodeKey: 'stator', materialName: '汽车电机测温组件', quantity: 6, unit: 'EA' })] }
  const before = structuredClone(input)
  const model = buildChangeTree(input)
  expect(input).toEqual(before)
  expect(model.rows.get('change:sensor')).toMatchObject({ node: { parentKey: 'stator', materialNo: '', quantity: 6 }, change: 'added' })
  expect(model.rows.get('change:sensor')?.before).toBeUndefined()
  expect(model.rows.get('stator')?.change).toBe('unchanged')
  expect(selectedChangeRow(model, 'sensor')?.node.key).toBe('change:sensor')
  expect(filteredChangeRows(model, new Set(model.tree.branchKeys), '', false).map(row => row.node.key)).toEqual(['motor', 'stator', 'winding', 'change:sensor', 'rotor', 'bearing'])
})

it('preserves deleted assemblies and descendants at their original positions, recording which deletion affects the children', () => {
  const model = buildChangeTree({ referenceTree, operations: [projectPlanOperation({ ...base, id: 'delete', type: 'remove_component', targetNodeKey: 'rotor' })] })
  expect(model.rows.size).toBe(referenceTree.length)
  expect(model.rows.get('bearing')).toMatchObject({ before: { materialNo: 'AUTO-bearing' }, after: undefined, change: 'removed', removedBy: 'rotor' })
  expect(model.rows.get('bearing')?.operations).toEqual([])
  expect(model.rows.get('stator')?.change).toBe('unchanged')
})

it('groups independent edits on one row and keeps before/after material and quantity values separate', () => {
  const operations = [
    projectPlanOperation({ ...base, id: 'replace', type: 'replace_component', targetNodeKey: 'bearing', materialNo: 'AUTO-NEW-BEARING', materialName: '汽车高温轴承' }),
    projectPlanOperation({ ...base, id: 'qty', type: 'update_quantity', targetNodeKey: 'bearing', newValue: 2 }),
    projectPlanOperation({ ...base, id: 'attr', type: 'update_component_attribute', targetNodeKey: 'bearing', featureKey: 'grade', newValue: 'B' })
  ]
  const model = buildChangeTree({ referenceTree, operations })
  expect(model.rows.get('bearing')).toMatchObject({ node: { materialNo: 'AUTO-bearing', quantity: 1 }, before: { quantity: 1 }, after: { materialNo: 'AUTO-NEW-BEARING', quantity: 2 }, change: 'updated' })
  expect(model.rows.get('bearing')?.operations).toHaveLength(3)
  expect(selectedChangeRow(model, 'qty')?.node.key).toBe('bearing')
})

it('retains unknown targets outside the tree rather than silently modifying the product root', () => {
  const operations = [projectPlanOperation({ ...base, id: 'missing-target', type: 'update_component_attribute', targetNodeKey: 'not-a-node', newValue: 'B' }), projectPlanOperation({ ...base, id: 'missing-parent', type: 'add_component', targetNodeKey: 'motor', parentNodeKey: 'not-a-node', materialName: '汽车附件', quantity: 1 })]
  const model = buildChangeTree({ referenceTree, operations })
  expect(model.unlocated).toEqual(operations)
  expect(model.rows.get('motor')?.change).toBe('unchanged')
  expect(model.rows.size).toBe(referenceTree.length)
})

it('keeps search and change matches in ancestor context without changing the saved expansion set', () => {
  const model = buildChangeTree({ referenceTree, operations: [projectPlanOperation({ ...base, id: 'replace', type: 'replace_component', targetNodeKey: 'bearing', materialNo: 'AUTO-BRAND-B' })] })
  const collapsed = new Set<string>()
  expect(filteredChangeRows(model, collapsed, '', true).map(row => row.node.key)).toEqual(['motor', 'rotor', 'bearing'])
  expect(filteredChangeRows(model, collapsed, 'AUTO-BRAND-B', false).map(row => row.node.key)).toEqual(['motor', 'rotor', 'bearing'])
  expect(filteredChangeRows(model, collapsed, 'missing query', false)).toEqual([])
  expect(filteredChangeRows(model, collapsed, '', false).map(row => row.node.key)).toEqual(['motor'])
  expect(collapsed.size).toBe(0)
})

it('shows a move at its original location and retains its actual destination metadata', () => {
  const operation = projectPlanOperation({ ...base, id: 'move', type: 'move_component', targetNodeKey: 'bearing', parentNodeKey: 'stator' })
  const model = buildChangeTree({ referenceTree, operations: [operation] })
  expect(model.rows.get('bearing')?.node.parentKey).toBe('rotor')
  expect(model.rows.get('bearing')?.operations[0].parentKey).toBe('stator')
})

it('rejects malformed reference hierarchies instead of looping or dropping nodes', () => {
  expect(() => buildChangeTree({ referenceTree: [...referenceTree, node('motor', null)], operations: [] })).toThrow('duplicate_bom_node')
  expect(() => buildChangeTree({ referenceTree: [node('orphan', 'missing')], operations: [] })).toThrow('bom_parent_missing')
  expect(() => buildChangeTree({ referenceTree: [node('a', 'b'), node('b', 'a')], operations: [] })).toThrow('bom_cycle')
})
