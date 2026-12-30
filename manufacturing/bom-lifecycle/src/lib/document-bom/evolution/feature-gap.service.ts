import { BomEvolutionOutboxService } from '../../evolution/bom-evolution-outbox.service'
import { isCommercialReference } from './requirement-classification'
import { requirementRoute } from './requirement-route'
import { type FeatureRevision, isFeatureRevision } from './feature-revision-contracts'
import { featureRevisionDescription, featureRevisionTitle } from './feature-revision'
import { resolveRequirement, clarificationResolved, resolveRequirementSchema } from '../investigations/requirement-resolution'
import type { z } from 'zod/v3'
import { LifecycleCaseProductEntity, DocumentBomArtifactEntity } from '../runtime/document-bom.entities'
import { Inject, Injectable } from '@nestjs/common'
import { In } from 'typeorm'
import { XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DomainRuleViolation } from '../../domain/errors'
import { SuperBomVersionEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { DocumentBomStore, documentHash, documentPayload, requireDocumentProduct, type DocumentTransaction } from '../runtime/document-bom.store'
import { assertDocumentEvidence, assertAgentProductScope, requireConfirmedProduct } from '../runtime/document-product.service'
import { engineeringContextSchema, modelFromContext, type EngineeringPlan } from '../runtime/engineering'
import type { DocumentActor, DocumentMutation } from '../runtime/contracts'
import { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'
import type { FeatureChangeCandidate, FeatureGapInput } from './contracts'
import { distinctFeatureValues } from '../runtime/feature-observations'
import { classifyFeatureGap, semanticKey, assertFeatureCandidateAgainstGap, buildFeatureCandidate, compactFeatureGapContext } from './feature-candidate'
import { documentEvolutionContextSchema } from './document-evolution.service'
import { EvolutionChangeRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { advisoryEnumRequirement } from './advisory-enum'
import { historicalConflictRequirement, readConflictRequirementIssues } from '../runtime/conflict-requirement-readiness'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { optionalFeatureAbsence, requirementIdentity } from './optional-absence'
import { equivalentRequirements, groupRequirementRecords, mergeRequirementEvidence, requirementSemanticKey } from './requirement-equivalence'
import { preserveRequirementCoverage } from '../runtime/source-coverage'
import { assertDiscoveredRequirement } from './requirement-classification'
import { requirementFeatureMapping } from './requirement-feature-mapping'

@Injectable()
export class FeatureGapService {
  constructor(readonly store: DocumentBomStore, @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry, private readonly outbox: BomEvolutionOutboxService) {}

  requestRevision(actor: DocumentActor, input: DocumentMutation & { gapId: string; reason: string; change: FeatureRevision }) {
    return this.store.mutate(actor, 'request_feature_revision', input, async tx => {
      const product = requireConfirmedProduct(tx)
      const gap = await tx.manager.getRepository(ProductRequirementGapEntity).findOneByOrFail(scopedWhere<ProductRequirementGapEntity>(actor.scope, { id: input.gapId, caseId: input.caseId, productLineId: product.id }))
      if (gap.contextArtifactId !== product.artifacts.context) throw new DomainRuleViolation('gap_context_stale', 'Refresh the current product requirement')
      const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      const model = modelFromContext(context.payload)
      const feature = getSuperBomFeatures(model).find(item => item.key === input.change.featureKey)
      if (!feature) throw new DomainRuleViolation('feature_not_found', 'Select an existing feature from the frozen product model')
      buildFeatureCandidate(model, input.change, [])
      const created = await persistProductGap(tx, { ...gap.input, label: feature.name, featureKey: feature.key,
        category: input.change.kind, modelChange: input.change, explanation: input.reason,
        suggestion: `${featureRevisionTitle(input.change, feature.name)}；${featureRevisionDescription(input.change)}` })
      return { artifactId: created.id, status: 'feature_revision_proposed' }
    })
  }

  submitRuleFeedback(actor: DocumentActor, input: DocumentMutation & { gapId: string; reason: string }) {
    return this.store.mutate(actor, 'submit_rule_feedback', input, async tx => {
      const product = requireConfirmedProduct(tx)
      const repository = tx.manager.getRepository(ProductRequirementGapEntity)
      const gap = await repository.findOneByOrFail(scopedWhere<ProductRequirementGapEntity>(actor.scope, { id: input.gapId, caseId: input.caseId, productLineId: product.id }))
      const route = requirementRoute(gap.input.category)
      if (route.channel !== 'feedback' || gap.contextArtifactId !== product.artifacts.context || !['open', 'proposed'].includes(gap.status)) throw new DomainRuleViolation('rule_feedback_scope_invalid', 'Select a current binding or normalization requirement')
      await assertDocumentEvidence(tx, gap.input.evidence)
      const context = engineeringContextSchema.parse((await this.store.requireArtifact(tx, 'context', product.artifacts.context)).payload)
      if (gap.input.category === 'alias') {
        const sources = await tx.manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(actor.scope, { caseId: product.caseId }) })
        const mapping = requirementFeatureMapping(modelFromContext(context), gap, product, sources)
        if (mapping && mapping.state !== 'available') throw new DomainRuleViolation('requirement_already_mapped', '该要求已有当前来源支持的特征取值，请复核已有特征及合同条件；无需重复提交绑定规则修改。')
      }
      if (!context.evolution) throw new DomainRuleViolation('rule_baseline_missing', 'Initialize the application rules and bind a versioned context before submitting feedback')
      const frozen = documentEvolutionContextSchema.parse(context.evolution)
      if (!frozen.versions.some(version => version.targetId === route.targetId)) throw new DomainRuleViolation('rule_baseline_missing', 'The current product has no frozen version of this rule')
      const feedback = await this.store.artifact(tx, 'rule_feedback', documentPayload({ gapId: gap.id, contextId: product.artifacts.context, targetId: route.targetId, reason: input.reason, proposal: gap.input, reviewedById: actor.scope.userId }))
      const event = await this.outbox.append(tx.manager, { scope: actor.scope, caseId: product.caseId, targetId: route.targetId, event: {
        eventType: 'prediction_reviewed', schemaVersion: '1.0.0', idempotencyKey: `requirement-feedback:${gap.id}:${documentHash({ input: gap.input, reason: input.reason })}`,
        eventTime: new Date().toISOString(), scope: { type: 'organization', key: actor.scope.organizationId! }, targetId: route.targetId,
        executionId: frozen.executionId, decisionPoint: 'requirement_rule_feedback', subjectRef: `bom-case:${product.caseId}:product:${product.id}:requirement:${gap.id}`,
        inputFingerprint: documentHash({ requirement: gap.input, context: product.artifacts.context }),
        predictionSummary: JSON.stringify({ category: gap.input.category, featureKey: gap.input.featureKey, proposalHash: documentHash(gap.input) }),
        finalOutcomeSummary: JSON.stringify({ review: 'change_requested', feedbackRef: `bom-artifact:${feedback.id}`, reasonHash: documentHash({ reason: input.reason }),
          evidence: gap.input.evidence.map(item => ({ sourceId: item.sourceId, sourceRevision: item.sourceRevision, chunkId: item.chunkId, quoteHash: documentHash({ quote: item.quote }) })),
          productFamilyId: context.familyId, superBomVersionId: context.versionId, productLineId: product.id }),
        confidence: 1, reasonCodes: ['correction_requested', gap.input.category], capabilityVersionBundleId: frozen.bundleId, bundleHash: frozen.bundleHash,
        trustLevel: 'L2', classification: 'confidential', redactionStatus: 'redacted'
      } })
      gap.resolutionReason = `规则反馈已提交（尚未生效）：${input.reason}`
      await repository.save(gap)
      return { artifactId: event.id, status: 'rule_feedback_submitted' }
    })
  }

  put(actor: DocumentActor, input: DocumentMutation & { gap: FeatureGapInput }) {
    return this.store.mutate(actor, 'put_requirement_gap', input, async (tx) => {
      return { artifactId: (await persistProductGap(tx, input.gap)).id }
    })
  }

  resolve(actor: DocumentActor, input: z.infer<typeof resolveRequirementSchema>) {
    return this.store.mutate(actor, 'resolve_requirement_gap', input, tx => resolveRequirement(this.store, tx, input, persistProductGap))
  }

  async context(actor: DocumentActor, gapId: string) {
    const state = await this.loadDraftState(actor, gapId)
    const model = modelFromContext(state.context)
    return compactFeatureGapContext({
      gap: { id: state.gap.id, status: state.gap.status, input: state.gap.input },
      product: { id: state.product.id, input: state.product.input },
      baseline: { versionId: state.context.versionId, familyId: state.context.familyId, version: state.context.version, contentHash: state.context.contentHash },
      model
    })
  }

  async propose(actor: DocumentActor, input: { gapId: string; candidate: FeatureChangeCandidate }) {
    const state = await this.loadDraftState(actor, input.gapId)
    const model = modelFromContext(state.context)
    if (optionalFeatureAbsence(model, state.gap.input)) throw new DomainRuleViolation('optional_feature_absent', 'Optional missing information does not need a model change')
    if (!['new_feature', 'enum_extension'].includes(state.gap.input.category) || state.gap.status === 'dismissed') throw new DomainRuleViolation('resource_gap_required', 'This classification uses a different review channel')
    assertFeatureCandidateAgainstGap(model, input.candidate, state.gap.input)
    buildFeatureCandidate(model, input.candidate, [])
    const request = await this.store.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`feature-family:${actor.scope.tenantId}:${actor.scope.organizationId}:${state.context.familyId}:${state.context.contentHash}`])
      const gaps = manager.getRepository(ProductRequirementGapEntity)
      const gap = await gaps.findOneByOrFail(scopedWhere<ProductRequirementGapEntity>(actor.scope, { id: state.gap.id }))
      const repository = manager.getRepository(FeatureChangeRequestEntity)
      const candidateHash = documentHash(input.candidate)
      if (gap.requestId) {
        const previous = await repository.findOneByOrFail(scopedWhere<FeatureChangeRequestEntity>(actor.scope, { id: gap.requestId }))
        if (previous.candidateHash !== candidateHash) throw new DomainRuleViolation('feature_candidate_immutable', 'Create a reviewed replacement request instead of mutating a frozen candidate')
        return previous
      }
      const version = await manager.getRepository(SuperBomVersionEntity).findOneBy(scopedWhere<SuperBomVersionEntity>(actor.scope, { id: state.context.versionId }))
      if (!version || version.contentHash !== state.context.contentHash) throw new DomainRuleViolation('feature_baseline_stale', 'The current product model no longer matches the frozen baseline')
      const active = await repository.find({ where: scopedWhere<FeatureChangeRequestEntity>(actor.scope, { familyId: version.familyId, baselineHash: version.contentHash, status: In(['pending', 'drafted', 'tested', 'published']) }), order: { createdAt: 'ASC' } })
      const existing = active.find((request) => request.candidateHash === candidateHash || (request.candidate && sameFeatureSemantics(request.candidate, input.candidate)))
      if (!existing && version.status !== 'published') throw new DomainRuleViolation('feature_baseline_stale', 'Explicitly adopt the current family model before proposing another change')
      const entity = existing ?? new FeatureChangeRequestEntity()
      if (!existing) {
        Object.assign(entity, scopedColumns(actor.scope), { caseId: gap.caseId, productLineId: gap.productLineId, gapId: gap.id, familyId: version.familyId,
          attempt: gap.draftAttempt ?? 0, engineeringInputs: { product: state.product.input, intents: state.product.changeIntents }, baselineVersionId: version.id, baselineHash: version.contentHash, baselineVersion: version.version, candidateHash, candidate: input.candidate,
          observations: state.product.observations, observationHash: documentHash(state.product.observations), evidence: gap.input.evidence, sourceHash: documentHash(gap.input.evidence), status: 'pending' })
        await repository.save(entity)
      }
      gap.requestId = entity.id; gap.status = entity.status === 'published' ? 'published' : 'proposed'; await gaps.save(gap)
      return entity
    })
    const change = await this.capabilities.require(EvolutionChangeRuntimeCapability).prepare({
      strategyId: 'evidence_driven', sourceKind: 'business_evidence',
      tenantId: actor.scope.tenantId!, organizationId: actor.scope.organizationId!, targetId: 'bom.super_bom_features', requestId: request.id,
      scope: { type: 'organization', key: actor.scope.organizationId!, dimensions: { productFamily: request.familyId } },
      baseline: { resourceId: request.baselineVersionId, version: request.baselineVersion, hash: request.baselineHash },
      evidence: request.evidence.map((item) => ({ kind: 'document', subjectKey: `${request.caseId}:${request.productLineId}`, uri: `document:${item.sourceId}`,
        version: item.sourceRevision, hash: documentHash({ quote: item.quote }), locator: { sourceId: item.sourceId, fragmentId: item.chunkId, quoteHash: documentHash({ quote: item.quote }) } }))
    })
    await this.store.dataSource.getRepository(FeatureChangeRequestEntity).update(scopedWhere<FeatureChangeRequestEntity>(actor.scope, { id: request.id }), { platformChangeId: change.changeId })
    return { requestId: request.id, platformChangeId: change.changeId, status: change.status }
  }

  async promote(actor: DocumentActor, input: DocumentMutation & { gapId: string; reason: string }) {
    return this.store.mutate(actor, 'promote_requirement_gap', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const repository = tx.manager.getRepository(ProductRequirementGapEntity)
      const gap = await repository.findOneByOrFail(scopedWhere<ProductRequirementGapEntity>(actor.scope, { id: input.gapId, caseId: input.caseId, productLineId: product.id }))
      if (gap.status !== 'open' || gap.input.category !== 'business_info' || gap.requestId || gap.contextArtifactId !== product.artifacts.context) throw new DomainRuleViolation('gap_classification_stale', 'Review an open business classification in the current product model')
      const equivalent = await equivalentBusinessGaps(tx, gap)
      await assertDocumentEvidence(tx, mergeRequirementEvidence(...equivalent.map(item => item.input.evidence)))
      const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      for (const item of equivalent) {
        item.input = classifyFeatureGap(modelFromContext(context.payload), { ...item.input, category: 'new_feature', engineeringImpact: true })
        item.resolutionReason = `Human classification correction${item.id === gap.id ? '' : `; equivalent requirement ${gap.id}`}: ${input.reason}`; item.resolvedById = actor.scope.userId
        if (item.id !== gap.id) item.status = 'dismissed'
        await repository.save(item)
      }
      return { artifactId: gap.id }
    })
  }

  async dismiss(actor: DocumentActor, input: DocumentMutation & { gapId: string; reason: string }) {
    return this.store.mutate(actor, 'dismiss_requirement_gap', input, async (tx) => {
      const product = requireDocumentProduct(tx)
      const repository = tx.manager.getRepository(ProductRequirementGapEntity)
      const gap = await repository.findOneByOrFail(scopedWhere<ProductRequirementGapEntity>(actor.scope, { id: input.gapId, caseId: input.caseId, productLineId: product.id }))
      if (gap.input.category !== 'business_info' || gap.requestId) throw new DomainRuleViolation('engineering_gap_requires_resolution', 'Only an explicitly reviewed non-BOM business clause can be classified; feature and structural gaps require engineering resolution')
      const equivalent = await equivalentBusinessGaps(tx, gap)
      await assertDocumentEvidence(tx, mergeRequirementEvidence(...equivalent.map(item => item.input.evidence)))
      for (const item of equivalent) {
        item.input = { ...item.input, engineeringImpact: false }
        item.status = 'dismissed'; item.resolutionReason = input.reason; item.resolvedById = actor.scope.userId; await repository.save(item)
      }
      return { artifactId: gap.id, dismissedGapIds: equivalent.map(item => item.id) }
    })
  }

  private async loadDraftState(actor: DocumentActor, gapId: string) {
    const gap = await this.requireOwnedGap(actor, gapId)
    const { caseEntity, documentCase } = await this.store.requireCase(this.store.dataSource.manager, gap.caseId, actor.scope)
    const product = await this.store.dataSource.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: gap.productLineId, caseId: gap.caseId }))
    const tx: DocumentTransaction = { actor, manager: this.store.dataSource.manager, caseEntity, documentCase, product }
    const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
    if (gap.contextArtifactId !== context.id) throw new DomainRuleViolation('gap_context_stale', 'The product has adopted another model')
    await assertDocumentEvidence(tx, gap.input.evidence)
    return { gap, product, context: engineeringContextSchema.parse(context.payload) }
  }

  private async requireOwnedGap(actor: DocumentActor, id: string) {
    if (actor.agentKey !== 'Agent_BaseDataAdministrator' || actor.surface !== 'agent' || actor.execution?.nodeKey !== 'feature-model-draft') throw new DomainRuleViolation('feature_draft_role_required', 'Only the scoped base-data draft task can prepare this candidate')
    if (actor.execution.operationId !== id) throw new DomainRuleViolation('document_execution_scope_mismatch', 'Only the requirement gap bound to this draft task can be read or proposed')
    const gap = await this.store.dataSource.getRepository(ProductRequirementGapEntity).findOneBy(scopedWhere<ProductRequirementGapEntity>(actor.scope, { id, caseId: actor.execution.caseId, productLineId: actor.execution.productLineId }))
    if (!gap) throw new DomainRuleViolation('product_gap_not_found', 'This gap does not belong to the current product task')
    return gap
  }
}

