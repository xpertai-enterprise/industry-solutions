import { createHash } from 'node:crypto'
import { projectSourceRows, type RowSource } from './product-source-rows'
import { invalidProductUnit, productCoverage, type ProductCoverageInput } from './product-coverage'
import type { ProductCoverageSummary, StoredProductScopeReview, ProductIntakeRowState } from './product-identification-contracts'

export interface IdentificationSource extends RowSource { name: string; status: string; sourceType?: string }
export interface IdentificationInput {
  kind: string
  sources: IdentificationSource[]
  products: ProductCoverageInput['products']
  scopeReview?: StoredProductScopeReview | null
  rowStates?: Record<string, ProductIntakeRowState>
}
export const identificationHash = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const primaryTypes = new Set(['contract', 'purchase_order', 'sales_order'])

/** Line numbers are free text (digit runs restart across tables); compare digit runs numerically. */
export function compareLineNo(a: string, b: string): number {
  const left = String(a ?? ''), right = String(b ?? '')
  const pattern = /\d+|\D+/g
  const la = left.match(pattern) ?? [], lb = right.match(pattern) ?? []
  for (let index = 0; index < Math.min(la.length, lb.length); index++) {
    const x = la[index], y = lb[index]
    if (x === y) continue
    const numeric = /^\d/.test(x) && /^\d/.test(y)
    if (numeric) return Number(x) - Number(y) || Number(x.length < y.length) - Number(y.length < x.length)
    return x < y ? -1 : 1
  }
  return la.length - lb.length || (left < right ? -1 : left > right ? 1 : 0)
}

/** Candidate inventory exists before any product. Supplementary files only join when their rows are used. */
export function identifyProductScope(input: IdentificationInput) {
  const rowSources = new Set(input.products.flatMap(p => p.input.rawExtraction?.rows.map(r => r.sourceId) ?? []))
  const sources = input.sources.filter(s => input.kind !== 'technical_notice' && (primaryTypes.has(s.sourceType ?? '') || !s.sourceType || rowSources.has(s.id)))
  const projected = sources.map(source => ({ source, ...projectSourceRows(source) }))
  const fingerprint = identificationHash({ version: 1, kind: input.kind, sources: sources.map(s => [s.id, s.revision ?? '', s.status]).sort((a,b) => a[0].localeCompare(b[0])) })
  const review = input.scopeReview?.fingerprint === fingerprint ? input.scopeReview : undefined
  const allRows = projected.flatMap(s => s.rows)
  const excludedTables = new Set(review?.excludedTableIds ?? [])
  const excludedIds = new Set(review?.excludedRowIds ?? [])
  const excludedRows = allRows.filter(r => excludedTables.has(r.tableId) || excludedIds.has(r.rowId))
  const excluded = new Set(excludedRows.map(r => r.rowId))
  const rows = allRows.filter(r => !excluded.has(r.rowId))
  const unprojected = projected.flatMap(s => s.unprojected.flatMap((r, index) => {
    const { reason } = r
    if (reason === 'fragment_before_any_table') return []
    return [{ ...r, reason, sourceId: s.source.id,
      fragmentId: identificationHash({ sourceId: s.source.id, revision: s.source.revision, index, ...r, text: s.source.chunks.find(c => c.id === r.chunkId)?.text }) }]
  }))
  const excludedFragments = new Set(review?.excludedFragmentIds ?? [])
  const unverifiedSources = input.kind === 'technical_notice' ? [] : projected.filter(p => !p.rows.length && !review?.reviewedSourceIds.includes(p.source.id)).map(p => p.source.id)
  const coverage = productCoverage(input, { requireRows: rows.length > 0, availableRows: input.sources.flatMap(s => projectSourceRows(s).rows), requiredRows: rows, unprojectedRows: unprojected.filter(r => !excludedFragments.has(r.fragmentId)) })
  const claimed = new Set(input.products.flatMap(p => p.input.rawExtraction?.rows.map(r => r.rowId) ?? []))
  const rowStates = input.rowStates ?? {}
  const unresolved = rows.filter(r => !claimed.has(r.rowId) || rowStates[r.rowId] && rowStates[r.rowId].status !== 'resolved')
  const reviewRows = unresolved.filter(r => rowStates[r.rowId]?.status === 'review')
  const pending = unresolved.filter(r => rowStates[r.rowId]?.status !== 'review')
  const unreadable = sources.filter(s => !s.revision || !['recognized', 'reviewed'].includes(s.status))
  const blockers = [...new Set([...coverage.blockers,
    ...(input.kind !== 'technical_notice' && !sources.length ? ['product_scope_missing'] : []),
    ...(unverifiedSources.length ? ['product_scope_unverified'] : []),
    ...(unreadable.length ? ['sources_not_ready'] : []),
    ...(excludedRows.some(r => claimed.has(r.rowId)) ? ['product_excluded_row_assigned'] : []),
    ...(reviewRows.length ? ['product_rows_require_review'] : []),
    ...(unresolved.length ? ['product_table_rows_unassigned'] : []),
  ])]
  const inventoryBlockers = new Set(['product_scope_missing', 'product_scope_unverified', 'sources_not_ready', 'product_rows_unprojected', 'source_snapshot_stale'])
  const status = !blockers.length ? 'ready_for_review' : pending.length && !blockers.some(b => inventoryBlockers.has(b)) ? 'in_progress' : 'needs_attention'
  const summary: ProductCoverageSummary = {
    status, canConfirm: blockers.length === 0, fingerprint, mode: rows.length ? 'rows' : 'evidence',
    totalRows: allRows.length, assignedRows: rows.length - unresolved.length, excludedRows: excludedRows.length, pendingRows: unresolved.length,
    reviewRows: reviewRows.length, automaticRows: pending.length,
    productCount: input.products.length, totals: savedProductTotals(input), blockers, warnings: coverage.warnings,
    unassignedSourceCount: coverage.unassignedSources.length, unreadableSourceCount: new Set([...unreadable.map(s => s.id), ...coverage.unreadableSources.map(s => s.sourceId)]).size,
    missingProductRows: coverage.missingProductRows.slice(0,20), staleRows: coverage.staleRows.slice(0,20),
    unassignedRows: { count: unresolved.length, sample: unresolved.slice(0,20).map(r => r.lineNo ?? '') },
    nextAction: status === 'ready_for_review' ? 'human_confirmation' : status === 'in_progress' ? 'read_next_batch' : 'resolve_issues',
  }
  return { summary, rows, allRows, pending, sources, unprojected, unverifiedSources, review, rowStates, products: input.products }
}

