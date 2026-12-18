import { compareStructure, describeStructure } from './component-structure'
const nodes = [
  { nodeKey: 'assembly', attributes: { objectClassRef: 'wheel-hub', componentRole: 'front-axle' } },
  { nodeKey: 'front', parentNodeKey: 'assembly', attributes: { objectClassRef: 'bearing', componentRole: 'front-bearing' }, referenceDesignator: 'front' },
  { nodeKey: 'rear', parentNodeKey: 'assembly', attributes: { objectClassRef: 'bearing', componentRole: 'rear-bearing' }, referenceDesignator: 'rear' }
]
it('keeps occurrence roles and positions separate even when other facts coincide', () => {
  const descriptors = describeStructure(nodes, 'AUTO-WHEEL'), front = descriptors.get('front')!, rear = descriptors.get('rear')!
  expect(compareStructure(front, front)).toMatchObject({ score: 100, incompatible: false, unknown: [] })
  expect(compareStructure(front, rear).incompatible).toBe(true)
})
it('does not infer roles, parent classes or positions from similar display labels', () => {
  const target = describeStructure(nodes).get('front')!
  const candidate = describeStructure([{ nodeKey: 'front-bearing', attributes: {} }]).get('front-bearing')!
  expect(compareStructure(target, candidate)).toMatchObject({ incompatible: false, score: 0, unknown: expect.arrayContaining(['role', 'materialClass', 'parentClass', 'position']) })
})
it('records incomplete structural context for dangling parents and cycles', () => {
  const broken = describeStructure([{ nodeKey: 'front', parentNodeKey: 'missing', attributes: {} }]).get('front')!
  const cycle = describeStructure([{ nodeKey: 'front', parentNodeKey: 'front', attributes: {} }]).get('front')!
  expect(broken.complete).toBe(false); expect(cycle.complete).toBe(false)
  expect(compareStructure(broken, cycle).unknown).toContain('structure_context_incomplete')
})
it('uses saved semantic paths and sibling role counts instead of instance IDs', () => {
  const original = describeStructure(nodes, 'AUTO-WHEEL').get('front')!
  const renamed = describeStructure(nodes.map(n => ({ ...n, nodeKey: `copy-${n.nodeKey}`, parentNodeKey: n.parentNodeKey ? `copy-${n.parentNodeKey}` : undefined })), 'AUTO-WHEEL').get('copy-front')!
  expect(compareStructure(original, renamed).score).toBe(100)
})
