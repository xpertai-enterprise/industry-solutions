import { findDocumentBlueprint } from '../blueprints'
import { completeReferenceMatch } from './reference-match-outbox'
import { effectiveDocumentPlan } from './effective-plan'
import { PbomStructureGraphService } from '../../application/nodes/pbom-selection/pbom-structure-graph.service'
import { previewDocumentPlan } from './plan-preview'
import { technicalDraftChecks } from './technical-draft'
import { editComponentRecord } from './component-edit'
import { assessDocumentReference } from './reference-assessment'
import { componentChangeRecordSchema } from './component-change-contracts'
import { searchDocumentReferences } from './document-match-search'
import type { z } from 'zod/v3'
import type { DOCUMENT_ACTION_SCHEMAS } from './actions'
import { acceptUnknownReferencesSchema, currentPlanReviews, planReviewRecordSchema, type ReviewPlanDifferenceInput } from './plan-review-contracts'
import { unknownReferenceFeatureKeys, validatePlanReview } from './plan-review'
import { DocumentBomArtifactEntity } from './document-bom.entities'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { assertEngineeringGapsClosed } from '../evolution/feature-gap.service'
import { Injectable, Optional } from '@nestjs/common'
import { ComponentSelectionService } from './component-selection.service'
import { assertComponentRulesCurrent } from './component-rule-evidence'
import { randomUUID } from 'node:crypto'
import { In } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import { PbomNodeEntity, PbomRootEntity, SuperBomVersionEntity, TechnicalBomLineEntity, TechnicalBomRevisionEntity, MaterialCreationRequestEntity } from '../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import type { DocumentActor, DocumentMutation } from './contracts'
import { DocumentBomStore, documentHash, documentPayload, requireDocumentProduct, type DocumentTransaction } from './document-bom.store'
import { requireConfirmedProduct, assertDocumentEvidence } from './document-product.service'
import { getSuperBomFeatures, parseSuperBomModel } from '../../domain/super-bom-model'
import { projectPlanStudioPatch } from './plan-view'
import { compileDocumentPlan, engineeringBomSchema, engineeringContextSchema, engineeringFeaturesSchema, engineeringMatchSchema, engineeringPlanSchema, featureDiagnostics, materializeDocumentBom, validateEngineeringTree, type EngineeringLine, type EngineeringMatch, type EngineeringPlan } from './engineering'

@Injectable()
export class DocumentEngineeringService {
  private readonly parsedContexts = new Map<string, { context: ReturnType<typeof engineeringContextSchema.parse>; model: ReturnType<typeof parseSuperBomModel> }>()
  constructor(readonly store: DocumentBomStore, @Optional() readonly selection?: ComponentSelectionService, @Optional() readonly structureGraph?: PbomStructureGraphService) {}

  match(actor: DocumentActor, input: DocumentMutation) {
    return this.store.mutate(actor, 'match_pbom', input, async tx => {
      const product = requireConfirmedProduct(tx)
      if (!['features_confirmed', 'matched', 'plan_draft'].includes(product.phase)) throw new DomainRuleViolation('matching_phase_invalid', '请在特征确认后、变更批准前匹配参考 BOM')
      const { context, features, model } = await this.frozenInputs(tx)
      const issues = featureDiagnostics(model, features.observations)
      if (issues.length) throw new DomainRuleViolation('feature_validation_failed', issues.join('; '))
      const search = await searchDocumentReferences(tx, context, model, features.observations, product.input.specifiedBom, this.structureGraph)
      const artifact = await this.store.artifact(tx, 'match_search', documentPayload(search))
      product.artifacts.matchSearch = artifact.id
      await completeReferenceMatch(tx, input.operationId, artifact.id)
      // Candidate refresh must never invalidate an adopted reference or human plan.
      return { artifactId: artifact.id, status: search.candidates.length ? 'candidates_ready' : 'no_reference_pbom' }
    })
  }