async function equivalentBusinessGaps(tx: DocumentTransaction, gap: ProductRequirementGapEntity) {
  const rows = await tx.manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: gap.caseId, productLineId: gap.productLineId }) })
  return rows.filter(row => row.contextArtifactId === gap.contextArtifactId && !row.requestId && ['open', 'dismissed'].includes(row.status) && equivalentRequirements(row.input, gap.input))
}

export async function assertEngineeringGapsClosed(tx: DocumentTransaction, plan?: EngineeringPlan) {
  const product = requireDocumentProduct(tx)
  const gaps = await tx.manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, status: In(['open', 'proposed', 'published', 'resolved']) }) })
  const covered: ProductRequirementGapEntity[] = [], blocked: ProductRequirementGapEntity[] = []
  const context = gaps.some(gap => gap.input.category === 'enum_extension' || gap.input.value === null) ? await tx.manager.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id: product.artifacts.context, caseId: product.caseId, productLineId: product.id, kind: 'context' })) : null
  const model = context ? modelFromContext(context.payload) : null
  const seen = new Set<string>()
  for (const gap of gaps) {
    if (gap.input.category === 'clarification') {
      if (!await clarificationResolved(tx, gap)) blocked.push(gap)
      continue
    }
    if (gap.status === 'open' && !gap.requestId && isCommercialReference(gap.input)) {
      await assertDocumentEvidence(tx, gap.input.evidence)
      continue
    }
    if (historicalConflictRequirement(gap, product)) continue
    if (model && optionalFeatureAbsence(model, gap.input)) continue
    // Super BOM publication and evaluation stay open work. They do not block technical BOM generation, approval, reuse, or lock.
    if (requirementRoute(gap.input.category).channel === 'model') continue
    const identity = requirementIdentity(gap.input)
    if (seen.has(identity)) continue
    seen.add(identity)
    if (model && advisoryEnumRequirement(model, gap.input, product.observations)) {
      await assertDocumentEvidence(tx, gap.input.evidence)
      continue
    }
    if (gap.status === 'resolved' && gap.resolutionArtifactId === product.artifacts.plan && !plan) continue
    if (plan && structuralGapCovered(gap, plan)) { await assertDocumentEvidence(tx, gap.input.evidence); covered.push(gap) }
    else blocked.push(gap)
  }
  if (blocked.length) throw new DomainRuleViolation('engineering_requirements_unresolved', blocked.map((gap) => gap.input.label).join('; '))
  return covered
}

