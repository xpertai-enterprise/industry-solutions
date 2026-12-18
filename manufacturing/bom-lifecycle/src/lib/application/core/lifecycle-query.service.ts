import { LifecycleCustomerEntity } from '../../infrastructure/entities/lifecycle-customer.entity'
import { loadProductIdentification } from '../../document-bom/runtime/product-identification-store'
import { findDocumentBlueprint } from '../../document-bom/blueprints'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity } from '../../document-bom/runtime/document-bom.entities'
import { projectDocumentProducts } from '../../document-bom/runtime/document-flow-projection'
import { loadDocumentFlowArtifacts } from '../../document-bom/runtime/document-flow-read'
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, ILike, In } from 'typeorm'
import { validateRequirementBaseline } from '../../domain/policies'
import {
  projectRequirementExtractionContractForReview,
  requirementContractFieldAppliesToScope,
  UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE
} from '../../domain/requirement-extraction'
import { unresolvedExtractionBlockingIssues } from '../../domain/requirement-extraction-blockers'
import {
  buildRequirementFieldDiagnostics,
  currentRequirementsForRun,
  historicalRequirementsForRun
} from '../../domain/requirement-run-projection'
import type { ConfidenceBand, JsonObject, LifecycleScope, RequirementFact, RequirementStatus, RiskLevel } from '../../domain/types'
import {
  CaseFeatureSnapshotEntity,
  CaseMasterDataContextEntity,
  CustomerKnowledgeFolderEntity,
  ConfigurationProjectionEntity,
  LifecycleCaseEntity,
  ContractPackageEntity,
  LearningEventEntity,
  LifecycleSourceDocumentEntity,
  MaterialCreationRequestEntity,
  ProductionReleaseEntity,
  QuotationRevisionEntity,
  RequirementBaselineEntity,
  RequirementExtractionContractEntity,
  RequirementExtractionSourceEntity,
  RequirementItemEntity,
  RequirementObservationEntity,
  TechnicalBomLineEntity,
  TechnicalBomRevisionEntity,
  TechnicalNoticeRevisionEntity
} from '../../infrastructure/entities'
import { contextView } from '../nodes/master-data-context/case-master-data-context.service'
import { snapshotView } from '../nodes/pbom-selection/case-feature-snapshot.service'
import { scopedWhere } from './scope'
import { findActiveExtractionRun } from '../nodes/requirement-baseline/requirement-extraction-run-selection'
import { FlowCaseProjectionService } from '../flow/flow-case-projection.service'
import { SalesInquiryQueryService } from '../../sales-inquiry/application/sales-inquiry-query.service'
import {
  BomChangePlanEntity,
  TechnicalNoticeInterpretationEntity
} from '../../technical-notice/infrastructure/technical-notice.entities'

export interface RequirementListFilters {
  status?: RequirementStatus
  confidenceBand?: ConfidenceBand
  riskLevel?: RiskLevel
  category?: string
  sourceDocumentId?: string
}

