import { projectStudioTreePage, type StudioTreePage } from './studio-tree-page'
import { projectStudioTreeIssues } from './studio-tree-issues'
import { technicalDraftChecks } from './technical-draft'
import type { StudioStepInput } from './studio-read-contracts'
import { effectiveDocumentPlan, isReusablePlan } from './effective-plan'
import { pbomReferenceOptions } from './pbom-reference-options'
import { canManageMasterData } from '../../application/core/master-data-access'
import { fieldSearchReports } from './field-search-progress'
import { documentCaseProgress } from './case-progress'
import { readStudioBootstrap } from './studio-bootstrap'
import { phaseTab } from './studio-phase'
import { componentInvestigations } from './component-investigation'
import { readCandidateComparison } from './comparison-reader'
import type { ComparisonQuery } from '../comparison-contracts'
import { documentRequirementFeatures } from './requirement-features'
import { loadDocumentCaseCatalog } from './case-catalog'
import { CaseProjectService } from '../../application/core/case-project/case-project.service'
import { compareLineNo, identifyProductScope } from './product-identification'
import { loadProductIdentification } from './product-identification-store'
import type { ProductScopePage } from './product-identification-contracts'
import { ProductIntakeTaskEntity } from './document-bom.entities'
import { clarificationResolved } from '../investigations/requirement-resolution'
import { projectSourceCoverage, sourceCoverageIssues } from './source-coverage'
import { previewDocumentPlan } from './plan-preview'
import { componentChangeRecordSchema } from './component-change-contracts'
import { terminologyProfile } from '../../domain/super-bom-terminology'
import { ProductRequirementGapEntity } from '../evolution/entities'
import { conflictRequirementIssues, historicalConflictRequirement } from './conflict-requirement-readiness'
import { featureInvestigationRecordSchema } from '../investigations/contracts'
import { matchReferenceFeatures } from './plan-review'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { currentPlanReviews, planReviewRecordSchema } from './plan-review-contracts'
import { projectMatchCandidate } from './match-view'
import { projectPlanOperation } from './plan-view'
import { featureReviewRecordSchema } from './feature-review-contracts'
import { currentFeatureReview } from './feature-review'
import { optionalFeatureAbsence, requirementIdentity } from '../evolution/optional-absence'
import { projectRequirementGroups } from '../evolution/requirement-groups'
import { advisoryEnumRequirement } from '../evolution/advisory-enum'
import { projectStudioFeatureGroups } from './studio-feature-groups'
import { distinctFeatureValues } from './feature-observations'
import { ConflictExperienceService } from '../conflicts/conflict-experience.service'
import { documentEvolutionContextSchema } from '../evolution/document-evolution.service'
import { FeatureEvolutionQueryService } from '../evolution/feature-evolution-query.service'
import { Injectable, Optional } from '@nestjs/common'
import { ComponentSelectionService } from './component-selection.service'
import { componentSearchRecordSchema } from './component-change-contracts'
import { In } from 'typeorm'
import { z } from 'zod/v3'
import { scopedWhere } from '../../application/core/scope'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity, SuperBomVersionEntity, SuperBomFamilyEntity, MaterialCreationRequestEntity } from '../../infrastructure/entities'
import { isListedSuperBomModel, superBomModelSchema, type SuperBomModel } from '../../domain/super-bom-model'
import { DomainRuleViolation } from '../../domain/errors'
import { findDocumentBlueprint, documentStudioKinds } from '../blueprints'
import { studioSnapshotSchema, text, type DocumentBomKind, type StudioProduct, type StudioEvidence, type StudioBomNode } from '../contracts'
import { DocumentBomStore, documentHash, assertDocumentAuthority } from './document-bom.store'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import type { DocumentActor, DocumentEvidence, DocumentArtifactKind } from './contracts'
import { engineeringBomSchema, engineeringContextSchema, engineeringFeaturesSchema, engineeringMatchSchema, engineeringPlanSchema, materializeDocumentBom, validateEngineeringTree, type EngineeringLine } from './engineering'
import { DOCUMENT_ACTION_SCHEMAS } from './actions'
import { productWorkflowsForKind } from '../../assistant/prompt-workflows/document-extraction'
import { studioRuntimeSchema, featureInvestigationTaskSchema, documentFeatureContract } from './ui-contracts'

export { phaseTab } from './studio-phase'
export const studioEvidence = (value: DocumentEvidence): StudioEvidence => ({ sourceId: value.sourceId, sourceRevision: value.sourceRevision, page: value.page ?? 1, ...(value.location ? { location: value.location } : {}), ...(value.page ? { originalPage: value.page } : {}), excerpt: text(value.quote, value.quote), anchor: { blockId: value.chunkId, quote: text(value.quote, value.quote) } })
export const studioTree = (lines: EngineeringLine[]): StudioBomNode[] => lines.map((line) => ({ key: line.key, parentKey: line.parentKey, name: text(line.name, line.name), materialNo: line.materialNo, quantity: line.quantity, unit: line.unit, change: line.change }))