/** Reconcile old extraction records inside the normal audited check transaction; never erase history. */
export async function reconcileOptionalAbsences(tx: DocumentTransaction) {
  const product = requireDocumentProduct(tx)
  const context = await tx.manager.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id: product.artifacts.context, productLineId: product.id, caseId: product.caseId, kind: 'context' }))
  const model = modelFromContext(context.payload)
  const repository = tx.manager.getRepository(ProductRequirementGapEntity)
  const gaps = await repository.find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, status: In(['open', 'proposed', 'published']) }) })
  for (const gap of gaps) if (optionalFeatureAbsence(model, gap.input)) {
    gap.status = 'dismissed'
    gap.input = { ...gap.input, engineeringImpact: false }
    gap.resolutionReason = 'optional_feature_absent'
    gap.resolvedById = tx.actor.scope.userId
    await repository.save(gap)
  }
}

/** Human approval closes only structural clauses actually represented by this valid plan. */
export function structuralGapCovered(gap: ProductRequirementGapEntity, plan: EngineeringPlan) {
  const occurrenceCovered = (evidence: FeatureGapInput['evidence'][number]) =>
    plan.operations.some((operation) => operation.origin === 'explicit_clause' && ['add_component', 'replace_component', 'remove_component', 'move_component', 'update_quantity'].includes(operation.type) &&
      operation.evidence.some((reference) => reference.sourceId === evidence.sourceId && reference.sourceRevision === evidence.sourceRevision && reference.chunkId === evidence.chunkId && reference.quote.includes(evidence.quote))) ||
    plan.componentChanges?.some(component => component.schemaVersion === 2 && component.type === 'reuse_component' && !component.withdrawn &&
      component.baseline === 'verified_present' && component.structureDecision?.status === 'determined' && !component.unresolved.length &&
      component.materialDecision?.status === 'existing_material_available' && component.candidate?.status === 'compatible' && component.candidate.source === 'reference' &&
      component.originalComponent?.nodeKey === component.targetNodeKey && component.originalComponent.materialNo === component.candidate.materialNo &&
      component.originalComponent.quantity === component.quantity && component.originalComponent.unit === component.unit &&
      component.evidence.some(reference => reference.sourceId === evidence.sourceId && reference.sourceRevision === evidence.sourceRevision && reference.chunkId === evidence.chunkId && reference.quote.includes(evidence.quote))) === true
  return gap.input.category === 'structure_change' && plan.evaluationComplete && !plan.blockers.length && gap.input.evidence.every(evidence =>
    gap.input.evidence.some(occurrence => equivalentRequirements({ ...gap.input, evidence: [evidence] }, { ...gap.input, evidence: [occurrence] }) && occurrenceCovered(occurrence)))
}

