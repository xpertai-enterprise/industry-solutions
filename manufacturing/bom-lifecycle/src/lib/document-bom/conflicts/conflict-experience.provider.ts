import { researchEvidence } from './investigation-contracts'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { evidenceDrivenStrategy, type EvolutionTargetProvider, type EvolutionChangeProvider, type EvolutionTargetDescriptor, type EvolutionChangeOperation, type EvolutionChangeEvaluation, type EvolutionChangePresentation } from '@xpert-ai/contracts'
import { EvolutionTargetProviderStrategy } from '@xpert-ai/plugin-sdk'
import type { EntityManager } from 'typeorm'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { DomainRuleViolation } from '../../domain/errors'
import { DocumentBomStore, documentHash, type DocumentTransaction } from '../runtime/document-bom.store'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { assertDocumentEvidence } from '../runtime/document-product.service'
import { modelFromContext } from '../runtime/engineering'
import { documentProductWorkbenchLinks } from '../navigation'
import { ConflictExperienceEntity } from './conflict-experience.entity'
import { CONFLICT_EXPERIENCE_TARGET, conflictEvidence } from './conflict-experience.service'
import { conflictAnalysisSchema } from './contracts'
import { conflictFingerprint, analysisMatches } from './conflict-policy'

@Injectable()
@EvolutionTargetProviderStrategy(CONFLICT_EXPERIENCE_TARGET)
export class ConflictExperienceProvider implements EvolutionTargetProvider, EvolutionChangeProvider {
  readonly descriptor: EvolutionTargetDescriptor = {
    targetId: CONFLICT_EXPERIENCE_TARGET, targetType: 'bom.feature-conflict-experience', displayName: 'BOM feature conflict experience',
    providerKey: 'bom-lifecycle.feature-conflict-experience', providerVersion: '1', artifactSchemaVersion: '1', supportedScopes: ['organization'], riskLevel: 'R3', metricSetId: 'bom.conflict-experience.v1',
    strategies: [evidenceDrivenStrategy({ version: 'bom.conflict-experience/1', evidenceKinds: ['document'], requiredChecks: [{ kind: 'evidence', blocking: true }, { kind: 'boundary', blocking: true }] })],
    capabilities: { candidateBuild: true, replay: false, shadow: false, canary: false, install: false, rollback: false }, status: 'active'
  }
  readonly draftBuilder = this; readonly checkEvaluator = this; readonly versionPublisher = this; readonly presenter = this
  constructor(private readonly store: DocumentBomStore) {}
  async prepare(operation: EvolutionChangeOperation) {
    const { request, analysis } = await this.request(this.store.dataSource.manager, operation)
    await this.current(this.store.dataSource.manager, operation, request)
    return { artifact: { uri: `bom-experience://${request.analysisId}`, hash: request.candidateHash, schemaVersion: '1', mediaType: 'application/json' as const }, baseline: operation.change.baseline,
      summary: `Review ${request.featureKey} evidence conflict`, changes: [{ path: request.featureKey, operation: 'add' as const, summary: analysis.candidate.rationale, after: JSON.stringify(analysis.candidate) }],
      warnings: ['Tests verify evidence and applicability, not the engineering correctness of the recommended precedence. Human review is required.', 'Publishing does not modify the current product; apply explicitly.'] }
  }
  async evaluate(operation: EvolutionChangeOperation): Promise<EvolutionChangeEvaluation> {
    return this.store.dataSource.transaction(async manager => {
    const { request, analysis } = await this.request(manager, operation, true)
    await this.current(manager, operation, request)
    if (operation.change.candidate?.artifact.hash !== request.candidateHash) throw new DomainRuleViolation('experience_candidate_stale', 'Evaluate the frozen candidate')
    if (request.evaluation) return request.evaluation
    const checks = [
      { checkId: 'traceable_conflicting_evidence', kind: 'evidence' as const, origin: 'business_evidence' as const, passed: analysisMatches(analysis, analysis.observations, analysis.contextId) },
      { checkId: 'missing_evidence_does_not_match', kind: 'boundary' as const, origin: 'maintained_regression' as const, passed: !analysisMatches(analysis, analysis.observations.map(o => ({ ...o, evidence: [] })), analysis.contextId) },
      { checkId: 'single_value_does_not_match', kind: 'boundary' as const, origin: 'maintained_regression' as const, passed: !analysisMatches(analysis, analysis.observations.slice(0, 1), analysis.contextId) },
      { checkId: 'unobserved_choice_rejected', kind: 'boundary' as const, origin: 'maintained_regression' as const, passed: !analysisMatches({ ...analysis, candidate: { ...analysis.candidate, selectedValue: { unsupported: true } } }, analysis.observations, analysis.contextId) }
    ].map(c => ({ ...c, title: c.checkId, blocking: true, evidenceRefs: operation.change.evidence.map(evidence => evidence.uri), details: 'Deterministic evidence/applicability check. Human judgment remains mandatory.' }))
    const evaluation: EvolutionChangeEvaluation = { runId: `BOM-CONFLICT-${randomUUID()}`, candidateHash: request.candidateHash, baselineHash: analysis.conflictHash, evidenceHash: operation.change.evidenceHash, datasetVersion: 'conflict-applicability@1', datasetHash: documentHash({ analysis, suite: 'conflict-applicability@1' }), checks,
      readiness: [{ key: 'applicability', label: { en_US: 'Evidence and applicability', zh_Hans: '证据与适用条件' }, status: checks.every(c => c.passed) ? 'passed' : 'blocked', reasons: ['Engineering precedence requires human review; checks do not prove the recommendation correct.'] }], passed: checks.every(c => c.passed), completedAt: new Date().toISOString() }
    request.evaluation = evaluation; request.status = 'tested'; request.platformChangeId = operation.change.changeId
    await manager.getRepository(ConflictExperienceEntity).save(request)
    return evaluation
    })
  }
  async validateCurrent(operation: EvolutionChangeOperation) {
    try {
      const { request } = await this.request(this.store.dataSource.manager, operation)
      if (!request.receipt) await this.current(this.store.dataSource.manager, operation, request)
      if (operation.change.candidate?.artifact.hash !== request.candidateHash) throw new Error('candidate_changed')
      return { valid: true, reasons: [] }
    } catch (error) { return { valid: false, reasons: [error instanceof Error ? error.message : 'experience_stale'] } }
  }
  async authorizePublication(operation: EvolutionChangeOperation) {
    this.scope(operation)
    if (operation.context.actor.actorType !== 'human' || !operation.context.actor.actorId) throw new DomainRuleViolation('human_experience_publish_required', 'Human publication authority is required')
    await this.request(this.store.dataSource.manager, operation)
  }
  async publish(operation: EvolutionChangeOperation) {
    await this.authorizePublication(operation)
    return this.store.dataSource.transaction(async manager => {
      // Lock the Case before the request, consistently with document mutations.
      const original = await this.request(manager, operation)
      await this.store.requireCase(manager, original.request.caseId, this.scope(operation), true)
      const { request } = await this.request(manager, operation, true)
      if (request.receipt) return request.receipt
      const approval = operation.change.approval
      if (!approval || approval.decision !== 'approved' || approval.candidateHash !== request.candidateHash || approval.evaluationRunId !== request.evaluation?.runId || !request.evaluation?.passed || operation.change.candidate?.artifact.hash !== request.candidateHash) throw new DomainRuleViolation('experience_approval_stale', 'Human approval must cover the exact tested experience')
      await this.current(manager, operation, request)
      request.receipt = { receiptId: `BOM-EXPERIENCE-${request.id}`, changeId: operation.change.changeId, candidateHash: request.candidateHash, approvalId: approval.approvalId,
        resource: { resourceId: request.id, version: '1', hash: request.candidateHash }, completedAt: new Date().toISOString() }
      request.status = 'published'
      await manager.getRepository(ConflictExperienceEntity).save(request)
      return request.receipt
    })
  }
  async describe(operation: EvolutionChangeOperation): Promise<EvolutionChangePresentation> {
    const { request, analysis } = await this.request(this.store.dataSource.manager, operation)
    const { caseEntity, documentCase } = await this.store.requireCase(this.store.dataSource.manager, request.caseId, this.scope(operation))
    return { title: `${request.featureKey} · 冲突处理经验`, contextLabel: caseEntity.caseNo, resourceLabel: analysis.candidate.limitations,
      effect: { status: request.receipt ? 'active' : 'pending', label: { en_US: 'Query on demand', zh_Hans: '按需检索经验' }, description: { en_US: 'Only matching product family, feature definition and source conditions can use this reviewed experience.', zh_Hans: '仅在产品族、特征定义、资料类型和双方证据条件匹配时可采用；发布不改变当前产品。' } },
      ...documentProductWorkbenchLinks(documentCase.kind, caseEntity.xpertId, request.caseId, request.productLineId) }
  }
  private scope(operation: EvolutionChangeOperation): LifecycleScope {
    const c = operation.context
    if (!c.tenantId || !c.organizationId || c.targetId !== CONFLICT_EXPERIENCE_TARGET || c.scope.type !== 'organization' || c.scope.key !== c.organizationId) throw new DomainRuleViolation('experience_scope_invalid', 'Organization-scoped experience operation required')
    return { tenantId: c.tenantId, organizationId: c.organizationId, userId: c.actor.actorId }
  }
  private async request(manager: EntityManager, operation: EvolutionChangeOperation, lock = false) {
    const request = await manager.getRepository(ConflictExperienceEntity).findOne({ where: scopedWhere<ConflictExperienceEntity>(this.scope(operation), { id: operation.change.requestId }), ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) })
    if (!request || request.status === 'rejected') throw new DomainRuleViolation('experience_request_missing', 'The experience is not available')
    const artifact = await manager.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(this.scope(operation), { id: request.analysisId, caseId: request.caseId, productLineId: request.productLineId, kind: 'conflict_analysis' }))
    const analysis = conflictAnalysisSchema.parse(artifact.payload)
    if (artifact.contentHash !== request.candidateHash || documentHash(analysis) !== request.candidateHash || operation.change.baseline.resourceId !== analysis.contextId || operation.change.baseline.hash !== analysis.conflictHash || operation.change.scope.dimensions?.['productFamily'] !== request.familyId || operation.change.scope.dimensions?.['feature'] !== request.featureKey || documentHash({ evidence: operation.change.evidence }) !== documentHash({ evidence: conflictEvidence(request, analysis) })) throw new DomainRuleViolation('experience_request_mismatch', 'The immutable baseline, scope, candidate and evidence must match')
    return { request, analysis }
  }
  private async current(manager: EntityManager, operation: EvolutionChangeOperation, request: ConflictExperienceEntity) {
    const scope = this.scope(operation)
    const { caseEntity, documentCase } = await this.store.requireCase(manager, request.caseId, scope)
    const product = await manager.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(scope, { id: request.productLineId, caseId: request.caseId }))
    const { analysis } = await this.request(manager, operation)
    if (['locked', 'reused'].includes(product.phase) || product.artifacts.context !== analysis.contextId || conflictFingerprint(product.observations, request.featureKey) !== analysis.conflictHash) throw new DomainRuleViolation('experience_source_stale', 'The product context or conflicting evidence changed; analyze again')
    const tx: DocumentTransaction = { manager, caseEntity, documentCase, product, actor: { scope, agentKey: 'Agent_BomEngineer', surface: 'view', features: [] } }
    await assertDocumentEvidence(tx, [...analysis.observations.flatMap(o => o.evidence), ...(analysis.research ? researchEvidence(analysis.research) : [])])
    const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
    const definition = getSuperBomFeatures(modelFromContext(context.payload)).find(f => f.key === request.featureKey)
    if (!definition || documentHash(definition) !== analysis.definitionHash) throw new DomainRuleViolation('experience_definition_stale', 'The feature definition changed')
  }
}
