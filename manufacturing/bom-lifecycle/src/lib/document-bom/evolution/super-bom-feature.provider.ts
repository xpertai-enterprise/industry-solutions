import { isFeatureRevision } from './feature-revision-contracts'
import { featureRevisionTitle } from './feature-revision'
import { FeatureCandidateGenerationService } from './feature-candidate-generation.service'
import { FeatureExtractionEvaluationService } from './feature-extraction-evaluation.service'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { evidenceDrivenStrategy } from '@xpert-ai/contracts'
import { Injectable } from '@nestjs/common'
import { documentProductWorkbenchLinks } from '../navigation'
import { In, type EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import type { LifecycleScope } from '../../domain/types'
import { parseSuperBomModel, type SuperBomSourceEvidence } from '../../domain/super-bom-model'
import { SuperBomService } from '../../application/capabilities/master-data/super-bom.service'
import { scopedWhere } from '../../application/core/scope'
import { LifecycleSourceDocumentEntity, SuperBomVersionEntity, SuperBomFamilyEntity, PbomRootEntity } from '../../infrastructure/entities'
import { EvolutionTargetProviderStrategy } from '@xpert-ai/plugin-sdk'
import { type EvolutionTargetDescriptor, type EvolutionTargetProvider } from '@xpert-ai/contracts'
import type { EvolutionChangeOperation, EvolutionChangeProvider, EvolutionChangeCandidate, EvolutionChangePresentation } from '@xpert-ai/contracts'
import { DocumentBomStore, documentHash, documentPayload, type DocumentTransaction } from '../runtime/document-bom.store'
import { assertDocumentEvidence } from '../runtime/document-product.service'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { FeatureChangeRequestEntity, ProductRequirementGapEntity, ProductModelAdoptionEntity } from './entities'
import { buildFeatureCandidate, superBomContentHash, requireFeatureCandidate } from './feature-candidate'
import { evaluateFeatureResource, featureDatasetHash, featureReferenceRoots } from './feature-evaluation'

import { featureChangeBusinessDetails } from './feature-change-presentation'

export const SUPER_BOM_FEATURE_TARGET = 'bom.super_bom_features'

@Injectable()
@EvolutionTargetProviderStrategy(SUPER_BOM_FEATURE_TARGET)
export class SuperBomFeatureEvolutionProvider implements EvolutionTargetProvider, EvolutionChangeProvider {
  readonly descriptor: EvolutionTargetDescriptor = {
    targetId: SUPER_BOM_FEATURE_TARGET, targetType: 'bom.super-bom-features',
    strategies: [evidenceDrivenStrategy({ version: 'bom.features/4', evidenceKinds: ['document'],
      requiredChecks: [{ kind: 'evidence', origin: 'business_evidence', blocking: true },
        { kind: 'regression', origin: 'maintained_regression', blocking: true }, { kind: 'boundary', blocking: true }, { kind: 'schema', blocking: true }] })],
    category: { key: 'bom.model', label: { en_US: 'Super BOM model', zh_Hans: '超级 BOM 模型' } },
    displayName: 'Super BOM Features',
    providerKey: 'bom-lifecycle.super-bom-features', providerVersion: '0.9.0',
    artifactSchemaVersion: '1', supportedScopes: ['organization'], riskLevel: 'R3', metricSetId: 'bom.resource-features.v1',
    capabilities: { candidateBuild: true, replay: false, shadow: false, canary: false, install: false, rollback: false }, status: 'active'
  }
  readonly draftBuilder = this
  readonly checkEvaluator = this
  readonly versionPublisher = this
  readonly presenter = this
  constructor(private readonly store: DocumentBomStore, private readonly superBom: SuperBomService, private readonly extraction?: FeatureExtractionEvaluationService, private readonly generation?: FeatureCandidateGenerationService) {}

  async describe(operation: EvolutionChangeOperation): Promise<EvolutionChangePresentation> {
    const scope = this.scope(operation); const manager = this.store.dataSource.manager
    const request = await manager.getRepository(FeatureChangeRequestEntity).findOneByOrFail(scopedWhere<FeatureChangeRequestEntity>(scope, { id: operation.change.requestId }))
    if (request.familyId !== operation.change.scope.dimensions?.['productFamily'] || request.baselineVersionId !== operation.change.baseline.resourceId) throw new DomainRuleViolation('resource_request_mismatch', 'The resource request does not match its family baseline')
    const { caseEntity, documentCase } = await this.store.requireCase(manager, request.caseId, scope)
    const [family, product, gaps, adoptions] = await Promise.all([
      manager.getRepository(SuperBomFamilyEntity).findOneByOrFail(scopedWhere<SuperBomFamilyEntity>(scope, { id: request.familyId })),
      manager.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(scope, { id: request.productLineId, caseId: request.caseId })),
      manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(scope, { requestId: request.id }) }),
      manager.getRepository(ProductModelAdoptionEntity).find({ where: scopedWhere<ProductModelAdoptionEntity>(scope, { requestId: request.id }) })
    ])
    const [baseline, sources] = await Promise.all([
      manager.getRepository(SuperBomVersionEntity).findOneBy(scopedWhere<SuperBomVersionEntity>(scope, { id: request.baselineVersionId })),
      request.evidence?.length ? manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId: request.caseId, id: In([...new Set(request.evidence.map(item => item.sourceId))]) }) }) : []
    ])
    const featureKey = request.candidate?.kind === 'new_feature' ? request.candidate.feature.key : request.candidate?.featureKey
    const title = request.candidate?.kind === 'new_feature' ? request.candidate.feature.name : (baseline ? getSuperBomFeatures(parseSuperBomModel(baseline.model)).find(item => item.key === featureKey)?.name : undefined) ?? request.proposal?.label ?? featureKey ?? 'Super BOM feature proposal'
    const adopted = new Set(adoptions.map((item) => item.productLineId)).size
    const related = new Set(gaps.map((item) => item.productLineId)).size
    return {
      title, resourceLabel: `${family.name} · ${family.code}`, contextLabel: `${caseEntity.caseNo} · ${product.input.lineNo} · ${product.input.model}`,
      business: featureChangeBusinessDetails({ request, baseline: baseline ? parseSuperBomModel(baseline.model) : undefined, familyName: family.name,
        caseNo: caseEntity.caseNo, product: product.input, sources, adopted, related: new Set([request.productLineId, ...gaps.map(item => item.productLineId), ...adoptions.map(item => item.productLineId)]).size }),
      metrics: [{ kind: 'adoption', key: 'bom.product-adoption', label: { en_US: 'Related product adoption', zh_Hans: '关联产品采用' }, value: adopted, total: related }],
      effect: { status: adopted ? (adopted === related ? 'active' : 'partial') : 'pending',
        label: { en_US: 'Use the published version for a product', zh_Hans: '将新版本用于产品' },
        description: { en_US: 'After publication, choose \'Use for current product\' to update a product. Other products and historical locked results keep their existing versions.',
          zh_Hans: '发布后，需要选择「用于当前产品」才会更新。其他未采用的产品和历史锁定结果保持原版本。' } },
      ...documentProductWorkbenchLinks(documentCase.kind, caseEntity.xpertId, request.caseId, request.productLineId)
    }
  }

  async prepare(operation: EvolutionChangeOperation): Promise<EvolutionChangeCandidate> {
    const scope = this.scope(operation)
    await this.generateCandidate(operation, scope)
    return this.store.dataSource.transaction(async (manager) => {
      const request = await this.request(manager, operation, true)
      await this.sourceState(manager, scope, request)
      const baseline = await manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: request.baselineVersionId }))
      if (baseline.contentHash !== request.baselineHash || baseline.status !== 'published') throw new DomainRuleViolation('feature_baseline_stale', 'Rebuild against the current published family model')
      const evidence: SuperBomSourceEvidence[] = []
      for (const [index, item] of request.evidence.entries()) {
        const source = await manager.getRepository(LifecycleSourceDocumentEntity).findOneByOrFail(scopedWhere<LifecycleSourceDocumentEntity>(scope, { id: item.sourceId, caseId: request.caseId }))
        if (!source.knowledgebaseId || !source.knowledgeDocumentId) throw new DomainRuleViolation('platform_document_evidence_required', 'Feature changes require a platform-parsed source document')
        evidence.push({ id: `evo-${request.id}-${index}`, sourceType: 'knowledge_document', knowledgebaseId: source.knowledgebaseId,
          knowledgeDocumentId: source.knowledgeDocumentId, documentName: source.name, ...(item.page ? { page: item.page } : {}), chunkId: item.chunkId,
          sourceBlockIds: [item.chunkId], evidenceText: item.quote, contentHash: item.sourceRevision })
      }
      const candidate = requireFeatureCandidate(request)
      const model = buildFeatureCandidate(parseSuperBomModel(baseline.model), candidate, evidence)
      const hash = superBomContentHash(model)
      const repository = manager.getRepository(SuperBomVersionEntity)
      let draft = await repository.findOneBy(scopedWhere<SuperBomVersionEntity>(scope, { familyId: request.familyId, evolutionRequestId: request.id, status: 'draft' }))
      if (!draft) {
        const created = await this.superBom.createDraft(scope, { familyId: request.familyId, baseVersionId: request.baselineVersionId, upgrade: 'minor', evolutionRequestId: request.id, changeSummary: 'Evidence-backed feature resource change; human publication required' })
        draft = await repository.findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: created.version.id }))
      }
      if (draft.evolutionRequestId && draft.evolutionRequestId !== request.id) throw new DomainRuleViolation('feature_draft_origin_conflict', 'This draft belongs to another request')
      if (draft.status !== 'draft') throw new DomainRuleViolation('feature_draft_not_editable', 'The candidate draft is no longer editable')
      if (draft.baseVersionId !== baseline.id) throw new DomainRuleViolation('feature_draft_origin_conflict', 'This draft does not derive from the frozen baseline')
      if (superBomContentHash(parseSuperBomModel(draft.model)) !== hash) {
        // The published hash identifies the frozen release. Parsing its model
        // can supply schema defaults, so compare the two models under the same
        // schema when deciding whether this is an untouched baseline clone.
        if (draft.revision !== 1 ||
          documentHash(parseSuperBomModel(draft.model)) !== documentHash(parseSuperBomModel(baseline.model))) throw new DomainRuleViolation('feature_draft_changed', 'The draft changed; old evaluation cannot be reused')
        const saved = await this.superBom.saveModel(scope, draft.id, { ...documentPayload(model), expectedRevision: draft.revision })
        draft.revision = saved.version.revision; draft.model = documentPayload(model)
      }
      draft.evolutionRequestId = request.id
      await repository.save(draft)
      request.draftVersionId = draft.id; request.draftRevision = draft.revision; request.draftHash = hash; request.platformChangeId = operation.change.changeId; request.status = 'drafted'
      await manager.getRepository(FeatureChangeRequestEntity).save(request)
      return { artifact: { uri: `bom-resource://${request.id}/${draft.id}`, hash, schemaVersion: '1', mediaType: 'application/json' },
        baseline: operation.change.baseline, summary: isFeatureRevision(candidate) ? featureRevisionTitle(candidate, candidate.featureKey) : candidate.kind === 'new_feature' ? `Add ${candidate.feature.name}` : `Extend ${candidate.featureKey}`,
        changes: [{ path: `features.${candidate.kind === 'new_feature' ? candidate.feature.key : candidate.featureKey}`,
          operation: candidate.kind === 'new_feature' ? 'add' : candidate.kind === 'enum_extension' ? 'extend' : 'update', summary: 'Product-family scoped model change', after: JSON.stringify(request.candidate) }],
        warnings: ['Publication does not automatically upgrade products.', 'Unknown reference BOM values remain unknown.', 'Contract target values are not model defaults.'] }
    })
  }

  async evaluate(operation: EvolutionChangeOperation) {
    const scope = this.scope(operation)
    const manager = this.store.dataSource.manager
    const request = await this.request(manager, operation)
    if (request.evaluation) return request.evaluation
    const state = await this.sourceState(manager, scope, request)
    const baseline = await manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: request.baselineVersionId }))
    const draft = await manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: request.draftVersionId }))
    const gap = await manager.getRepository(ProductRequirementGapEntity).findOneByOrFail(scopedWhere<ProductRequirementGapEntity>(scope, { id: request.gapId }))
    // New proposals retain the reviewed input even if the live gap is later edited.
    if (request.proposal) gap.input = request.proposal
    const extractionEvaluation = await this.extraction?.evaluate(scope, request, gap, parseSuperBomModel(draft.model), parseSuperBomModel(baseline.model))
    await this.sourceState(manager, scope, request)
    const evaluation = await evaluateFeatureResource({ extractionEvaluation, manager, scope, request, gap, baseline: parseSuperBomModel(baseline.model), model: parseSuperBomModel(draft.model), observations: request.observations, productInput: request.engineeringInputs!.product, intents: request.engineeringInputs!.intents, change: operation.change })
    request.evaluation = evaluation; request.status = 'tested'
    await manager.getRepository(FeatureChangeRequestEntity).save(request)
    return evaluation
  }

  async validateCurrent(operation: EvolutionChangeOperation) {
    const scope = this.scope(operation); const manager = this.store.dataSource.manager
    const request = await this.request(manager, operation)
    try {
      await this.sourceState(manager, scope, request)
      const family = await manager.getRepository(SuperBomFamilyEntity).findOneByOrFail(scopedWhere<SuperBomFamilyEntity>(scope, { id: request.familyId }))
      const baseline = await manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: request.baselineVersionId }))
      const draft = await manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: request.draftVersionId }))
      const datasetCurrent = !request.evaluation || request.evaluation.datasetHash === featureDatasetHash(request, await featureReferenceRoots(manager, scope, request), (await this.extraction?.dataset(manager, scope, request))?.hash)
      const valid = datasetCurrent && family.activeVersionId === baseline.id && baseline.status === 'published' && baseline.contentHash === request.baselineHash &&
        draft.status === 'draft' && draft.revision === request.draftRevision && superBomContentHash(parseSuperBomModel(draft.model)) === request.draftHash && operation.change.candidate?.artifact.hash === request.draftHash
      return { valid, reasons: valid ? [] : ['baseline_or_candidate_changed'] }
    } catch (error) { return { valid: false, reasons: [error instanceof Error ? error.message : 'source_changed'] } }
  }

  async authorizePublication(operation: EvolutionChangeOperation) {
    this.scope(operation)
    if (operation.context.actor.actorType !== 'human' || !operation.context.actor.actorId) throw new DomainRuleViolation('human_resource_publish_required', 'Human resource publication authority is required')
    await this.request(this.store.dataSource.manager, operation)
  }

  async publish(operation: EvolutionChangeOperation) {
    await this.authorizePublication(operation)
    const scope = this.scope(operation)
    return this.store.dataSource.transaction(async (manager) => {
      const request = await this.request(manager, operation, true)
      if (request.receipt) return request.receipt
      const approval = operation.change.approval
      if (!approval || approval.decision !== 'approved' || approval.candidateHash !== request.draftHash ||
          request.evaluation?.runId !== approval.evaluationRunId || !request.evaluation.passed ||
          operation.change.candidate?.artifact.hash !== request.draftHash) throw new DomainRuleViolation('resource_approval_stale', 'Approval must cover the exact tested draft')
      await this.sourceState(manager, scope, request, true)
      if (request.evaluation.datasetHash !== featureDatasetHash(request, await featureReferenceRoots(manager, scope, request), (await this.extraction?.dataset(manager, scope, request))?.hash)) throw new DomainRuleViolation('reference_dataset_stale', 'Reference BOM data changed after testing; rebuild and retest before publication')
      request.approval = approval
      await manager.getRepository(FeatureChangeRequestEntity).save(request)
      const published = await this.superBom.publishInTransaction(manager, scope, request.draftVersionId!, request.draftRevision,
        { requestId: request.id, approvalId: approval.approvalId, candidateHash: request.candidateHash! })
      // Family-scoped matching reads existing PBOM features directly. Publishing
      // a feature does not rewrite PBOM associations or create compatibility rows.
      request.receipt = { receiptId: `BOM-RESOURCE-${request.id}`, changeId: operation.change.changeId, candidateHash: request.draftHash!,
        approvalId: approval.approvalId, resource: { resourceId: published.id, version: published.version, hash: published.contentHash! }, completedAt: new Date().toISOString() }
      request.status = 'published'
      await manager.getRepository(FeatureChangeRequestEntity).save(request)
      await manager.getRepository(ProductRequirementGapEntity).update(scopedWhere<ProductRequirementGapEntity>(scope, { requestId: request.id, status: 'proposed' }), { status: 'published' })
      return request.receipt
    })
  }

  private async generateCandidate(operation: EvolutionChangeOperation, scope: LifecycleScope) {
    const manager = this.store.dataSource.manager
    const request = await this.request(manager, operation)
    if (request.candidate) { requireFeatureCandidate(request); return }
    await this.sourceState(manager, scope, request)
    const baseline = await manager.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: request.baselineVersionId }))
    if (baseline.status !== 'published' || baseline.contentHash !== request.baselineHash) throw new DomainRuleViolation('feature_baseline_stale', 'Rebuild against the current published model')
    if (!this.generation) throw new DomainRuleViolation('feature_generator_unavailable', 'Feature candidate generation is not configured')
    // Do not hold a plugin transaction during the model call; revalidate before saving.
    const generated = await this.generation.generate(scope, request, parseSuperBomModel(baseline.model))
    await this.store.dataSource.transaction(async transaction => {
      const current = await this.request(transaction, operation, true)
      await this.sourceState(transaction, scope, current)
      const version = await transaction.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(scope, { id: current.baselineVersionId }))
      if (version.status !== 'published' || version.contentHash !== current.baselineHash) throw new DomainRuleViolation('feature_baseline_stale', 'The baseline changed during candidate generation')
      if (current.candidate) return
      current.candidate = generated.candidate; current.candidateHash = documentHash(generated.candidate); current.generation = generated.generation
      await transaction.getRepository(FeatureChangeRequestEntity).save(current)
    })
  }

  private scope(operation: EvolutionChangeOperation): LifecycleScope {
    const context = operation.context
    if (!context.tenantId || !context.organizationId || context.targetId !== SUPER_BOM_FEATURE_TARGET ||
        context.scope.type !== 'organization' || context.scope.key !== context.organizationId) throw new DomainRuleViolation('resource_scope_invalid', 'A tenant and organization-scoped resource operation is required')
    return { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.actor.actorId }
  }

  private async request(manager: EntityManager, operation: EvolutionChangeOperation, lock = false) {
    const request = await manager.getRepository(FeatureChangeRequestEntity).findOne({ where: scopedWhere<FeatureChangeRequestEntity>(this.scope(operation), { id: operation.change.requestId }), ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) })
    if (!request || request.status === 'withdrawn' || operation.change.baseline.resourceId !== request.baselineVersionId || operation.change.baseline.hash !== request.baselineHash ||
        operation.change.scope.dimensions?.['productFamily'] !== request.familyId) throw new DomainRuleViolation('resource_request_mismatch', 'The resource request does not match the frozen product-family baseline')
    if (request.proposal && operation.change.candidateInput['proposalHash'] !== documentHash(request.proposal)) throw new DomainRuleViolation('feature_proposal_changed', 'The frozen proposal changed')
    const expectedEvidence = request.evidence.map((item) => ({ kind: 'document', subjectKey: `${request.caseId}:${request.productLineId}`, uri: `document:${item.sourceId}`, version: item.sourceRevision, hash: documentHash({ quote: item.quote }), locator: { sourceId: item.sourceId, fragmentId: item.chunkId, quoteHash: documentHash({ quote: item.quote }) } }))
    if (documentHash({ evidence: operation.change.evidence }) !== documentHash({ evidence: expectedEvidence })) throw new DomainRuleViolation('resource_evidence_mismatch', 'Platform evidence must match the verified product evidence')
    return request
  }

  private async sourceState(manager: EntityManager, scope: LifecycleScope, request: FeatureChangeRequestEntity, lock = false) {
    const { caseEntity, documentCase } = await this.store.requireCase(manager, request.caseId, scope, lock)
    const product = await manager.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(scope, { id: request.productLineId, caseId: request.caseId }))
    const context = await manager.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(scope, { id: product.artifacts.context, productLineId: product.id, caseId: product.caseId, kind: 'context' }))
    if (!request.engineeringInputs || documentHash({ product: product.input, intents: product.changeIntents }) !== documentHash(request.engineeringInputs)) throw new DomainRuleViolation('resource_engineering_input_stale', 'Product identity or explicit change clauses changed; rebuild the candidate and tests')
    if (documentHash(product.observations) !== request.observationHash) throw new DomainRuleViolation('resource_observations_stale', 'Feature extraction changed after this candidate was frozen')
    if (context.payload['versionId'] !== request.baselineVersionId || context.payload['contentHash'] !== request.baselineHash) throw new DomainRuleViolation('resource_product_context_stale', 'The evidence product no longer uses this baseline')
    const tx: DocumentTransaction = { manager, caseEntity, documentCase, product, actor: { scope, surface: 'view', agentKey: 'Agent_BaseDataAdministrator', features: [] } }
    await assertDocumentEvidence(tx, request.evidence)
    return { product }
  }
}
