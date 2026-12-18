import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { ChangeTree } from './change-tree-model'
import { planReviewRows } from './plan-review-state'
import { createFeatureValueMatcher } from '../../domain/feature-value-comparison'
import type { JsonValue } from '../../domain/types'

type PlanReviewRow = ReturnType<typeof planReviewRows>[number]
export type RequirementRow = PlanReviewRow & { comparisonState: 'unchanged' | 'changed' | 'unknown' | 'pending' }

const hasValue = (value: JsonValue | undefined) => value !== undefined && value !== null && !(typeof value === 'string' && !value.trim()) && !(Array.isArray(value) && !value.length)
export function requirementReference(row: PlanReviewRow) {
  const reference = row.review?.reference.mode === 'known' ? { value: row.review.reference.value, unit: row.review.reference.unit }
    : { value: row.review?.reference.mode === 'unknown' ? null : row.reference?.normalizedValue, unit: row.reference?.unit }
  return { ...reference, value: hasValue(reference.value) ? reference.value : null }
}

function comparisonState(row: PlanReviewRow, hasOperation: boolean, matches: ReturnType<typeof createFeatureValueMatcher>): RequirementRow['comparisonState'] {
  const reference = requirementReference(row)
  if (!hasValue(reference.value)) return 'unknown'
  if (!hasValue(row.observation?.value) || row.issues.length || (reference.unit?.trim() ?? '') !== (row.observation?.unit?.trim() ?? '')) return 'pending'
  // Candidate comparisons precede manual review. A reviewed value can resolve a
  // mismatch, while current blockers and operations remain authoritative.
  if (!row.review && row.comparison && !['matched', 'value_mismatch', 'unit_mismatch', 'reference_missing'].includes(row.comparison.status)) return 'pending'
  return !hasOperation && matches(row.feature, row.observation!.value, reference.value!, 'exact') ? 'unchanged' : 'changed'
}

/** Place decisions once, independently of the number of diagnostics for a feature.
 * Virtual requirements never enter the materialized BOM or acquire a node key.
 */
export function changeReviewRows(product: StudioProduct, runtime: StudioRuntime['products'][number] | undefined, model: ChangeTree, onlyChanges = true) {
  const matches = createFeatureValueMatcher(runtime?.terminology)
  const operationsFor = (key: string) => product.operations.filter(op => op.featureKey === key || op.id === `review:${key}:structure`)
  const rows: RequirementRow[] = (runtime ? planReviewRows(product, runtime, true) : [])
    .map(row => ({ ...row, comparisonState: comparisonState(row, operationsFor(row.key).length > 0, matches) }))
    // Saved manual handling is part of the change history even when re-evaluation
    // finds equal values and therefore emits no materialized BOM operation.
    .filter(row => !onlyChanges || row.comparisonState !== 'unchanged' || Boolean(row.review))
  const byNode = new Map<string, RequirementRow[]>()
  const pending: RequirementRow[] = []
  for (const row of rows) {
    // The evaluated operation is authoritative; a saved decision may have become stale.
    const mapped = product.operations.filter(op => model.operationNodes.has(op.id))
    // A manual component decision can emit both a root attribute and a structure
    // operation. Show its requirement at the component, not at the first root op.
    const operation = mapped.find(op => op.id === `review:${row.key}:structure`)
      ?? mapped.find(op => op.featureKey === row.key && op.type !== 'update_root_attribute')
      ?? mapped.find(op => op.featureKey === row.key)
    // No-change features have no operation. Use their compared occurrence, and
    // attach only explicitly root-owned features to the product root.
    const comparedKey = row.comparison?.nodeKey
      ?? ((row.comparison?.ownerKind ?? row.feature?.ownerKind) === 'root' && model.tree.roots.length === 1 ? model.tree.roots[0].key : undefined)
    const key = operation ? model.operationNodes.get(operation.id)
      : !operationsFor(row.key).length && comparedKey && model.rows.has(comparedKey) ? comparedKey : undefined
    const unresolved = row.issues.some(code => ['feature_change_unresolved', 'reference_object_unresolved', 'component_feature_target_required'].includes(code.split(':')[0]))
    if (!key || unresolved) pending.push(row)
    else byNode.set(key, [...(byNode.get(key) ?? []), row])
  }
  const componentIds = new Set(runtime?.componentChanges.filter(c => !c.withdrawn && model.operationNodes.has(`component:${c.id}`)).map(c => c.id))
  const otherBlockers = product.blockers.filter(blocker => {
    const code = blocker.en_US || blocker.zh_Hans || ''
    // Component checks are already actionable in their component row's editor/info.
    const visibleInComponent = ['component_unit_unresolved', 'component_baseline_unknown', 'component_material_unresolved', 'component_constraints_unverified', 'component_requirements_unresolved'].includes(code.split(':')[0])
    return !rows.some(row => row.issues.includes(code)) && !(visibleInComponent && componentIds.has(code.slice(code.indexOf(':') + 1)))
  })
  const unlocated = model.unlocated.filter(op => !rows.some(row => row.key === op.featureKey))
  return { rows, byNode, pending, otherBlockers, unlocated }
}

export function requirementMatches(row: RequirementRow, search: string) {
  const query = search.trim().toLowerCase()
  return !query || [row.key, row.feature?.name, row.comparison?.objectName, JSON.stringify(row.observation?.value), JSON.stringify(row.reference?.normalizedValue)].join(' ').toLowerCase().includes(query)
}