  adoptReference(actor: DocumentActor, input: z.infer<typeof DOCUMENT_ACTION_SCHEMAS.adopt_reference>) {
    return this.store.mutate(actor, 'adopt_reference', input, async tx => {
      const product = requireConfirmedProduct(tx)
      if (!['features_confirmed', 'matched', 'plan_draft'].includes(product.phase)) throw new DomainRuleViolation('matching_phase_invalid', '已批准结果需先重新处理')
      await this.frozenInputs(tx)
      if (product.artifacts.matchSearch !== input.searchId) throw new DomainRuleViolation('pbom_search_stale', '候选已更新，请刷新后采用')
      const searchArtifact = await this.store.requireArtifact(tx, 'match_search', input.searchId)
      if (searchArtifact.inputArtifacts.features !== product.artifacts.features || searchArtifact.inputArtifacts.context !== product.artifacts.context) throw new DomainRuleViolation('pbom_search_stale', '特征或模型已变化，请重新匹配')
      const search = engineeringMatchSchema.parse(searchArtifact.payload)
      const candidate = search.candidates.find(c => c.id === input.rootId)
      if (!candidate?.snapshot || assessDocumentReference(candidate).state === 'unavailable') throw new DomainRuleViolation('pbom_candidate_unavailable', '该候选缺少可用的参考结构或比较记录，请重新匹配或选择其他参考')
      const root = await tx.manager.getRepository(PbomRootEntity).findOne({ where: scopedWhere<PbomRootEntity>(actor.scope, { id: input.rootId, status: 'active' }) })
      if (!root || root.contentHash !== candidate.snapshot.rootContentHash || candidate.snapshot.rootRevision !== undefined && root.revision !== candidate.snapshot.rootRevision) throw new DomainRuleViolation('pbom_revision_stale', '参考 BOM 已变化，请重新匹配')
      const match = engineeringMatchSchema.parse({ ...search, selectedRootId: root.id, rootContentHash: root.contentHash, lines: candidate.snapshot.lines, features: candidate.snapshot.features })
      const artifact = await this.store.artifact(tx, 'match', documentPayload(match))
      product.artifacts = { context: product.artifacts.context, features: product.artifacts.features, matchSearch: input.searchId, match: artifact.id }
      product.phase = 'matched'
      return this.saveDraft(tx)
    })
  }

  compile(actor: DocumentActor, input: DocumentMutation) {
    return this.store.mutate(actor, 'compile_plan', input, tx => {
      if (!['matched', 'plan_draft'].includes(requireConfirmedProduct(tx).phase)) throw new DomainRuleViolation('plan_review_phase_invalid', '技术 BOM 草稿已生成；如需调整，请编辑对应的变更项')
      return this.saveDraft(tx)
    })
  }

  /** One reversible transaction: evaluate, persist a draft and prepare material requests. */
  generateDraft(actor: DocumentActor, input: DocumentMutation) {
    return this.store.mutate(actor, 'generate_bom_draft', input, async tx => {
      const product = requireConfirmedProduct(tx)
      const { model } = await this.frozenInputs(tx)
      const match = await this.currentMatch(tx)
      if (['bom_draft', 'validated'].includes(product.phase) && product.artifacts.bom) {
        const existing = engineeringBomSchema.parse((await this.store.requireArtifact(tx, 'bom', product.artifacts.bom)).payload)
        if (existing.planId === product.artifacts.plan) return { artifactId: product.artifacts.bom, status: 'bom_draft', changed: false }
      }
      if (!['matched', 'plan_draft', 'change_approved'].includes(product.phase)) throw new DomainRuleViolation('bom_draft_phase_invalid', '请先采用参考 BOM，再生成技术 BOM 草稿')
      if (product.phase !== 'change_approved') await this.saveDraft(tx)
      const planId = product.artifacts.plan!
      const plan = effectiveDocumentPlan(model, engineeringPlanSchema.parse((await this.store.requireArtifact(tx, 'plan', planId)).payload))
      const preview = previewDocumentPlan(match.lines, plan)
      // A malformed baseline cannot be represented as a useful draft. Unknown
      // values and unlocated requirements remain in the saved plan, not invented.
      const structural = validateEngineeringTree(preview.lines).filter(issue => !issue.startsWith('material_'))
      if (structural.length) throw new DomainRuleViolation('bom_structure_invalid', structural.join('; '))
      return this.persistBom(tx, match, planId, plan, preview.lines, preview.omitted)
    })
  }

