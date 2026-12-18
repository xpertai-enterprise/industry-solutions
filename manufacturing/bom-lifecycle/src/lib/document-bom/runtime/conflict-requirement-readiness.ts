import { z } from 'zod/v3'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { scopedWhere } from '../../application/core/scope'
import { documentStoredFeatureObservationSchema } from './contracts'
import { DocumentBomArtifactEntity, type LifecycleCaseProductEntity } from './document-bom.entities'
import { requireDocumentProduct, documentHash, type DocumentTransaction } from './document-bom.store'
import { distinctFeatureValues } from './feature-observations'
import { currentFeatureReview } from './feature-review'
import { featureReviewRecordSchema } from './feature-review-contracts'

/** A previous binding's conflict is audit history, not a decision about the current model. */
export function historicalConflictRequirement(gap: ProductRequirementGapEntity, product: LifecycleCaseProductEntity) {
  return gap.input.category === 'source_conflict' && gap.contextArtifactId !== product.artifacts.context
}

const resolutionSchema = z.object({ featureKey: z.string(), selected: documentStoredFeatureObservationSchema })

/** Shared by completeness checks, confirmation and the read-only progress projection. */
export function conflictRequirementIssues(product: LifecycleCaseProductEntity, gaps: ProductRequirementGapEntity[], artifacts: DocumentBomArtifactEntity[]) {
  const issues = new Set<string>()
  for (const gap of gaps) {
    if (gap.productLineId !== product.id || gap.caseId !== product.caseId || gap.input.category !== 'source_conflict' || !gap.input.engineeringImpact || gap.status === 'dismissed' || historicalConflictRequirement(gap, product)) continue
    const key = gap.input.featureKey ?? ''
    const own = artifacts.filter(a => a.productLineId === product.id && a.caseId === product.caseId)
    const resolution = own.find(a => a.id === gap.resolutionArtifactId)
    if (gap.status === 'adopted' && resolution?.kind === 'feature_review') {
      const review = featureReviewRecordSchema.safeParse(resolution.payload)
      if (review.success && review.data.featureKey === key && currentFeatureReview(review.data, resolution.id, product)) continue
    }
    if (gap.status === 'adopted' && resolution?.kind === 'conflict_resolution') {
      const record = resolutionSchema.safeParse(resolution.payload)
      const current = distinctFeatureValues(product.observations, key)
      if (record.success && record.data.featureKey === key && current.length === 1 && documentHash(current[0]) === documentHash(record.data.selected)) continue
    }
    issues.add(`source_conflict_unresolved:${key}`)
  }
  return [...issues]
}

export async function readConflictRequirementIssues(tx: DocumentTransaction, suppliedGaps?: ProductRequirementGapEntity[]) {
  const product = requireDocumentProduct(tx)
  const where = { caseId: product.caseId, productLineId: product.id }
  const gaps = suppliedGaps ?? await tx.manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, where) })
  if (!gaps.some(g => g.input.category === 'source_conflict' && !historicalConflictRequirement(g, product))) return []
  const artifacts = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, where) })
  return conflictRequirementIssues(product, gaps, artifacts)
}
