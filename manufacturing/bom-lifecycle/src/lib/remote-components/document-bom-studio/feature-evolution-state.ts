import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'

export function featureGapPresentation(gap: StudioEvolution['gaps'][number], requests: StudioEvolution['requests']) {
  if (gap.advisory) return { status: 'advisory', errors: [] }
  if (['adopted', 'dismissed', 'resolved'].includes(gap.status)) return { status: gap.status, errors: [] }
  const request = requests.find((item) => item.id === gap.requestId)
  if (request) return { status: request.status, errors: request.failureReasons }
  return { status: gap.taskStatus === 'failed' ? 'failed' : gap.status, errors: gap.taskError ? [gap.taskError] : [] }
}

export function activeRequirementGaps(evolution: StudioEvolution, productLineId: string) {
  return evolution.gaps.filter(g => g.productLineId === productLineId && (!g.historical || Boolean(g.adoptionProgress)) && !g.optionalAbsence && (!g.advisory || Boolean(g.adoptionProgress)) && !g.supersededById && (!['adopted', 'dismissed', 'resolved'].includes(g.status) || ['needs_extraction', 'needs_review'].includes(g.adoptionProgress ?? '')))
}

/** Mirrors the product write guard; never unlocks a product through evolution. */
export function featureEvolutionEditable(phase: string | undefined): boolean {
  return Boolean(phase) && !['locked', 'reused'].includes(phase!)
}
