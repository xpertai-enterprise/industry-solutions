import { text, type StudioBomNode, type StudioProduct } from '../../document-bom/contracts'
import { ancestorKeys, indexBomTree, visibleBomRows } from './bom-tree-model'

export type ChangeOperation = StudioProduct['operations'][number]
export interface ChangeTreeRow {
  node: StudioBomNode
  before?: StudioBomNode
  after?: StudioBomNode
  operations: ChangeOperation[]
  change: StudioBomNode['change']
  removedBy?: string
}

/** A display projection of the draft, never a materialization or approval of it.
 * Original nodes stay in their original hierarchy; additions get their own rows.
 * Missing targets stay outside the tree instead of being attached to the root.
 */
export function buildChangeTree(product: Pick<StudioProduct, 'referenceTree' | 'operations'>) {
  const original = indexBomTree(product.referenceTree)
  const rows = new Map<string, ChangeTreeRow>(product.referenceTree.map(node => [node.key, {
    node, before: node, after: { ...node }, operations: [], change: 'unchanged'
  }]))
  const operationNodes = new Map<string, string>()
  const unlocated: ChangeOperation[] = []
  for (const operation of product.operations) {
    if (operation.type === 'add_component') {
      const parent = rows.get(operation.parentKey ?? operation.targetKey)
      const key = `change:${operation.id}`
      if (!parent || rows.has(key) || !operation.materialName || operation.quantity === undefined) { unlocated.push(operation); continue }
      const node: StudioBomNode = { key, parentKey: parent.node.key,
        name: text(operation.materialName, operation.materialName), materialNo: operation.materialNo ?? '',
        quantity: operation.quantity, unit: operation.unit ?? parent.node.unit, change: 'added' }
      rows.set(key, { node, after: node, operations: [operation], change: 'added' })
      operationNodes.set(operation.id, key)
      continue
    }
    const row = rows.get(operation.targetKey)
    if (!row) { unlocated.push(operation); continue }
    row.operations.push(operation)
    operationNodes.set(operation.id, row.node.key)
    row.change = operation.type === 'remove_component' ? 'removed' : row.change === 'removed' ? 'removed' : 'updated'
    if (row.after) {
      if ((operation.type === 'update_quantity' || operation.type === 'replace_component') && operation.quantity !== undefined) row.after.quantity = operation.quantity
      if (operation.type === 'replace_component') {
        row.after.materialNo = operation.materialNo ?? ''
        if (operation.materialName) row.after.name = text(operation.materialName, operation.materialName)
      }
      if (operation.unit) row.after.unit = operation.unit
    }
  }
  const tree = indexBomTree([...rows.values()].map(row => row.node))
  // Deleting an assembly affects its subtree too. Keep descendants visible and
  // point them to the actual deletion, rather than inventing more operations.
  const markRemoved = (key: string, source: string) => {
    const row = rows.get(key)!
    row.change = 'removed'; row.after = undefined; row.removedBy = source
    for (const child of tree.children.get(key) ?? []) markRemoved(child.key, source)
  }
  for (const operation of product.operations) if (operation.type === 'remove_component' && rows.has(operation.targetKey)) markRemoved(operation.targetKey, operation.targetKey)
  return { tree, rows, operationNodes, unlocated, original }
}
export type ChangeTree = ReturnType<typeof buildChangeTree>

export function selectedChangeRow(model: ChangeTree, inspected: string) {
  return model.rows.get(model.operationNodes.get(inspected) ?? inspected)
    ?? [...model.rows.values()].find(row => row.change !== 'unchanged')
    ?? model.rows.values().next().value
}

export function filteredChangeRows(model: ChangeTree, expanded: ReadonlySet<string>, search: string, onlyChanges: boolean, requirementNodes: ReadonlySet<string> = new Set()) {
  const query = search.trim().toLowerCase()
  if (!query && !onlyChanges) return visibleBomRows(model.tree, expanded)
  const keep = new Set<string>()
  for (const row of model.rows.values()) {
    const searchable = [row.node.key, row.node.materialNo, row.node.name.zh_Hans, row.node.name.en_US,
      row.after?.materialNo, row.after?.name.zh_Hans, row.after?.name.en_US,
      ...row.operations.flatMap(op => [op.title.zh_Hans, op.title.en_US, op.before, op.after])].join(' ').toLowerCase()
    if (requirementNodes.has(row.node.key) || ((!onlyChanges || row.change !== 'unchanged' || (row.node.descendantChanges ?? 0) > 0 || (row.node.descendantIssues ?? 0) > 0) && (!query || searchable.includes(query)))) {
      keep.add(row.node.key)
      for (const key of ancestorKeys(model.tree, row.node.key)) keep.add(key)
    }
  }
  // Filtering reveals matches and ancestors without destroying the user's
  // original expansion state when the filter is cleared.
  return visibleBomRows(model.tree, new Set(model.tree.branchKeys)).filter(row => keep.has(row.node.key))
}
