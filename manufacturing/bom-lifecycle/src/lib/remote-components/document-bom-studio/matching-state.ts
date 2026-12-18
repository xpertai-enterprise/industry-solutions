import type { StudioProduct } from '../../document-bom/contracts'

/** Empty recall is not evidence of a missing product feature. */
export function matchingMessageKey(product: Pick<StudioProduct, 'candidates' | 'featureSnapshotId' | 'pbomSelectionId' | 'blockers'>) {
  if (product.candidates.length) {
    const selected = product.candidates.find(candidate => candidate.selected)
    return selected ? selected.summary?.fullyMatched ? undefined : 'partialReferenceSelected' : 'historicalMatchExplanation'
  }
  if (product.pbomSelectionId) return product.blockers.some(reason => ['specified_bom_has_no_eligible_revision', 'specified_bom_not_found'].includes(reason.en_US))
    ? 'specifiedReferenceNotFound' : 'noReferenceBoms'
  return product.featureSnapshotId ? 'matchNotStarted' : 'confirmFeaturesBeforeMatch'
}

export function candidateReasonKey(reason: string) {
  switch (reason) {
    case 'complete_feature_match': return 'completeFeatureMatch'
    case 'partial_reference_match': return 'partialReferenceMatch'
    case 'unit_mismatch': return 'candidateUnitMismatch'
    case 'required_feature_mismatch': return 'candidateFeatureMismatch'
    case 'eligible_feature_match': return 'candidateFeatureMatch'
    default: return undefined
  }
}