export interface StudioContextProjection { context: z.infer<typeof engineeringContextSchema>; model?: SuperBomModel }
export function parsedStudioContext(payload: unknown, cache: Map<string, StudioContextProjection>, artifactId: string): StudioContextProjection {
  const cached = cache.get(artifactId)
  if (cached) return cached
  const context = engineeringContextSchema.parse(payload)
  const model = superBomModelSchema.safeParse(context.model)
  const parsed = { context, ...(model.success ? { model: model.data } : {}) }
  cache.set(artifactId, parsed)
  return parsed
}
@Injectable()
export class DocumentQueryService {
  constructor(private readonly store: DocumentBomStore, private readonly evolution: FeatureEvolutionQueryService, private readonly conflicts: ConflictExperienceService, @Optional() private readonly selection?: ComponentSelectionService, @Optional() private readonly caseProjects?: CaseProjectService) {}
  async pbomReferences(actor: DocumentActor, kind: DocumentBomKind, caseId: string, input: { search?: string; itemNumber?: string; productLineId?: string }) {
    await this.assertStudioCase(actor, kind, caseId)
    const manager = this.store.dataSource.manager
    let familyId: string | undefined
    if (input.productLineId) {
      const product = await manager.getRepository(LifecycleCaseProductEntity).findOneBy(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: input.productLineId, caseId }))
      if (!product) throw new DomainRuleViolation('product_not_found', 'Product was not found in this Case')
      if (product.artifacts.context) {
        const artifact = await manager.getRepository(DocumentBomArtifactEntity).findOneBy(scopedWhere<DocumentBomArtifactEntity>(actor.scope, { id: product.artifacts.context, caseId, productLineId: product.id, kind: 'context' }))
        if (!artifact) throw new DomainRuleViolation('context_not_found', 'Product context was not found')
        familyId = engineeringContextSchema.parse(artifact.payload).familyId
      }
    }
    return pbomReferenceOptions(manager, actor.scope, { ...input, familyId })
  }
  async comparison(actor: DocumentActor, kind: DocumentBomKind, query: ComparisonQuery, page: number, candidateId?: string) {
    this.assertRead(actor)
    return readCandidateComparison(this.store, this.selection, actor, kind, query, page, candidateId)
  }
  async componentCandidates(
    actor: DocumentActor,
    kind: DocumentBomKind,
    searchId: string,
    page: number,
    options?: { expectedCaseId?: string; authorizeCase?: (caseId: string) => Promise<void> }
  ) {
    this.assertRead(actor)
    const manager = this.store.dataSource.manager
    const artifact = await manager.getRepository(DocumentBomArtifactEntity).findOneBy(scopedWhere<DocumentBomArtifactEntity>(actor.scope, { id: searchId, kind: 'component_search' }))
    if (!artifact) throw new DomainRuleViolation('component_search_missing', 'Component search was not found')
    if (options?.expectedCaseId && artifact.caseId !== options.expectedCaseId) {
      throw new DomainRuleViolation('case_project_mismatch', '当前项目或所选 Case 与该选型检索记录不一致。')
    }
    if (options?.authorizeCase) {
      await options.authorizeCase(artifact.caseId)
    }
    const { documentCase } = await this.store.requireCase(manager, artifact.caseId, actor.scope)
    if (!documentStudioKinds(kind).includes(documentCase.kind)) throw new DomainRuleViolation('studio_case_kind_mismatch', 'Open this Case in its corresponding Studio')
    const record = componentSearchRecordSchema.parse(artifact.payload)
    return record.selectionId && this.selection ? this.selection.page(manager, actor.scope, record.selectionId, (page - 1) * 20, 20) : { items: record.candidates.slice((page - 1) * 20, page * 20), total: record.candidates.length }
  }
  async productScope(actor: DocumentActor, kind: DocumentBomKind, caseId: string, page: number): Promise<ProductScopePage> {
    this.assertRead(actor)
    const { documentCase } = await this.store.requireCase(this.store.dataSource.manager, caseId, actor.scope)
    if (!documentStudioKinds(kind).includes(documentCase.kind)) throw new DomainRuleViolation('studio_case_kind_mismatch', 'Open this Case in its corresponding Studio')
    const scope = await loadProductIdentification(this.store.dataSource.manager, actor.scope, documentCase)
    const pending = new Set(scope.pending.map(r => r.rowId))
    const unresolved = new Set(Object.entries(scope.rowStates).filter(([, state]) => state.status !== 'resolved').map(([id]) => id))
    const excluded = new Set(scope.review?.excludedRowIds ?? [])
    const tables = [...new Set(scope.allRows.map(r => r.tableId))].map(tableId => {
      const rows = scope.allRows.filter(r => r.tableId === tableId), row = rows[0]
      return { tableId, sourceName: scope.sources.find(s => s.id === row.sourceId)?.name ?? '', rowCount: rows.length,
        headers: row.cells.map(c => c.columnPath.join(' / ')), assigned: rows.some(r => !pending.has(r.rowId) && !unresolved.has(r.rowId) && !excluded.has(r.rowId) && !scope.review?.excludedTableIds.includes(tableId)) }
    })
    return { summary: scope.summary, tables, sources: scope.sources.filter(s => !scope.allRows.some(r => r.sourceId === s.id)).map(({ id, name }) => ({ id, name })),
      fragments: scope.unprojected.slice((page - 1) * 20, page * 20).map(fragment => {
        const source = scope.sources.find(s => s.id === fragment.sourceId)!
        const chunk = source.chunks.find(c => c.id === fragment.chunkId)!
        const excerpt = chunk.text.slice(fragment.start, fragment.end)
        return { fragmentId: fragment.fragmentId, sourceName: source.name, page: chunk.page, reason: fragment.reason,
          rowCount: fragment.rowCount, excerpt: excerpt.slice(0, 4000), truncated: excerpt.length > 4000, excluded: scope.review?.excludedFragmentIds?.includes(fragment.fragmentId) ?? false }
      }),
      rows: scope.allRows.slice((page - 1) * 20, page * 20).map(r => ({ rowId: r.rowId, tableId: r.tableId, lineNo: r.lineNo ?? '', cells: r.cells.map(c => c.rawValue), ...(scope.rowStates[r.rowId] ? { status: scope.rowStates[r.rowId].status, revision: scope.rowStates[r.rowId].revision, reason: scope.rowStates[r.rowId].reason } : {}), assigned: !pending.has(r.rowId) && !unresolved.has(r.rowId) && !excluded.has(r.rowId) && !scope.review?.excludedTableIds.includes(r.tableId) })),
      total: Math.max(scope.allRows.length, scope.unprojected.length), page, pageSize: 20,
      review: scope.review ? { fingerprint: scope.review.fingerprint, excludedRowIds: scope.review.excludedRowIds, excludedTableIds: scope.review.excludedTableIds, excludedFragmentIds: scope.review.excludedFragmentIds, reviewedSourceIds: scope.review.reviewedSourceIds, reason: scope.review.reason } : null }
  }
  async exportResult(actor: DocumentActor, kind: DocumentBomKind, caseId: string, productLineId?: string) {
    await this.assertStudioCase(actor, kind, caseId)
    return this.store.dataSource.transaction(async manager => {
    const { caseEntity, documentCase } = await this.store.requireCase(manager, caseId, actor.scope, true)
    const products = await manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId, ...(productLineId ? { id: productLineId } : {}) }) })
    if (!documentCase.productsConfirmed || !products.length || products.some(product => !['locked', 'reused'].includes(product.phase)))
      throw new DomainRuleViolation(productLineId ? 'product_result_incomplete' : 'case_result_incomplete', productLineId ? 'Lock or confirm reuse of this product before exporting' : 'Complete every product before exporting the final Case result')
    const artifacts = await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId, productLineId: In(products.map(product => product.id)) }), order: { createdAt: 'ASC' } })
    const sources = await manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(actor.scope, { caseId }), select: { id: true, name: true, snapshotRevision: true, sourceType: true } })
    return {
      schemaVersion: 'document-bom-result@1', exportedAt: new Date().toISOString(), scope: productLineId ? 'product' : 'case',
      case: { id: caseId, caseNo: caseEntity.caseNo, title: text(caseEntity.title, caseEntity.title), revision: documentCase.revision },
      template: { key: caseEntity.flowTemplateKey, version: caseEntity.flowTemplateVersion }, sources,
      products: products.map(product => ({ productLineId: product.id, input: product.input, phase: product.phase, revision: product.revision, currentArtifacts: product.artifacts,
        artifacts: artifacts.filter(artifact => artifact.productLineId === product.id).map(({ id, kind, revision, contentHash, inputArtifacts, payload, createdAt }) => ({ id, kind, revision, contentHash, inputArtifacts, payload, createdAt: createdAt.toISOString() })) }))
    }
    })
  }
  async treePage(actor: DocumentActor, kind: DocumentBomKind, caseId: string, input: { productLineId: string; artifactId: string; planArtifactId?: string; parentKey?: string; search?: string; page?: number }) {
    await this.assertStudioCase(actor, kind, caseId)
    return this.readTreePage(actor, caseId, input)
  }
  private async readTreePage(actor: DocumentActor, caseId: string, input: { productLineId: string; artifactId: string; planArtifactId?: string; parentKey?: string; search?: string; page?: number }, knownArtifacts: DocumentBomArtifactEntity[] = []) {
    const repository = this.store.dataSource.manager.getRepository(DocumentBomArtifactEntity)
    const load = async (id: string, kind?: DocumentArtifactKind) => {
      const row = knownArtifacts.find(item => item.id === id) ?? await repository.findOneBy(scopedWhere<DocumentBomArtifactEntity>(actor.scope, { id, caseId, productLineId: input.productLineId, ...(kind ? { kind } : {}) }))
      return row && (!kind || row.kind === kind) ? row : null
    }
    const artifact = await load(input.artifactId)
    if (!artifact || !['match', 'plan', 'bom'].includes(artifact.kind)) throw new DomainRuleViolation('bom_version_missing', 'This BOM version is unavailable')
    const readPlan = async (row: DocumentBomArtifactEntity) => {
      const saved = engineeringPlanSchema.parse(row.payload)
      let model: SuperBomModel | undefined
      if (row.inputArtifacts?.context) {
        const context = await load(row.inputArtifacts.context, 'context')
        if (!context) throw new DomainRuleViolation('context_version_missing', 'The context for this plan version is unavailable')
        model = parsedStudioContext(context.payload, new Map(), context.id).model
      }
      const features = row.inputArtifacts?.features ? await load(row.inputArtifacts.features, 'features') : null
      return { plan: saved, model,
        intents: features ? engineeringFeaturesSchema.parse(features.payload).intents : [] }
    }
    let lines: EngineeringLine[]
    let changedKeys: Set<string> | undefined
    let diagnostics: Awaited<ReturnType<typeof readPlan>> | undefined
    let issues: string[]
    if (artifact.kind === 'bom') {
      const bom = engineeringBomSchema.parse(artifact.payload)
      lines = bom.lines
      const plan = await load(bom.planId, 'plan')
      if (!plan) throw new DomainRuleViolation('bom_plan_version_missing', 'The plan for this BOM version is unavailable')
      diagnostics = await readPlan(plan)
      issues = technicalDraftChecks(lines, diagnostics.plan, bom.omittedOperations)
    } else if (artifact.kind === 'match') {
      lines = engineeringMatchSchema.parse(artifact.payload).lines
      if (input.planArtifactId) {
        const plan = await load(input.planArtifactId, 'plan')
        if (!plan || plan.inputArtifacts.match !== artifact.id) throw new DomainRuleViolation('bom_plan_version_mismatch', 'The plan does not belong to this reference version')
        diagnostics = await readPlan(plan)
        const effective = diagnostics.model ? effectiveDocumentPlan(diagnostics.model, diagnostics.plan) : diagnostics.plan
        changedKeys = new Set(effective.operations.map(operation => operation.targetNodeKey))
      }
      issues = [...(diagnostics?.plan.blockers ?? []), ...validateEngineeringTree(lines)]
    } else {
      const reference = await load(artifact.inputArtifacts.match ?? '', 'match')
      if (!reference) throw new DomainRuleViolation('bom_reference_version_missing', 'The reference for this plan version is unavailable')
      diagnostics = await readPlan(artifact)
      const effective = diagnostics.model ? effectiveDocumentPlan(diagnostics.model, diagnostics.plan) : diagnostics.plan
      changedKeys = new Set(effective.operations.map(operation => operation.targetNodeKey))
      const preview = previewDocumentPlan(engineeringMatchSchema.parse(reference.payload).lines, effective)
      lines = preview.lines
      issues = technicalDraftChecks(lines, diagnostics.plan, preview.omitted)
    }
    return projectStudioTreePage(lines, { ...input, changedKeys, ...projectStudioTreeIssues(lines, { ...diagnostics, issues }) })
  }
  async sourceText(actor: DocumentActor, kind: DocumentBomKind, caseId: string, input: { sourceId: string; revision: string; page?: number; chunkId?: string; search?: string }) {
    await this.assertStudioCase(actor, kind, caseId)
    const snapshot = await this.store.dataSource.manager.getRepository(DocumentBomSourceSnapshotEntity).findOneBy(scopedWhere<DocumentBomSourceSnapshotEntity>(actor.scope, { caseId, sourceId: input.sourceId, sourceRevision: input.revision }))
    if (!snapshot) throw new DomainRuleViolation('source_revision_missing', 'The requested source revision is unavailable')
    const pageSize = 20
    const query = input.search?.trim().toLocaleLowerCase()
    const chunks = query ? snapshot.snapshot.chunks.filter(chunk => chunk.text.toLocaleLowerCase().includes(query)) : snapshot.snapshot.chunks
    const index = input.chunkId ? chunks.findIndex(chunk => chunk.id === input.chunkId) : -1
    const page = index >= 0 ? Math.floor(index / pageSize) + 1 : input.page ?? 1
    return { sourceId: input.sourceId, revision: input.revision, page, pageSize, total: chunks.length, chunks: chunks.slice((page - 1) * pageSize, page * pageSize) }
  }
  async contextsPage(actor: DocumentActor, kind: DocumentBomKind, caseId: string, page = 1, search = '') {
    await this.assertStudioCase(actor, kind, caseId)
    const repository = this.store.dataSource.manager.getRepository(SuperBomVersionEntity)
    const query = repository.createQueryBuilder('version').where(scopedWhere<SuperBomVersionEntity>(actor.scope, { status: 'published' }))
      .andWhere("version.model ->> 'schemaVersion' = :schema", { schema: '2' })
      .select(['version.id', 'version.familyId', 'version.version']).orderBy('version.updatedAt', 'DESC').addOrderBy('version.id', 'ASC')
    if (search.trim()) query.andWhere('version.version ILIKE :search', { search: `%${search.trim().slice(0, 80)}%` })
    const [versions, total] = await query.skip((page - 1) * 20).take(20).getManyAndCount()
    const families = versions.length ? await this.store.dataSource.manager.getRepository(SuperBomFamilyEntity).find({ where: scopedWhere<SuperBomFamilyEntity>(actor.scope, { id: In([...new Set(versions.map(version => version.familyId))]) }), select: { id: true, name: true } }) : []
    return { items: versions.map(version => ({ id: version.id, label: `${families.find(family => family.id === version.familyId)?.name ?? 'Super BOM'} · ${version.version}` })), total, page, pageSize: 20 }
  }
  async catalog(actor: DocumentActor, kind: DocumentBomKind, selectedCaseId?: string, availableCaseIdsOverride?: string[]) {
    this.assertRead(actor)
    const availableCaseIds = availableCaseIdsOverride ?? (actor.readOnly ? [] : (this.caseProjects ? await this.caseProjects.availableCaseIds(actor.scope) : []))
    return loadDocumentCaseCatalog(this.store.dataSource, actor.scope, kind, selectedCaseId, availableCaseIds)
  }
  assertRead(actor: DocumentActor) {
    if (!actor.scope.tenantId || !actor.scope.organizationId || !actor.scope.userId || !actor.features.includes('bom_lifecycle.workbench') || !['Agent_InquiryEngineer', 'Agent_BomEngineer', 'Agent_LifecycleOrchestrator'].includes(actor.agentKey)) throw new DomainRuleViolation('document_view_forbidden', 'Document BOM Studio is not available to this Assistant')
  }
  async assertStudioCase(actor: DocumentActor, kind: DocumentBomKind, caseId: string) {
    this.assertRead(actor)
    const { documentCase } = await this.store.requireCase(this.store.dataSource.manager, caseId, actor.scope)
    if (!documentStudioKinds(kind).includes(documentCase.kind)) throw new DomainRuleViolation('studio_case_kind_mismatch', 'Open this Case in its corresponding document Studio')
  }
  /** Progress polling reads identities and phases only. It does not refresh source text or assemble the studio snapshot. */
  async studioStatus(actor: DocumentActor, kind: DocumentBomKind, caseId: string, productLineId?: string) {
    await this.assertStudioCase(actor, kind, caseId)
    const manager = this.store.dataSource.manager
    const products = await manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId }), select: { id: true, phase: true, revision: true } })
    const sources = await manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(actor.scope, { caseId }), select: { id: true, status: true } })
    const intake = await manager.getRepository(ProductIntakeTaskEntity).findOne({ where: scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId }), select: { id: true, status: true } })
    return { evolution: productLineId ? await this.evolution.progress(actor.scope, caseId, productLineId) : undefined, products: products.map((product) => ({ id: product.id, phase: product.phase, revision: product.revision })), sources: sources.map((source) => ({ id: source.id, status: source.status })), productIntake: intake ? { status: intake.status } : null }
  }
  async bootstrap(actor: DocumentActor, kind: DocumentBomKind, caseId: string, page = 1, productLineId?: string) {
    this.assertRead(actor)
    return readStudioBootstrap(this.store, actor.scope, kind, caseId, page, productLineId)
  }
  async studioStep(actor: DocumentActor, kind: DocumentBomKind, caseId: string, input: StudioStepInput = {}) {
    const overview = await this.bootstrap(actor, kind, caseId, input.page ?? 1, input.productLineId)
    const selected = input.productLineId ?? overview.products[0]?.id
    const tab = input.tab ?? overview.products.find(product => product.id === selected)?.nextTab ?? 'sources'
    return this.assemble(actor, kind, caseId, { ...input, tab, productLineId: selected, ...(tab === 'products' ? { page: overview.page } : {}), productIds: overview.products.map(product => product.id), total: overview.total, progress: overview.case.progress! })
  }
  async get(actor: DocumentActor, kind: DocumentBomKind, caseId: string) { return this.assemble(actor, kind, caseId) }
  private async assemble(actor: DocumentActor, kind: DocumentBomKind, caseId: string, read?: StudioStepInput & { tab: NonNullable<StudioStepInput['tab']>; total: number; productIds: string[]; progress: ReturnType<typeof documentCaseProgress> }) {
    this.assertRead(actor)
    const manager = this.store.dataSource.manager
    const { caseEntity, documentCase } = await this.store.requireCase(manager, caseId, actor.scope)
    if (!documentStudioKinds(kind).includes(documentCase.kind)) throw new DomainRuleViolation('studio_case_kind_mismatch', 'Open this Case in its corresponding document Studio')
    kind = documentCase.kind
    const productWhere = scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId, ...(read?.tab === 'products' ? { id: In(read.productIds) } : read?.productLineId ? { id: read.productLineId } : {}) })
    const products = await manager.getRepository(LifecycleCaseProductEntity).find({ where: productWhere,
      ...(read ? { order: { createdAt: 'ASC' as const, id: 'ASC' as const }, skip: 0, take: read.tab === 'products' ? 20 : 1 } : {}) })
    if (read?.productLineId && read.tab !== 'products' && !products.length) throw new DomainRuleViolation('product_not_found', 'Product was not found in this Case')
    const productIds = products.map(product => product.id)
    const productScope = read ? { productLineId: In(productIds) } : {}
    const featureRead = !read || ['features', 'changes', 'history'].includes(read.tab)
    const sourceRead = !read || ['features', 'products'].includes(read.tab)
    const artifactRead = !read || !['sources', 'products'].includes(read.tab)
    const featureKinds: DocumentArtifactKind[] = ['context', 'features', 'source_coverage', 'feature_review', 'feature_reset', 'evidence_group', 'evidence_candidates', 'feature_investigation', 'feature_investigation_task', 'conflict_analysis', 'conflict_resolution', 'requirement_resolution']
    const historyPage = read?.tab === 'history' ? { page: read.page ?? 1, pageSize: 50 as const, total: await manager.getRepository(DocumentBomArtifactEntity).count({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId, ...productScope }) }) } : undefined
    const bomStep = read?.tab === 'bom' || read?.tab === 'validation'
    const stepArtifactKeys = read?.tab === 'matching' ? ['context', 'features', 'matchSearch', 'match']
      : read?.tab === 'changes' ? ['context', 'features', 'match', 'plan']
      : bomStep ? ['context', 'plan', 'bom', 'validation'] : ['context', 'bom', 'validation']
    const currentArtifactIds = products.flatMap(product => Object.entries(product.artifacts).filter(([key, id]) => stepArtifactKeys.includes(key) && typeof id === 'string').map(([, id]) => id as string))
    const artifactFilter = !read || read.tab === 'history' ? {} : read.tab === 'features' ? { kind: In(featureKinds) } : { id: In(currentArtifactIds) }
    const [artifacts, sources, snapshots, contexts, families, requirementGaps, requests] = await Promise.all([
      artifactRead && productIds.length ? manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId, ...productScope, ...artifactFilter }), order: { createdAt: read?.tab === 'history' ? 'DESC' : 'ASC' }, ...(read?.tab === 'history' ? { skip: ((read.page ?? 1) - 1) * 50, take: 50 } : {}) }) : Promise.resolve([] as DocumentBomArtifactEntity[]),
      manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(actor.scope, { caseId }), order: { createdAt: 'ASC' } }),
      sourceRead ? manager.getRepository(DocumentBomSourceSnapshotEntity).find({ where: scopedWhere<DocumentBomSourceSnapshotEntity>(actor.scope, { caseId }) }) : Promise.resolve([] as DocumentBomSourceSnapshotEntity[]),
      !read ? manager.getRepository(SuperBomVersionEntity).find({ where: scopedWhere<SuperBomVersionEntity>(actor.scope, { status: 'published' }), order: { updatedAt: 'DESC' }, take: 200 }) : Promise.resolve([] as SuperBomVersionEntity[]),
      !read ? manager.getRepository(SuperBomFamilyEntity).find({ where: scopedWhere<SuperBomFamilyEntity>(actor.scope, {}), select: { id: true, name: true } }) : Promise.resolve([] as SuperBomFamilyEntity[]),
      featureRead && productIds.length ? manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(actor.scope, { caseId, ...productScope }) }) : Promise.resolve([] as ProductRequirementGapEntity[]),
      !read || ['materials', 'bom', 'validation'].includes(read.tab) ? manager.getRepository(MaterialCreationRequestEntity).find({ where: scopedWhere<MaterialCreationRequestEntity>(actor.scope, { caseId, ...productScope }) }) : Promise.resolve([] as MaterialCreationRequestEntity[])
    ])
    if (read?.tab === 'changes' && productIds.length) artifacts.push(...await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId, ...productScope, kind: In(['plan_review', 'component_change']) }), order: { createdAt: 'ASC' } }))
    const historyIds = historyPage ? new Set(artifacts.map(artifact => artifact.id)) : undefined
    if (historyPage) {
      const contextIds = products.flatMap(product => product.artifacts.context ? [product.artifacts.context] : []).filter(id => !historyIds!.has(id))
      if (contextIds.length) artifacts.push(...await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(actor.scope, { caseId, ...productScope, id: In(contextIds) }) }))
    }
    products.sort((a, b) => compareLineNo(a.lineNo, b.lineNo) || a.lineNo.localeCompare(b.lineNo) || a.id.localeCompare(b.id))
    const conflictExperiences: z.infer<typeof studioRuntimeSchema>['conflictExperiences'] = []
    const coverage: z.infer<typeof studioRuntimeSchema>['coverage'] = []
    const unresolvedClarifications = new Set<string>()
    const boundContexts: z.infer<typeof studioRuntimeSchema>['boundContexts'] = []
    const productViews: StudioProduct[] = []; const runtimeProducts: z.infer<typeof studioRuntimeSchema>['products'] = []
    const contextCache = new Map<string, StudioContextProjection>()
    for (const product of products) {
      const observations = read && ['sources', 'products', 'bom', 'materials', 'validation'].includes(read.tab) ? [] : [...new Set(product.observations.map(o => o.featureKey))].flatMap(key => distinctFeatureValues(product.observations, key))
      const own = artifacts.filter((item) => item.productLineId === product.id)
      const payload = (id?: string) => own.find((item) => item.id === id)?.payload
      const contextPayload = payload(product.artifacts.context)
      const contextProjection = contextPayload && product.artifacts.context ? parsedStudioContext(contextPayload, contextCache, product.artifacts.context) : undefined
      const context = contextProjection?.context
      const model = contextProjection?.model
      if (context) boundContexts.push({ productLineId: product.id, versionId: context.versionId, label: `${families.find(f => f.id === context.familyId)?.name ?? 'Super BOM'} · ${context.version}` })
      const modelIssue = context && !model ? '当前产品绑定旧版或无效的超级 BOM，请在成品特征中重新绑定已发布的 V2 模型。历史资料与记录保留。' : null
      if (model && context?.evolution) { const evolution = documentEvolutionContextSchema.parse(context.evolution); for (const binding of evolution.bindings) { const feature = getSuperBomFeatures(model).find((item) => item.key === binding.featureKey); if (feature) { const definition = model.featureDefinitions.find(item => item.key === feature.definitionRef); if (definition) definition.aliases = [...new Set([...definition.aliases, binding.sourceAttributeCode])] } } }
      if (featureRead && model && context && ['Agent_BomEngineer', 'Agent_LifecycleOrchestrator'].includes(actor.agentKey)) {
        const experience = await this.conflicts.list(actor, caseId, product.id)
        conflictExperiences.push(...experience.map(row => ({ ...row, productLineId: product.id, receiptId: row.receipt?.receiptId ?? null })))
      }

      const searchPayload = payload(product.artifacts.matchSearch); const search = searchPayload ? engineeringMatchSchema.parse(searchPayload) : undefined
      const matchPayload = payload(product.artifacts.match); const match = matchPayload ? engineeringMatchSchema.parse(matchPayload) : undefined
      const planArtifact = own.find(item => item.kind === 'plan' && item.id === product.artifacts.plan)
      const savedPlan = planArtifact && engineeringPlanSchema.parse(planArtifact.payload)
      const effectivePlan = savedPlan && model ? effectiveDocumentPlan(model, savedPlan) : savedPlan
      // Keep operations and component details on the review page. A BOM step only needs the decision.
      const plan = bomStep ? undefined : effectivePlan
      const bomPayload = payload(product.artifacts.bom); const bom = bomPayload ? engineeringBomSchema.parse(bomPayload) : undefined
      const reusablePlanId = planArtifact && effectivePlan && isReusablePlan(effectivePlan)
        && product.artifacts.match && planArtifact.inputArtifacts?.match === product.artifacts.match
        && (!bom || bom.planId === planArtifact.id) ? planArtifact.id : undefined
      const validationPayload = payload(product.artifacts.validation)
      const validationIssues = validationPayload ? z.object({ issues: z.array(z.string()) }).parse(validationPayload).issues : undefined
      const materialRequests = requests.filter((item) => item.productLineId === product.id && item.technicalBomId === bom?.technicalBomId)
      const discovery = sourceRead && product.artifacts.context ? projectSourceCoverage(product, snapshots, own, requirementGaps, sources) : undefined
      if (discovery) { const { pending: _pending, ...summary } = discovery; coverage.push(summary) }
      for (const gap of requirementGaps.filter(g => g.productLineId === product.id && g.input.category === 'clarification')) {
        let resolved = false
        try { resolved = await clarificationResolved({ manager, caseEntity, documentCase, product, actor }, gap) } catch { /* A changed source keeps the requirement open. */ }
        if (!resolved) unresolvedClarifications.add(gap.id)
      }
      const confirmationIssues = [...(featureRead ? conflictRequirementIssues(product, requirementGaps, own) : []), ...(discovery && product.phase === 'features_draft' ? sourceCoverageIssues(discovery) : [])]
      const effectiveBlockers = [...new Set([...(modelIssue ? [modelIssue] : []), ...product.blockers.filter(b => !b.startsWith('source_requirement_coverage_missing:')), ...confirmationIssues])]
      const selected = match?.candidates.find((item) => item.id === match.selectedRootId)
      const nextTab = modelIssue ? 'features' : !documentCase.productsConfirmed ? 'products' : phaseTab[product.phase]
      const preview = plan && match ? previewDocumentPlan(match.lines, plan) : undefined
      const treeInputs = { reference: match && product.artifacts.match ? { artifactId: product.artifacts.match, ...(plan && product.artifacts.plan ? { planArtifactId: product.artifacts.plan } : {}) } : undefined,
        proposed: preview && product.artifacts.plan ? { artifactId: product.artifacts.plan } : undefined,
        bom: bom && product.artifacts.bom ? { artifactId: product.artifacts.bom } : undefined }
      const treePages: Partial<Record<keyof typeof treeInputs, StudioTreePage>> = read && ['matching', 'changes', 'bom', 'materials', 'validation'].includes(read.tab) ? Object.fromEntries(await Promise.all(Object.entries(treeInputs).flatMap(([key, input]) => input
        ? [this.readTreePage(actor, caseId, { productLineId: product.id, ...input }, own).then(page => [key, page] as const)] : []))) : {}
      const tree = (key: keyof typeof treeInputs, lines: EngineeringLine[]) => treePages[key]?.nodes ?? studioTree(lines)
      productViews.push({ id: product.id, caseId, lineNo: product.lineNo, name: text(product.input.name, product.input.name), model: product.input.model, equipmentTag: product.input.equipmentTag, orderQuantity: product.input.orderQuantity, unit: product.input.unit, revision: product.revision, sourceEvidence: product.input.sourceReferences.map(studioEvidence), sourceIds: [...new Set(product.input.sourceReferences.map((item) => item.sourceId))], sourceLineReferences: product.input.sourceReferences.map((item) => item.chunkId), masterDataContextId: product.artifacts.context ?? null, baselineId: product.artifacts.features ?? null, featureSnapshotId: product.artifacts.features ?? null, pbomSelectionId: product.artifacts.match ?? null, bomChangePlanId: product.artifacts.plan ?? null, technicalBomId: bom?.technicalBomId ?? null, outcome: product.phase === 'reused' ? 'reused' : product.phase === 'locked' ? 'locked' : effectiveBlockers.length && product.phase !== 'bom_draft' ? 'blocked' : plan?.operations.length ? 'change' : 'pending', nextTab, featureGroups: projectStudioFeatureGroups(model, observations, confirmationIssues), referenceBom: selected ? `${selected.code} / ${selected.version}` : '', features: observations.map((item) => ({ key: item.featureKey, name: text((model ? getSuperBomFeatures(model) : []).find((definition) => definition.key === item.featureKey)?.name ?? item.featureKey, item.featureKey), value: typeof item.value === 'string' ? item.value : JSON.stringify(item.value), unit: item.unit ?? '', confidence: item.confidence, ...(item.derivation ? { derivation: item.derivation } : {}), status: product.artifacts.features || item.humanReview ? 'confirmed' : 'review', evidence: item.evidence[0] ? studioEvidence(item.evidence[0]) : undefined })), matchRetrieval: (search ?? match)?.retrieval, candidates: (search ?? match)?.candidates.slice(0, 10).map(item => projectMatchCandidate(item, item.snapshot && item.snapshot.rootContentHash !== match?.rootContentHash ? null : match?.selectedRootId ?? null)) ?? [], operations: plan?.operations.map((item) => ({ ...projectPlanOperation(item), evidence: item.evidence[0] ? studioEvidence(item.evidence[0]) : undefined })) ?? [], referenceTree: tree('reference', match?.lines ?? []), proposedTree: preview ? tree('proposed', preview.lines) : [], previewOmitted: preview?.omitted ?? [], bom: tree('bom', bom?.lines ?? []), ...(read ? { trees: { ...(match && product.artifacts.match ? { reference: { artifactId: product.artifacts.match, ...(plan && product.artifacts.plan ? { planArtifactId: product.artifacts.plan } : {}), total: match?.lines.length ?? 0, globalIssues: treePages.reference?.globalIssues ?? [] } } : {}), ...(product.artifacts.plan && preview ? { proposed: { artifactId: product.artifacts.plan, total: preview.lines.length, globalIssues: treePages.proposed?.globalIssues ?? [] } } : {}), ...(bom && product.artifacts.bom ? { bom: { artifactId: product.artifacts.bom, total: bom?.lines.length ?? 0, globalIssues: treePages.bom?.globalIssues ?? [] } } : {}) } } : {}), materials: materialRequests.map((item) => ({ id: item.id, name: text(item.proposedName, item.proposedName), status: item.status === 'coded' ? 'resolved' : 'pending' })), checks: product.artifacts.validation ? [{ key: 'structure', label: text('结构、物料与版本校验', 'Structure, materials and revision validation'), passed: ['validated', 'locked'].includes(product.phase), issues: validationIssues }] : [], blockers: effectiveBlockers.map((item) => text(item, item)), history: own.filter(item => !historyIds || historyIds.has(item.id)).map((item) => ({ id: item.id, title: text(item.kind, item.kind), revision: `R${item.revision} · ${item.createdAt.toISOString()}` })) })
      runtimeProducts.push({
        reusablePlanId,
        fieldSearchReports: fieldSearchReports(product, own), componentInvestigations: model ? componentInvestigations(model, observations, match?.lines) : [], componentChanges: plan?.componentChanges ?? [...new Map(own.filter(a => a.kind === 'component_change' && a.inputArtifacts.context === product.artifacts.context).map(a => componentChangeRecordSchema.parse(a.payload)).filter(c => c.matchId === product.artifacts.match && c.featuresId === product.artifacts.features).map(c => [c.id, c])).values()], featureInvestigations: own.filter(a => a.kind === 'feature_investigation').map(a => { const record = featureInvestigationRecordSchema.parse(a.payload); return { ...record, id: a.id, createdAt: a.createdAt.toISOString(), current: record.productRevision === product.revision && record.contextId === product.artifacts.context && record.sourceHash === documentHash(product.input.sourceReferences) && record.sources.every(ref => sources.some(s => s.id === ref.sourceId && s.snapshotRevision === ref.revision)) } }), investigationTasks: own.filter(a => a.kind === 'feature_investigation_task').map(a => featureInvestigationTaskSchema.parse(a.payload)), id: product.id, revision: product.revision, phase: product.phase, input: product.input, artifacts: product.artifacts, observations, changeIntents: product.changeIntents, planReviews: currentPlanReviews(own.filter(a => a.kind === 'plan_review').sort((a,b) => a.revision - b.revision).map(a => planReviewRecordSchema.parse({ ...a.payload, id: a.id })), product.artifacts), planObjectComparisons: selected?.objectComparisons ?? [], planReferenceFeatures: match ? matchReferenceFeatures(match) : [], extractionComplete: product.extractionComplete && confirmationIssues.length === 0, featuresConfirmedAt: own.find(a => a.kind === 'features' && a.id === product.artifacts.features)?.createdAt?.toISOString(), featureReviews: own.filter(a => a.kind === 'feature_review').map(a => { const record = featureReviewRecordSchema.parse(a.payload); return { ...record, id: a.id, current: !own.some(reset => reset.kind === 'feature_reset' && reset.createdAt.getTime() >= a.createdAt.getTime()) && currentFeatureReview(record, a.id, product) && !own.some(later => later.kind === 'feature_review' && later.revision > a.revision && later.payload['featureKey'] === record.featureKey) } }), ...terminologyProfile(model?.terminology), featureContract: (model ? documentRequirementFeatures(model) : []).map(documentFeatureContract) ?? [], modelChangeFeatures: model ? getSuperBomFeatures(model).map(feature => { const assignment = model.featureAssignments.find(item => item.key === feature.key)!; return { ...feature, ...assignment, valueConstraint: assignment.valueConstraint } }) : [], normalizationPolicy: model && context?.evolution ? documentEvolutionContextSchema.parse(context.evolution).normalization : null, materialRequests: materialRequests.map((item) => ({ id: item.id, name: item.proposedName, status: item.status, ...(item.materialNo ? { materialNo: item.materialNo } : {}) })) })
    }
    const sourceViews = sources.map((source) => {
      const snapshot = snapshots.find((item) => item.sourceId === source.id && item.sourceRevision === source.snapshotRevision)?.snapshot
      const pages = [...new Set(snapshot?.chunks.map((item) => item.page ?? 1) ?? [])]
      return { id: source.id, revision: source.snapshotRevision ?? undefined, ...(source.knowledgeDocumentId && (!actor.readOnly || actor.previewFiles) ? { originalFile: { revision: source.snapshotRevision ?? 'unprocessed', fileKey: JSON.stringify({ sourceId: source.id, revision: source.snapshotRevision ?? 'unprocessed' }) } } : {}), name: text(source.name, source.name), sourceType: source.sourceType, processMessage: source.status === 'failed' ? source.processMessage?.slice(0, 500) : undefined, status: ['recognized', 'reviewed'].includes(source.status) ? 'ready' : 'review', pages: pages.length, excerpts: [], previewPages: read ? [] : pages.map((page) => ({ number: page, label: snapshot!.chunks.some((chunk) => chunk.page !== undefined) ? text(`第 ${page} 页`, `Page ${page}`) : text('解析正文（无原始页码）', 'Extracted text (unpaginated)'), blocks: snapshot!.chunks.filter((chunk) => (chunk.page ?? 1) === page).map((chunk) => ({ id: chunk.id, kind: 'paragraph', text: text(chunk.text, chunk.text) })) })) }
    })
    let evolution = featureRead ? await this.evolution.get(actor.scope, caseId, true, read?.productLineId) : { gaps: [], requests: [], adoptions: [], dispatches: [] }
    const latestRequirements = new Map<string, string>()
    for (const gap of [...evolution.gaps].reverse()) {
      const product = products.find(item => item.id === gap.productLineId)
      const contextArtifact = product ? artifacts.find(item => item.id === product.artifacts.context && item.productLineId === product.id && item.kind === 'context') : undefined
      const parsed = contextArtifact ? parsedStudioContext(contextArtifact.payload, contextCache, contextArtifact.id) : undefined
      const record = requirementGaps.find(row => row.id === gap.id)
      if (unresolvedClarifications.has(gap.id)) gap.status = 'open'
      gap.historical = Boolean(product && record && historicalConflictRequirement(record, product))
      gap.optionalAbsence = Boolean(parsed?.model && optionalFeatureAbsence(parsed.model, gap.input))
      const identity = `${gap.productLineId}:${requirementIdentity(gap.input)}`
      if (!['adopted', 'dismissed', 'resolved'].includes(gap.status)) {
        gap.supersededById = latestRequirements.get(identity)
        if (!gap.supersededById) latestRequirements.set(identity, gap.id)
      }
      gap.advisory = Boolean(product && parsed?.model && advisoryEnumRequirement(parsed.model, gap.input, product.observations))
    }
    evolution = projectRequirementGroups(evolution, requirementGaps)
    const permissions = actor.readOnly ? [] : Object.keys(DOCUMENT_ACTION_SCHEMAS).filter((key) => { try { assertDocumentAuthority(actor, key); return true } catch { return false } })
    const productWorkflows = productWorkflowsForKind(kind).map((entry) => ({ key: entry.key, label: entry.label, description: entry.description, recommended: Boolean(entry.recommended) }))
    const identificationSources = sources.map(source => ({ id: source.id, name: source.name, status: source.status, sourceType: source.sourceType, revision: source.snapshotRevision ?? undefined, chunks: snapshots.find(s => s.sourceId === source.id && s.sourceRevision === source.snapshotRevision)?.snapshot.chunks ?? [] }))
    const productCoverage = read ? read.tab === 'products' ? (await loadProductIdentification(manager, actor.scope, documentCase)).summary : null : identifyProductScope({ kind, sources: identificationSources, products, scopeReview: documentCase.productScopeReview }).summary
    const intake = await manager.getRepository(ProductIntakeTaskEntity).findOneBy(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId }))
    for (const product of runtimeProducts) {
      const rows = product.input.rawExtraction?.rows ?? []
      const row = rows.length === 1 ? intake?.state.rows?.[rows[0].rowId] : undefined
      if (row && row.sourceRevision === rows[0].sourceRevision) product.intakeRowRevision = row.revision
    }
    const progress = read?.progress ?? documentCaseProgress(documentCase, products, sources.length)
    const productIntake = intake ? { status: intake.status, reason: intake.reason ?? null, attempt: intake.state.attempt } : null
    const actions = actor.readOnly ? Object.keys(DOCUMENT_ACTION_SCHEMAS).map((key) => ({ key, available: false, reason: 'read_only' })) : permissions.map((key) => ({ key, available: true, reason: '' }))
    return { ...(read ? { readScope: { tab: read.tab, productLineId: read.productLineId, page: read.page ?? 1, pageSize: 20 as const, total: read.total, sourceTextLoaded: false as const, ...(historyPage ? { history: historyPage } : {}) } } : {}), item: studioSnapshotSchema.parse({ mode: 'live', blueprint: { ...findDocumentBlueprint(caseEntity.flowTemplateKey, caseEntity.flowTemplateVersion)!, releaseStage: 'active' }, case: { id: caseId, caseNo: caseEntity.caseNo, title: text(caseEntity.title, caseEntity.title), revision: documentCase.revision, status: progress.status, progress }, sources: sourceViews, products: productViews, actions }), runtime: studioRuntimeSchema.parse({ canReviewEvolution: actor.readOnly ? false : canManageMasterData(), productCoverage, productIntake, boundContexts, conflictExperiences, coverage, evolution, productWorkflows, productsConfirmed: documentCase.productsConfirmed, caseRevision: caseEntity.revision, completed: progress.status === 'completed', products: runtimeProducts, sources: sources.map((source) => ({ id: source.id, name: source.name, status: source.status, processMessage: source.status === 'failed' ? source.processMessage?.slice(0, 500) : undefined, sourceType: source.sourceType, revision: source.snapshotRevision ?? undefined, evidenceKind: snapshots.find(item => item.sourceId === source.id && item.sourceRevision === source.snapshotRevision)?.snapshot.evidence?.kind, chunks: read ? [] : snapshots.find((item) => item.sourceId === source.id && item.sourceRevision === source.snapshotRevision)?.snapshot.chunks ?? [] })), contexts: actor.readOnly ? [] : contexts.filter((context) => isListedSuperBomModel(context.model)).map((context) => ({ id: context.id, label: `${families.find((family) => family.id === context.familyId)?.name ?? 'Super BOM'} · ${context.version}` })), cases: read || actor.readOnly ? [] : await this.catalog(actor, kind, caseId), permissions }) }
  }
}