export async function confirmAdoptedRequirements(tx: DocumentTransaction) {
  const product = requireDocumentProduct(tx)
  const repository = tx.manager.getRepository(ProductRequirementGapEntity)
  const gaps = await repository.find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id }) })
  const hasAliases = gaps.some(gap => gap.input.category === 'alias' && !gap.requestId && !['dismissed', 'adopted'].includes(gap.status))
  const aliasContext = hasAliases ? await tx.manager.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id: product.artifacts.context, caseId: product.caseId, productLineId: product.id, kind: 'context' })) : null
  const aliasModel = aliasContext ? modelFromContext(aliasContext.payload) : null
  const aliasSources = hasAliases ? await tx.manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(tx.actor.scope, { caseId: product.caseId }) }) : []
  const conflicts = await readConflictRequirementIssues(tx, gaps)
  if (conflicts.length) {
    const context = await tx.manager.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id: product.artifacts.context, productLineId: product.id, caseId: product.caseId, kind: 'context' }))
    const keys = conflicts.map(issue => issue.split(':')[1])
    const definitions = getSuperBomFeatures(modelFromContext(context.payload))
    const names = keys.map(key => definitions.find(f => f.key === key)?.name ?? key)
    throw new DomainRuleViolation('source_conflict_unresolved', `请重新确认「${names.join('、')}」的当前取值：冲突处理记录尚未确认或已失效。点击对应特征的“修改”，选择或填写最终值并说明依据，保存后再确认特征。`, keys)
  }
  for (const gap of gaps) {
    if (gap.input.category === 'clarification') continue
    if (!gap.input.engineeringImpact || gap.status === 'dismissed' || gap.input.category === 'structure_change') continue
    if (gap.input.category === 'source_conflict') continue
    const request = gap.requestId ? await tx.manager.getRepository(FeatureChangeRequestEntity).findOneBy(scopedWhere<FeatureChangeRequestEntity>(tx.actor.scope, { id: gap.requestId })) : null
    const key = request?.candidate ? request.candidate.kind === 'new_feature' ? request.candidate.feature.key : request.candidate.featureKey : gap.input.featureKey
    const observation = product.observations.find((item) => item.featureKey === key)
    let expectedValue = gap.input.value
    let unitsResolved = !gap.input.unit || gap.input.unit === observation?.unit
    if (gap.input.category === 'normalization' && observation && typeof gap.input.value === 'number' && gap.input.unit && observation.unit && gap.input.unit !== observation.unit) {
      const context = await tx.manager.getRepository(DocumentBomArtifactEntity).findOneBy(scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id: product.artifacts.context, caseId: product.caseId, productLineId: product.id }))
      const frozen = engineeringContextSchema.parse(context?.payload)
      const policy = frozen.evolution ? documentEvolutionContextSchema.parse(frozen.evolution).normalization : null
      const mapping = policy?.unitMappings.find((item) => item.sourceUnit === gap.input.unit && item.targetUnit === observation.unit)
      if (mapping) { expectedValue = gap.input.value * mapping.factor; unitsResolved = true }
    }
    const matches = gap.input.category === 'alias' && !gap.requestId
      ? Boolean(aliasModel && requirementFeatureMapping(aliasModel, gap, product, aliasSources)?.state === 'identified')
      : observation && unitsResolved && documentHash({ value: observation.value }) === documentHash({ value: expectedValue }) && observation.evidence.some((item) => gap.input.evidence.some((evidence) => item.sourceId === evidence.sourceId && item.chunkId === evidence.chunkId && item.sourceRevision === evidence.sourceRevision))
    // Model adoption is not a product-confirmation gate. Required values and current
    // source conflicts are checked against the product; optional absences stay empty.
    if (['alias', 'normalization'].includes(gap.input.category) && matches) {
      gap.status = 'adopted'; gap.resolvedById = tx.actor.scope.userId; gap.resolutionReason = 'Human-confirmed mapping in the frozen model'; await repository.save(gap)
    }
  }
}

