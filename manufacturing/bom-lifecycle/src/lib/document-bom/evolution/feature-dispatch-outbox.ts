import { z } from 'zod/v3'
import { scopedColumns } from '../../application/core/scope'
import { OutboxEventEntity } from '../../infrastructure/entities'
import type { DocumentMutation } from '../runtime/contracts'
import type { DocumentTransaction } from '../runtime/document-bom.store'

export const FEATURE_DISPATCH_EVENT = 'document.feature_evolution.requested'
export const FEATURE_DISPATCH_JOB = 'dispatch-feature-evolution'
export const featureDispatchSchema = z.object({ contextId: z.string(), gapId: z.string().optional(), automatic: z.boolean(), dispatchError: z.string().optional(), dispatchErrorCode: z.string().optional(), completedGapIds: z.array(z.string()).default([]), pendingGapId: z.string().optional() }).strict()

/** Commit the background intent with the product write; Redis is never part of that write. */
export async function stageFeatureDispatch(tx: DocumentTransaction, action: string, input: DocumentMutation, artifactId?: string) {
  const automatic = ['put_requirement_gap', 'review_source_chunk', 'finish_extraction', 'resolve_requirement_gap'].includes(action)
  if (!automatic && !['request_feature_revision', 'promote_requirement_gap', 'retry_feature_draft'].includes(action)) return
  if (!tx.product?.artifacts.context) return
  const repository = tx.manager.getRepository(OutboxEventEntity)
  await repository.save(repository.create({ ...scopedColumns(tx.actor.scope), caseId: tx.product.caseId,
    eventType: FEATURE_DISPATCH_EVENT, aggregateType: 'document_product', aggregateId: tx.product.id,
    idempotencyKey: `feature-dispatch:${tx.product.id}:${input.operationId}`, status: 'pending', attemptCount: 0, availableAt: new Date(),
    payload: { contextId: tx.product.artifacts.context, automatic, ...(!automatic && artifactId ? { gapId: artifactId } : {}) } }))
}
