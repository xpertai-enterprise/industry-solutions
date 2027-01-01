import { assertNoticeInformation } from './product-evidence'
import { refreshFeatureDerivations } from './feature-derivation'
import { CaseProjectService } from '../../application/core/case-project/case-project.service'
import { loadProductIdentification } from './product-identification-store'
import { invalidProductUnit } from './product-coverage'
import type { ProductScopeReview } from './product-identification-contracts'
import { assertProductEvidenceScope } from './product-evidence-scope'
import { matchClauseText } from './clause-text-match'
import { selectProductRows, assertProductRowIdentity } from './product-source-rows'
import { featureReviewRecordSchema } from './feature-review-contracts'
import { hasFeatureValue, featureBatchSchema, featureResultSchema, resultKey, prepareFeatureResult, unreportedRequiredFeatures, withVerifiedRowUnit, type FeatureResult } from './feature-batch'
import { ProductRequirementGapEntity, FeatureChangeRequestEntity, ProductModelAdoptionEntity } from '../evolution/entities'
import { applyFeatureReview, currentFeatureReview } from './feature-review'
import type { FeatureReviewInput } from './feature-review-contracts'
import { distinctFeatureValues, mergeFeatureObservations, validateConflictObservations } from './feature-observations'
import { assertSourceCoverage, prepareCoverage, type SourceCoverageInput } from './source-coverage'
import type { FeatureGapInput } from '../evolution/contracts'
import { DocumentEvolutionService } from '../evolution/document-evolution.service'
import { confirmAdoptedRequirements, persistProductGap, reconcileOptionalAbsences } from '../evolution/feature-gap.service'
import { historicalConflictRequirement, readConflictRequirementIssues } from './conflict-requirement-readiness'
import { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { Injectable } from '@nestjs/common'
import { z } from 'zod/v3'
import { DomainRuleViolation } from '../../domain/errors'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { LifecycleCaseEntity, SuperBomVersionEntity, LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { In, Like } from 'typeorm'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { documentBomBlueprint } from '../blueprints'
import { createDocumentCaseSchema, documentFeatureObservationSchema, documentChangeIntentSchema, documentProductInputSchema, type DocumentActor, type DocumentEvidence, type DocumentMutation, type DocumentMutationReceipt } from './contracts'
import { DocumentBomStore, assertDocumentAuthority, assertDocumentExecution, documentHash, documentPayload, requireDocumentProduct, type DocumentTransaction } from './document-bom.store'
import { DocumentBomCaseEntity, DocumentBomArtifactEntity, DocumentBomOperationEntity, DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { engineeringFeaturesSchema, featureDiagnostics, modelFromContext } from './engineering'
import { unsearchedFeatureKeys } from './field-search-progress'
import { documentRequirementFeatures } from './requirement-features'
import { intakeRowForWrite, resolveIntakeRow } from './product-intake-rows'
import { DOCUMENT_ACTION_SCHEMAS } from './actions'

export const upsertDocumentProductSchema = z.object({ ...documentProductInputSchema.shape })

@Injectable()
export class DocumentProductService {
  constructor(readonly store: DocumentBomStore, private readonly evolution: DocumentEvolutionService, private readonly caseProjects: CaseProjectService) {}

  async create(actor: DocumentActor, input: z.infer<typeof createDocumentCaseSchema>) {
    assertDocumentAuthority(actor, 'create_case')
    const blueprint = documentBomBlueprint(createDocumentCaseSchema.shape.kind.parse(input.kind))
    const receipt = await this.store.dataSource.transaction(async (manager) => {
      // Serialize the case number to make retries safe before an entity UUID exists.
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${actor.scope.tenantId}:${actor.scope.organizationId}:document-case:${input.caseNo}`])
      const existing = await manager.getRepository(LifecycleCaseEntity).findOne({ where: scopedWhere<LifecycleCaseEntity>(actor.scope, { caseNo: input.caseNo }) })
      if (existing) {
        const operation = await manager.getRepository(DocumentBomOperationEntity).findOne({ where: scopedWhere<DocumentBomOperationEntity>(actor.scope, { caseId: existing.id, productScope: 'case', operationId: input.operationId, action: 'create_case' }) })
        if (operation?.inputHash === documentHash(input)) return operation.receipt
        throw new DomainRuleViolation('case_number_exists', 'This Case number is already in use')
      }
      const caseEntity = await manager.getRepository(LifecycleCaseEntity).save(manager.getRepository(LifecycleCaseEntity).create({ ...scopedColumns(actor.scope), caseNo: input.caseNo, title: input.title, customerCode: input.customerCode, caseType: 'bom', flowTemplateKey: blueprint.templateKey, flowTemplateVersion: blueprint.version, flowRouteRevision: 0, flowDecisions: {}, stage: 'inquiry_draft', status: 'draft', revision: 1, blockers: [], versionBundle: {} }))
      await manager.getRepository(DocumentBomCaseEntity).save(manager.getRepository(DocumentBomCaseEntity).create({ ...scopedColumns(actor.scope), caseId: caseEntity.id, kind: input.kind, revision: 1, productsConfirmed: false }))
      const workspaceProjectId = await this.caseProjects.reserve(manager, actor.scope, caseEntity.id)
      const receipt = { caseId: caseEntity.id, workspaceProjectId, revision: 1, caseRevision: 1, status: 'created', blockers: [] }
      await manager.getRepository(DocumentBomOperationEntity).save(manager.getRepository(DocumentBomOperationEntity).create({ ...scopedColumns(actor.scope), caseId: caseEntity.id, productScope: 'case', operationId: input.operationId, action: 'create_case', inputHash: documentHash(input), actorAgentKey: actor.agentKey, surface: actor.surface, receipt }))
      return receipt
    })
    const workspaceProjectId = await this.caseProjects.completeCreation(actor.scope, receipt.caseId)
    return { ...receipt, workspaceProjectId }
  }

  upsert(actor: DocumentActor, input: DocumentMutation & { product: z.infer<typeof documentProductInputSchema> }) {
    return this.store.mutate(actor, 'upsert_product', input, tx => this.saveProduct(tx, input))
  }

  private async saveProduct(tx: DocumentTransaction, input: DocumentMutation & { product: z.infer<typeof documentProductInputSchema> }) {
    const actor = tx.actor
    if (tx.documentCase.productsConfirmed) throw new DomainRuleViolation('product_manifest_confirmed', 'The confirmed product manifest cannot be replaced')
    if (invalidProductUnit(input.product.unit, tx.documentCase.kind)) throw new DomainRuleViolation('product_unit_invalid', 'Use a source-backed unit of measure, not a placeholder, quantity or price')
    await assertDocumentEvidence(tx, input.product.sourceReferences)
    if (input.product.rawExtraction || input.product.noticeInformation) {
      const snapshots = await tx.manager.getRepository(DocumentBomSourceSnapshotEntity).find({ where: scopedWhere<DocumentBomSourceSnapshotEntity>(actor.scope, { caseId: input.caseId }) })
      const refs = input.product.sourceReferences
      const sources = snapshots.filter(s => refs.some(r => r.sourceId === s.sourceId && r.sourceRevision === s.sourceRevision)).map(s => ({ id: s.sourceId, revision: s.sourceRevision, chunks: s.snapshot.chunks }))
      assertNoticeInformation(input.product, sources)
      const canonical = input.product.rawExtraction ? selectProductRows(sources, input.product.rawExtraction.rows.map(r => r.rowId), input.product.lineNo) : undefined
      if (canonical && actor.surface === 'agent') assertProductRowIdentity(canonical, input.product)
      if (canonical && documentHash(canonical) !== documentHash(input.product.rawExtraction!)) throw new DomainRuleViolation('product_raw_snapshot_invalid', 'Raw cells must exactly match the server-issued row snapshot')
    }
    if (input.product.orderQuantity === null && tx.documentCase.kind !== 'technical_notice') throw new DomainRuleViolation('contract_quantity_required', 'Contract products require the source order quantity')
    const intakeRow = await intakeRowForWrite(tx.manager, actor, input, input.product.rawExtraction?.rows ?? tx.product?.input.rawExtraction?.rows ?? [])
    const repository = tx.manager.getRepository(LifecycleCaseProductEntity)
    const siblings = await repository.find({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId: input.caseId, lineNo: input.product.lineNo }) })
    const rowIds = input.product.rawExtraction?.rows.map(r => r.rowId) ?? []
    const linked = siblings.filter(p => p.input.rawExtraction?.rows.some(r => rowIds.includes(r.rowId)))
    const unlinked = siblings.filter(p => !p.input.rawExtraction?.rows.length)
    if (linked.length > 1 || (!rowIds.length && siblings.length > 1) || (rowIds.length && !linked.length && unlinked.length > 1)) throw new DomainRuleViolation('product_line_ambiguous', 'Select the exact source row or product; line numbers are not unique across tables')
    const existing = input.productLineId ? siblings.find(p => p.id === input.productLineId) : rowIds.length ? linked[0] ?? unlinked[0] : siblings[0]
    if (existing && ['locked', 'reused'].includes(existing.phase)) throw new DomainRuleViolation('product_result_immutable', 'Reopen a completed product explicitly before correcting its source row.')
    if (existing && existing.id !== input.productLineId) throw new DomainRuleViolation('product_line_exists', 'Provide the existing productLineId and its revision to edit this line')
    const previousInput = (tx.product ?? existing)?.input
    if (!input.product.rawExtraction && previousInput?.rawExtraction && previousInput.lineNo === input.product.lineNo) {
      const retained = previousInput.rawExtraction.rows.filter(row => input.product.sourceReferences.some(ref => ref.sourceId === row.sourceId && ref.sourceRevision === row.sourceRevision))
      if (retained.length) input.product.rawExtraction = { schemaVersion: 1, rows: retained }
    }
    if (!input.product.noticeInformation && previousInput?.noticeInformation && previousInput.sourceReferences.every(ref => input.product.sourceReferences.some(current => current.sourceId === ref.sourceId && current.sourceRevision === ref.sourceRevision))) input.product.noticeInformation = previousInput.noticeInformation
    if (tx.product && tx.product.lineNo !== input.product.lineNo) throw new DomainRuleViolation('product_identity_immutable', 'Product line identity cannot change')
    tx.product = await repository.save(repository.create({ ...(existing ?? scopedColumns(actor.scope)), caseId: input.caseId, lineNo: input.product.lineNo, sourceRowId: input.product.rawExtraction?.rows[0]?.rowId ?? null, input: input.product, revision: existing?.revision ?? 0, phase: 'identified', artifacts: {}, observations: [], changeIntents: [], extractionComplete: false, blockers: [] }))
    if (intakeRow) { resolveIntakeRow(intakeRow.row, tx.product.id); await intakeRow.save() }
    return { status: 'identified' }
  }

  correctRow(actor: DocumentActor, input: z.infer<typeof DOCUMENT_ACTION_SCHEMAS.correct_product_row>) {
    return this.store.mutate(actor, 'correct_product_row', input, async tx => {
      const scope = await loadProductIdentification(tx.manager, actor.scope, tx.documentCase)
      const row = scope.rows.find(row => row.rowId === input.rowId)
      if (!row) throw new DomainRuleViolation('product_row_unavailable', 'Select a current source row before correcting its product.')
      const product = await tx.manager.getRepository(LifecycleCaseProductEntity).findOneBy(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId: input.caseId, sourceRowId: row.rowId }))
      tx.product = product ?? undefined
      return this.saveProduct(tx, { caseId: input.caseId, ...(product ? { productLineId: product.id } : {}), expectedRevision: input.expectedRevision,
        expectedRowRevision: input.expectedRowRevision, operationId: input.operationId,
        product: { ...input.product, lineNo: row.lineNo!, rawExtraction: { schemaVersion: 1, rows: [row] },
          sourceReferences: [{ sourceId: row.sourceId, sourceRevision: row.sourceRevision, chunkId: row.chunkId, quote: row.quote, ...(row.page ? { page: row.page } : {}) }] } })
    })
  }

  confirmProducts(actor: DocumentActor, input: DocumentMutation & { productLineIds?: string[] }) {
    return this.store.mutate(actor, 'confirm_products', input, async (tx) => {
      if (input.productLineId) throw new DomainRuleViolation('case_action_required', 'Confirm the complete Case product manifest')
      const products = await tx.manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId: input.caseId }) })
      const ids = input.productLineIds ?? products.map(product => product.id)
      if (!products.length || ids.length !== products.length || new Set(ids).size !== products.length || products.some((item) => !ids.includes(item.id))) throw new DomainRuleViolation('product_manifest_mismatch', 'Confirm exactly the current full product manifest')
      for (const product of products) await assertDocumentEvidence(tx, product.input.sourceReferences)
      const coverage = (await loadProductIdentification(tx.manager, actor.scope, tx.documentCase, products)).summary
      if (!coverage.canConfirm) throw new DomainRuleViolation('product_manifest_incomplete', `Product identification is incomplete: ${coverage.blockers.join(', ')}; ${coverage.pendingRows} rows remain`)
      tx.documentCase.productsConfirmed = true; tx.documentCase.confirmedById = actor.scope.userId; tx.documentCase.confirmedAt = new Date()
      return { status: 'products_confirmed' }
    })
  }

  reviewProductScope(actor: DocumentActor, input: DocumentMutation & { review: ProductScopeReview }) {
    return this.store.mutate(actor, 'review_product_scope', input, async tx => {
      if (tx.documentCase.productsConfirmed) throw new DomainRuleViolation('product_manifest_confirmed', 'The confirmed scope is immutable')
      const intake = await tx.manager.getRepository(ProductIntakeTaskEntity).findOneBy(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId: input.caseId }))
      if (intake?.status === 'running') throw new DomainRuleViolation('product_scope_task_running', 'Finish or stop automatic identification before changing the source inventory.')
      const scope = await loadProductIdentification(tx.manager, actor.scope, tx.documentCase)
      if (input.review.fingerprint !== scope.summary.fingerprint) throw new DomainRuleViolation('product_scope_stale', 'Refresh the current source scope before reviewing')
      const { excludedTableIds, excludedRowIds, reviewedSourceIds } = input.review
      if (input.review.excludedFragmentIds?.some(id => !scope.unprojected.some(fragment => fragment.fragmentId === id))) throw new DomainRuleViolation('product_scope_review_invalid', 'Select current unprojected fragments; refresh after source changes')
      if (excludedTableIds.some(id => !scope.allRows.some(r => r.tableId === id)) || excludedRowIds.some(id => !scope.allRows.some(r => r.rowId === id)) || reviewedSourceIds.some(id => !scope.sources.some(s => s.id === id) || scope.allRows.some(r => r.sourceId === id))) throw new DomainRuleViolation('product_scope_review_invalid', 'Select current tables/rows, or sources without projected rows; a source review cannot waive table rows')
      tx.documentCase.productScopeReview = { ...input.review, reviewedBy: actor.scope.userId!, reviewedAt: new Date().toISOString() }
      return { status: 'product_scope_reviewed' }
    })
  }

  resetProducts(actor: DocumentActor, input: DocumentMutation & { reason?: string; rowIds?: string[]; productLineIds?: string[] }) {
    return this.store.mutate(actor, 'reset_products', input, async tx => {
      const products = await tx.manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId: input.caseId }) })
      const scope = await loadProductIdentification(tx.manager, actor.scope, tx.documentCase, products)
      const taskRepo = tx.manager.getRepository(ProductIntakeTaskEntity)
      const task = await taskRepo.findOneBy(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId: input.caseId }))
      const running = await tx.manager.getRepository(LifecycleAgentExecutionEntity).count({ where: scopedWhere<LifecycleAgentExecutionEntity>(actor.scope, { caseId: input.caseId, requestId: Like('document:%'), status: In(['queued', 'running', 'unknown']) }) })
      if (running || task?.status === 'running') throw new DomainRuleViolation('document_task_running', 'Wait for automatic identification to finish before scheduling a retry.')
      const selectedProducts = input.productLineIds ?? (input.productLineId ? [input.productLineId] : [])
      if (selectedProducts.some(id => !products.some(product => product.id === id))) throw new DomainRuleViolation('product_line_not_found', 'Select products in this Case.')
      const selectedRows = new Set(input.rowIds ?? [])
      for (const product of products.filter(product => selectedProducts.includes(product.id))) for (const row of product.input.rawExtraction?.rows ?? []) selectedRows.add(row.rowId)
      if (!selectedRows.size && !selectedProducts.length) for (const [id, row] of Object.entries(scope.rowStates)) if (row.status === 'review') selectedRows.add(id)
      if (!selectedRows.size) return { status: 'no_product_rows_to_retry', changed: false }
      if ([...selectedRows].some(id => !scope.rows.some(row => row.rowId === id))) throw new DomainRuleViolation('product_row_unavailable', 'Only current, included source rows can be retried.')
      const affected = products.filter(product => product.input.rawExtraction?.rows.some(row => selectedRows.has(row.rowId)))
      if (affected.some(product => ['locked', 'reused'].includes(product.phase))) throw new DomainRuleViolation('product_result_immutable', 'Reopen a completed product explicitly before changing its source interpretation.')
      if (affected.length && await tx.manager.getRepository(FeatureChangeRequestEntity).count({ where: scopedWhere<FeatureChangeRequestEntity>(actor.scope, { caseId: input.caseId, productLineId: In(affected.map(product => product.id)), status: In(['pending', 'drafted', 'tested']) }) }))
        throw new DomainRuleViolation('evolution_candidate_in_progress', 'Finish the selected products’ pending feature evolution before retrying them.')
      const ledger = task ?? taskRepo.create({ ...scopedColumns(actor.scope), caseId: input.caseId, status: 'paused', reason: 'product_rows_selected',
        state: { fingerprint: scope.summary.fingerprint, workflowKey: '', requesterXpertId: actor.scope.xpertId!, requesterAgentKey: actor.agentKey,
          userId: actor.scope.userId!, rootOperationId: input.operationId, executionOperationId: input.operationId, attempt: 0,
          lastAssigned: scope.summary.assignedRows, noProgress: 0, startedAt: new Date().toISOString(), rows: {} } })
      ledger.state.rows ??= {}
      for (const id of selectedRows) {
        const source = scope.rows.find(row => row.rowId === id)!
        const previous = ledger.state.rows[id]
        ledger.state.rows[id] = { sourceRevision: source.sourceRevision, status: 'pending', revision: (previous?.revision ?? 0) + 1,
          ...(previous?.productLineId ? { productLineId: previous.productLineId } : {}) }
      }
      ledger.status = 'paused'; ledger.reason = 'product_rows_selected'; ledger.state.nextInput = undefined
      await taskRepo.save(ledger)
      for (const product of affected) {
        await this.store.artifact({ ...tx, product }, 'feature_reset', documentPayload({ reason: input.reason ?? 'Retry selected product source rows',
          input: product.input, artifacts: product.artifacts, observations: product.observations, changeIntents: product.changeIntents }))
        product.phase = 'identified'; product.artifacts = {}; product.observations = []; product.changeIntents = []; product.extractionComplete = false; product.blockers = []; product.revision += 1
        await tx.manager.getRepository(LifecycleCaseProductEntity).save(product)
      }
      tx.documentCase.productsConfirmed = false
      tx.documentCase.completedAt = null
      return { status: 'product_rows_selected' }
    })
  }

  bindContext(actor: DocumentActor, input: DocumentMutation & { superBomVersionId: string }) {
    return this.store.mutate(actor, 'bind_context', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const version = await tx.manager.getRepository(SuperBomVersionEntity).findOne({ where: scopedWhere<SuperBomVersionEntity>(actor.scope, { id: input.superBomVersionId, status: 'published' }) })
      if (!version?.contentHash) throw new DomainRuleViolation('published_super_bom_required', 'Select a published Super BOM version')
      parseSuperBomModel(version.model)
      const evolution = await this.evolution.freeze(actor.scope, { caseId: input.caseId, productLineId: product.id, operationId: input.operationId, familyId: version.familyId, versionId: version.id, contentHash: version.contentHash })
      const artifact = await this.store.artifact(tx, 'context', documentPayload({ versionId: version.id, familyId: version.familyId, version: version.version, contentHash: version.contentHash, model: version.model, evolution }))
      product.artifacts = { context: artifact.id }; product.observations = []; product.changeIntents = []; product.extractionComplete = false; product.phase = 'features_draft'; product.blockers = []
      return { artifactId: artifact.id }
    })
  }

  putObservation(actor: DocumentActor, input: DocumentMutation & { observation: z.infer<typeof documentFeatureObservationSchema> }) {
    return this.saveObservations(actor, 'put_feature', input, [{ status: 'identified', observation: input.observation }], actor.surface)
  }

  async putFeatures(actor: DocumentActor, input: DocumentMutation & { results: unknown[] }): Promise<DocumentMutationReceipt> {
    const raw = featureBatchSchema.parse(input.results)
    assertDocumentAuthority(actor, 'put_features')
    assertDocumentExecution(actor, 'put_features', input)
    const { caseEntity } = await this.store.requireCase(this.store.dataSource.manager, input.caseId, actor.scope)
    const product = await this.store.dataSource.getRepository(LifecycleCaseProductEntity).findOne({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: input.productLineId, caseId: input.caseId }) })
    if (!input.productLineId || !product) throw new DomainRuleViolation('product_line_not_found', 'Read the exact product before saving a batch')
    const parsed = raw.map(item => featureResultSchema.safeParse(item))
    const keys = parsed.map((item, index) => {
      if (item.success) return resultKey(item.data)
      const hint = z.object({ featureKey: z.string().optional(), observation: z.object({ featureKey: z.string() }).passthrough().optional() }).passthrough().safeParse(raw[index])
      return hint.success ? hint.data.featureKey ?? hint.data.observation?.featureKey : undefined
    })
    const featureBatch: NonNullable<DocumentMutationReceipt['featureBatch']> = { submitted: raw.length, identified: 0, notFound: 0, preservedManualKeys: [], items: [] }
    let expectedRevision = input.expectedRevision
    let receipt: DocumentMutationReceipt = { caseId: input.caseId, productLineId: product.id, revision: input.expectedRevision, caseRevision: caseEntity.revision, blockers: product.blockers, status: 'feature_batch_failed' }
    for (const [index, item] of parsed.entries()) {
      const featureKey = keys[index]
      try {
        if (!item.success) throw new DomainRuleViolation('invalid_feature_result', item.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; '))
        if (keys.filter(key => key === featureKey).length > 1) throw new DomainRuleViolation('duplicate_feature_result', 'Submit this key once; contradictory values use put_feature_conflict')
        const childInput = { ...input, expectedRevision, operationId: documentHash({ batch: input.operationId, index }), results: [item.data] }
        const childActor = actor.agentRequestHash ? { ...actor, agentRequestHash: documentHash({ batch: actor.agentRequestHash, index, result: item.data }) } : actor
        const saved = await this.saveObservations(childActor, 'put_features', childInput, [item.data], actor.surface)
        expectedRevision = Math.max(expectedRevision, saved.revision)
        receipt = saved
        const preserved = saved.featureBatch?.preservedManualKeys ?? []
        featureBatch.identified += saved.featureBatch?.identified ?? 0
        featureBatch.notFound += saved.featureBatch?.notFound ?? 0
        featureBatch.preservedManualKeys.push(...preserved)
        featureBatch.items!.push({ index, featureKey, status: preserved.length ? 'preserved' : 'saved', revision: saved.revision })
      } catch (error) {
        featureBatch.items!.push({ index, ...(featureKey ? { featureKey } : {}), status: 'failed', code: error instanceof DomainRuleViolation ? error.code : 'feature_write_failed', message: error instanceof DomainRuleViolation ? error.message : 'Write failed. Retry only this member; a committed write will return its original receipt.' })
      }
    }
    const failures = featureBatch.items!.filter(item => item.status === 'failed').length
    return { ...receipt, status: failures === raw.length ? 'feature_batch_failed' : failures ? 'feature_batch_partial' : 'feature_batch_saved', featureBatch }
  }

  reviewFeature(actor: DocumentActor, input: FeatureReviewInput) {
    return this.store.mutate(actor, 'review_feature', input, tx => applyFeatureReview(this.store, tx, input))
  }

  putConflict(actor: DocumentActor, input: DocumentMutation & { observations: z.infer<typeof documentFeatureObservationSchema>[] }) {
    validateConflictObservations(input.observations)
    return this.saveObservations(actor, 'put_feature_conflict', input, input.observations.map(observation => ({ status: 'identified', observation })), 'agent')
  }

  private saveObservations(actor: DocumentActor, action: 'put_feature' | 'put_features' | 'put_feature_conflict', input: DocumentMutation, incoming: FeatureResult[], mergeSurface: 'view' | 'agent') {
    return this.store.mutate(actor, action, input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      const model = modelFromContext(context.payload)
      const protectedKeys = actor.surface === 'agent' ? await currentManualFeatureKeys(tx) : new Set<string>()
      if (actor.surface === 'agent') for (const observation of product.observations) {
        if (!observation.derivation && hasFeatureValue(observation) && observation.extraction?.operationId !== actor.execution?.operationId) protectedKeys.add(observation.featureKey)
      }
      const prepared = incoming.map(item => prepareFeatureResult(model, item, actor.execution?.operationId ?? input.operationId))
      const preservedManualKeys = [...new Set(prepared.filter(o => protectedKeys.has(o.featureKey)).map(o => o.featureKey))]
      const updates = prepared.filter(o => !protectedKeys.has(o.featureKey))
      // Validate this independently committed result (or the complete evidence set of one conflict).
      const evidenceCache: EvidenceCache = { sources: new Map(), snapshots: new Map() }
      for (const observation of updates) {
        try {
          if (actor.surface === 'agent' && observation.extraction?.status !== 'not_found' && model.featureBindings.some(b => b.active && b.sourceKind === 'drawing_characteristic' && b.drawingLocator && b.featureKey === observation.featureKey) && !observation.evidence.some(e => e.visualReceiptId)) throw new DomainRuleViolation('visual_confirmation_required', 'This feature has an active drawing rule; inspect the governed image before saving its value')
          assertProductSource(product, observation.evidence)
          assertAgentProductScope(tx, observation.evidence)
          await assertDocumentEvidence(tx, observation.evidence, evidenceCache)
        } catch (error) {
          if (error instanceof DomainRuleViolation) throw new DomainRuleViolation(error.code, `results[${prepared.indexOf(observation)}] (${observation.featureKey}): ${error.message}`, [observation.featureKey])
          throw error
        }
      }
      if (actor.surface === 'agent' && updates.some(o => o.extraction?.status === 'not_found')) await assertExtractionSourceReads(tx)
      const verified = actor.surface === 'agent' ? updates.map(o => withVerifiedRowUnit(model, o, product.input.rawExtraction?.rows)) : updates
      // A missing unit and its explicit equivalent cannot form a distinct conflict.
      if (action === 'put_feature_conflict' && verified.length) validateConflictObservations(verified)
      let observations = product.observations, changed = false
      for (const observation of verified) {
        // Absence is a required-field result, not a conflicting engineering value.
        const previous = observation.extraction?.status === 'not_found' ? observations.filter(o => o.featureKey !== observation.featureKey) : observations.filter(o => o.featureKey !== observation.featureKey || !o.derivation && o.extraction?.status !== 'not_found')
        const next = mergeFeatureObservations(previous, observation, mergeSurface)
        changed ||= next.changed || documentHash(previous) !== documentHash(observations)
        observations = next.observations
      }
      const featureBatch = { submitted: incoming.length, identified: updates.filter(o => o.extraction?.status === 'identified').length, notFound: updates.filter(o => o.extraction?.status === 'not_found').length, preservedManualKeys }
      if (!changed) return { changed: false, status: preservedManualKeys.length ? 'manual_features_preserved' : 'feature_already_recorded', featureBatch }
      if (observations.length > 500) throw new DomainRuleViolation('feature_limit_exceeded', 'Resolve existing feature conflicts before adding more observations')
      product.observations = observations
      await refreshFeatureDerivations(tx, model, context.id)
      const blockers = featureDiagnostics(model, product.observations)
      if (blockers.some(b => b.startsWith('feature_conflict:'))) await recordDocumentFeatureConflicts(tx)
      invalidateDocumentEngineering(product)
      product.blockers = blockers
      return { status: blockers.some(b => b.startsWith('feature_conflict:')) ? 'feature_conflict_requires_review' : featureBatch.notFound ? 'required_features_missing' : 'feature_recorded_continue_retrieval', featureBatch }
    })
  }

  reviewSourceChunk(actor: DocumentActor, input: DocumentMutation & { coverage?: SourceCoverageInput; coverages?: SourceCoverageInput[] }) {
    if (Boolean(input.coverage) === Boolean(input.coverages)) throw new DomainRuleViolation('coverage_input_required', 'Provide exactly one of coverage or coverages')
    const reviews = input.coverages ?? [input.coverage!]
    return this.store.mutate(actor, 'review_source_chunk', input, async tx => {
      requireConfirmedProduct(tx)
      const items: Array<{ chunkId: string; status: 'reviewed' | 'failed'; message?: string }> = []
      const payloads: Awaited<ReturnType<typeof prepareCoverage>>[] = []
      for (const coverage of reviews) {
        try { payloads.push(await prepareCoverage(tx, coverage)); items.push({ chunkId: coverage.chunkId, status: 'reviewed' }) }
        catch (error) { if (reviews.length === 1) throw error; items.push({ chunkId: coverage.chunkId, status: 'failed', message: error instanceof Error ? error.message : 'Coverage review failed' }) }
      }
      const artifacts = []
      for (const payload of payloads) artifacts.push(await this.store.artifact(tx, 'source_coverage', payload))
      return reviews.length > 1 ? { items, artifactIds: artifacts.map(a => a.id), status: 'source_chunk_reviewed' } : { artifactId: artifacts[0]?.id, status: 'source_chunk_reviewed' }
    })
  }

  putIntent(actor: DocumentActor, input: DocumentMutation & { intent: z.infer<typeof documentChangeIntentSchema> }) {
    return this.store.mutate(actor, 'put_change_intent', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      if (input.intent.featureKey && !['update_root_attribute', 'update_component_attribute'].includes(input.intent.type)) throw new DomainRuleViolation('change_feature_not_applicable', 'featureKey is only for attribute changes; omit it for quantity and structural changes')
      assertAgentProductScope(tx, input.intent.evidence)
      await assertDocumentEvidence(tx, input.intent.evidence)
      assertProductSource(product, input.intent.evidence)
      product.changeIntents = [...product.changeIntents.filter((item) => item.id !== input.intent.id), input.intent]
      if (product.changeIntents.length > 500) throw new DomainRuleViolation('change_limit_exceeded', 'Resolve existing change clauses before adding more')
      if (product.artifacts.match && product.artifacts.features) {
        product.artifacts = { context: product.artifacts.context, features: product.artifacts.features, match: product.artifacts.match }
        product.phase = 'matched'; product.blockers = []
      } else invalidateDocumentEngineering(product)
      return {}
    })
  }

  removeIntent(actor: DocumentActor, input: DocumentMutation & { intentId: string; reason: string }) {
    return this.store.mutate(actor, 'remove_change_intent', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const intent = product.changeIntents.find((item) => item.id === input.intentId)
      if (!intent) throw new DomainRuleViolation('change_intent_not_found', 'The current product does not contain this change clause')
      await this.store.artifact(tx, 'intent_review', documentPayload({ removedIntent: intent, reason: input.reason, reviewedById: actor.scope.userId }))
      product.changeIntents = product.changeIntents.filter((item) => item.id !== input.intentId)
      if (product.artifacts.match && product.artifacts.features) {
        product.artifacts = { context: product.artifacts.context, features: product.artifacts.features, match: product.artifacts.match }
        product.phase = 'matched'; product.blockers = []
      } else invalidateDocumentEngineering(product)
      return {}
    })
  }

  finishExtraction(actor: DocumentActor, input: DocumentMutation & { sourceIds: string[]; uncoveredRequirements?: FeatureGapInput[] }) {
    return this.store.mutate(actor, 'finish_extraction', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      await refreshFeatureDerivations(tx, modelFromContext(context.payload), context.id)
      if (actor.surface === 'agent' && !input.uncoveredRequirements) throw new DomainRuleViolation('requirement_coverage_review_required', 'Submit requirements discovered during field extraction and independent scanning; an empty list does not certify exhaustive document review')
      for (const gap of input.uncoveredRequirements ?? []) await persistProductGap(tx, gap)
      await reconcileOptionalAbsences(tx)
      const incompleteConflicts = await recordDocumentFeatureConflicts(tx)
      const requiredIds = new Set(product.input.sourceReferences.map((item) => item.sourceId))
      if (requiredIds.size !== new Set(input.sourceIds).size || [...requiredIds].some((id) => !input.sourceIds.includes(id))) throw new DomainRuleViolation('source_coverage_incomplete', 'Retain the assigned source scope when completing extraction')
      if (actor.surface === 'agent') await assertExtractionSourceReads(tx)
      await assertDocumentEvidence(tx, [...product.observations.flatMap((item) => item.evidence), ...product.changeIntents.flatMap((item) => item.evidence)])
      if (actor.surface === 'agent') {
        const artifacts = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId: product.caseId, productLineId: product.id }) })
        const pending = unsearchedFeatureKeys(documentRequirementFeatures(modelFromContext(context.payload)).map(f => f.key), product, artifacts, await currentManualFeatureKeys(tx))
        if (pending.length) throw new DomainRuleViolation('feature_search_incomplete', `Field retrieval is unfinished: ${pending.join(', ')}. Complete their assigned evidence groups, including no_result receipts for absent optional fields, then call finish_extraction again.`, pending)
      }
      const unreported = actor.surface === 'agent' ? unreportedRequiredFeatures(modelFromContext(context.payload), product.observations, actor.execution!.operationId, await currentManualFeatureKeys(tx)) : []
      product.blockers = [...new Set([...unreported.map(key => `required_feature_unreported:${key}`), ...featureDiagnostics(modelFromContext(context.payload), product.observations), ...incompleteConflicts, ...await readConflictRequirementIssues(tx), ...await assertSourceCoverage(tx)])]
      product.extractionComplete = product.blockers.length === 0
      await this.evolution.observe(tx, context.payload, input.operationId, product.extractionComplete)
      return { status: product.extractionComplete ? 'extraction_ready_for_review' : 'extraction_blocked' }
    })
  }

  confirmFeatures(actor: DocumentActor, input: DocumentMutation) {
    return this.store.mutate(actor, 'confirm_features', input, async (tx) => {
      await confirmAdoptedRequirements(tx)
      const product = requireConfirmedProduct(tx)
      if (!product.extractionComplete) throw new DomainRuleViolation('extraction_incomplete', 'Finish extraction and resolve missing or conflicting features first')
      const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
      await refreshFeatureDerivations(tx, modelFromContext(context.payload), context.id)
      await assertDocumentEvidence(tx, [...product.observations.flatMap((item) => item.evidence), ...product.changeIntents.flatMap((item) => item.evidence)])
      const issues = [...featureDiagnostics(modelFromContext(context.payload), product.observations), ...await assertSourceCoverage(tx)]
      if (issues.length) throw new DomainRuleViolation('feature_validation_failed', issues.join('; '))
      await this.evolution.reviewed(tx, context.payload, input.operationId)
      const artifact = await this.store.artifact(tx, 'features', documentPayload(engineeringFeaturesSchema.parse({ observations: product.observations, intents: product.changeIntents, reviewedById: actor.scope.userId, reviewedAt: new Date().toISOString() })))
      product.artifacts = { context: product.artifacts.context, features: artifact.id }; product.phase = 'features_confirmed'; product.blockers = []
      return { artifactId: artifact.id }
    })
  }


  reopen(actor: DocumentActor, input: DocumentMutation & { resetFeatures?: boolean }) {
    return this.store.mutate(actor, 'reopen_product', input, async (tx) => {
      const product = requireConfirmedProduct(tx)
      if (input.resetFeatures) {
        const context = await this.store.requireArtifact(tx, 'context', product.artifacts.context)
        await this.store.artifact(tx, 'feature_reset', documentPayload({ contextId: context.id, observations: product.observations, artifacts: product.artifacts, reason: 'Explicit human reset of current product features' }))
        product.observations = []
      }
      invalidateDocumentEngineering(product)
      return { status: 'features_draft' }
    })
  }
}

export function requireConfirmedProduct(tx: DocumentTransaction) {
  if (!tx.documentCase.productsConfirmed) throw new DomainRuleViolation('product_manifest_unconfirmed', 'Confirm the Case product manifest first')
  return requireDocumentProduct(tx)
}
export async function currentManualFeatureKeys(tx: DocumentTransaction) {
  const product = requireDocumentProduct(tx)
  const reviews = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'feature_review' }), order: { revision: 'DESC' } })
  const resets = await tx.manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, kind: 'feature_reset' }) })
  const resetTime = Math.max(0, ...resets.filter(r => r.kind === 'feature_reset').map(r => r.createdAt?.getTime() ?? 0))
  const seen = new Set<string>(), current = new Set<string>()
  for (const review of reviews) {
    if (review.createdAt && review.createdAt.getTime() <= resetTime) continue
    const parsed = featureReviewRecordSchema.safeParse(review.payload)
    if (!parsed.success || seen.has(parsed.data.featureKey)) continue
    seen.add(parsed.data.featureKey)
    if (currentFeatureReview(parsed.data, review.id, product)) current.add(parsed.data.featureKey)
  }
  return current
}

async function assertExtractionSourceReads(tx: DocumentTransaction) {
  const product = requireDocumentProduct(tx), actor = tx.actor
  if (!actor.execution || actor.execution.productLineId !== product.id) throw new DomainRuleViolation('extraction_execution_required', 'Complete extraction through a product-scoped Studio execution')
  for (const ref of new Map(product.input.sourceReferences.map(e => [e.sourceId, e])).values()) {
    const source = await tx.manager.getRepository(LifecycleSourceDocumentEntity).findOneByOrFail(scopedWhere<LifecycleSourceDocumentEntity>(actor.scope, { caseId: product.caseId, id: ref.sourceId }))
    if (source.snapshotRevision !== ref.sourceRevision) throw new DomainRuleViolation('source_revision_stale', 'Read the current product source revision')

  }
}
export function invalidateDocumentEngineering(product: LifecycleCaseProductEntity) {
  product.artifacts = { context: product.artifacts.context }; product.phase = 'features_draft'; product.extractionComplete = false; product.blockers = []
}
type EvidenceCache = { sources: Map<string, LifecycleSourceDocumentEntity | null>; snapshots: Map<string, DocumentBomSourceSnapshotEntity | null> }
export async function assertDocumentEvidence(tx: DocumentTransaction, evidence: DocumentEvidence[], cache?: EvidenceCache) {
  const { sources, snapshots } = cache ?? { sources: new Map<string, LifecycleSourceDocumentEntity | null>(), snapshots: new Map<string, DocumentBomSourceSnapshotEntity | null>() }
  for (const item of evidence) {
    delete item.clauseRecord
    const source = sources.has(item.sourceId) ? sources.get(item.sourceId) : await tx.manager.getRepository(LifecycleSourceDocumentEntity).findOne({ where: scopedWhere<LifecycleSourceDocumentEntity>(tx.actor.scope, { caseId: tx.caseEntity.id, id: item.sourceId }) })
    sources.set(item.sourceId, source ?? null)
    if (!source || source.snapshotRevision !== item.sourceRevision || !['recognized', 'reviewed'].includes(source.status)) throw new DomainRuleViolation('source_revision_stale', 'Evidence must refer to the current readable source revision')
    const snapshotKey = `${item.sourceId}:${item.sourceRevision}`
    const snapshot = snapshots.has(snapshotKey) ? snapshots.get(snapshotKey) : await tx.manager.getRepository(DocumentBomSourceSnapshotEntity).findOne({ where: scopedWhere<DocumentBomSourceSnapshotEntity>(tx.actor.scope, { caseId: tx.caseEntity.id, sourceId: item.sourceId, sourceRevision: item.sourceRevision }) })
    snapshots.set(snapshotKey, snapshot ?? null)
    const chunk = snapshot?.snapshot.chunks.find((candidate) => candidate.id === item.chunkId)
    if (chunk && item.productScope?.kind === 'clause') {
      const clause = item.productScope
      const scopeChunk = snapshot?.snapshot.chunks.find(candidate => candidate.id === clause.scopeChunkId)
      if (!scopeChunk) throw new DomainRuleViolation('product_scope_quote_invalid', 'Read an existing scope chunk from the same current source')
      item.clauseRecord = { policy: 'record_only', value: matchClauseText(chunk.text, item.quote), scope: matchClauseText(scopeChunk.text, clause.scopeQuote), scopeAssessment: 'unverified' }
    }
    if (item.visualReceiptId) {
      const proof = await tx.manager.getRepository(DocumentBomArtifactEntity).findOne({ where: scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id: item.visualReceiptId, caseId: tx.caseEntity.id, productLineId: tx.product?.id, kind: 'visual_receipt' }) })
      const payload = proof?.payload
      const image = z.object({ page: z.number().int().positive(), sha256: z.string().min(1), knowledgeDocumentId: z.string() }).passthrough().safeParse(payload?.['image'])
      if (!tx.product || !chunk || !payload || payload['contextId'] !== tx.product.artifacts.context || payload['sourceId'] !== item.sourceId || payload['sourceRevision'] !== item.sourceRevision || payload['quote'] !== item.quote || !image.success || image.data.page !== item.page || image.data.knowledgeDocumentId !== source.knowledgeDocumentId) throw new DomainRuleViolation('visual_evidence_receipt_invalid', 'Visual citation must match a persisted viewed-image receipt for this product and source')
      if (item.productScope && tx.product && snapshot) {
        assertProductEvidenceScope(tx.product.input, item, { id: source.id, revision: source.snapshotRevision ?? undefined, chunks: snapshot.snapshot.chunks })
      }
      continue
    }
    if (chunk && item.page !== undefined && chunk.page !== item.page) throw new DomainRuleViolation('source_page_mismatch', chunk.page === undefined ? 'This chunk has no page metadata. Omit the page field; copy evidenceReference from document_read_source exactly.' : `Use the source page ${chunk.page}, not an inferred page.`)
    if (!chunk) throw new DomainRuleViolation('source_evidence_mismatch', 'Read an existing chunk from the current source revision')
    if (item.productScope?.kind !== 'clause' && !chunk.text.includes(item.quote)) throw new DomainRuleViolation('source_evidence_mismatch', 'Re-read document_read_source and copy a literal substring for row or unscoped evidence. Clause text is matched for traceability only.')
    if (item.productScope && tx.product && snapshot) {
      assertProductEvidenceScope(tx.product.input, item, { id: source.id, revision: source.snapshotRevision ?? undefined, chunks: snapshot.snapshot.chunks })
    }
  }
}
/** Missing scope on new extraction submissions is an advisory flag; source authentication stays mandatory. */
export function assertAgentProductScope(tx: DocumentTransaction, evidence: DocumentEvidence[]) {
  if (tx.actor.surface !== 'agent' || tx.actor.execution?.nodeKey !== 'product-features') return
  if (tx.product) assertProductSource(tx.product, evidence)
  for (const item of evidence) {
    delete item.rowAssociation
    if (!item.productScope) item.rowAssociation = { policy: 'warn', code: 'scope_unspecified' }
  }
}
export function assertProductSource(product: LifecycleCaseProductEntity, evidence: DocumentEvidence[]) {
  const sourceIds = new Set(product.input.sourceReferences.map((item) => item.sourceId))
  if (evidence.some((item) => !sourceIds.has(item.sourceId))) throw new DomainRuleViolation('product_source_mismatch', 'This source is not assigned to the selected product')
}

export async function recordDocumentFeatureConflicts(tx: DocumentTransaction) {
  const product = requireConfirmedProduct(tx)
  const repo = tx.manager.getRepository(ProductRequirementGapEntity)
  const gaps = await repo.find({ where: scopedWhere<ProductRequirementGapEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id }) })
  for (const key of new Set(product.observations.map(o => o.featureKey))) {
    // Derived disagreements use feature review; they are not conflicting source claims.
    const values = distinctFeatureValues(product.observations.filter(o => !o.derivation), key)
    if (values.length < 2) continue
    const related = gaps.filter(g => g.input.featureKey === key && ['alias', 'normalization', 'source_conflict'].includes(g.input.category) && g.contextArtifactId === product.artifacts.context)
    for (const gap of related) { gap.input = { ...gap.input, category: 'source_conflict', engineeringImpact: true }; gap.status = 'open'; await repo.save(gap) }
    if (!related.length) await persistProductGap(tx, { label: key, featureKey: key, category: 'source_conflict', value: values[0].value, evidence: values.flatMap(o => o.evidence), engineeringImpact: true, explanation: 'Distinct values in source evidence require dedicated conflict analysis and human review.' })
  }
  return gaps.filter(g => g.input.category === 'source_conflict' && !historicalConflictRequirement(g, product) && !['adopted', 'dismissed'].includes(g.status) && distinctFeatureValues(product.observations, g.input.featureKey ?? '').length < 2).map(g => `conflict_values_missing:${g.input.featureKey ?? g.id}`)
}
