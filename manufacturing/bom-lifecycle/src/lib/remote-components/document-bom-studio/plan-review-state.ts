import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'

export function referenceReuse(product?: StudioProduct, runtime?: StudioRuntime['products'][number]) {
  if (!product || !runtime || !['plan_draft', 'bom_draft', 'validated'].includes(runtime.phase)) return
  const { plan: planId, match: matchId } = runtime.artifacts
  if (!planId || !matchId || runtime.reusablePlanId !== planId || product.blockers.length || product.operations.length) return
  if (product.bomChangePlanId !== planId || product.pbomSelectionId !== matchId) return
  return { planId, matchId }
}

const reviewable = new Set(['reference_mapping_review_required', 'reference_key_feature_review_required', 'component_feature_target_required', 'reference_object_unresolved', 'reference_feature_unknown', 'reference_unit_mismatch', 'feature_change_unresolved', 'manual_change_clause_conflict'])
export function planReviewRows(product: StudioProduct, runtime: StudioRuntime['products'][number], includeComparisons = false) {
  // Editors need actionable decisions; the comparison table also keeps saved
  // handling and evaluated features without an operation or a blocker.
  const keys = new Set<string>()
  for (const review of runtime.planReviews) if (product.operations.some(operation => operation.id === `review:${review.featureKey}:structure`)) keys.add(review.featureKey)
  for (const operation of product.operations) if (operation.featureKey && runtime.observations.some(o => o.featureKey === operation.featureKey)) keys.add(operation.featureKey)
  for (const issue of product.blockers) {
    const [code, key] = (issue.en_US || issue.zh_Hans || '').split(':')
    if (reviewable.has(code) && runtime.observations.some(o => o.featureKey === key)) keys.add(key)
  }
  if (includeComparisons) {
    for (const row of runtime.planObjectComparisons) keys.add(row.featureKey)
    for (const review of runtime.planReviews) if (runtime.observations.some(o => o.featureKey === review.featureKey)) keys.add(review.featureKey)
  }
  return [...keys].map(key => ({ key, comparison: runtime.planObjectComparisons?.find(r => r.featureKey === key), feature: runtime.featureContract.find(f => f.key === key),
    observation: runtime.observations.find(o => o.featureKey === key), reference: runtime.planReferenceFeatures.find(f => f.featureKey === key),
    review: runtime.planReviews.find(r => r.featureKey === key),
    issues: product.blockers.map(b => b.en_US || b.zh_Hans || '').filter(code => code.split(':')[1] === key)
  }))
}
export function planComparisonTree(product: StudioProduct) {
  return product.proposedTree?.length ? product.proposedTree : product.referenceTree
}