@Injectable()
export class LifecycleQueryService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly flowProjection: FlowCaseProjectionService,
    private readonly salesInquiryQuery: SalesInquiryQueryService
  ) {}

  async getCaseSummary(caseId: string, scope: LifecycleScope, manager = this.dataSource.manager) {
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({ where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId }) })
    if (!caseEntity) return undefined
    const summaryBaseline = caseEntity.baselineId ? await manager.getRepository(RequirementBaselineEntity).findOne({
      where: scopedWhere<RequirementBaselineEntity>(scope, { id: caseEntity.baselineId, caseId })
    }) : undefined
    const summaryExtractionRun = summaryBaseline ? await findActiveExtractionRun(manager, summaryBaseline, scope) : undefined
    const [sourceCount, technicalNoticeSourceCount, requirementCount, bomLineCount, openMaterialRequestCount, totalMaterialRequestCount] = await Promise.all([
      manager.getRepository(LifecycleSourceDocumentEntity).count({ where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId }) }),
      manager.getRepository(LifecycleSourceDocumentEntity).count({ where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId, sourceType: 'technical_notice' }) }),
      caseEntity.baselineId
        ? Promise.all([
            manager.getRepository(RequirementItemEntity).find({
              where: scopedWhere<RequirementItemEntity>(scope, { caseId, baselineId: caseEntity.baselineId })
            }),
            Promise.resolve(summaryExtractionRun)
          ]).then(([items, extractionRun]) => currentRequirementsForRun(items, extractionRun?.id).length)
        : Promise.resolve(0),
      caseEntity.technicalBomId
        ? manager.getRepository(TechnicalBomLineEntity).count({
            where: scopedWhere<TechnicalBomLineEntity>(scope, { caseId, technicalBomId: caseEntity.technicalBomId, status: 'active' })
          })
        : Promise.resolve(0),
      manager.getRepository(MaterialCreationRequestEntity).count({
        where: scopedWhere<MaterialCreationRequestEntity>(scope, { caseId, status: In(['draft', 'submitted', 'approved', 'rejected']) })
      }),
      manager.getRepository(MaterialCreationRequestEntity).count({ where: scopedWhere<MaterialCreationRequestEntity>(scope, { caseId }) })
    ])
    return {
      id: caseEntity.id,
      caseNo: caseEntity.caseNo,
      title: caseEntity.title,
      caseType: caseEntity.caseType,
      customerCode: caseEntity.customerCode ?? null,
      productFamily: caseEntity.productFamily ?? null,
      stage: caseEntity.stage,
      flowTemplateKey: caseEntity.flowTemplateKey,
      flowTemplateVersion: caseEntity.flowTemplateVersion,
      flowRouteRevision: caseEntity.flowRouteRevision ?? 0,
      flowDecisions: caseEntity.flowDecisions ?? {},
      status: caseEntity.status,
      revision: caseEntity.revision,
      references: {
        baselineId: caseEntity.baselineId,
        selectedPbomRootId: caseEntity.selectedPbomRootId,
        pbomMatchRunId: caseEntity.pbomMatchRunId,
        pbomSelectionId: caseEntity.pbomSelectionId,
        technicalBomId: caseEntity.technicalBomId,
        quotationId: caseEntity.quotationId,
        contractId: caseEntity.contractId,
        productionReleaseId: caseEntity.productionReleaseId,
        technicalNoticeId: caseEntity.technicalNoticeId
      },
      counts: { sourceCount, technicalNoticeSourceCount, requirementCount, bomLineCount, openMaterialRequestCount, totalMaterialRequestCount },
      baseline: summaryBaseline ? { id: summaryBaseline.id, revision: summaryBaseline.revision, status: summaryBaseline.status } : null,
      blockers: caseEntity.blockers,
      versionBundle: caseEntity.versionBundle
    }
  }

  async listCases(scope: LifecycleScope, page: number, pageSize: number, search?: string, availableCaseIds?: string[]) {
    const availability = availableCaseIds ? { id: In(availableCaseIds) } : {}
    const where = search
      ? [
          scopedWhere<LifecycleCaseEntity>(scope, { ...availability, caseNo: ILike(`%${search}%`) }),
          scopedWhere<LifecycleCaseEntity>(scope, { ...availability, title: ILike(`%${search}%`) })
        ]
      : scopedWhere<LifecycleCaseEntity>(scope, availability)
    const [entities, total] = await this.dataSource.manager.getRepository(LifecycleCaseEntity).findAndCount({
      where,
      order: { updatedAt: 'DESC', id: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize
    })
    return table('cases', entities.map((entity) => ({
      id: entity.id,
      caseNo: entity.caseNo,
      title: entity.title,
      caseType: entity.caseType,
      customerCode: entity.customerCode ?? null,
      productFamily: entity.productFamily ?? null,
      stage: entity.stage,
      flowTemplateKey: entity.flowTemplateKey,
      flowTemplateVersion: entity.flowTemplateVersion,
      status: entity.status,
      revision: entity.revision,
      updatedAt: entity.updatedAt.toISOString()
    })), total, page, pageSize)
  }

  async listCustomerProjectOptions(scope: LifecycleScope) {
    const manager = this.dataSource.manager
    const [cases, customerFolders, customers] = await Promise.all([
      manager.getRepository(LifecycleCaseEntity).find({
        where: scopedWhere<LifecycleCaseEntity>(scope, {}),
        select: { customerCode: true, updatedAt: true },
        order: { updatedAt: 'DESC' }
      }),
      manager.getRepository(CustomerKnowledgeFolderEntity).find({
        where: scopedWhere<CustomerKnowledgeFolderEntity>(scope, {}),
        select: { customerCode: true, updatedAt: true },
        order: { updatedAt: 'DESC' }
      }),
      manager.getRepository(LifecycleCustomerEntity).find({ where: scopedWhere<LifecycleCustomerEntity>(scope, {}), select: { customerCode: true, updatedAt: true } })
    ])
    const options = new Map<string, { value: string; caseCount: number; hasKnowledgeFolder: boolean; lastUsedAt?: string }>()
    for (const customer of customers) {
      options.set(customer.customerCode, { value: customer.customerCode, caseCount: 0, hasKnowledgeFolder: false, lastUsedAt: customer.updatedAt?.toISOString() })
    }
    for (const entity of cases) {
      const value = entity.customerCode?.trim()
      if (!value) continue
      const current = options.get(value) ?? { value, caseCount: 0, hasKnowledgeFolder: false }
      current.caseCount += 1
      const updatedAt = entity.updatedAt?.toISOString()
      if (updatedAt && (!current.lastUsedAt || updatedAt > current.lastUsedAt)) current.lastUsedAt = updatedAt
      options.set(value, current)
    }
    for (const folder of customerFolders) {
      const value = folder.customerCode?.trim()
      if (!value) continue
      const current = options.get(value) ?? { value, caseCount: 0, hasKnowledgeFolder: false }
      current.hasKnowledgeFolder = true
      const updatedAt = folder.updatedAt?.toISOString()
      if (updatedAt && (!current.lastUsedAt || updatedAt > current.lastUsedAt)) current.lastUsedAt = updatedAt
      options.set(value, current)
    }
    return [...options.values()]
      .sort((left, right) => (right.lastUsedAt ?? '').localeCompare(left.lastUsedAt ?? '') || left.value.localeCompare(right.value))
      .map((option) => ({
        ...option,
        label: option.value,
        source: option.hasKnowledgeFolder ? 'knowledge_governance' : option.caseCount ? 'existing_case' : 'customer_registry'
      }))
  }

  async getCaseOverview(caseId: string, scope: LifecycleScope, manager = this.dataSource.manager) {
    const summary = await this.getCaseSummary(caseId, scope, manager)
    if (!summary) return undefined
    const documentBlueprint = findDocumentBlueprint(summary.flowTemplateKey, summary.flowTemplateVersion)
    if (documentBlueprint && ['contract', 'sales_order'].includes(documentBlueprint.kind)) {
      const document = await manager.getRepository(DocumentBomCaseEntity).findOne({ where: scopedWhere<DocumentBomCaseEntity>(scope, { caseId }) })
      const [products, sources, requests] = document ? await Promise.all([
        manager.getRepository(LifecycleCaseProductEntity).find({
          where: scopedWhere<LifecycleCaseProductEntity>(scope, { caseId }),
          select: ['id', 'lineNo', 'input', 'sourceRowId', 'phase', 'artifacts', 'extractionComplete', 'blockers'], order: { id: 'ASC' }
        }),
        manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId }), select: ['id', 'status'] }),
        manager.getRepository(MaterialCreationRequestEntity).find({ where: scopedWhere<MaterialCreationRequestEntity>(scope, { caseId }), select: ['id', 'productLineId', 'technicalBomId', 'status'] })
      ]) : [[], [], []]
      const artifacts = document ? await loadDocumentFlowArtifacts(manager, scope, caseId, products) : []
      // Unconfirmed source coverage remains authoritative; a row count alone must not enable confirmation.
      const coverage = document && !document.productsConfirmed ? (await loadProductIdentification(manager, scope, document, products)).summary : undefined
      const overview = { ...summary,
        documentBom: document ? projectDocumentProducts(document, products, sources, requests, artifacts, coverage, !!documentBlueprint.pipelineLayout) : null,
        salesInquiry: null, masterDataContext: null, featureSnapshot: null, technicalNoticeInterpretation: null,
        configurationProjection: null, bomChangePlan: null,
        artifacts: { technicalBom: null, quotation: null, contract: null, production: null, notice: null }
      }
      return { ...overview, flow: this.flowProjection.project(overview) }
    }
    const [technicalBom, quotation, contract, production, notice, masterDataContext, featureSnapshot, configurationProjection, technicalNoticeInterpretation, bomChangePlan] = await Promise.all([
      summary.references.technicalBomId
        ? manager.getRepository(TechnicalBomRevisionEntity).findOne({ where: scopedWhere<TechnicalBomRevisionEntity>(scope, { id: summary.references.technicalBomId, caseId }) })
        : undefined,
      summary.references.quotationId
        ? manager.getRepository(QuotationRevisionEntity).findOne({ where: scopedWhere<QuotationRevisionEntity>(scope, { id: summary.references.quotationId, caseId }) })
        : undefined,
      summary.references.contractId
        ? manager.getRepository(ContractPackageEntity).findOne({ where: scopedWhere<ContractPackageEntity>(scope, { id: summary.references.contractId, caseId }) })
        : undefined,
      summary.references.productionReleaseId
        ? manager.getRepository(ProductionReleaseEntity).findOne({ where: scopedWhere<ProductionReleaseEntity>(scope, { id: summary.references.productionReleaseId, caseId }) })
        : undefined,
      summary.references.technicalNoticeId
        ? manager.getRepository(TechnicalNoticeRevisionEntity).findOne({ where: scopedWhere<TechnicalNoticeRevisionEntity>(scope, { id: summary.references.technicalNoticeId, caseId }) })
        : undefined,
      manager.getRepository(CaseMasterDataContextEntity).findOne({
        where: scopedWhere<CaseMasterDataContextEntity>(scope, { caseId, current: true }),
        order: { revision: 'DESC' }
      }),
      manager.getRepository(CaseFeatureSnapshotEntity).findOne({
        where: scopedWhere<CaseFeatureSnapshotEntity>(scope, { caseId }),
        order: { revision: 'DESC' }
      }),
      manager.getRepository(ConfigurationProjectionEntity).findOne({
        where: scopedWhere<ConfigurationProjectionEntity>(scope, { caseId, current: true }),
        order: { revision: 'DESC' }
      }),
      manager.getRepository(TechnicalNoticeInterpretationEntity).findOne({
        where: scopedWhere<TechnicalNoticeInterpretationEntity>(scope, { caseId, current: true }),
        order: { revision: 'DESC' }
      }),
      manager.getRepository(BomChangePlanEntity).findOne({
        where: scopedWhere<BomChangePlanEntity>(scope, { caseId, current: true }),
        order: { revision: 'DESC' }
      })
    ])
    const blueprint = findDocumentBlueprint(summary.flowTemplateKey, summary.flowTemplateVersion)
    const documentCase = blueprint
      ? await manager.getRepository(DocumentBomCaseEntity).findOne({ where: scopedWhere<DocumentBomCaseEntity>(scope, { caseId }) }) : null
    const documentBom = documentCase ? projectDocumentProducts(documentCase,
      await manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(scope, { caseId }) }),
      await manager.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId }) }),
      await manager.getRepository(MaterialCreationRequestEntity).find({ where: scopedWhere<MaterialCreationRequestEntity>(scope, { caseId }) }),
      await manager.getRepository(DocumentBomArtifactEntity).find({ where: scopedWhere<DocumentBomArtifactEntity>(scope, blueprint?.pipelineLayout ? { caseId, kind: In(['plan', 'reuse', 'match_search', 'validation', 'bom']) } : { caseId, kind: 'bom' }) }),
      (await loadProductIdentification(manager, scope, documentCase)).summary, !!blueprint?.pipelineLayout) : null
    const overview = {
      documentBom,
      ...summary,
      salesInquiry: summary.caseType === 'sales_inquiry' ? await this.salesInquiryQuery.getOverview(caseId, scope, manager) : null,
      masterDataContext: masterDataContext ? contextView(masterDataContext) : null,
      featureSnapshot: featureSnapshot ? snapshotView(featureSnapshot) : null,
      technicalNoticeInterpretation: technicalNoticeInterpretation ? {
        id: technicalNoticeInterpretation.id,
        revision: technicalNoticeInterpretation.revision,
        status: technicalNoticeInterpretation.status,
        contractFeatureCount: technicalNoticeInterpretation.contractSnapshot.featureContracts.length,
        blockerCount: technicalNoticeInterpretation.blockerCount,
        featureCount: technicalNoticeInterpretation.featureCount,
        clauseCount: technicalNoticeInterpretation.clauseCount,
        nonBomCount: technicalNoticeInterpretation.nonBomCount
      } : null,
      configurationProjection: configurationProjection ? {
        id: configurationProjection.id,
        revision: configurationProjection.revision,
        status: configurationProjection.status,
        differenceCount: configurationProjection.differenceCount,
        pendingCount: configurationProjection.pendingCount,
        blockerCount: configurationProjection.blockerCount,
        newMaterialCount: configurationProjection.newMaterialCount
      } : null,
      bomChangePlan: bomChangePlan ? {
        id: bomChangePlan.id,
        revision: bomChangePlan.revision,
        status: bomChangePlan.status,
        operationCount: bomChangePlan.operationCount,
        conflictCount: bomChangePlan.conflictCount,
        newMaterialCount: bomChangePlan.newMaterialCount,
        contentHash: bomChangePlan.contentHash
      } : null,
      artifacts: {
        technicalBom: technicalBom ? { id: technicalBom.id, revision: technicalBom.revision, status: technicalBom.status, issueCount: technicalBom.validationIssues.length } : null,
        quotation: quotation ? { id: quotation.id, revision: quotation.revision, status: quotation.status, currency: quotation.currency, totalAmount: quotation.totalAmount ?? null } : null,
        contract: contract ? { id: contract.id, revision: contract.revision, status: contract.status, externalContractId: contract.externalContractId ?? null } : null,
        production: production ? { id: production.id, status: production.status, externalProductionId: production.externalProductionId ?? null } : null,
        notice: notice ? { id: notice.id, revision: notice.revision, status: notice.status, reason: notice.reason } : null
      }
    }
    return { ...overview, flow: this.flowProjection.project(overview) }
  }

  async listSources(caseId: string, scope: LifecycleScope, page: number, pageSize: number) {
    const [entities, total] = await this.dataSource.manager.getRepository(LifecycleSourceDocumentEntity).findAndCount({
      where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId }),
      order: { createdAt: 'DESC', id: 'ASC' }, skip: (page - 1) * pageSize, take: pageSize
    })
    return table('sources', entities.map((entity) => ({
      id: entity.id, name: entity.name, sourceType: entity.sourceType, status: entity.status,
      knowledgebaseId: entity.knowledgebaseId ?? null, knowledgeDocumentId: entity.knowledgeDocumentId ?? null,
      platformStatus: entity.platformStatus ?? null, processingProgress: entity.processingProgress ?? null,
      processMessage: entity.processMessage ?? null, processorType: entity.processorType ?? null,
      snapshotRevision: entity.snapshotRevision ?? null, chunkCount: entity.chunkCount ?? null,
      recognitionProvider: entity.recognitionProvider ?? null, recognitionConfidence: entity.recognitionConfidence ?? null,
      folderId: entity.folderId ?? null, folderPathSnapshot: entity.folderPathSnapshot ?? null,
      createdAt: entity.createdAt.toISOString()
    })), total, page, pageSize)
  }

  async getSourceIdentity(sourceDocumentId: string, caseId: string, scope: LifecycleScope) {
    const entity = await this.dataSource.manager.getRepository(LifecycleSourceDocumentEntity).findOne({
      where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { id: sourceDocumentId, caseId })
    })
    if (!entity?.knowledgebaseId || !entity.knowledgeDocumentId) return undefined
    return {
      id: entity.id,
      caseId: entity.caseId,
      knowledgebaseId: entity.knowledgebaseId,
      knowledgeDocumentId: entity.knowledgeDocumentId
    }
  }

  async listRequirements(
    caseId: string,
    scope: LifecycleScope,
    page: number,
    pageSize: number,
    filters: RequirementListFilters = {},
    search?: string
  ) {
    const caseEntity = await this.dataSource.manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity?.baselineId) return table('requirements', [], 0, page, pageSize)
    const baseline = await this.dataSource.manager.getRepository(RequirementBaselineEntity).findOne({
      where: scopedWhere<RequirementBaselineEntity>(scope, { id: caseEntity.baselineId, caseId })
    })
    const extractionRun = baseline ? await findActiveExtractionRun(this.dataSource.manager, baseline, scope) : undefined
    const query = this.dataSource.manager.getRepository(RequirementItemEntity)
      .createQueryBuilder('requirement')
      .where('requirement.caseId = :caseId', { caseId })
      .andWhere('requirement.baselineId = :baselineId', { baselineId: caseEntity.baselineId })
    if (extractionRun) {
      query.andWhere('(requirement.extractionRunId IS NULL OR requirement.extractionRunId = :extractionRunId OR requirement.status IN (:...durableStatuses))', {
        extractionRunId: extractionRun.id,
        durableStatuses: ['confirmed', 'rejected']
      })
    }
    if (scope.tenantId) query.andWhere('requirement.tenantId = :tenantId', { tenantId: scope.tenantId })
    else query.andWhere('requirement.tenantId IS NULL')
    if (scope.organizationId) query.andWhere('requirement.organizationId = :organizationId', { organizationId: scope.organizationId })
    else query.andWhere('requirement.organizationId IS NULL')
    if (filters.status) query.andWhere('requirement.status = :status', { status: filters.status })
    if (filters.confidenceBand) query.andWhere('requirement.confidenceBand = :confidenceBand', { confidenceBand: filters.confidenceBand })
    if (filters.riskLevel) query.andWhere('requirement.riskLevel = :riskLevel', { riskLevel: filters.riskLevel })
    if (filters.category) query.andWhere('requirement.category = :category', { category: filters.category })
    if (filters.sourceDocumentId) {
      query.andWhere('requirement.evidence @> CAST(:sourceEvidence AS jsonb)', {
        sourceEvidence: JSON.stringify([{ sourceDocumentId: filters.sourceDocumentId }])
      })
    }
    const boundedSearch = search?.trim().slice(0, 120)
    if (boundedSearch) {
      query.andWhere(
        '(requirement.requirementKey ILIKE :requirementSearch OR requirement.category ILIKE :requirementSearch OR CAST(requirement.normalizedValue AS TEXT) ILIKE :requirementSearch)',
        { requirementSearch: `%${boundedSearch}%` }
      )
    }
    const [entities, total] = await query
      .orderBy('requirement.status', 'ASC')
      .addOrderBy('requirement.requirementKey', 'ASC')
      .addOrderBy('requirement.id', 'ASC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()
    return table('requirements', entities.map((entity) => ({
      id: entity.id, requirementKey: entity.requirementKey, scopeId: entity.scopeId, productLineKey: entity.productLineKey ?? null,
      category: entity.category, normalizedValue: entity.normalizedValue,
      unit: entity.unit ?? null, status: entity.status, riskLevel: entity.riskLevel, confidence: entity.confidence ?? null,
      confidenceBand: entity.confidenceBand, confidenceBreakdown: entity.confidenceBreakdown ?? null,
      extractionRunId: entity.extractionRunId ?? null, extractionContractId: entity.extractionContractId ?? null,
      evidenceCount: entity.evidence.length,
      humanEvidenceCount: entity.evidence.filter((evidence) => evidence.sourceType === 'human').length,
      reviewedAt: entity.reviewedAt?.toISOString() ?? null
    })), total, page, pageSize)
  }

  async listRequirementReviewFields(
    caseId: string,
    scope: LifecycleScope,
    page: number,
    pageSize: number,
    search?: string
  ) {
    const manager = this.dataSource.manager
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity?.baselineId) return table('requirement_review_fields', [], 0, page, pageSize)
    const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
      where: scopedWhere<RequirementBaselineEntity>(scope, { id: caseEntity.baselineId, caseId })
    })
    const extractionRun = baseline ? await findActiveExtractionRun(manager, baseline, scope) : undefined
    const [contractEntity, items] = await Promise.all([
      manager.getRepository(RequirementExtractionContractEntity).findOne({
        where: scopedWhere<RequirementExtractionContractEntity>(scope, { caseId, baselineId: caseEntity.baselineId })
      }),
      manager.getRepository(RequirementItemEntity).find({
        where: scopedWhere<RequirementItemEntity>(scope, { caseId, baselineId: caseEntity.baselineId }),
        order: { scopeId: 'ASC', requirementKey: 'ASC', id: 'ASC' }
      })
    ])
    if (!contractEntity) return table('requirement_review_fields', [], 0, page, pageSize)
    const projection = projectRequirementExtractionContractForReview(contractEntity.snapshot)
    if (!projection) return table('requirement_review_fields', [], 0, page, pageSize)
    const contract = projection.snapshot
    const [observations, sourceStates] = extractionRun ? await Promise.all([
      manager.getRepository(RequirementObservationEntity).find({
        where: scopedWhere<RequirementObservationEntity>(scope, { runId: extractionRun.id })
      }),
      manager.getRepository(RequirementExtractionSourceEntity).find({
        where: scopedWhere<RequirementExtractionSourceEntity>(scope, { runId: extractionRun.id })
      })
    ]) : [[], []]
    const currentItems = currentRequirementsForRun(items, extractionRun?.id)
    const historicalItems = historicalRequirementsForRun(items, extractionRun?.id)
    const categoryByCode = new Map(contract.categories.map((category) => [category.code, category]))
    const diagnosticTargets = Array.isArray(extractionRun?.diagnostics?.['blockingIssues'])
      ? extractionRun.diagnostics['blockingIssues'].flatMap((issue) => {
        if (!issue || typeof issue !== 'object' || Array.isArray(issue)) return []
        const target = typeof issue['target'] === 'string' ? issue['target'] : ''
        const field = contract.fields.find((candidate) => target.endsWith(`:${candidate.key}`))
        return field ? [target.slice(0, -field.key.length - 1)] : []
      })
      : []
    const scopeIds = [...new Set([
      ...currentItems.map((item) => item.scopeId || 'case'),
      ...historicalItems.map((item) => item.scopeId || 'case'),
      ...observations.map((item) => item.scopeId || 'case'),
      ...diagnosticTargets
    ])]
    if (!scopeIds.length) scopeIds.push('case')
    scopeIds.sort((left, right) => left === 'case' ? -1 : right === 'case' ? 1 : left.localeCompare(right))
    const itemByField = new Map(currentItems.map((item) => [`${item.scopeId || 'case'}|${item.requirementKey}`, item]))
    const historicalItemByField = new Map(historicalItems.map((item) => [`${item.scopeId || 'case'}|${item.requirementKey}`, item]))
    const fieldDiagnosticByField = new Map(buildRequirementFieldDiagnostics({
      fields: contract.fields,
      contractVersion: contract.contractVersion,
      scopeIds,
      observations,
      sourceStates,
      requirements: items,
      runId: extractionRun?.id
    }).map((item) => [`${item.scopeId}|${item.fieldKey}`, item]))
    const rows = scopeIds.flatMap((scopeId) => contract.fields
      .filter((field) => requirementContractFieldAppliesToScope(field, contract.contractVersion, scopeId))
      .map((field, fieldIndex) => {
      const item = itemByField.get(`${scopeId}|${field.key}`)
      const historicalItem = historicalItemByField.get(`${scopeId}|${field.key}`)
      const diagnostic = fieldDiagnosticByField.get(`${scopeId}|${field.key}`)
      const category = categoryByCode.get(field.category)
      const missing = !item
      const blocking = missing
        ? field.required || field.requiredForMatch || field.missingPolicy === 'block'
        : item.status === 'conflict'
      return {
        id: item?.id ?? `missing:${scopeId}:${field.key}`,
        requirementId: item?.id ?? null,
        baselineId: caseEntity.baselineId,
        scopeId,
        productLineKey: item?.productLineKey ?? null,
        fieldKey: field.key,
        fieldName: field.name,
        fieldDescription: field.description ?? null,
        fieldPosition: field.position ?? fieldIndex,
        categoryCode: field.category,
        categoryName: category?.name ?? null,
        categoryDescription: category?.description ?? null,
        categoryPosition: category?.position ?? 0,
        categoryOwner: category?.owner ?? 'system',
        categoryFallback: field.category === UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE,
        contractCompatibility: projection.compatibility,
        owner: field.owner,
        valueType: field.valueType,
        unit: item?.unit ?? field.unit ?? null,
        options: field.options ?? [],
        required: field.required,
        requiredForMatch: field.requiredForMatch,
        missingPolicy: field.missingPolicy,
        normalizedValue: item?.normalizedValue ?? null,
        status: item?.status ?? 'missing',
        riskLevel: item?.riskLevel ?? field.riskLevel,
        confidence: item?.confidence ?? null,
        confidenceBand: item?.confidenceBand ?? null,
        confidenceBreakdown: item?.confidenceBreakdown ?? null,
        evidenceCount: item?.evidence.length ?? 0,
        humanEvidenceCount: item?.evidence.filter((evidence) => evidence.sourceType === 'human').length ?? 0,
        missingReason: missing ? diagnostic?.status ?? 'not_searched' : null,
        missingReasonDetail: missing ? diagnostic?.validationMessage ?? null : null,
        searchedSourceCount: diagnostic?.searchedSourceCount ?? 0,
        historicalResult: missing && historicalItem ? {
          normalizedValue: historicalItem.normalizedValue,
          status: historicalItem.status,
          extractionRunId: historicalItem.extractionRunId ?? null,
          reviewComment: historicalItem.reviewComment ?? null
        } : null,
        isBlocking: blocking,
        nextAction: missing ? 'targeted_supplement' : 'edit_value'
      }
    }))
      .sort((left, right) =>
        left.categoryPosition - right.categoryPosition ||
        left.categoryCode.localeCompare(right.categoryCode) ||
        left.fieldPosition - right.fieldPosition ||
        left.fieldKey.localeCompare(right.fieldKey) ||
        left.scopeId.localeCompare(right.scopeId)
      )
    const boundedSearch = search?.trim().toLocaleLowerCase().slice(0, 120)
    const filtered = boundedSearch
      ? rows.filter((row) => [row.fieldKey, row.fieldName, row.fieldDescription, row.categoryCode, row.categoryName, row.normalizedValue, row.missingReason, row.historicalResult]
        .some((value) => String(value ?? '').toLocaleLowerCase().includes(boundedSearch)))
      : rows
    const start = (page - 1) * pageSize
    return table('requirement_review_fields', filtered.slice(start, start + pageSize), filtered.length, page, pageSize)
  }

  async getRequirementReviewSummary(caseId: string, scope: LifecycleScope) {
    const manager = this.dataSource.manager
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity?.baselineId) {
      return {
        baselineId: null, baselineRevision: null, baselineStatus: null, total: 0,
        confirmed: 0, candidate: 0, conflict: 0, rejected: 0, pending: 0,
        highConfidenceEligible: 0, evidenceCovered: 0, categories: [], blockingIssues: [], canLock: false
      }
    }
    const [baseline, items, masterDataContext] = await Promise.all([
      manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(scope, { id: caseEntity.baselineId, caseId })
      }),
      manager.getRepository(RequirementItemEntity).find({
        where: scopedWhere<RequirementItemEntity>(scope, { caseId, baselineId: caseEntity.baselineId }),
        order: { requirementKey: 'ASC', id: 'ASC' }
      }),
      manager.getRepository(CaseMasterDataContextEntity).findOne({
        where: scopedWhere<CaseMasterDataContextEntity>(scope, { caseId, current: true }),
        order: { revision: 'DESC' }
      })
    ])
    const extractionRun = baseline ? await findActiveExtractionRun(manager, baseline, scope) : undefined
    const currentItems = currentRequirementsForRun(items, extractionRun?.id)
    const historicalItems = historicalRequirementsForRun(items, extractionRun?.id)
    const counts: Record<RequirementStatus, number> = { candidate: 0, confirmed: 0, conflict: 0, rejected: 0 }
    for (const item of currentItems) counts[item.status] += 1
    const requirementKeys = new Map(currentItems.map((item) => [item.id, item.requirementKey]))
    const baselineIssues = validateRequirementBaseline(currentItems.map(toRequirementFact))
      .filter((issue) => issue.severity === 'error')
      .map((issue) => ({
        ...issue,
        target: issue.target ? requirementKeys.get(issue.target) ?? issue.target : undefined
      }))
    const extractionIssues = Array.isArray(extractionRun?.diagnostics?.['blockingIssues'])
      ? extractionRun.diagnostics['blockingIssues'].filter((issue): issue is JsonObject => Boolean(issue) && typeof issue === 'object' && !Array.isArray(issue))
      : []
    const extractionStateIssues: JsonObject[] = extractionRun && extractionRun.status !== 'completed'
      ? [{ code: 'requirement_extraction_incomplete', target: extractionRun.id }]
      : []
    const masterDataIssues: JsonObject[] = masterDataContext
      ? []
      : [{ code: 'case_master_data_context_missing', target: 'case:master_data_context' }]
    const blockingIssues = [
      ...baselineIssues,
      ...unresolvedExtractionBlockingIssues(extractionIssues, currentItems),
      ...extractionStateIssues,
      ...masterDataIssues
    ]
    return {
      baselineId: caseEntity.baselineId,
      baselineRevision: baseline?.revision ?? null,
      baselineStatus: baseline?.status ?? null,
      total: currentItems.length,
      historical: historicalItems.length,
      ...counts,
      pending: counts.conflict,
      attentionRequired: counts.conflict,
      highConfidenceEligible: currentItems.filter((item) => item.status === 'candidate' && item.confidenceBand === 'high' && item.riskLevel === 'low').length,
      evidenceCovered: currentItems.filter((item) => item.evidence.length > 0).length,
      categories: [...new Set(currentItems.map((item) => item.category))].sort((left, right) => left.localeCompare(right)),
      extractionStatus: extractionRun?.status ?? null,
      blockingIssues,
      canLock: baseline?.status === 'draft' && blockingIssues.length === 0
    }
  }

  async getRequirementDetail(requirementId: string, caseId: string, scope: LifecycleScope) {
    const caseEntity = await this.dataSource.manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity?.baselineId) return undefined
    const entity = await this.dataSource.manager.getRepository(RequirementItemEntity).findOne({
      where: scopedWhere<RequirementItemEntity>(scope, { id: requirementId, caseId, baselineId: caseEntity.baselineId })
    })
    if (!entity) return undefined
    const sourceIds = [...new Set((entity.evidence ?? []).map((evidence) => evidence.sourceDocumentId).filter((id): id is string => Boolean(id)))]
    const sources = sourceIds.length ? await this.dataSource.manager.getRepository(LifecycleSourceDocumentEntity).find({
      where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId, id: In(sourceIds) })
    }) : []
    const sourceById = new Map(sources.map((source) => [source.id, source]))
    return {
      id: entity.id,
      caseId: entity.caseId,
      baselineId: entity.baselineId,
      requirementKey: entity.requirementKey,
      scopeId: entity.scopeId,
      productLineKey: entity.productLineKey ?? null,
      category: entity.category,
      rawValue: entity.rawValue,
      normalizedValue: entity.normalizedValue,
      unit: entity.unit ?? null,
      status: entity.status,
      riskLevel: entity.riskLevel,
      confidence: entity.confidence ?? null,
      confidenceBand: entity.confidenceBand,
      confidenceBreakdown: entity.confidenceBreakdown ?? null,
      extractionRunId: entity.extractionRunId ?? null,
      extractionContractId: entity.extractionContractId ?? null,
      evidence: (entity.evidence ?? []).map((evidence) => ({
        sourceDocumentId: evidence.sourceDocumentId ?? null,
        sourceName: evidence.sourceDocumentId ? sourceById.get(evidence.sourceDocumentId)?.name ?? null : null,
        knowledgebaseId: evidence.knowledgebaseId ?? null,
        knowledgeDocumentId: evidence.knowledgeDocumentId ?? null,
        chunkId: evidence.chunkId ?? null,
        sourceBlockIds: evidence.sourceBlockIds ?? [],
        snapshotRevision: evidence.snapshotRevision ?? null,
        textHash: evidence.textHash ?? null,
        sourceType: evidence.sourceType,
        page: evidence.page ?? null,
        evidenceText: evidence.evidenceText,
        locator: evidence.locator ?? null,
        recognitionConfidence: evidence.recognitionConfidence ?? null,
        agentContext: evidence.agentContext ?? null
      })),
      reviewedById: entity.reviewedById ?? null,
      reviewedAt: entity.reviewedAt?.toISOString() ?? null,
      reviewComment: entity.reviewComment ?? null
    }
  }

  async getRequirementReviewFieldDetail(caseId: string, scopeId: string, fieldKey: string, scope: LifecycleScope) {
    const manager = this.dataSource.manager
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity?.baselineId) return undefined
    const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
      where: scopedWhere<RequirementBaselineEntity>(scope, { id: caseEntity.baselineId, caseId })
    })
    const extractionRun = baseline ? await findActiveExtractionRun(manager, baseline, scope) : undefined
    const [contractEntity, items] = await Promise.all([
      manager.getRepository(RequirementExtractionContractEntity).findOne({
        where: scopedWhere<RequirementExtractionContractEntity>(scope, { caseId, baselineId: caseEntity.baselineId })
      }),
      manager.getRepository(RequirementItemEntity).find({
        where: scopedWhere<RequirementItemEntity>(scope, { caseId, baselineId: caseEntity.baselineId })
      })
    ])
    const current = currentRequirementsForRun(items, extractionRun?.id)
      .find((item) => (item.scopeId || 'case') === scopeId && item.requirementKey === fieldKey)
    if (current) return this.getRequirementDetail(current.id, caseId, scope)
    if (!contractEntity) return undefined
    const projection = projectRequirementExtractionContractForReview(contractEntity.snapshot)
    const field = projection?.snapshot.fields.find((candidate) => candidate.key === fieldKey)
    if (!projection || !field) return undefined
    if (!requirementContractFieldAppliesToScope(field, projection.snapshot.contractVersion, scopeId)) return undefined
    const category = projection.snapshot.categories.find((candidate) => candidate.code === field.category)
    const [observations, sourceStates] = extractionRun ? await Promise.all([
      manager.getRepository(RequirementObservationEntity).find({
        where: scopedWhere<RequirementObservationEntity>(scope, { runId: extractionRun.id })
      }),
      manager.getRepository(RequirementExtractionSourceEntity).find({
        where: scopedWhere<RequirementExtractionSourceEntity>(scope, { runId: extractionRun.id })
      })
    ]) : [[], []]
    const diagnostic = buildRequirementFieldDiagnostics({
      fields: [field],
      contractVersion: projection.snapshot.contractVersion,
      scopeIds: [scopeId],
      observations,
      sourceStates,
      requirements: items,
      runId: extractionRun?.id
    })[0]
    return {
      id: `missing:${scopeId}:${field.key}`,
      virtual: true,
      caseId,
      baselineId: caseEntity.baselineId,
      requirementKey: field.key,
      scopeId,
      productLineKey: null,
      category: field.category,
      categoryName: category?.name ?? null,
      fieldName: field.name,
      fieldDescription: field.description ?? null,
      owner: field.owner,
      valueType: field.valueType,
      rawValue: null,
      normalizedValue: null,
      unit: field.unit ?? null,
      options: field.options ?? [],
      required: field.required,
      requiredForMatch: field.requiredForMatch,
      missingPolicy: field.missingPolicy,
      status: 'missing',
      riskLevel: field.riskLevel,
      confidence: null,
      confidenceBand: null,
      confidenceBreakdown: null,
      extractionRunId: extractionRun?.id ?? null,
      extractionContractId: contractEntity.id,
      evidence: [],
      missingReason: diagnostic?.status ?? 'not_searched',
      missingReasonDetail: diagnostic?.validationMessage ?? null,
      searchedSourceCount: diagnostic?.searchedSourceCount ?? 0,
      reviewedById: null,
      reviewedAt: null,
      reviewComment: null
    }
  }

  async listBomLines(caseId: string, scope: LifecycleScope, page: number, pageSize: number) {
    const caseEntity = await this.dataSource.manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity?.technicalBomId) return table('bom_lines', [], 0, page, pageSize)
    const [entities, total] = await this.dataSource.manager.getRepository(TechnicalBomLineEntity).findAndCount({
      where: scopedWhere<TechnicalBomLineEntity>(scope, { caseId, technicalBomId: caseEntity.technicalBomId, status: 'active' }),
      order: { level: 'ASC', lineKey: 'ASC', id: 'ASC' }, skip: (page - 1) * pageSize, take: pageSize
    })
    return table('bom_lines', entities.map((entity) => ({
      id: entity.id, lineKey: entity.lineKey, parentLineKey: entity.parentLineKey ?? null, level: entity.level,
      componentRole: entity.componentRole ?? null, materialNo: entity.materialNo ?? null, materialName: entity.materialName ?? null,
      materialReferenceStatus: entity.materialReferenceStatus, quantity: entity.quantity, unit: entity.unit, status: entity.status,
      featureSnapshot: entity.featureSnapshot ?? null
    })), total, page, pageSize)
  }

  async getCurrentTechnicalBom(caseId: string, scope: LifecycleScope) {
    const caseEntity = await this.dataSource.manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity?.technicalBomId) return undefined
    const entity = await this.dataSource.manager.getRepository(TechnicalBomRevisionEntity).findOne({
      where: scopedWhere<TechnicalBomRevisionEntity>(scope, { id: caseEntity.technicalBomId, caseId })
    })
    if (!entity) return undefined
    return {
      id: entity.id,
      caseId: entity.caseId,
      baselineId: entity.baselineId,
      revision: entity.revision,
      status: entity.status,
      changeSummary: entity.changeSummary,
      validationIssues: entity.validationIssues,
      lockedAt: entity.lockedAt?.toISOString() ?? null
    }
  }

  async listMaterialRequests(caseId: string, scope: LifecycleScope, page: number, pageSize: number) {
    const [entities, total] = await this.dataSource.manager.getRepository(MaterialCreationRequestEntity).findAndCount({
      where: scopedWhere<MaterialCreationRequestEntity>(scope, { caseId }),
      order: { createdAt: 'DESC', id: 'ASC' }, skip: (page - 1) * pageSize, take: pageSize
    })
    return table('material_requests', entities.map((entity) => ({
      id: entity.id,
      technicalBomId: entity.technicalBomId,
      placeholderKey: entity.placeholderKey,
      proposedName: entity.proposedName,
      characteristics: entity.characteristics,
      status: entity.status,
      materialNo: entity.materialNo ?? null,
      externalRequestId: entity.externalRequestId ?? null,
      externalSystem: entity.externalSystem ?? null,
      externalStatus: entity.externalStatus ?? null,
      externalSnapshot: entity.externalSnapshot ?? null,
      submittedAt: entity.submittedAt?.toISOString() ?? null,
      lastSyncedAt: entity.lastSyncedAt?.toISOString() ?? null,
      resolvedAt: entity.resolvedAt?.toISOString() ?? null,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString()
    })), total, page, pageSize)
  }

  async searchFormalMaterials(caseId: string, scope: LifecycleScope, search?: string, limit = 12) {
    if (!await this.getCaseSummary(caseId, scope)) return []
    const normalized = search?.trim().slice(0, 120)
    const where = normalized
      ? [
          scopedWhere<TechnicalBomLineEntity>(scope, { materialReferenceStatus: 'formal', status: 'active', materialNo: ILike(`%${normalized}%`) }),
          scopedWhere<TechnicalBomLineEntity>(scope, { materialReferenceStatus: 'formal', status: 'active', materialName: ILike(`%${normalized}%`) })
        ]
      : scopedWhere<TechnicalBomLineEntity>(scope, { materialReferenceStatus: 'formal', status: 'active' })
    const entities = await this.dataSource.manager.getRepository(TechnicalBomLineEntity).find({ where, order: { updatedAt: 'DESC' }, take: Math.min(Math.max(limit, 1), 30) })
    const seen = new Set<string>()
    return entities.flatMap((entity) => {
      const materialNo = entity.materialNo?.trim()
      if (!materialNo || seen.has(materialNo)) return []
      seen.add(materialNo)
      return [{ id: materialNo, materialNo, materialName: entity.materialName ?? materialNo, componentRole: entity.componentRole ?? null, source: 'technical_bom_history' }]
    })
  }

  async listLearningEvents(caseId: string, scope: LifecycleScope, page: number, pageSize: number) {
    const [entities, total] = await this.dataSource.manager.getRepository(LearningEventEntity).findAndCount({
      where: scopedWhere<LearningEventEntity>(scope, { caseId }),
      order: { createdAt: 'DESC', id: 'ASC' }, skip: (page - 1) * pageSize, take: pageSize
    })
    return table('learning_events', entities.map((entity) => ({
      id: entity.id, eventType: entity.eventType, aggregateType: entity.aggregateType,
      aggregateId: entity.aggregateId ?? null, trainingStatus: entity.trainingStatus, createdAt: entity.createdAt.toISOString()
    })), total, page, pageSize)
  }
}

function toRequirementFact(item: RequirementItemEntity): RequirementFact {
  return {
    id: item.id,
    requirementKey: item.requirementKey,
    productLineKey: item.productLineKey,
    category: item.category,
    rawValue: item.rawValue,
    normalizedValue: item.normalizedValue,
    unit: item.unit,
    status: item.status,
    riskLevel: item.riskLevel,
    confidence: item.confidence,
    confidenceBand: item.confidenceBand,
    evidence: item.evidence ?? []
  }
}

function table<T>(key: string, items: T[], total: number, page: number, pageSize: number) {
  return { key, items, total, page, pageSize }
}