// Sum decimal representations of the stored quantities without binary rounding or unit conversion.
function sumQuantities(values: number[]) {
  let total = 0n, scale = 0
  for (const value of values) {
    const [mantissa, exponent = '0'] = String(value).split('e')
    const [whole, fraction = ''] = mantissa.split('.')
    const places = fraction.length - Number(exponent)
    const next = Math.max(places, scale)
    total = total * 10n ** BigInt(next - scale) + BigInt(whole + fraction) * 10n ** BigInt(next - places)
    scale = next
  }
  const digits = String(total).padStart(scale + 1, '0')
  return scale ? (digits.slice(0, -scale) + '.' + digits.slice(-scale)).replace(/0+$/, '').replace(/\.$/, '') : digits
}

function savedProductTotals({ products, kind }: IdentificationInput) {
  const byUnit = new Map<string, number[]>(), models = new Set<string>()
  let unquantified = 0, namesUsingModel = 0
  for (const {input} of products) {
    const model = input.model?.trim(), unit = input.unit?.trim(), count = input.orderQuantity
    if (model) {
      models.add(model)
      if (input.name?.trim() === model) namesUsingModel++
    }
    if (!unit || unit.toUpperCase() === 'UNKNOWN' || invalidProductUnit(unit, kind) || count == null || !Number.isFinite(count) || count <= 0) {
      unquantified++
      continue
    }
    if (!byUnit.has(unit)) byUnit.set(unit, [])
    byUnit.get(unit)!.push(count)
  }
  return { modelCount: models.size, namesUsingModel, unquantified,
    quantities: [...byUnit].map(([unit, values]) => ({ unit, quantity: sumQuantities(values) })) }
}

export function savedProductSummary(summary: ProductCoverageSummary) {
  const { totals, productCount } = summary
  const parts = [String(productCount) + ' 行产品']
  if (totals?.modelCount) parts.push(totals.modelCount + ' 款型号')
  if (totals?.quantities.length) parts.push('数量合计 ' + totals.quantities.map(({quantity,unit}) => quantity + ' ' + unit).join('、'))
  if (totals?.unquantified) parts.push(totals.unquantified + ' 行缺数量或单位，未计入合计')
  if (totals?.namesUsingModel) parts.push(totals.namesUsingModel + ' 行以型号暂代品名，请核对原文')
  return parts.join('，')
}