  reviewDifference(actor: DocumentActor, input: ReviewPlanDifferenceInput) {
    return this.store.mutate(actor, 'review_plan_difference', input, async tx => {
      const product = requireConfirmedProduct(tx)
      if (!['matched', 'plan_draft', 'bom_draft'].includes(product.phase)) throw new DomainRuleViolation('plan_review_phase_invalid', '请在未批准的变更审核阶段处理差异')
      if (input.review.matchId !== product.artifacts.match || input.review.featuresId !== product.artifacts.features) throw new DomainRuleViolation('plan_review_stale', '特征或参考 BOM 已变化，请刷新后重新审核')
      const { model, features } = await this.frozenInputs(tx)
      const match = await this.currentMatch(tx)
      validatePlanReview(model, features.observations, match, input.review)
      const reviewedAt = new Date().toISOString()
      const savedReview = await this.store.artifact(tx, 'plan_review', documentPayload({ ...input.review, contextId: product.artifacts.context, reviewedById: actor.scope.userId, reviewedAt }))
      const draft = await this.saveDraft(tx)
      const review = planReviewRecordSchema.parse({ ...input.review, id: savedReview.id, contextId: product.artifacts.context, reviewedById: actor.scope.userId, reviewedAt })
      return { ...draft, planPatch: draft.planPatch ? { ...draft.planPatch, review } : undefined }
    })
  }

