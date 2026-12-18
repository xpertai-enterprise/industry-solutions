import type { StudioBomNode } from '../../document-bom/contracts'

export function indexBomTree(nodes: readonly StudioBomNode[]) {
  const byKey = new Map(nodes.map((node) => [node.key, node]))
  if (byKey.size !== nodes.length) throw new Error('duplicate_bom_node')
  const children = new Map<string | null, StudioBomNode[]>()
  for (const node of nodes) {
    if (node.parentKey && !byKey.has(node.parentKey)) throw new Error('bom_parent_missing')
    children.set(node.parentKey, [...(children.get(node.parentKey) ?? []), node])
    const path = new Set([node.key])
    let parent = node.parentKey
    while (parent) {
      if (path.has(parent)) throw new Error('bom_cycle')
      path.add(parent)
      parent = byKey.get(parent)?.parentKey ?? null
    }
  }
  return { byKey, children, roots: children.get(null) ?? [], branchKeys: nodes.filter((node) => children.has(node.key)).map((node) => node.key) }
}
export type BomTreeIndex = ReturnType<typeof indexBomTree>

export function visibleBomRows(tree: BomTreeIndex, expanded: ReadonlySet<string>) {
  const rows: Array<{ node: StudioBomNode; level: number; position: number; siblings: number }> = []
  const visit = (nodes: StudioBomNode[], level: number) => nodes.forEach((node, index) => {
    rows.push({ node, level, position: index + 1, siblings: nodes.length })
    if (expanded.has(node.key)) visit(tree.children.get(node.key) ?? [], level + 1)
  })
  visit(tree.roots, 1)
  return rows
}

export function ancestorKeys(tree: BomTreeIndex, key: string) {
  const ancestors: string[] = []
  let parent = tree.byKey.get(key)?.parentKey
  while (parent) { ancestors.push(parent); parent = tree.byKey.get(parent)?.parentKey }
  return ancestors
}
