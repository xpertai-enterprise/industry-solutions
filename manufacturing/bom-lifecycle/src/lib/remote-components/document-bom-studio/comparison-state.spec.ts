import { comparisonPreview, comparisonStructurePreview } from '../../document-bom/comparison-preview'
import { filteredComparisonColumns, layoutComparisonTree, layoutComparisonCanvas, comparisonFocusBounds, comparisonViewport } from './comparison-state'

it('filters actual differences including unknown facts and keeps the pinned original comparison',()=>{
  expect(filteredComparisonColumns(comparisonPreview('reference'),' ',true).map(c=>c.key)).toEqual(['interface'])
  expect(filteredComparisonColumns(comparisonPreview('component'),'内径',true).map(c=>c.key)).toEqual(['bore'])
  expect(filteredComparisonColumns(comparisonPreview('component'),'does not exist',false)).toEqual([])
})
it('keeps occurrence identity and branches even when material codes repeat',()=>{
  const base=comparisonStructurePreview('auto-candidate-0').targetNodes
  const nodes=[...base,{...base[2],key:'rear',parentKey:'assembly',role:'rear-bearing'}]
  const layout=layoutComparisonTree(nodes)
  expect(layout.nodes).toHaveLength(4)
  const front=layout.nodes.find(n=>n.node.key==='front')!, rear=layout.nodes.find(n=>n.node.key==='rear')!
  expect(front.y).toBe(rear.y)
  expect(front.x).not.toBe(rear.x)
  expect(layout.nodes.find(n=>n.node.key==='assembly')!.y).toBeLessThan(front.y)
})
it('terminates for disconnected cycles without inventing a new parent',()=>{
  const base=comparisonStructurePreview('auto-candidate-0').targetNodes
  const nodes=[{...base[0],parentKey:'front'},base[2]]
  expect(layoutComparisonTree(nodes).nodes).toHaveLength(2)
  expect(nodes[1].parentKey).toBe('assembly')
})

const wideAutomotiveTree = () => {
  const root = comparisonStructurePreview('auto-candidate-0').candidateNodes[0]
  return [{ ...root, key: 'drive', parentKey: null }, ...Array.from({ length: 79 }, (_, index) => ({ ...root, key: `part-${index}`, parentKey: 'drive', name: `汽车零件 ${index + 1}` }))]
}
it('does not reserve a wide empty lane when only one side has a structure', () => {
  const nodes = wideAutomotiveTree()
  for (const side of ['target', 'candidate'] as const) {
    const canvas = layoutComparisonCanvas(side === 'target' ? nodes : [], side === 'candidate' ? nodes : [])
    expect(canvas.offsets[side]).toBe(0)
    expect(canvas.width).toBe(canvas[side].width)
    const bounds = comparisonFocusBounds(canvas, { target: side === 'target' ? 'drive' : null, candidate: side === 'candidate' ? 'drive' : null })
    const view = comparisonViewport(canvas, { width: 900, height: 500 }, bounds, .85)
    expect(bounds.x * view.zoom - view.left).toBeGreaterThanOrEqual(0)
    expect((bounds.x + bounds.width) * view.zoom - view.left).toBeLessThanOrEqual(900)
    expect(view.zoom).toBe(.85)
  }
})
it('fits a wide tree entirely without imposing a minimum zoom or leaving stale scroll offsets', () => {
  const canvas = layoutComparisonCanvas([], wideAutomotiveTree())
  const view = comparisonViewport(canvas, { width: 900, height: 500 }, { x: 0, y: 0, width: canvas.width, height: canvas.height }, 1)
  expect(view.zoom).toBeLessThan(.25)
  expect(canvas.width * view.zoom).toBeLessThanOrEqual(900)
  expect(canvas.height * view.zoom).toBeLessThanOrEqual(500)
  expect(view.left).toBe(0)
  expect(view.top).toBe(0)
})
it('keeps both selected nodes visible for linked focus and can focus only the clicked side', () => {
  const canvas = layoutComparisonCanvas(wideAutomotiveTree(), wideAutomotiveTree())
  const pair = { target: 'part-78', candidate: 'drive' }
  const bounds = comparisonFocusBounds(canvas, pair)
  const view = comparisonViewport(canvas, { width: 900, height: 500 }, bounds, .85)
  expect(bounds.x * view.zoom - view.left).toBeGreaterThanOrEqual(0)
  expect((bounds.x + bounds.width) * view.zoom - view.left).toBeLessThanOrEqual(900)
  expect(comparisonFocusBounds(canvas, pair, 'candidate').width).toBe(180)
  expect(comparisonFocusBounds(canvas, { target: null, candidate: 'drive' }, 'target').width).toBe(180)
})
it('handles an empty comparison without invalid coordinates', () => {
  const canvas = layoutComparisonCanvas([], [])
  const view = comparisonViewport(canvas, { width: 900, height: 500 }, comparisonFocusBounds(canvas), 1)
  expect(Object.values(view).every(Number.isFinite)).toBe(true)
  expect(view.left).toBe(0)
  expect(view.top).toBe(0)
})