  acceptUnknownReferences(actor: DocumentActor, input: z.infer<typeof acceptUnknownReferencesSchema>) {
    return this.store.mutate(actor, 'accept_unknown_references', input, async tx => {
      const product = requireConfirmedProduct(tx)
      if (!['matched', 'plan_draft', 'bom_draft'].includes(product.phase)) throw new DomainRuleViolation('plan_review_phase_invalid', '请在未批准的变更审核阶段处理差异')
      const { model, features } = await this.frozenInputs(tx)
      const match = await this.currentMatch(tx)
      const artifacts = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'plan_review' }), order: { revision: 'ASC' } })
      const reviews = currentPlanReviews(artifacts.map(item => planReviewRecordSchema.parse({ ...item.payload, id: item.id })), product.artifacts)
      const featureKeys = unknownReferenceFeatureKeys({ observations: features.observations, rootFeatureKeys: new Set(getSuperBomFeatures(model).filter(feature => feature.ownerKind === 'root').map(feature => feature.key)), referenceValues: match.features, reviewedUnknownKeys: new Set(reviews.filter(review => review.reference.mode === 'unknown').map(review => review.featureKey)) })
      if (!featureKeys.length) throw new DomainRuleViolation('unknown_references_absent', '没有仍待确认的未登记参考原值')
      const reviewedAt = new Date().toISOString()
      const saved = []
      for (const featureKey of featureKeys) {
        const decision = { featureKey, matchId: product.artifacts.match!, featuresId: product.artifacts.features!, reference: { mode: 'unknown' as const }, change: { mode: 'automatic' as const }, reason: input.reason }
        validatePlanReview(model, features.observations, match, decision)
        const artifact = await this.store.artifact(tx, 'plan_review', documentPayload({ ...decision, contextId: product.artifacts.context, reviewedById: actor.scope.userId, reviewedAt }))
        saved.push(planReviewRecordSchema.parse({ ...decision, id: artifact.id, contextId: product.artifacts.context, reviewedById: actor.scope.userId, reviewedAt }))
      }
      const draft = await this.saveDraft(tx)
      return { ...draft, planPatch: draft.planPatch ? { ...draft.planPatch, reviews: saved } : undefined }
    })
  }

  editComponent(actor: DocumentActor, input: z.infer<typeof DOCUMENT_ACTION_SCHEMAS.edit_component_change>) {
    return this.store.mutate(actor, 'edit_component_change', input, async tx => {
      const product = requireConfirmedProduct(tx)
      if (!['matched', 'plan_draft', 'bom_draft'].includes(product.phase)) throw new DomainRuleViolation('plan_review_phase_invalid', '请在未批准的变更审核阶段编辑组件草稿')
      if (input.edit.matchId !== product.artifacts.match || input.edit.featuresId !== product.artifacts.features) throw new DomainRuleViolation('plan_review_stale', '参考 BOM 或特征已变化，请刷新后再编辑')
      await this.frozenInputs(tx)
      const match = await this.currentMatch(tx)
      const artifacts = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'component_change' }), order: { revision: 'ASC' } })
      const record = artifacts.filter(a => a.inputArtifacts.context === product.artifacts.context).map(a => componentChangeRecordSchema.parse(a.payload)).filter(c => c.id === input.edit.id && c.matchId === input.edit.matchId && c.featuresId === input.edit.featuresId).slice(-1)[0]
      if (!record) throw new DomainRuleViolation('component_draft_stale', '组件草稿不存在或已过期，请刷新页面')
      const updated = componentChangeRecordSchema.parse(editComponentRecord(record, input.edit, match, actor.scope.userId!))
      await this.store.artifact(tx, 'component_change', documentPayload(updated))
      return this.saveDraft(tx)
    })
  }

  private async saveDraft(tx: DocumentTransaction) {
      const actor = tx.actor
      const product = requireConfirmedProduct(tx)
      const { model, features } = await this.frozenInputs(tx)
      const match = await this.currentMatch(tx)
      await assertDocumentEvidence(tx, product.changeIntents.flatMap((item) => item.evidence))
      const artifacts = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'plan_review' }), order: { revision: 'ASC' } })
      const reviews = currentPlanReviews(artifacts.map(a => planReviewRecordSchema.parse({ ...a.payload, id: a.id })), product.artifacts)
      const componentArtifacts = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'component_change' }), order: { revision: 'ASC' } })
      const components = [...new Map(componentArtifacts.filter(a => a.inputArtifacts.context === product.artifacts.context).map(a => componentChangeRecordSchema.parse(a.payload)).filter(c => c.matchId === product.artifacts.match && c.featuresId === product.artifacts.features).map(c => [c.id, c])).values()]
      const plan = compileDocumentPlan(model, features.observations, product.changeIntents, match, reviews, components)
      await this.assertSelectionVersions(tx, plan)
      const materialNumbers = [...new Set(plan.operations.flatMap((operation) => (operation.type === 'add_component' || operation.type === 'replace_component') && operation.materialNo ? [operation.materialNo] : []))]
      const formalNumbers = new Set(materialNumbers.length ? (await tx.manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(actor.scope, { itemNumber: In(materialNumbers) }) })).map((node) => node.itemNumber) : [])
      for (const operation of plan.operations) {
        if ((operation.type !== 'add_component' && operation.type !== 'replace_component') || !operation.materialNo) continue
        const fromMaster = components.some(c => c.candidate?.source === 'material_master' && c.candidate.materialNo === operation.materialNo)
        if (!formalNumbers.has(operation.materialNo) && !fromMaster) delete operation.materialNo
      }
      const artifact = await this.store.artifact(tx, 'plan', documentPayload(plan))
      product.artifacts = { context: product.artifacts.context, features: product.artifacts.features, matchSearch: product.artifacts.matchSearch, match: product.artifacts.match, plan: artifact.id }
      product.phase = 'plan_draft'; product.blockers = plan.blockers
      const preview = previewDocumentPlan(match.lines, plan)
      return { artifactId: artifact.id, status: plan.blockers.length ? 'blocked' : 'plan_draft', planPatch: projectPlanStudioPatch({ planId: artifact.id, plan, lines: preview.lines, omitted: preview.omitted }) }
  }

  approve(actor: DocumentActor, input: DocumentMutation & { planId: string }) {
    return this.store.mutate(actor, 'approve_change_plan', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const { model } = await this.frozenInputs(tx); await this.currentMatch(tx)
      if (product.artifacts.plan !== input.planId) throw new DomainRuleViolation('plan_revision_stale', 'Review the current plan revision')
      const plan = effectiveDocumentPlan(model, engineeringPlanSchema.parse((await this.store.requireArtifact(tx, 'plan', input.planId)).payload))
      await this.assertSelectionVersions(tx, plan)
      if (!plan.evaluationComplete || plan.blockers.length || !plan.operations.length) throw new DomainRuleViolation('change_plan_not_approvable', 'A complete, conflict-free non-empty change plan is required')
      const coveredGaps = await assertEngineeringGapsClosed(tx, plan)
      const approved = { ...plan, operations: plan.operations.map((operation) => ({ ...operation, status: 'accepted' as const })), approvedById: actor.scope.userId, approvedAt: new Date().toISOString() }
      const artifact = await this.store.artifact(tx, 'plan', documentPayload(approved))
      for (const gap of coveredGaps) { gap.status = 'resolved'; gap.resolutionArtifactId = artifact.id; gap.resolvedById = actor.scope.userId; gap.resolutionReason = 'Human-approved structural change plan covering the exact source clause'; await tx.manager.getRepository(ProductRequirementGapEntity).save(gap) }
      product.artifacts.plan = artifact.id; delete product.artifacts.bom; delete product.artifacts.validation; delete product.artifacts.reuse
      product.phase = 'change_approved'; product.blockers = []
      return { artifactId: artifact.id }
    })
  }

  reuse(actor: DocumentActor, input: DocumentMutation & { planId: string; matchId: string }) {
    return this.store.mutate(actor, 'confirm_reuse', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const { model } = await this.frozenInputs(tx); const match = await this.currentMatch(tx)
      if (product.artifacts.plan !== input.planId || product.artifacts.match !== input.matchId) throw new DomainRuleViolation('reuse_evaluation_stale', 'Refresh the current match and evaluation before confirming reuse')
      const plan = effectiveDocumentPlan(model, engineeringPlanSchema.parse((await this.store.requireArtifact(tx, 'plan', input.planId)).payload))
      await this.assertSelectionVersions(tx, plan)
      if (!plan.evaluationComplete || plan.blockers.length || plan.operations.length) throw new DomainRuleViolation('reuse_not_allowed', 'Reuse requires a complete evaluation with zero effective changes')
      const coveredGaps = await assertEngineeringGapsClosed(tx, plan)
      const artifact = await this.store.artifact(tx, 'reuse', documentPayload({ planId: input.planId, matchId: input.matchId, rootId: match.selectedRootId, rootContentHash: match.rootContentHash, confirmedById: actor.scope.userId, confirmedAt: new Date().toISOString() }))
      for (const gap of coveredGaps) { gap.status = 'resolved'; gap.resolutionArtifactId = input.planId; gap.resolvedById = actor.scope.userId; gap.resolutionReason = 'Human-confirmed component reuse covering the exact source clause'; await tx.manager.getRepository(ProductRequirementGapEntity).save(gap) }
      product.artifacts.reuse = artifact.id; delete product.artifacts.bom; delete product.artifacts.validation
      product.phase = 'reused'; product.blockers = []
      return { artifactId: artifact.id }
    })
  }

  materialize(actor: DocumentActor, input: DocumentMutation & { planId: string }) {
    return this.store.mutate(actor, 'materialize_bom', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const { model } = await this.frozenInputs(tx); const match = await this.currentMatch(tx)
      if (product.phase !== 'change_approved' || product.artifacts.plan !== input.planId) throw new DomainRuleViolation('approved_plan_required', 'Approve the current change plan before creating the BOM')
      const plan = effectiveDocumentPlan(model, engineeringPlanSchema.parse((await this.store.requireArtifact(tx, 'plan', input.planId)).payload))
      if (!plan.approvedById || plan.blockers.length) throw new DomainRuleViolation('human_approval_required', 'A recorded human approval is required')
      const lines = materializeDocumentBom(match.lines, plan.operations)
      return this.persistBom(tx, match, input.planId, plan, lines)
    })
  }

  private async persistBom(tx: DocumentTransaction, match: EngineeringMatch, planId: string, plan: EngineeringPlan, lines: EngineeringLine[], omittedOperations: string[] = []) {
      const actor = tx.actor
      const product = requireConfirmedProduct(tx)
      for (const line of lines.filter((item) => item.status === 'active' && item.change !== 'unchanged' && item.materialNo)) {
        const reference = match.lines.find(n => n.key === line.key && n.materialNo === line.materialNo && n.materialStatus === 'formal')
        if (reference) continue
        const formal = await tx.manager.getRepository(PbomNodeEntity).findOne({ where: scopedWhere<PbomNodeEntity>(actor.scope, { itemNumber: line.materialNo }) })
        const fromMaster = plan.componentChanges?.some(c => c.candidate?.source === 'material_master' && c.candidate.materialNo === line.materialNo)
        if (!formal && !fromMaster) { line.materialNo = ''; line.materialStatus = 'placeholder' }
      }
      const technicalBomId = randomUUID()
      const pendingChecks = technicalDraftChecks(lines, plan, omittedOperations)
      const artifact = await this.store.artifact(tx, 'bom', documentPayload({ technicalBomId, planId, lines, pendingChecks, omittedOperations }))
      const repository = tx.manager.getRepository(TechnicalBomRevisionEntity)
      const last = await repository.findOne({ where: scopedWhere<TechnicalBomRevisionEntity>(actor.scope, { caseId: product.caseId }), order: { revision: 'DESC' } })
      await repository.save(repository.create({ ...scopedColumns(actor.scope), id: technicalBomId, caseId: product.caseId, productLineId: product.id, baselineId: product.artifacts.features!, bomChangePlanId: planId, pbomSelectionId: product.artifacts.match!, pbomRootId: match.selectedRootId!, revision: (last?.revision ?? 0) + 1, status: 'draft', changeSummary: plan.approvedById ? 'Document BOM approved change plan' : 'Document BOM working draft', validationIssues: pendingChecks.map(code => ({ code, severity: 'error' as const, message: code })) }))
      await this.saveNativeLines(tx, technicalBomId, lines)
      const requests = tx.manager.getRepository(MaterialCreationRequestEntity)
      for (const line of lines.filter((item) => item.status === 'active' && item.materialStatus === 'placeholder')) {
        const component = plan.componentChanges?.find(c => `change:component:${c.id}` === line.key || c.targetNodeKey === line.key)
        if (this.selection && component?.materialDecision?.status !== 'new_code_required') continue
        await requests.save(requests.create({ ...scopedColumns(actor.scope), caseId: product.caseId, productLineId: product.id, technicalBomId, placeholderKey: `${product.id}:${technicalBomId}:${line.key}`, proposedName: line.name, characteristics: { lineKey: line.key, planId, ...(component?.materialDecision ? { selectionEvidence: documentPayload(component.materialDecision) } : {}) }, status: 'draft' }))
      }
      product.artifacts.bom = artifact.id; delete product.artifacts.validation; product.phase = 'bom_draft'; product.blockers = pendingChecks
      return { artifactId: artifact.id }
  }

  resolveMaterial(actor: DocumentActor, input: DocumentMutation & { requestId: string; materialNo: string; externalReceipt?: string }) {
    return this.store.mutate(actor, 'resolve_material', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const bom = engineeringBomSchema.parse((await this.store.requireArtifact(tx, 'bom', product.artifacts.bom)).payload)
      const repository = tx.manager.getRepository(MaterialCreationRequestEntity)
      const request = await repository.findOne({ where: scopedWhere<MaterialCreationRequestEntity>(actor.scope, { id: input.requestId, caseId: product.caseId, productLineId: product.id, technicalBomId: bom.technicalBomId }) })
      const lineKey = request?.characteristics['lineKey']
      const line = bom.lines.find((item) => item.key === lineKey && item.status === 'active' && item.materialStatus === 'placeholder')
      if (!request || !line || request.status === 'coded') throw new DomainRuleViolation('material_request_not_open', 'Select an unresolved request belonging to the current product BOM')
      const formal = await tx.manager.getRepository(PbomNodeEntity).findOne({ where: scopedWhere<PbomNodeEntity>(actor.scope, { itemNumber: input.materialNo }) })
      if (!formal && !(actor.surface === 'view' && input.externalReceipt?.trim())) throw new DomainRuleViolation('formal_material_receipt_required', 'Reuse a registered formal material or provide an explicit human-confirmed external coding receipt')
      line.materialNo = input.materialNo; line.materialStatus = 'formal'; line.name = formal?.name ?? line.name
      request.materialNo = input.materialNo; request.status = 'coded'; request.externalRequestId = input.externalReceipt; request.resolvedAt = new Date()
      await repository.save(request)
      await this.store.artifact(tx, 'material_receipt', documentPayload({ requestId: request.id, materialNo: input.materialNo, receipt: input.externalReceipt ?? null, actor: actor.scope.userId, receivedAt: new Date().toISOString() }))
      bom.pendingChecks = await this.bomChecks(tx, bom)
      const artifact = await this.store.artifact(tx, 'bom', documentPayload(bom))
      product.artifacts.bom = artifact.id; delete product.artifacts.validation; product.phase = 'bom_draft'; product.blockers = bom.pendingChecks
      await this.saveNativeLines(tx, bom.technicalBomId, bom.lines)
      return { artifactId: artifact.id }
    })
  }

  validate(actor: DocumentActor, input: DocumentMutation) {
    return this.store.mutate(actor, 'validate_bom', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      await this.frozenInputs(tx); await this.currentMatch(tx)
      const bomArtifact = await this.store.requireArtifact(tx, 'bom', product.artifacts.bom)
      const bom = engineeringBomSchema.parse(bomArtifact.payload)
      const issues = await this.bomChecks(tx, bom)
      const artifact = await this.store.artifact(tx, 'validation', documentPayload({ bomArtifactId: bomArtifact.id, bomContentHash: bomArtifact.contentHash, planId: bom.planId, issues, validatedAt: new Date().toISOString() }))
      product.artifacts.validation = artifact.id; product.blockers = issues; product.phase = issues.length ? 'bom_draft' : 'validated'
      return { artifactId: artifact.id, status: issues.length ? 'blocked' : 'validated' }
    })
  }

  lock(actor: DocumentActor, input: DocumentMutation & { bomArtifactId: string; validationId: string }) {
    return this.store.mutate(actor, 'lock_bom', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      await this.frozenInputs(tx); await this.currentMatch(tx)
      if (product.phase !== 'validated' || product.artifacts.bom !== input.bomArtifactId || product.artifacts.validation !== input.validationId) throw new DomainRuleViolation('bom_validation_stale', 'Validate the current BOM revision before locking')
      const validation = await this.store.requireArtifact(tx, 'validation', input.validationId)
      const bomArtifact = await this.store.requireArtifact(tx, 'bom', input.bomArtifactId)
      if (validation.payload['bomArtifactId'] !== bomArtifact.id || validation.payload['bomContentHash'] !== bomArtifact.contentHash) throw new DomainRuleViolation('bom_validation_stale', 'The validation does not cover the current BOM content')
      const bom = engineeringBomSchema.parse(bomArtifact.payload)
      if (findDocumentBlueprint(tx.caseEntity.flowTemplateKey, tx.caseEntity.flowTemplateVersion)?.pipelineLayout) {
        const plan = await this.store.requireArtifact(tx, 'plan', product.artifacts.plan)
        if (bom.planId !== plan.id || !plan.payload['approvedById'])
          throw new DomainRuleViolation('human_approval_required', '请先批准当前变更方案并重新生成技术 BOM，再进行锁定。')
      }
      const issues = await this.bomChecks(tx, bom)
      if (issues.length) throw new DomainRuleViolation('technical_bom_validation_failed', issues.join('; '))
      const artifact = await this.store.artifact(tx, 'bom', documentPayload({ ...bom, lockedById: actor.scope.userId, lockedAt: new Date().toISOString() }))
      const native = await tx.manager.getRepository(TechnicalBomRevisionEntity).findOne({ where: scopedWhere<TechnicalBomRevisionEntity>(actor.scope, { id: bom.technicalBomId, caseId: product.caseId, productLineId: product.id }) })
      if (!native) throw new DomainRuleViolation('technical_bom_not_found', 'The product Technical BOM was not found')
      native.status = 'locked'; native.lockedAt = new Date(); native.lockedById = actor.scope.userId
      await tx.manager.getRepository(TechnicalBomRevisionEntity).save(native)
      product.artifacts.bom = artifact.id; product.phase = 'locked'; product.blockers = []
      return { artifactId: artifact.id }
    })
  }

  private async assertSelectionVersions(tx: DocumentTransaction, plan: EngineeringPlan) {
    if (!this.selection || plan.approvedById) return
    for (const component of plan.componentChanges?.filter(c => !c.withdrawn) ?? []) {
      await assertComponentRulesCurrent(tx.manager, tx.actor.scope, component.ruleEvidence)
      await this.selection.assertCurrent(tx.manager, tx.actor.scope, component.candidate)
      if (component.materialDecision) await this.selection.catalog.assertCurrent(tx.manager, tx.actor.scope, component.materialDecision.coverage)
      if (component.candidate?.source === 'pbom_library' && component.candidate.occurrence) {
        const ref = component.candidate.occurrence
        const root = await tx.manager.getRepository(PbomRootEntity).findOneBy(scopedWhere<PbomRootEntity>(tx.actor.scope, { id: ref.rootId, status: 'active' }))
        if (!root || !ref.contentHash || root.contentHash !== ref.contentHash || ref.revision !== root.revision) throw new DomainRuleViolation('component_candidate_stale', '候选 PBOM 已换版，请重新调查组件')
      }
    }
  }

  private async bomChecks(tx: DocumentTransaction, bom: z.infer<typeof engineeringBomSchema>) {
    const product = requireConfirmedProduct(tx)
    if (product.artifacts.plan !== bom.planId) throw new DomainRuleViolation('plan_revision_stale', '请根据当前变更重新生成技术 BOM 草稿')
    const plan = engineeringPlanSchema.parse((await this.store.requireArtifact(tx, 'plan', bom.planId)).payload)
    return technicalDraftChecks(bom.lines, plan, bom.omittedOperations)
  }

  private async frozenInputs(tx: DocumentTransaction) {
    const product = requireDocumentProduct(tx)
    const contextArtifact = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
    const hash = contextArtifact.contentHash
    const cached = hash ? this.parsedContexts.get(hash) : undefined
    const context = cached?.context ?? engineeringContextSchema.parse(contextArtifact.payload)
    const model = cached?.model ?? parseSuperBomModel(context.model)
    if (hash) {
      this.parsedContexts.delete(hash)
      this.parsedContexts.set(hash, { context, model })
      while (this.parsedContexts.size > 4) this.parsedContexts.delete(this.parsedContexts.keys().next().value!)
    }
    const version = await tx.manager.getRepository(SuperBomVersionEntity).findOne({ where: scopedWhere<SuperBomVersionEntity>(tx.actor.scope, { id: context.versionId, status: In(['published', 'superseded']) }) })
    if (!version || version.contentHash !== context.contentHash) throw new DomainRuleViolation('super_bom_revision_stale', 'The bound Super BOM is no longer the published frozen content')
    const features = engineeringFeaturesSchema.parse((await this.store.requireArtifact(tx, 'features', product.artifacts.features)).payload)
    await assertDocumentEvidence(tx, [...features.observations.flatMap((item) => item.evidence), ...features.intents.flatMap((item) => item.evidence)])
    return { context, features, model }
  }

  private async currentMatch(tx: DocumentTransaction) {
    const product = requireDocumentProduct(tx)
    const artifact = await this.store.requireArtifact(tx, 'match', product.artifacts.match)
    if (artifact.inputArtifacts.features !== product.artifacts.features || artifact.inputArtifacts.context !== product.artifacts.context) throw new DomainRuleViolation('pbom_match_stale', 'Match the current features and master data context')
    const match = engineeringMatchSchema.parse(artifact.payload)
    if (!match.selectedRootId) throw new DomainRuleViolation('reference_bom_required', 'Select a reference BOM before compiling changes')
    const root = await tx.manager.getRepository(PbomRootEntity).findOne({ where: scopedWhere<PbomRootEntity>(tx.actor.scope, { id: match.selectedRootId, status: 'active' }) })
    const sourceRevision = match.candidates.find(c => c.id === match.selectedRootId)?.snapshot?.rootRevision
    if (!root || root.contentHash !== match.rootContentHash || sourceRevision !== undefined && root.revision !== sourceRevision) throw new DomainRuleViolation('pbom_revision_stale', 'The frozen reference BOM is no longer active or its content changed')
    return match
  }

  private async saveNativeLines(tx: DocumentTransaction, technicalBomId: string, lines: EngineeringLine[]) {
    const product = requireDocumentProduct(tx)
    const repository = tx.manager.getRepository(TechnicalBomLineEntity)
    for (const line of lines) {
      const previous = await repository.findOne({ where: scopedWhere<TechnicalBomLineEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, technicalBomId, lineKey: line.key }) })
      let level = 1; let parent = line.parentKey
      const visited = new Set<string>()
      while (parent && !visited.has(parent)) { visited.add(parent); level += 1; parent = lines.find((item) => item.key === parent)?.parentKey ?? null }
      await repository.save(repository.create({ ...(previous ?? scopedColumns(tx.actor.scope)), caseId: product.caseId, productLineId: product.id, technicalBomId, lineKey: line.key, parentLineKey: line.parentKey ?? undefined, level, materialNo: line.materialNo, materialName: line.name, materialReferenceStatus: line.materialStatus, quantity: line.quantity, unit: line.unit, status: line.status === 'removed' ? 'excluded' : 'active', featureSnapshot: { attributes: line.attributes, ...(line.materialIdentity ? { materialIdentity: documentPayload(line.materialIdentity) } : {}), change: line.change, source: 'document_bom' } }))
    }
  }
}