/** Both incremental discovery and extraction finalization persist the same attributable gap. */
export async function persistProductGap(tx: DocumentTransaction, input: FeatureGapInput) {
  if ((input.modelChange || isFeatureRevision({ kind: input.category })) && (tx.actor.surface !== 'view' || !input.modelChange)) throw new DomainRuleViolation('human_feature_revision_required', 'Existing feature revisions require an explicit structured human proposal')
  if (input.category === 'clarification' && !input.detail) throw new DomainRuleViolation('requirement_detail_required', 'A clarification needs subject, conditions, applicability and unresolved questions')
  if (tx.actor.surface === 'agent' && tx.actor.execution?.nodeKey === 'product-features') assertDiscoveredRequirement(input)
  const product = requireConfirmedProduct(tx)
  const context = await tx.manager.getRepository(DocumentBomArtifactEntity).findOneByOrFail(scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id: product.artifacts.context, caseId: product.caseId, productLineId: product.id, kind: 'context' }))
  assertAgentProductScope(tx, input.evidence)
  await assertDocumentEvidence(tx, input.evidence)
  if (input.evidence.some((item) => !product.input.sourceReferences.some((source) => source.sourceId === item.sourceId))) throw new DomainRuleViolation('product_source_mismatch', 'Gap evidence must belong to this product')
  const classified = classifyFeatureGap(modelFromContext(context.payload), input)
  const gap = ['alias', 'normalization', 'source_conflict'].includes(classified.category) && classified.featureKey && distinctFeatureValues(product.observations, classified.featureKey).length > 1 ? { ...classified, category: 'source_conflict' as const } : classified
  const signature = documentHash({ context: context.id, requirement: requirementSemanticKey(gap), sources: [...new Set(gap.evidence.map(e => JSON.stringify([e.sourceId, e.sourceRevision])))].sort() })
  const repository = tx.manager.getRepository(ProductRequirementGapEntity)
  // Document mutations hold the Case lock, so parallel chunk writes cannot create duplicate requirements.
  const prior = await repository.find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id }), order: { createdAt: 'ASC', id: 'ASC' } })
  const matches = prior.filter(item => item.contextArtifactId === context.id && equivalentRequirements(item.input, gap))
  const existing = groupRequirementRecords(matches)[0]?.representative
  if (existing) {
    const evidence = mergeRequirementEvidence(existing.input.evidence, gap.evidence)
    if (evidence.length !== existing.input.evidence.length) {
      const updated = { ...existing.input, evidence }
      await preserveRequirementCoverage(tx, prior, existing.id, updated)
      existing.input = updated
      // Candidate preparation also writes this row. Updating only provenance preserves its request/status.
      await repository.save(Object.assign(new ProductRequirementGapEntity(), { id: existing.id, input: updated }))
    }
    return existing
  }
  const optionalAbsence = optionalFeatureAbsence(modelFromContext(context.payload), gap)
  return repository.save(repository.create({ ...scopedColumns(tx.actor.scope), caseId: product.caseId, productLineId: product.id, signature, contextArtifactId: context.id, input: gap, status: optionalAbsence ? 'dismissed' : 'open', ...(optionalAbsence ? { resolutionReason: 'optional_feature_absent' } : {}), requesterAgentKey: tx.actor.agentKey }))
}

export function sameFeatureSemantics(left: FeatureChangeCandidate, right: FeatureChangeCandidate) {
  if (left.kind !== 'new_feature' || right.kind !== 'new_feature') return false
  const terms = [left.feature.key, left.feature.name, ...left.feature.aliases].map(semanticKey)
  return [right.feature.key, right.feature.name, ...right.feature.aliases].some((term) => terms.includes(semanticKey(term)))
}
