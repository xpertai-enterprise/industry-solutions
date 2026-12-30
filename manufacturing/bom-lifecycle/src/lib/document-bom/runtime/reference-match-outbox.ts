import { In } from 'typeorm'
import { z } from 'zod/v3'
import { scopedWhere } from '../../application/core/scope'
import { OutboxEventEntity } from '../../infrastructure/entities'
import type { DocumentTransaction } from './document-bom.store'

export const REFERENCE_MATCH_EVENT = 'document.reference_match.requested'
export const REFERENCE_MATCH_JOB = 'recover-reference-match'
export const REFERENCE_MATCH_RECOVERY = { scanIntervalMs: 10000, pageSize: 50, concurrency: 1, attempts: 3, backoffMs: 5000 } as const
export const referenceMatchKey = (productLineId: string, featuresId: string) => `reference-match:${productLineId}:${featuresId}`
export const referenceMatchIntentSchema = z.object({
  featuresId: z.string().min(1), contextId: z.string().min(1), expectedRevision: z.number().int().nonnegative(),
  operationId: z.string().min(1), agentKey: z.string().min(1),
  matchingOperationId: z.string().optional(), candidateArtifactId: z.string().optional(),
  outcome: z.enum(['ready', 'superseded']).optional(), errorCode: z.string().optional(), errorMessage: z.string().optional()
}).strict()

/** Matching still settles requests accepted before confirmation and matching were separated. */
export async function completeReferenceMatch(tx: DocumentTransaction, operationId: string, candidateArtifactId: string) {
  const product = tx.product!
  const repository = tx.manager.getRepository(OutboxEventEntity)
  const events = await repository.createQueryBuilder('event')
    .where(scopedWhere<OutboxEventEntity>(tx.actor.scope, { caseId: product.caseId, aggregateId: product.id,
      eventType: REFERENCE_MATCH_EVENT, status: In(['pending', 'failed']) }))
    .andWhere(`event.payload->>'featuresId' = :featuresId AND event.payload->>'contextId' = :contextId`,
      { featuresId: product.artifacts.features, contextId: product.artifacts.context })
    .setLock('pessimistic_write').getMany()
  for (const event of events) {
    event.status = 'published'; event.publishedAt = new Date()
    event.payload = { ...event.payload, outcome: 'ready', candidateArtifactId, matchingOperationId: operationId }
    await repository.save(event)
  }
}
