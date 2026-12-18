import { z } from 'zod/v3'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { discoveredFeatureGapSchema as featureGapSchema } from '../evolution/contracts'
import { DocumentBomArtifactEntity } from '../runtime/document-bom.entities'
import { documentMutationSchema } from '../runtime/contracts'
import { documentHash, documentPayload, requireDocumentProduct, type DocumentBomStore, type DocumentTransaction } from '../runtime/document-bom.store'
import { assertDocumentEvidence, invalidateDocumentEngineering } from '../runtime/document-product.service'
import { featureInvestigationRecordSchema } from './contracts'
import { equivalentRequirements } from '../evolution/requirement-equivalence'

export const resolveRequirementSchema = documentMutationSchema.extend({
  gapId: z.string().uuid(), investigationId: z.string().uuid(), requirementIndex: z.number().int().min(0).max(19),
  decision: z.enum(['not_applicable', 'clarified']), reason: z.string().trim().min(10).max(2000),
  requirement: featureGapSchema.omit({ evidence: true, detail: true, explanation: true, engineeringImpact: true }).extend({ category: z.enum(['new_feature', 'alias', 'enum_extension', 'structure_change']) }).optional()
}).strict()
const resolutionSchema = z.object({
  gapId: z.string(), gapHash: z.string(), contextId: z.string(), productInputHash: z.string(),
  investigationId: z.string(), decision: z.enum(['not_applicable', 'clarified']), reason: z.string(),
  reviewedById: z.string(), replacementGapId: z.string().optional()
})

export async function resolveRequirement(store: DocumentBomStore, tx: DocumentTransaction, input: z.infer<typeof resolveRequirementSchema>,
  persist: (tx: DocumentTransaction, input: z.infer<typeof featureGapSchema>) => Promise<ProductRequirementGapEntity>) {
  const product = requireDocumentProduct(tx)
  const repository = tx.manager.getRepository(ProductRequirementGapEntity)
  const gap = await repository.findOneByOrFail(scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { id: input.gapId, productLineId: product.id, caseId: product.caseId }))
  if (gap.input.category !== 'clarification' || !['open', 'resolved'].includes(gap.status)) throw new DomainRuleViolation('requirement_resolution_stale', 'Review a clarification using a current investigation')
  const report = await store.requireArtifact(tx, 'feature_investigation', input.investigationId)
  const record = featureInvestigationRecordSchema.parse(report.payload)
  if (record.gapId !== gap.id || record.contextId !== product.artifacts.context || record.productRevision !== product.revision || record.sourceHash !== documentHash(product.input.sourceReferences)) throw new DomainRuleViolation('feature_investigation_stale', 'Refresh the investigation before resolving this requirement')
  const clause = record.result.requirements[input.requirementIndex]
  if (!clause || clause.detail.applicability === 'unknown' || clause.detail.unresolved.length || record.result.outcome === 'limited') throw new DomainRuleViolation('requirement_still_ambiguous', 'Unresolved applicability or technical questions require more evidence')
  // Original evidence remains historical when a source changes; the current report must ground the new decision.
  await assertDocumentEvidence(tx, [...product.input.sourceReferences, ...clause.evidence])
  let replacementGapId: string | undefined
  if (input.decision === 'not_applicable') {
    if (clause.detail.applicability !== 'does_not_apply' || input.requirement) throw new DomainRuleViolation('requirement_applicability_not_proven', 'Use a report with explicit evidence that this clause does not apply')
  } else {
    if (!input.requirement || input.requirement.value === null || input.requirement.value === '' || clause.detail.applicability !== 'applies') throw new DomainRuleViolation('clarified_requirement_required', 'Provide a concrete applicable requirement for its review channel')
    const replacement = await persist(tx, { ...input.requirement, engineeringImpact: true, explanation: input.reason, evidence: clause.evidence })
    replacementGapId = replacement.id
  }
  const related = await repository.find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, contextArtifactId: gap.contextArtifactId }) })
  const equivalents = [gap, ...related.filter(item => item.id !== gap.id && ['open', 'resolved'].includes(item.status) && equivalentRequirements(item.input, gap.input))]
  let artifactId = ''
  for (const item of equivalents) {
    const artifact = await store.artifact(tx, 'requirement_resolution', documentPayload({
      gapId: item.id, gapHash: documentHash(item.input), contextId: product.artifacts.context!, productInputHash: documentHash(product.input),
      investigationId: report.id, decision: input.decision, reason: input.reason, reviewedById: tx.actor.scope.userId!,
      ...(replacementGapId ? { replacementGapId } : {}), clause
    }))
    item.status = 'resolved'; item.resolutionArtifactId = artifact.id; item.resolvedById = tx.actor.scope.userId; item.resolutionReason = input.reason
    await repository.save(item)
    if (item.id === gap.id) artifactId = artifact.id
  }
  invalidateDocumentEngineering(product)
  product.extractionComplete = false
  return { artifactId }
}

export async function clarificationResolved(tx: DocumentTransaction, gap: ProductRequirementGapEntity) {
  if (gap.status !== 'resolved' || !gap.resolutionArtifactId) return false
  const product = requireDocumentProduct(tx)
  const artifact = await tx.manager.getRepository(DocumentBomArtifactEntity).findOneBy(scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id: gap.resolutionArtifactId, caseId: product.caseId, productLineId: product.id, kind: 'requirement_resolution' }))
  const parsed = resolutionSchema.safeParse(artifact?.payload)
  if (!parsed.success) return false
  const record = parsed.data
  if (record.gapId !== gap.id || record.gapHash !== documentHash(gap.input) || record.contextId !== product.artifacts.context || record.productInputHash !== documentHash(product.input)) return false
  if (record.decision === 'clarified') {
    const replacement = record.replacementGapId && await tx.manager.getRepository(ProductRequirementGapEntity).findOneBy(scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { id: record.replacementGapId, caseId: product.caseId, productLineId: product.id }))
    if (!replacement || replacement.contextArtifactId !== product.artifacts.context || replacement.input.category === 'clarification') return false
  }
  await assertDocumentEvidence(tx, product.input.sourceReferences)
  return true
}
