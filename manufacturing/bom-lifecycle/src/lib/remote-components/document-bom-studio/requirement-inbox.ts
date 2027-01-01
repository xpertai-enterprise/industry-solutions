import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import { isCommercialReference } from '../../document-bom/evolution/requirement-classification'
import { requirementRoute } from '../../document-bom/evolution/requirement-route'
import { activeRequirementGaps } from './feature-evolution-state'

type Gap = StudioEvolution['gaps'][number]
type Request = StudioEvolution['requests'][number]
export type RequirementSection = 'ready' | 'input' | 'applied' | 'background' | 'unavailable' | 'reference'

/** Approval is an actionable result, not a synonym for every discovered requirement. */
export function requirementSection(gap: Gap, request?: Request): RequirementSection {
  if (!request && !gap.ruleFeedbackSubmitted && gap.featureMapping?.state === 'confirmed') return 'applied'
  if (!request && !gap.ruleFeedbackSubmitted && gap.featureMapping?.state === 'identified') return 'input'
  if (gap.adoptionProgress === 'needs_review' || gap.adoptionProgress === 'confirmed') return 'applied'
  if (gap.adoptionProgress === 'needs_extraction') return 'ready'
  if (request?.statusError) return 'background'
  if (request?.receipt) return 'ready'
  if (request?.evaluation?.passed === false || ['failed', 'test_failed', 'rejected', 'stale', 'withdrawn'].includes(request?.status ?? '') || gap.taskStatus === 'failed') return 'unavailable'
  if (request?.candidate && request.draftVersionId && request.evaluation?.passed && ['pending_approval', 'approved'].includes(request.status)) return 'ready'
  if (request || ['queued', 'running', 'unknown'].includes(gap.taskStatus ?? '')) return 'background'
  const route = requirementRoute(gap.input.category).channel
  if (route === 'business') return gap.status === 'open' && !gap.requestId && isCommercialReference(gap.input) ? 'reference' : 'input'
  if (route === 'model') return 'unavailable'
  // Preserve real engineering questions; commercial clauses remain accessible without becoming model approval tasks.
  return gap.input.engineeringImpact ? 'input' : 'reference'
}

export function requirementInbox(evolution: StudioEvolution, productLineId: string) {
  const sections: Record<RequirementSection, Gap[]> = { ready: [], input: [], applied: [], background: [], unavailable: [], reference: [] }
  const active = activeRequirementGaps(evolution, productLineId)
  for (const gap of evolution.gaps) {
    if (gap.productLineId !== productLineId || gap.optionalAbsence || gap.supersededById) continue
    // Confirmed adoptions stay visible as results without becoming pending tasks again.
    if (!active.includes(gap) && gap.adoptionProgress !== 'confirmed' && gap.featureMapping?.state !== 'confirmed') continue
    sections[requirementSection(gap, evolution.requests.find(request => request.id === gap.requestId))].push(gap)
  }
  return sections
}
