import type { ComparisonMatrix, ComparisonPair, ComparisonCell, ComparisonNode } from '../../document-bom/comparison-contracts'

export const cellMessage = { matched: 'compareMatched', different: 'compareDifferent', blocked: 'compareBlocked', unknown: 'compareUnknown', unassessed: 'compareUnassessed' } as const
export const admissionMessage = { passed: 'comparePassed', blocked: 'compareBlocked', unresolved: 'compareUnknown' } as const
export function filteredComparisonColumns(matrix: ComparisonMatrix, search: string, differences: boolean) {
  const query = search.trim().toLocaleLowerCase()
  return matrix.columns.filter(c => (!query || [c.key,c.name,c.group].some(v => v.toLocaleLowerCase().includes(query)))
    && (!differences || [...matrix.rows, ...(matrix.baseline ? [matrix.baseline] : [])].some(r => r.cells[c.key]?.status !== 'matched')))
}
export function differenceMessage(difference: string) {
  if (difference.startsWith('parameter_changed:')) return 'compareParameterChanged'
  if (difference.startsWith('parameter_unknown:')) return 'compareParameterUnknown'
  return ({ node_missing: 'compareMissing', node_extra: 'compareExtra', parent_changed: 'compareParentChanged', quantity_changed: 'compareQuantityChanged',
    position_changed: 'comparePositionChanged', occurrence_unresolved: 'compareAmbiguous', mapping_unavailable: 'compareMappingUnknown',
    context_only: 'compareContextOnly', structure_changed: 'compareStructureChanged' } as const)[difference as 'node_missing'] ?? 'compareUnknownEvidence'
}
export function pairHasDifference(pair: ComparisonPair) { return pair.status !== 'aligned' || pair.differences.length > 0 }
export function cellTone(status: ComparisonCell['status']) { return status === 'blocked' ? 'text-[var(--studio-danger)] bg-[var(--studio-danger)]/5' : status === 'different' ? 'text-[var(--studio-warning)] bg-[var(--studio-warning)]/5' : status === 'unknown' || status === 'unassessed' ? 'text-muted-foreground' : '' }

export interface PositionedNode { node: ComparisonNode; x: number; y: number }
/** Deterministic ordered tree layout; no material-code merging or inferred relationships. */
export function layoutComparisonTree(nodes: ComparisonNode[]) {
  const known = new Set(nodes.map(n => n.key)), children = new Map<string | null, ComparisonNode[]>(), seen = new Set<string>()
  for (const node of nodes) { const key = node.parentKey && known.has(node.parentKey) ? node.parentKey : null; const group = children.get(key) ?? []; group.push(node); children.set(key,group) }
  const positions: PositionedNode[] = []; let nextLeaf = 0
  const visit = (node: ComparisonNode, depth: number): number => {
    if (seen.has(node.key)) return nextLeaf
    seen.add(node.key)
    const descendants = (children.get(node.key) ?? []).filter(n => !seen.has(n.key))
    const points = descendants.map(n => visit(n,depth+1))
    const column = points.length ? points.reduce((a,b) => a+b,0)/points.length : nextLeaf++
    positions.push({ node, x: 30+column*220, y: 28+depth*150 }); return column
  }
  for (const root of children.get(null) ?? []) visit(root,0)
  for (const node of nodes) if (!seen.has(node.key)) visit(node,0)
  return { nodes: positions, width: Math.max(280,nextLeaf*220+40), height: Math.max(220,...positions.map(p=>p.y+110)) }
}

export function layoutComparisonCanvas(targetNodes: ComparisonNode[], candidateNodes: ComparisonNode[]) {
  const target = layoutComparisonTree(targetNodes), candidate = layoutComparisonTree(candidateNodes)
  const both = targetNodes.length > 0 && candidateNodes.length > 0
  const paneWidth = Math.max(target.width, candidate.width, 460), gap = both ? 100 : 0
  return { target, candidate, paneWidth, gap, width: paneWidth * (both ? 2 : 1) + gap,
    height: Math.max(target.height, candidate.height) + 170,
    offsets: { target: (paneWidth - target.width) / 2, candidate: (both ? paneWidth + gap : 0) + (paneWidth - candidate.width) / 2 },
    laneLeft: { target: 0, candidate: both ? paneWidth + gap : 0 } }
}
type ComparisonCanvas = ReturnType<typeof layoutComparisonCanvas>
export interface ComparisonBounds { x: number; y: number; width: number; height: number }

/** Locate whichever recorded occurrences exist; an absent counterpart must not block navigation. */
export function comparisonFocusBounds(canvas: ComparisonCanvas, pair?: Pick<ComparisonPair, 'target' | 'candidate'>, side?: 'target' | 'candidate'): ComparisonBounds {
  const positions = (['target', 'candidate'] as const).flatMap(key => {
    const position = canvas[key].nodes.find(n => n.node.key === pair?.[key])
    return position ? [{ side: key, x: position.x + canvas.offsets[key], y: position.y }] : []
  })
  const preferred = positions.filter(p => !side || p.side === side)
  const visible = preferred.length ? preferred : positions
  if (!visible.length) return { x: 0, y: 0, width: canvas.width, height: canvas.height }
  const x = Math.min(...visible.map(p => p.x)), y = Math.min(...visible.map(p => p.y))
  return { x, y, width: Math.max(...visible.map(p => p.x + 180)) - x, height: Math.max(...visible.map(p => p.y + 90)) - y }
}

/** Fit the requested bounds, then clamp scrolling to the actual scaled canvas. */
export function comparisonViewport(canvas: Pick<ComparisonCanvas, 'width' | 'height'>, viewport: { width: number; height: number }, bounds: ComparisonBounds, maxZoom: number) {
  const zoom = Math.min(maxZoom, Math.max(1, viewport.width - 24) / bounds.width, Math.max(1, viewport.height - 20) / bounds.height)
  return { zoom,
    left: Math.max(0, Math.min(canvas.width * zoom - viewport.width, (bounds.x + bounds.width / 2) * zoom - viewport.width / 2)),
    top: Math.max(0, Math.min(canvas.height * zoom - viewport.height, (bounds.y + bounds.height / 2) * zoom - viewport.height / 2)) }
}
