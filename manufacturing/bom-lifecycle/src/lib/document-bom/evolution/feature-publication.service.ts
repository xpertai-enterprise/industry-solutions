import { DocumentEvolutionService } from './document-evolution.service'
import { Inject, Injectable } from '@nestjs/common'
import { XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DomainRuleViolation } from '../../domain/errors'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { SuperBomVersionEntity } from '../../infrastructure/entities'
import { EvolutionChangeRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { DocumentBomStore, documentPayload } from '../runtime/document-bom.store'
import { assertDocumentEvidence, requireConfirmedProduct } from '../runtime/document-product.service'
import { LifecycleCaseProductEntity, DocumentBomOperationEntity } from '../runtime/document-bom.entities'
import type { DocumentActor, DocumentMutation } from '../runtime/contracts'
import { FeatureChangeRequestEntity, ProductModelAdoptionEntity, ProductRequirementGapEntity } from './entities'

@Injectable()
export class FeaturePublicationService {
  constructor(private readonly store: DocumentBomStore, private readonly evolution: DocumentEvolutionService, @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}
  async publish(actor: DocumentActor, input: DocumentMutation & { requestId: string; candidateHash: string; evaluationRunId: string; reason: string; adopt: boolean }) {
    const request = await this.reviewable(actor, input, input.adopt)
    const api = this.capabilities.require(EvolutionChangeRuntimeCapability)
    const identity = { tenantId: actor.scope.tenantId!, organizationId: actor.scope.organizationId!, changeId: request.platformChangeId! }
    await api.decide({ ...identity, candidateHash: input.candidateHash, evaluationRunId: input.evaluationRunId, decision: 'approved', reason: input.reason })
    const change = await api.publish(identity)
    if (input.adopt) return { change, adoption: await this.adopt(actor, input) }
    return { change }
  }
  async reject(actor: DocumentActor, input: DocumentMutation & { requestId: string; candidateHash: string; evaluationRunId: string; reason: string }) {
    const request = await this.reviewable(actor, input)
    const change = await this.capabilities.require(EvolutionChangeRuntimeCapability).decide({ tenantId: actor.scope.tenantId!, organizationId: actor.scope.organizationId!, changeId: request.platformChangeId!, candidateHash: input.candidateHash, evaluationRunId: input.evaluationRunId, decision: 'rejected', reason: input.reason })
    await this.store.dataSource.getRepository(FeatureChangeRequestEntity).update(scopedWhere<FeatureChangeRequestEntity>(actor.scope, { id: request.id }), { status: 'rejected', ...(change.approval ? { approval: change.approval } : {}) })
    return { change }
  }
  adopt(actor: DocumentActor, input: DocumentMutation & { requestId: string }) {
    return this.store.mutate(actor, 'adopt_feature_model', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const request = await tx.manager.getRepository(FeatureChangeRequestEntity).findOneByOrFail(scopedWhere<FeatureChangeRequestEntity>(actor.scope, { id: input.requestId }))
      const gaps = await tx.manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(actor.scope, { caseId: input.caseId, productLineId: product.id, requestId: request.id }) })
      if (!gaps.length || request.status !== 'published' || !request.receipt) throw new DomainRuleViolation('published_product_request_required', 'Select a published request associated with this product')
      await assertDocumentEvidence(tx, gaps.flatMap((gap) => gap.input.evidence))
      const previous = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      if (previous.payload['versionId'] !== request.baselineVersionId || previous.payload['contentHash'] !== request.baselineHash) throw new DomainRuleViolation('model_adoption_baseline_mismatch', 'This product no longer uses the request baseline')
      const version = await tx.manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(actor.scope, { id: request.receipt.resource.resourceId, familyId: request.familyId, status: 'published' }))
      if (version.contentHash !== request.receipt.resource.hash) throw new DomainRuleViolation('model_adoption_hash_mismatch', 'The published model does not match its write receipt')
      const evolution = await this.evolution.freeze(actor.scope, { caseId: product.caseId, productLineId: product.id, operationId: input.operationId, familyId: version.familyId, versionId: version.id, contentHash: version.contentHash! })
      const artifact = await this.store.artifact(tx, 'context', documentPayload({ versionId: version.id, familyId: version.familyId, version: version.version, contentHash: version.contentHash, model: version.model, evolution,
        resourceAdoption: { requestId: request.id, changeId: request.platformChangeId, receiptId: request.receipt.receiptId } }))
      const adoption = new ProductModelAdoptionEntity()
      Object.assign(adoption, scopedColumns(actor.scope), { caseId: input.caseId, productLineId: product.id, requestId: request.id,
        previousContextId: previous.id, contextId: artifact.id, versionId: version.id, versionHash: version.contentHash })
      await tx.manager.getRepository(ProductModelAdoptionEntity).save(adoption)
      product.artifacts = { context: artifact.id }; product.observations = []; product.changeIntents = []; product.extractionComplete = false; product.phase = 'features_draft'; product.blockers = []
      for (const gap of gaps) { gap.status = 'adopted'; gap.resolvedById = actor.scope.userId; gap.resolutionReason = 'Explicit product adoption; source requirements must be re-extracted and confirmed'; await tx.manager.getRepository(ProductRequirementGapEntity).save(gap) }
      return { artifactId: artifact.id, status: 'model_adopted_reextraction_required' }
    })
  }

  private async reviewable(actor: DocumentActor, input: DocumentMutation & { requestId: string }, allowAdoptionRetry = false) {
    if (actor.surface !== 'view' || !actor.scope.userId) throw new DomainRuleViolation('human_review_required', 'Feature publication and rejection require a human View action')
    await this.store.requireCase(this.store.dataSource.manager, input.caseId, actor.scope)
    const product = await this.store.dataSource.getRepository(LifecycleCaseProductEntity).findOneBy(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: input.productLineId, caseId: input.caseId }))
    const priorAdoption = allowAdoptionRetry ? await this.store.dataSource.getRepository(DocumentBomOperationEntity).findOneBy(scopedWhere<DocumentBomOperationEntity>(actor.scope, { caseId: input.caseId, productScope: input.productLineId ?? 'case', operationId: input.operationId, action: 'adopt_feature_model' })) : null
    if (!product || (!priorAdoption && (product.revision !== input.expectedRevision || ['locked', 'reused'].includes(product.phase)))) throw new DomainRuleViolation('product_review_revision_stale', 'Refresh the editable product before reviewing the model')
    const gap = await this.store.dataSource.getRepository(ProductRequirementGapEntity).findOneBy(scopedWhere<ProductRequirementGapEntity>(actor.scope, { caseId: input.caseId, productLineId: product.id, requestId: input.requestId }))
    const request = gap ? await this.store.dataSource.getRepository(FeatureChangeRequestEntity).findOneBy(scopedWhere<FeatureChangeRequestEntity>(actor.scope, { id: input.requestId })) : null
    if (!request?.platformChangeId) throw new DomainRuleViolation('product_change_request_not_found', 'No tested resource request is associated with this product')
    return request
  }
}
