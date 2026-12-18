import type { OutboxEventEntity } from '../../infrastructure/entities'
import type { ProductRequirementGapEntity } from './entities'
import { featureDispatchSchema } from './feature-dispatch-outbox'
import { requirementRoute } from './requirement-route'
import type { StudioEvolution } from './ui-contracts'

/** Preserve queued and failed starts even when no proposal or Assistant conversation was created. */
export function dispatchPresentation(events: readonly OutboxEventEntity[], gaps: readonly ProductRequirementGapEntity[]): NonNullable<StudioEvolution['dispatches']> {
  return events.flatMap(event => {
    const parsed = featureDispatchSchema.safeParse(event.payload)
    if (!parsed.success || !['pending', 'published', 'failed'].includes(event.status)) return []
    const input = parsed.data
    const gapIds = gaps.filter(gap => gap.productLineId === event.aggregateId && gap.contextArtifactId === input.contextId && requirementRoute(gap.input.category).channel === 'model' &&
      (input.gapId ? gap.id === input.gapId : input.pendingGapId ? gap.id === input.pendingGapId : !gap.requestId && ['open', 'proposed'].includes(gap.status)) && !input.completedGapIds.includes(gap.id)).map(gap => gap.id)
    if (!gapIds.length) return []
    return [{ id: event.id, productLineId: event.aggregateId, gapIds, status: event.status === 'failed' ? 'failed' : event.status === 'published' ? 'published' : 'pending',
      createdAt: event.createdAt.toISOString(), updatedAt: event.updatedAt.toISOString(), error: input.dispatchError ?? null,
      errorCode: input.dispatchErrorCode ?? (['identity_mismatch', 'Evolution cannot proceed: identity_mismatch'].includes(input.dispatchError ?? '') ? 'feature_dispatch_identity_mismatch' : null) }]
  })
}
