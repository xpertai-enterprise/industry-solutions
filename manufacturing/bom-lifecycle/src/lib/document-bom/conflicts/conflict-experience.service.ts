import { conflictResearchSchema, researchEvidence } from './investigation-contracts'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { conflictReviewState } from './review-state'
import { Inject, Injectable } from '@nestjs/common'
import { In } from 'typeorm'
import { EvolutionChangeRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { DocumentBomStore, documentHash, documentPayload, assertDocumentAuthority, type DocumentTransaction } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { LifecycleCaseEntity } from '../../infrastructure/entities'
import { assertDocumentEvidence, requireConfirmedProduct, invalidateDocumentEngineering, recordDocumentFeatureConflicts } from '../runtime/document-product.service'
import { engineeringContextSchema, featureDiagnostics, modelFromContext } from '../runtime/engineering'
import { distinctFeatureValues, mergeFeatureObservations } from '../runtime/feature-observations'
import { derivationInputHash } from '../runtime/feature-derivation'
import type { DocumentActor, DocumentMutation } from '../runtime/contracts'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { conflictAnalysisSchema, conflictResolutionSchema, type ConflictCandidate } from './contracts'
import { ConflictExperienceEntity } from './conflict-experience.entity'
import { researchCandidateDiagnostics, conflictFingerprint, analysisMatches, selectExperienceObservation, experienceOrigin } from './conflict-policy'
export const CONFLICT_EXPERIENCE_TARGET = 'bom.feature_conflict_experience'

@Injectable()
export class ConflictExperienceService {
  constructor(readonly store: DocumentBomStore, @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}
  async submit(actor: DocumentActor, input: DocumentMutation & { candidate: ConflictCandidate }) {
    const receipt = await this.store.mutate(actor, 'submit_conflict_analysis', input, async tx => {
      const product = requireConfirmedProduct(tx)
      if (actor.execution?.featureKey !== input.candidate.featureKey) throw new DomainRuleViolation('conflict_analysis_scope_mismatch', 'Analyze only the feature selected for this task')
      await recordDocumentFeatureConflicts(tx)
      const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      const model = modelFromContext(context.payload)
      const definition = getSuperBomFeatures(model).find(f => f.key === input.candidate.featureKey)
      if (!definition) throw new DomainRuleViolation('feature_not_in_contract', 'Select an existing feature conflict')
      const observations = distinctFeatureValues(product.observations, input.candidate.featureKey)
      if (!input.candidate.researchId) throw new DomainRuleViolation('conflict_research_required', '先定向检索并读取双方原文，调用 document_save_conflict_research 保存本次调查，再提交分析。')
      const researchArtifact = await tx.manager.getRepository(DocumentBomArtifactEntity).findOneBy(scopedWhere<DocumentBomArtifactEntity>(actor.scope, { id: input.candidate.researchId, caseId: product.caseId, productLineId: product.id, kind: 'conflict_research' }))
      if (!researchArtifact) throw new DomainRuleViolation('conflict_research_required', 'Research must belong to the current Case and product')
      const research = conflictResearchSchema.parse(researchArtifact.payload)
      if (research.operationId !== actor.execution?.operationId || research.contextId !== context.id || research.conflictHash !== conflictFingerprint(observations, input.candidate.featureKey)) throw new DomainRuleViolation('conflict_research_stale', 'The product or conflict changed; investigate the current source context again')
      const diagnostics = researchCandidateDiagnostics(input.candidate, research)
      if (input.candidate.outcome === 'recommendation' && new Set(observations.map(o => o.unit ?? '')).size > 1) diagnostics.push('observations.unit: 冲突值的单位不一致，需先核实单位；当前调查可提交暂不能决定。')
      if (diagnostics.length) throw new DomainRuleViolation('conflict_analysis_unsupported', diagnostics.join('\n'))
      await assertDocumentEvidence(tx, [...observations.flatMap(o => o.evidence), ...researchEvidence(research)])
      const payload = conflictAnalysisSchema.parse({ research, candidate: input.candidate, familyId: context.payload['familyId'], definitionHash: documentHash(definition), contextId: context.id, caseKind: tx.documentCase.kind, conflictHash: conflictFingerprint(observations, input.candidate.featureKey), observations })
      const previous = await tx.manager.getRepository(DocumentBomArtifactEntity).findOneBy(scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'conflict_analysis', contentHash: documentHash(payload) }))
      const analysis = previous ?? await this.store.artifact(tx, 'conflict_analysis', documentPayload(payload))
      const repo = tx.manager.getRepository(ConflictExperienceEntity)
      if (!await repo.findOneBy(scopedWhere<ConflictExperienceEntity>(actor.scope, { analysisId: analysis.id }))) await repo.save(repo.create({ ...scopedColumns(actor.scope), analysisId: analysis.id, caseId: product.caseId, productLineId: product.id, familyId: payload.familyId, featureKey: input.candidate.featureKey, candidateHash: analysis.contentHash, status: input.candidate.outcome === 'undecidable' ? 'needs_evidence' : 'prepared' }))
      return { artifactId: analysis.id, status: input.candidate.outcome === 'undecidable' ? 'conflict_investigation_undecidable' : 'conflict_analysis_prepared_for_evolution' }
    })
    // Durable analysis is committed first; repeated submissions recover the same platform request.
    if (receipt.status !== 'conflict_investigation_undecidable') await this.prepare(actor, receipt.artifactId!)
    return receipt
  }
  async prepare(actor: DocumentActor, analysisId: string) {
    const repo = this.store.dataSource.getRepository(ConflictExperienceEntity)
    const request = await repo.findOneByOrFail(scopedWhere<ConflictExperienceEntity>(actor.scope, { analysisId }))
    const artifact = await this.store.dataSource.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(actor.scope, { id: analysisId, caseId: request.caseId, productLineId: request.productLineId, kind: 'conflict_analysis' }))
    const analysis = conflictAnalysisSchema.parse(artifact.payload)
    if (analysis.candidate.outcome === 'undecidable') throw new DomainRuleViolation('conflict_research_undecidable', 'Unresolved investigations cannot be tested or published as a choice')
    const change = await this.capabilities.require(EvolutionChangeRuntimeCapability).prepare({ strategyId: 'evidence_driven', sourceKind: 'business_evidence', tenantId: actor.scope.tenantId!, organizationId: actor.scope.organizationId!, targetId: CONFLICT_EXPERIENCE_TARGET, requestId: request.id,
      scope: { type: 'organization', key: actor.scope.organizationId!, dimensions: { productFamily: request.familyId, feature: request.featureKey } },
      baseline: { resourceId: analysis.contextId, version: '1', hash: analysis.conflictHash }, evidence: conflictEvidence(request, analysis) })
    await repo.update(scopedWhere<ConflictExperienceEntity>(actor.scope, { id: request.id }), { platformChangeId: change.changeId })
  }
  async review(actor: DocumentActor, input: DocumentMutation & { requestId: string; reason: string; candidateHash: string; evaluationRunId: string; decision: 'approved' | 'rejected' }) {
    assertDocumentAuthority(actor, 'review_conflict_experience')
    const { product } = await this.state(actor, input.caseId, input.productLineId!)
    if (product.revision !== input.expectedRevision || ['locked', 'reused'].includes(product.phase)) throw new DomainRuleViolation('document_revision_conflict', 'Refresh the editable product before reviewing')
    const request = await this.store.dataSource.getRepository(ConflictExperienceEntity).findOneByOrFail(scopedWhere<ConflictExperienceEntity>(actor.scope, { id: input.requestId, caseId: input.caseId, productLineId: product.id }))
    if (!request.platformChangeId) throw new DomainRuleViolation('conflict_evaluation_not_ready', 'The evolution candidate is not ready')
    const api = this.capabilities.require(EvolutionChangeRuntimeCapability)
    const identity = { tenantId: actor.scope.tenantId!, organizationId: actor.scope.organizationId!, changeId: request.platformChangeId }
    const decision = await api.decide({ ...identity, decision: input.decision, reason: input.reason, candidateHash: input.candidateHash, evaluationRunId: input.evaluationRunId })
    if (input.decision === 'rejected') { await this.store.dataSource.getRepository(ConflictExperienceEntity).update(scopedWhere<ConflictExperienceEntity>(actor.scope, { id: request.id }), { status: 'rejected' }); return { change: decision } }
    return { change: await api.publish(identity) }
  }
  async list(actor: DocumentActor, caseId: string, productLineId: string, featureKey?: string) {
    const { product, context } = await this.state(actor, caseId, productLineId)
    const model = modelFromContext(context.payload)
    const rows = await this.store.dataSource.getRepository(ConflictExperienceEntity).find({ where: scopedWhere<ConflictExperienceEntity>(actor.scope, { familyId: engineeringContextSchema.parse(context.payload).familyId, ...(featureKey ? { featureKey } : {}) }), order: { createdAt: 'DESC' }, take: 100 })
    const { caseEntity: currentCase, documentCase: currentDocumentCase } = await this.store.requireCase(this.store.dataSource.manager, caseId, actor.scope)
    const caseIds = [...new Set(rows.map(row => row.caseId).concat(caseId))]
    const cases = await this.store.dataSource.getRepository(LifecycleCaseEntity).find({ where: scopedWhere<LifecycleCaseEntity>(actor.scope, { id: In(caseIds) }) })
    const caseById = new Map(cases.map(item => [item.id, item]))
    const productIds = [...new Set(rows.map(row => row.productLineId).concat(product.id))]
    const products = await this.store.dataSource.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: In(productIds) }) })
    const productById = new Map(products.map(item => [item.id, item]))
    const productNames = new Map(products.map(item => [item.id, item.input?.name]))
    const result = []
    for (const row of rows) {
      if (actor.surface === 'agent' && row.status !== 'published') continue
      if (row.status !== 'published' && (row.caseId !== caseId || row.productLineId !== product.id)) continue
      const artifact = await this.store.dataSource.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<ConflictExperienceEntity>(actor.scope, { id: row.analysisId }))
      const analysis = conflictAnalysisSchema.parse(artifact.payload)
      const feature = getSuperBomFeatures(model).find(f => f.key === row.featureKey)
      const applicable = row.status === 'published' && Boolean(feature) && analysis.definitionHash === documentHash(feature!) && analysis.caseKind === currentDocumentCase.kind && analysisMatches(analysis, product.observations, context.id)
      let review = { status: row.status, evaluation: row.evaluation ?? null, failureReasons: [] as string[] }
      if (row.platformChangeId && !['published', 'rejected'].includes(row.status)) {
        try {
          const change = await this.capabilities.require(EvolutionChangeRuntimeCapability).get({ tenantId: actor.scope.tenantId!, organizationId: actor.scope.organizationId!, changeId: row.platformChangeId })
          review = conflictReviewState(row, change)
        } catch { review = { ...review, status: 'unavailable', failureReasons: ['平台评测状态暂不可读取，请刷新后重试。'] } }
      }
      result.push({ id: row.id, candidate: analysis.candidate, ...(analysis.research ? { research: analysis.research } : {}), ...review, applicable, candidateHash: row.candidateHash, platformChangeId: row.platformChangeId ?? null, receipt: row.receipt ?? null, origin: experienceOrigin(row, currentCase, caseById.get(row.caseId), { name: productNames.get(row.productLineId) }) })
    }
    return actor.surface === 'agent' ? result.filter(r => r.applicable) : result
  }
  async apply(actor: DocumentActor, input: DocumentMutation & { requestId: string }) {
    return this.store.mutate(actor, 'apply_conflict_experience', input, async tx => {
      const product = requireConfirmedProduct(tx)
      const row = await tx.manager.getRepository(ConflictExperienceEntity).findOneByOrFail(scopedWhere<ConflictExperienceEntity>(actor.scope, { id: input.requestId, status: 'published' }))
      const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      const artifact = await tx.manager.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(actor.scope, { id: row.analysisId }))
      const analysis = conflictAnalysisSchema.parse(artifact.payload)
      const model = modelFromContext(context.payload)
      const definition = getSuperBomFeatures(model).find(f => f.key === row.featureKey)
      if (!row.receipt || row.familyId !== context.payload['familyId'] || !definition || documentHash(definition) !== analysis.definitionHash || analysis.caseKind !== tx.documentCase.kind) throw new DomainRuleViolation('experience_scope_mismatch', 'This experience is not applicable to the current product model and source kind')
      const selected = selectExperienceObservation(analysis, product.observations, context.id)
      if (!selected) throw new DomainRuleViolation('experience_conditions_not_met', 'The exact reviewed evidence conditions are not met; retain the conflict for human review')
      await assertDocumentEvidence(tx, [...product.observations.filter(o => o.featureKey === row.featureKey).flatMap(o => o.evidence), ...(analysis.research ? researchEvidence(analysis.research) : [])])
      const resolution = await this.store.artifact(tx, 'conflict_resolution', documentPayload(conflictResolutionSchema.parse({
        featureKey: row.featureKey, previous: distinctFeatureValues(product.observations, row.featureKey), selected,
        requestId: row.id, approvalId: row.receipt.approvalId, candidateHash: row.candidateHash,
        basis: { contextId: context.id, sourceHash: documentHash(product.input.sourceReferences),
          derivationInputHash: derivationInputHash(model, product.observations, context.id, row.featureKey) }
      })))
      product.observations = mergeFeatureObservations(product.observations, selected, 'view').observations
      invalidateDocumentEngineering(product)
      product.blockers = featureDiagnostics(model, product.observations)
      const gaps = await tx.manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id }) })
      for (const gap of gaps.filter(g => g.input.category === 'source_conflict' && g.input.featureKey === row.featureKey)) { gap.status = 'adopted'; gap.resolutionReason = `Published experience ${row.id}`; gap.resolutionArtifactId = resolution.id; await tx.manager.getRepository(ProductRequirementGapEntity).save(gap) }
      return { artifactId: resolution.id, status: 'conflict_resolved_by_reviewed_experience' }
    })
  }
  async state(actor: DocumentActor, caseId: string, productLineId: string) {
    assertDocumentAuthority(actor, 'put_feature')
    const { caseEntity, documentCase } = await this.store.requireCase(this.store.dataSource.manager, caseId, actor.scope)
    const product = await this.store.dataSource.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: productLineId, caseId }))
    const tx: DocumentTransaction = { manager: this.store.dataSource.manager, actor, caseEntity, documentCase, product }
    return { product, context: await this.store.requireArtifact(tx, 'context', product.artifacts.context), tx }
  }
}
export function conflictEvidence(request: Pick<ConflictExperienceEntity, 'caseId' | 'productLineId'>, analysis: import('./contracts').ConflictAnalysis) {
  return [...analysis.observations.flatMap(o => o.evidence), ...(analysis.research ? researchEvidence(analysis.research) : [])].map(e => ({ kind: 'document' as const, subjectKey: `${request.caseId}:${request.productLineId}`, uri: `document:${e.sourceId}`, version: e.sourceRevision, hash: documentHash({ quote: e.quote }), locator: { sourceId: e.sourceId, fragmentId: e.chunkId, quoteHash: documentHash({ quote: e.quote }) } }))
}
