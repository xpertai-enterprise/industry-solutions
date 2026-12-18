import { createDocumentBomPreview } from '../../document-bom/preview'
import { ancestorKeys, indexBomTree, visibleBomRows } from './bom-tree-model'

describe('Shared BOM tree hierarchy', () => {
  const product = createDocumentBomPreview('contract').products[0]
  it('collapses descendants without losing structural order or the underlying BOM', () => {
    const tree = indexBomTree(product.bom)
    expect(visibleBomRows(tree, new Set()).map((row) => row.node.key)).toEqual(['motor'])
    expect(visibleBomRows(tree, new Set(['motor'])).map((row) => row.node.key)).toEqual(['motor', 'stator', 'rotor', 'housing'])
    expect(visibleBomRows(tree, new Set(tree.branchKeys)).map((row) => [row.node.key, row.level])).toEqual([['motor', 1], ['stator', 2], ['rotor', 2], ['housing', 2], ['seal', 3]])
    expect(product.bom).toHaveLength(5)
  })
  it('reveals the full ancestor path for an externally selected change', () => {
    const tree = indexBomTree(product.bom)
    const ancestors = ancestorKeys(tree, 'seal')
    expect(ancestors).toEqual(['housing', 'motor'])
    expect(visibleBomRows(tree, new Set(ancestors)).some((row) => row.node.key === 'seal')).toBe(true)
    expect(indexBomTree(product.referenceTree).byKey.has('seal')).toBe(false)
  })
  it('rejects malformed hierarchies instead of looping or silently hiding nodes', () => {
    expect(() => indexBomTree([...product.bom, product.bom[0]])).toThrow('duplicate_bom_node')
    expect(() => indexBomTree([{ ...product.bom[0], parentKey: 'missing' }])).toThrow('bom_parent_missing')
    expect(() => indexBomTree(product.bom.map((node) => node.key === 'motor' ? { ...node, parentKey: 'seal' } : node))).toThrow('bom_cycle')
  })
})
