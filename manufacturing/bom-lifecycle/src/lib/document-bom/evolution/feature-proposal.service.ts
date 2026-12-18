import { requirementRoute } from './requirement-route'
import { Inject, Injectable } from '@nestjs/common'
import { EvolutionChangeRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import type { LifecycleScope } from '../../domain/types'
import { SuperBomVersionEntity } from '../../infrastructure/entities'
import { DocumentBomStore, documentHash, type DocumentTransaction } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { assertDocumentEvidence } from '../runtime/document-product.service'
import { engineeringContextSchema, modelFromContext } from '../runtime/engineering'
import { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'
import { optionalFeatureAbsence } from './optional-absence'

/** Persist the attributable proposal before handing candidate generation to Evolution. */
@Injectable()
export class FeatureProposalService {
  constructor(private readonly store: DocumentBomStore,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  async reserve(scope: LifecycleScope, gapId: string) {
    if (!scope.tenantId || !scope.organizationId || !scope.userId) throw new DomainRuleViolation('document_scope_required', 'An authenticated organization user is required')
    return this.store.dataSource.transaction(async manager => {
      const gaps = manager.getRepository(ProductRequirementGapEntity)
      const gap = await gaps.findOne({ where: scopedWhere<ProductRequirementGapEntity>(scope, { id: gapId }), lock: { mode: 'pessimistic_write' } })
      if (!gap || !['open', 'proposed'].includes(gap.status) || requirementRoute(gap.input.category).channel !== 'model') throw new DomainRuleViolation('resource_gap_required', 'Select an open feature or enum requirement')
      const requests = manager.getRepository(FeatureChangeRequestEntity)
      if (gap.requestId) return requests.findOneByOrFail(scopedWhere<FeatureChangeRequestEntity>(scope, { id: gap.requestId }))
      const { caseEntity, documentCase } = await this.store.requireCase(manager, gap.caseId, scope)
      const product = await manager.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(scope, { id: gap.productLineId, caseId: gap.caseId }))
      const context = await manager.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(scope, { id: product.artifacts.context, productLineId: product.id, caseId: gap.caseId, kind: 'context' }))
      if (context.id !== gap.contextArtifactId) throw new DomainRuleViolation('gap_context_stale', 'The product has adopted another model')
      const frozen = engineeringContextSchema.parse(context.payload)
      if (optionalFeatureAbsence(modelFromContext(frozen), gap.input)) throw new DomainRuleViolation('optional_feature_absent', 'Optional missing information does not need a model change')
      const baseline = await manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: frozen.versionId, familyId: frozen.familyId }))
      if (baseline.status !== 'published' || baseline.contentHash !== frozen.contentHash) throw new DomainRuleViolation('feature_baseline_stale', 'Explicitly adopt the current family model before proposing a change')
      const tx: DocumentTransaction = { manager, caseEntity, documentCase, product, actor: { scope, surface: 'view', agentKey: 'Agent_BomEngineer', features: [] } }
      await assertDocumentEvidence(tx, gap.input.evidence)
      const created = Object.assign(new FeatureChangeRequestEntity(), scopedColumns(scope), {
        caseId: gap.caseId, productLineId: product.id, gapId: gap.id, attempt: gap.draftAttempt ?? 0,
        familyId: baseline.familyId, baselineVersionId: baseline.id, baselineHash: baseline.contentHash, baselineVersion: baseline.version,
        proposal: gap.input, candidate: null, candidateHash: null,
        engineeringInputs: { product: product.input, intents: product.changeIntents },
        observations: product.observations, observationHash: documentHash(product.observations),
        evidence: gap.input.evidence, sourceHash: documentHash(gap.input.evidence), status: 'pending'
      })
      await requests.save(created)
      gap.requestId = created.id; gap.status = 'proposed'; await gaps.save(gap)
      return created
    })
  }

  async submit(scope: LifecycleScope, gapId: string) {
    const request = await this.reserve(scope, gapId)
    const { caseEntity } = await this.store.requireCase(this.store.dataSource.manager, request.caseId, scope)
    const xpertId = caseEntity.projectProvisioningXpertId
    const proposal = request.proposal
    const executionContext = xpertId && proposal ? {
      xpertId, ...(caseEntity.workspaceProjectId ? { projectId: caseEntity.workspaceProjectId } : {}),
      title: proposal.label,
      input: [proposal.label, proposal.explanation, proposal.suggestion, ...proposal.evidence.map(item => item.quote)].filter(Boolean).join('\n\n')
    } : undefined
    const api = this.capabilities.require(EvolutionChangeRuntimeCapability)
    const identity = { tenantId: scope.tenantId!, organizationId: scope.organizationId! }
    const change = request.platformChangeId ? await api.get({ ...identity, changeId: request.platformChangeId }) : await api.prepare({
      ...identity, strategyId: 'evidence_driven', sourceKind: 'business_evidence', targetId: 'bom.super_bom_features', requestId: request.id,
      executionContext,
      scope: { type: 'organization', key: scope.organizationId!, dimensions: { productFamily: request.familyId } },
      baseline: { resourceId: request.baselineVersionId, version: request.baselineVersion, hash: request.baselineHash },
      candidateInput: request.proposal ? { proposalHash: documentHash(request.proposal) } : {},
      evidence: request.evidence.map(item => ({ kind: 'document', subjectKey: `${request.caseId}:${request.productLineId}`, uri: `document:${item.sourceId}`,
        version: item.sourceRevision, hash: documentHash({ quote: item.quote }), locator: { sourceId: item.sourceId, fragmentId: item.chunkId, quoteHash: documentHash({ quote: item.quote }) } }))
    })
    await this.store.dataSource.getRepository(FeatureChangeRequestEntity).update(scopedWhere<FeatureChangeRequestEntity>(scope, { id: request.id }), { platformChangeId: change.changeId })
    return { requestId: request.id, platformChangeId: change.changeId, status: change.status }
  }
}
