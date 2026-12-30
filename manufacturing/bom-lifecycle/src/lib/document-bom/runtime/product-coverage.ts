import type { RowSource } from './product-source-rows'
import type { ProductRow } from './product-row-contracts'
export interface ProductCoverageInput {
  kind?: string
  sources: ({ id: string; name: string; status: string } & Partial<RowSource>)[]
  products: { id: string; input: { unit?: string; model?: string; name?: string; orderQuantity?: number | null; rawExtraction?: { rows: ProductRow[] }; sourceReferences: { sourceId: string }[] } }[]
}
export function invalidProductUnit(unit: string | undefined, kind?: string) {
  const requiresUnit = kind === 'contract' || kind === 'sales_order'
  if (unit === undefined) return requiresUnit
  const value = unit.trim()
  return !value || /^[\d\s.,+−-]+$/.test(value) || (requiresUnit && value.toUpperCase() === 'UNKNOWN')
}
export function productCoverage(input: ProductCoverageInput, options: { requireRows?: boolean; availableRows?: ProductRow[]; requiredRows?: ProductRow[]; unprojectedRows?: { chunkId: string; rowCount: number; reason: string }[] } = {}) {
  const assigned = new Set(input.products.flatMap((product) => product.input.sourceReferences.map((source) => source.sourceId)))
  const unassignedSources = input.sources.filter((source) => !assigned.has(source.id)).map(({ id, name }) => ({ sourceId: id, name }))
  // Supplementary Case files need not participate in product identification.
  const unreadableSources = input.sources.filter((source) => assigned.has(source.id) && !['recognized', 'reviewed'].includes(source.status)).map(({ id, name }) => ({ sourceId: id, name }))
  const claimed = input.products.flatMap(p => p.input.rawExtraction?.rows.map(r => ({ row: r, productId: p.id })) ?? [])
  const rows = options.availableRows ?? []
  const missingProductRows = options.requireRows ? input.products.filter(p => !p.input.rawExtraction?.rows.length).map(p => p.id) : []
  const unassignedRows = (options.requiredRows ?? rows).filter(r => !claimed.some(c => c.row.rowId === r.rowId)).map(r => ({ rowId: r.rowId, lineNo: r.lineNo, sourceId: r.sourceId }))
  const duplicateRows = [...new Set(claimed.filter(c => claimed.some(other => other.productId !== c.productId && other.row.rowId === c.row.rowId)).map(c => c.row.rowId))]
  const staleRows = options.availableRows === undefined ? [] : claimed.filter(c => !rows.some(r => r.rowId === c.row.rowId)).map(c => c.row.rowId)
  // Unattributable fragments after a projected table mean real rows the projection cannot
  // prove; they block ready because a green check would silently hide unprocessed lines.
  // Fragments before any table (letterheads, signature blocks) are not product-table content.
  const unprojectedRows = (options.unprojectedRows ?? []).filter((item) => item.reason !== 'fragment_before_any_table')
  const blockers = [
    ...(!input.products.length ? ['product_manifest_empty'] : []),
    ...(!input.sources.length ? ['source_package_empty'] : []),
    ...(unreadableSources.length ? ['sources_not_ready'] : []),
    ...(input.products.some(p => invalidProductUnit(p.input.unit, input.kind)) ? ['product_unit_invalid'] : []),
    ...(unprojectedRows.length ? ['product_rows_unprojected'] : []),
    ...(duplicateRows.length ? ['product_row_assigned_twice'] : [])
    , ...(missingProductRows.length ? ['product_rows_missing'] : [])
    , ...(unassignedRows.length ? ['product_table_rows_unassigned'] : [])
    , ...(staleRows.length ? ['product_rows_stale'] : [])
  ]
  const warnings: string[] = []
  return { warnings, status: blockers.length ? 'needs_attention' : 'ready_for_review', blockers, productCount: input.products.length,
    sourceCount: input.sources.length, assignedSourceCount: input.sources.length - unassignedSources.length,
    unassignedSources, unreadableSources, missingProductRows, unassignedRows, duplicateRows, staleRows, unprojectedRows }
}
