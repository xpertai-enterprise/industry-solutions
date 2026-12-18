import { createHash } from 'node:crypto'
import { CaseProjectService } from '../../application/core/case-project/case-project.service'
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, In, type EntityManager } from 'typeorm'
import { DomainRuleViolation, RevisionConflict } from '../../domain/errors'
import type { FlowRouteDecisionMap } from '../../domain/flow-template.registry'
import type { JsonObject, JsonValue, LifecycleScope, OperationReceipt } from '../../domain/types'
import { FULL_LIFECYCLE_V4 } from '../../domain/flow/templates/full-lifecycle.v4'
import { SALES_INQUIRY_V1 } from '../../domain/flow/templates/sales-inquiry.v1'
import {
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  OutboxEventEntity,
  PbomFeatureValueEntity,
  PbomRootEntity
} from '../../infrastructure/entities'
import { lifecycleScopeKey, scopedColumns, scopedWhere } from '../../application/core/scope'
import {
  SALES_INQUIRY_PARAMETER_CATALOG_VERSION,
  SALES_INQUIRY_PARAMETER_DEFINITIONS,
  requireInquiryParameterDefinition
} from '../domain/inquiry-parameter.catalog'
import type {
  ApproveInquiryAgreementCommand,
  ClassifySalesInquiryCommand,
  CreateSalesInquiryCommand,
  GenerateInquiryAgreementCommand,
  HandoffInquiryToBomCommand,
  HandoffInquiryToIpdCommand,
  ReviewInquiryDeviationCommand,
  SalesInquiryCandidateScore,
  SalesInquiryMutationCommand,
  SalesInquiryMutationResult,
  SelectInquiryCandidateCommand,
  UpdateSalesInquiryCommand,
  UpsertInquiryParameterCommand
} from '../domain/sales-inquiry.types'
import { normalizeInquiryParameterValue } from '../domain/parameter-value-normalization'
import { buildSalesInquiryBomHandoffSnapshot } from './handoff/sales-inquiry-handoff-snapshot'
import {
  LifecycleCaseRelationEntity,
  SalesInquiryAgreementEntity,
  SalesInquiryCandidateEntity,
  SalesInquiryClassificationEntity,
  SalesInquiryDeviationEntity,
  SalesInquiryEntity,
  SalesInquiryHandoffEntity,
  SalesInquiryParameterEntity
} from '../infrastructure/entities/sales-inquiry.entities'

const SALES_INQUIRY_ACTIONS = new Set([
  'update_sales_inquiry',
  'upsert_inquiry_parameter',
  'confirm_inquiry_parameters',
  'classify_sales_inquiry',
  'review_inquiry_deviation',
  'complete_inquiry_technical_review',
  'match_inquiry_pbom_candidates',
  'select_inquiry_pbom_candidate',
  'generate_inquiry_agreement',
  'approve_inquiry_agreement',
  'handoff_inquiry_to_bom',
  'handoff_inquiry_to_ipd'
])

@Injectable()
export class SalesInquiryService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource, private readonly caseProjects: CaseProjectService) {}

  async create(command: CreateSalesInquiryCommand): Promise<SalesInquiryMutationResult> {
    const receipt = await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${command.scope.tenantId}:${command.scope.organizationId}:document-case:${command.caseNo}`])
      const replay = await this.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      if (command.flowTemplateKey !== SALES_INQUIRY_V1.templateKey) {
        throw new DomainRuleViolation('case_template_type_mismatch', `Template '${command.flowTemplateKey}' cannot create sales inquiry Cases`)
      }
      const duplicate = await manager.getRepository(LifecycleCaseEntity).findOne({
        where: scopedWhere<LifecycleCaseEntity>(command.scope, { caseNo: command.caseNo })
      })
      if (duplicate) throw new DomainRuleViolation('case_number_exists', `Case number '${command.caseNo}' already exists`)
      const caseEntity = await manager.getRepository(LifecycleCaseEntity).save(manager.getRepository(LifecycleCaseEntity).create({
        ...scopedColumns(command.scope),
        caseNo: command.caseNo,
        title: command.title,
        caseType: 'sales_inquiry',
        customerCode: command.customerCode,
        productFamily: command.productFamily,
        stage: 'inquiry_draft',
        flowTemplateKey: SALES_INQUIRY_V1.templateKey,
        flowTemplateVersion: SALES_INQUIRY_V1.version,
        flowRouteRevision: 0,
        flowDecisions: {},
        status: 'draft',
        revision: 1,
        blockers: [],
        versionBundle: { inquiryRevision: 1 }
      }))
      const inquiry = await manager.getRepository(SalesInquiryEntity).save(manager.getRepository(SalesInquiryEntity).create({
        ...scopedColumns(command.scope),
        caseId: caseEntity.id,
        status: 'draft',
        revision: 1,
        parameterCatalogVersion: SALES_INQUIRY_PARAMETER_CATALOG_VERSION,
        applicationScenario: command.applicationScenario,
        quantity: command.quantity,
        requestedDeliveryDate: command.requestedDeliveryDate,
        currentMatchRevision: 0
      }))
      const receipt = this.receipt(caseEntity, 'SalesInquiry', inquiry.id, inquiry.status, [inquiry.id])
      receipt.workspaceProjectId = await this.caseProjects.reserve(manager, command.scope, caseEntity.id)
      await this.record(manager, command.scope, command.idempotencyKey, 'SalesInquiryCreated', inquiry.id, receipt, {
        caseType: 'sales_inquiry',
        flowTemplateKey: SALES_INQUIRY_V1.templateKey,
        flowTemplateVersion: SALES_INQUIRY_V1.version
      })
      return receipt
    })
    const workspaceProjectId = await this.caseProjects.completeCreation(command.scope, receipt.caseId)
    return { ...receipt, workspaceProjectId }
  }

  update(command: UpdateSalesInquiryCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'update_sales_inquiry', 'SalesInquiryUpdated', async (manager, caseEntity, inquiry) => {
      if (command.title !== undefined) caseEntity.title = requiredText(command.title, 'title')
      if (command.customerCode !== undefined) caseEntity.customerCode = requiredText(command.customerCode, 'customerCode')
      if (command.productFamily !== undefined) caseEntity.productFamily = requiredText(command.productFamily, 'productFamily')
      if (command.applicationScenario !== undefined) inquiry.applicationScenario = requiredText(command.applicationScenario, 'applicationScenario')
      if (command.quantity !== undefined) {
        if (!Number.isInteger(command.quantity) || command.quantity <= 0) throw new DomainRuleViolation('invalid_inquiry_quantity', 'Inquiry quantity must be a positive integer')
        inquiry.quantity = command.quantity
      }
      if (command.requestedDeliveryDate !== undefined) inquiry.requestedDeliveryDate = command.requestedDeliveryDate || undefined
      if (command.salesOwnerId !== undefined) inquiry.salesOwnerId = command.salesOwnerId.trim() || undefined
      if (command.notes !== undefined) inquiry.notes = command.notes.trim() || undefined
      return { aggregateType: 'SalesInquiry', aggregateId: inquiry.id, changedIds: [inquiry.id] }
    })
  }

  upsertParameter(command: UpsertInquiryParameterCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'upsert_inquiry_parameter', 'SalesInquiryParameterUpserted', async (manager, caseEntity, inquiry) => {
      const definition = requireInquiryParameterDefinition(command.parameterKey)
      const normalizedValue = normalizeInquiryParameterValue(definition.valueType, command.normalizedValue)
      assertParameterValue(definition.valueType, normalizedValue, command.parameterKey)
      const repository = manager.getRepository(SalesInquiryParameterEntity)
      const existing = await repository.findOne({
        where: scopedWhere<SalesInquiryParameterEntity>(command.scope, { caseId: caseEntity.id, parameterKey: command.parameterKey })
      })
      const parameter = await repository.save(repository.create({
        ...(existing ?? scopedColumns(command.scope)),
        id: existing?.id,
        caseId: caseEntity.id,
        parameterKey: definition.key,
        groupKey: definition.groupKey,
        rawValue: command.rawValue,
        normalizedValue,
        unit: command.unit ?? definition.unit,
        source: command.source,
        confirmed: command.confirmed,
        // A human confirmation commonly updates only the governed value and
        // confirmation flag. Preserve the Agent/document evidence unless the
        // caller explicitly supplies a replacement evidence set.
        evidence: command.evidence ?? existing?.evidence ?? []
      }))
      inquiry.parametersConfirmedAt = undefined
      await this.invalidateDerived(manager, caseEntity, inquiry, command.scope)
      inquiry.status = 'draft'
      return { aggregateType: 'SalesInquiryParameter', aggregateId: parameter.id, changedIds: [parameter.id] }
    })
  }

  confirmParameters(command: SalesInquiryMutationCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'confirm_inquiry_parameters', 'SalesInquiryParametersConfirmed', async (manager, caseEntity, inquiry) => {
      const parameters = await manager.getRepository(SalesInquiryParameterEntity).find({
        where: scopedWhere<SalesInquiryParameterEntity>(command.scope, { caseId: caseEntity.id })
      })
      const confirmed = new Set(parameters.filter((parameter) => parameter.confirmed).map((parameter) => parameter.parameterKey))
      const missing = SALES_INQUIRY_PARAMETER_DEFINITIONS.filter((definition) => definition.required && !confirmed.has(definition.key))
      if (missing.length) {
        throw new DomainRuleViolation('inquiry_parameters_incomplete', `Required inquiry parameters are missing: ${missing.map((item) => item.key).join(', ')}`, missing.map((item) => item.key))
      }
      inquiry.parametersConfirmedAt = new Date()
      inquiry.status = 'parameters_confirmed'
      return { aggregateType: 'SalesInquiry', aggregateId: inquiry.id, changedIds: [inquiry.id] }
    })
  }

  classify(command: ClassifySalesInquiryCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'classify_sales_inquiry', 'SalesInquiryClassified', async (manager, caseEntity, inquiry) => {
      if (!inquiry.parametersConfirmedAt) throw new DomainRuleViolation('inquiry_parameters_not_confirmed', 'Confirm inquiry parameters before product classification')
      if (command.confidence < 0 || command.confidence > 1) throw new DomainRuleViolation('invalid_classification_confidence', 'Classification confidence must be between 0 and 1')
      const repository = manager.getRepository(SalesInquiryClassificationEntity)
      const existing = await repository.find({ where: scopedWhere<SalesInquiryClassificationEntity>(command.scope, { caseId: caseEntity.id, current: true }) })
      for (const item of existing) item.current = false
      if (existing.length) await repository.save(existing)
      const revision = await repository.count({ where: scopedWhere<SalesInquiryClassificationEntity>(command.scope, { caseId: caseEntity.id }) }) + 1
      const facts: JsonObject = {
        productRoute: command.productRoute,
        driveType: command.driveType,
        confidence: command.confidence,
        reason: command.reason
      }
      const factsHash = hashJson(facts)
      const classification = await repository.save(repository.create({
        ...scopedColumns(command.scope),
        caseId: caseEntity.id,
        revision,
        current: true,
        productRoute: command.productRoute,
        driveType: command.driveType,
        confidence: command.confidence,
        reason: requiredText(command.reason, 'reason'),
        confirmedById: command.scope.userId,
        confirmedAt: new Date(),
        factsHash
      }))
      const conditionKey = command.productRoute === 'standard'
        ? 'standard_product'
        : command.productRoute === 'derivative' ? 'derivative_product' : 'new_product_ipd'
      const decisions: FlowRouteDecisionMap = { ...caseEntity.flowDecisions }
      decisions['sales-inquiry-route-router'] = {
        routerNodeKey: 'sales-inquiry-route-router',
        conditionKey,
        facts: { ...facts, classificationId: classification.id, classificationRevision: revision },
        factsHash,
        reason: `Confirmed sales inquiry product route: ${command.productRoute}`,
        decidedAt: classification.confirmedAt.toISOString()
      }
      caseEntity.flowDecisions = decisions
      caseEntity.flowRouteRevision += 1
      inquiry.technicalReviewCompletedAt = command.productRoute === 'derivative' ? undefined : new Date()
      inquiry.selectedCandidateId = undefined
      inquiry.currentAgreementId = undefined
      inquiry.status = 'classified'
      return { aggregateType: 'SalesInquiryClassification', aggregateId: classification.id, changedIds: [classification.id] }
    })
  }

  reviewDeviation(command: ReviewInquiryDeviationCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'review_inquiry_deviation', 'SalesInquiryDeviationReviewed', async (manager, caseEntity, inquiry) => {
      await this.requireProductRoute(manager, caseEntity.id, 'derivative', command.scope)
      const repository = manager.getRepository(SalesInquiryDeviationEntity)
      const existing = await repository.findOne({
        where: scopedWhere<SalesInquiryDeviationEntity>(command.scope, { caseId: caseEntity.id, deviationKey: command.deviationKey })
      })
      const entity = await repository.save(repository.create({
        ...(existing ?? scopedColumns(command.scope)),
        id: existing?.id,
        caseId: caseEntity.id,
        deviationKey: requiredText(command.deviationKey, 'deviationKey'),
        title: requiredText(command.title, 'title'),
        severity: command.severity,
        demandValue: command.demandValue,
        referenceValue: command.referenceValue,
        disposition: requiredText(command.disposition, 'disposition'),
        status: command.status,
        reviewedById: command.scope.userId,
        reviewedAt: new Date()
      }))
      inquiry.technicalReviewCompletedAt = undefined
      return { aggregateType: 'SalesInquiryDeviation', aggregateId: entity.id, changedIds: [entity.id] }
    })
  }

  completeTechnicalReview(command: SalesInquiryMutationCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'complete_inquiry_technical_review', 'SalesInquiryTechnicalReviewCompleted', async (manager, caseEntity, inquiry) => {
      await this.requireProductRoute(manager, caseEntity.id, 'derivative', command.scope)
      const deviations = await manager.getRepository(SalesInquiryDeviationEntity).find({
        where: scopedWhere<SalesInquiryDeviationEntity>(command.scope, { caseId: caseEntity.id })
      })
      const unresolved = deviations.filter((item) => item.status === 'open' && ['high', 'critical'].includes(item.severity))
      if (unresolved.length) throw new DomainRuleViolation('inquiry_deviations_unresolved', 'Resolve all high-risk inquiry deviations before completing technical review', unresolved.map((item) => item.id))
      inquiry.technicalReviewCompletedAt = new Date()
      inquiry.status = 'technical_reviewed'
      return { aggregateType: 'SalesInquiry', aggregateId: inquiry.id, changedIds: [inquiry.id] }
    })
  }

  matchCandidates(command: SalesInquiryMutationCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'match_inquiry_pbom_candidates', 'SalesInquiryPbomCandidatesMatched', async (manager, caseEntity, inquiry) => {
      const classification = await this.requireBomProductRoute(manager, caseEntity.id, command.scope)
      if (classification.productRoute === 'derivative' && !inquiry.technicalReviewCompletedAt) {
        throw new DomainRuleViolation('inquiry_technical_review_required', 'Complete derivative-product technical review before PBOM matching')
      }
      const parameters = await manager.getRepository(SalesInquiryParameterEntity).find({
        where: scopedWhere<SalesInquiryParameterEntity>(command.scope, { caseId: caseEntity.id, confirmed: true })
      })
      const roots = await manager.getRepository(PbomRootEntity).find({
        where: scopedWhere<PbomRootEntity>(command.scope, { status: 'active', productFamily: caseEntity.productFamily ?? '' }),
        order: { importedAt: 'DESC', itemNumber: 'ASC' },
        take: 50
      })
      if (!roots.length) throw new DomainRuleViolation('no_inquiry_pbom_candidates', `No active PBOM exists for product family '${caseEntity.productFamily ?? ''}'`)
      const features = await manager.getRepository(PbomFeatureValueEntity).find({
        where: scopedWhere<PbomFeatureValueEntity>(command.scope, { rootId: In(roots.map((root) => root.id)) })
      })
      const featuresByRoot = new Map<string, PbomFeatureValueEntity[]>()
      for (const feature of features) featuresByRoot.set(feature.rootId, [...(featuresByRoot.get(feature.rootId) ?? []), feature])
      const ranked = roots
        .map((root) => ({ root, score: scoreCandidate(parameters, featuresByRoot.get(root.id) ?? []) }))
        .sort((left, right) => right.score.score - left.score.score || left.root.itemNumber.localeCompare(right.root.itemNumber))
        .slice(0, 10)
      inquiry.currentMatchRevision += 1
      inquiry.selectedCandidateId = undefined
      inquiry.currentAgreementId = undefined
      const repository = manager.getRepository(SalesInquiryCandidateEntity)
      const candidates = await repository.save(ranked.map(({ root, score }, index) => repository.create({
        ...scopedColumns(command.scope),
        caseId: caseEntity.id,
        matchRevision: inquiry.currentMatchRevision,
        pbomRootId: root.id,
        pbomItemNumber: root.itemNumber,
        pbomName: root.name,
        pbomVersion: root.version,
        pbomContentHash: root.contentHash,
        rank: index + 1,
        score: score.score,
        matchedCount: score.matchedCount,
        mismatchCount: score.mismatchCount,
        missingCount: score.missingCount,
        decision: index === 0 ? 'recommended' : 'review',
        differences: score.differences,
        scoreBreakdown: score.breakdown
      })))
      return { aggregateType: 'SalesInquiryCandidateSet', aggregateId: inquiry.id, changedIds: candidates.map((candidate) => candidate.id) }
    })
  }

  selectCandidate(command: SelectInquiryCandidateCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'select_inquiry_pbom_candidate', 'SalesInquiryPbomCandidateSelected', async (manager, caseEntity, inquiry) => {
      await this.requireBomProductRoute(manager, caseEntity.id, command.scope)
      const repository = manager.getRepository(SalesInquiryCandidateEntity)
      const candidates = await repository.find({
        where: scopedWhere<SalesInquiryCandidateEntity>(command.scope, { caseId: caseEntity.id, matchRevision: inquiry.currentMatchRevision })
      })
      const selected = candidates.find((candidate) => candidate.id === command.candidateId)
      if (!selected) throw new DomainRuleViolation('inquiry_candidate_not_found', 'The PBOM candidate does not belong to the current inquiry match revision')
      for (const candidate of candidates) {
        candidate.decision = candidate.id === selected.id ? 'selected' : candidate.rank === 1 ? 'recommended' : 'review'
        candidate.selectionJustification = candidate.id === selected.id ? requiredText(command.justification, 'justification') : undefined
        candidate.selectedById = candidate.id === selected.id ? command.scope.userId : undefined
        candidate.selectedAt = candidate.id === selected.id ? new Date() : undefined
      }
      await repository.save(candidates)
      inquiry.selectedCandidateId = selected.id
      inquiry.currentAgreementId = undefined
      inquiry.status = 'candidate_selected'
      return { aggregateType: 'SalesInquiryCandidate', aggregateId: selected.id, changedIds: [selected.id] }
    })
  }

  generateAgreement(command: GenerateInquiryAgreementCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'generate_inquiry_agreement', 'SalesInquiryAgreementGenerated', async (manager, caseEntity, inquiry) => {
      const classification = await this.requireBomProductRoute(manager, caseEntity.id, command.scope)
      if (!inquiry.selectedCandidateId) throw new DomainRuleViolation('inquiry_candidate_not_selected', 'Select one reference PBOM before generating the technical agreement')
      const [candidate, parameters, deviations] = await Promise.all([
        manager.getRepository(SalesInquiryCandidateEntity).findOne({
          where: scopedWhere<SalesInquiryCandidateEntity>(command.scope, { id: inquiry.selectedCandidateId, caseId: caseEntity.id, matchRevision: inquiry.currentMatchRevision })
        }),
        manager.getRepository(SalesInquiryParameterEntity).find({
          where: scopedWhere<SalesInquiryParameterEntity>(command.scope, { caseId: caseEntity.id, confirmed: true }),
          order: { groupKey: 'ASC', parameterKey: 'ASC' }
        }),
        manager.getRepository(SalesInquiryDeviationEntity).find({
          where: scopedWhere<SalesInquiryDeviationEntity>(command.scope, { caseId: caseEntity.id }),
          order: { deviationKey: 'ASC' }
        })
      ])
      if (!candidate) throw new DomainRuleViolation('inquiry_candidate_not_found', 'Selected reference PBOM is no longer available')
      const repository = manager.getRepository(SalesInquiryAgreementEntity)
      const previous = await repository.find({ where: scopedWhere<SalesInquiryAgreementEntity>(command.scope, { caseId: caseEntity.id }) })
      for (const agreement of previous.filter((agreement) => agreement.status !== 'superseded')) agreement.status = 'superseded'
      if (previous.length) await repository.save(previous)
      const content: JsonObject = {
        caseNo: caseEntity.caseNo,
        customerCode: caseEntity.customerCode ?? '',
        productFamily: caseEntity.productFamily ?? '',
        applicationScenario: inquiry.applicationScenario,
        quantity: inquiry.quantity,
        productRoute: classification.productRoute,
        driveType: classification.driveType,
        referencePbom: {
          rootId: candidate.pbomRootId,
          itemNumber: candidate.pbomItemNumber,
          name: candidate.pbomName,
          version: candidate.pbomVersion,
          contentHash: candidate.pbomContentHash
        },
        parameters: parameters.map((parameter) => ({
          key: parameter.parameterKey,
          value: parameter.normalizedValue,
          unit: parameter.unit ?? ''
        })),
        deviations: deviations.map((deviation) => ({
          key: deviation.deviationKey,
          title: deviation.title,
          severity: deviation.severity,
          disposition: deviation.disposition,
          status: deviation.status
        }))
      }
      const renderedText = renderAgreement(content)
      const agreement = await repository.save(repository.create({
        ...scopedColumns(command.scope),
        caseId: caseEntity.id,
        revision: previous.length + 1,
        status: 'draft',
        content,
        renderedText,
        contentHash: hashJson(content)
      }))
      inquiry.currentAgreementId = agreement.id
      return { aggregateType: 'SalesInquiryAgreement', aggregateId: agreement.id, changedIds: [agreement.id] }
    })
  }

  approveAgreement(command: ApproveInquiryAgreementCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'approve_inquiry_agreement', 'SalesInquiryAgreementApproved', async (manager, caseEntity, inquiry) => {
      if (inquiry.currentAgreementId !== command.agreementId) throw new DomainRuleViolation('inquiry_agreement_not_current', 'Only the current technical agreement revision can be approved')
      const agreement = await manager.getRepository(SalesInquiryAgreementEntity).findOne({
        where: scopedWhere<SalesInquiryAgreementEntity>(command.scope, { id: command.agreementId, caseId: caseEntity.id })
      })
      if (!agreement || agreement.status !== 'draft') throw new DomainRuleViolation('inquiry_agreement_not_approvable', 'The technical agreement is not an active draft')
      agreement.status = 'approved'
      agreement.approvedById = command.scope.userId
      agreement.approvedAt = new Date()
      await manager.getRepository(SalesInquiryAgreementEntity).save(agreement)
      inquiry.status = 'agreement_approved'
      return { aggregateType: 'SalesInquiryAgreement', aggregateId: agreement.id, changedIds: [agreement.id] }
    })
  }

  async handoffToBom(command: HandoffInquiryToBomCommand): Promise<SalesInquiryMutationResult> {
    const receipt = await this.mutate(command, 'handoff_inquiry_to_bom', 'SalesInquiryHandedOffToBom', async (manager, caseEntity, inquiry) => {
      const existing = await manager.getRepository(SalesInquiryHandoffEntity).findOne({
        where: scopedWhere<SalesInquiryHandoffEntity>(command.scope, { caseId: caseEntity.id, target: 'bom_case' })
      })
      if (existing?.targetCaseId) {
        return { aggregateType: 'SalesInquiryHandoff', aggregateId: existing.id, changedIds: [existing.id], targetCaseId: existing.targetCaseId }
      }
      const classification = await this.requireBomProductRoute(manager, caseEntity.id, command.scope)
      const agreement = await this.requireApprovedAgreement(manager, caseEntity.id, inquiry, command.scope)
      const candidate = await this.requireSelectedCandidate(manager, caseEntity.id, inquiry, command.scope)
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${command.scope.tenantId}:${command.scope.organizationId}:document-case:${command.targetCaseNo}`])
      const duplicate = await manager.getRepository(LifecycleCaseEntity).findOne({
        where: scopedWhere<LifecycleCaseEntity>(command.scope, { caseNo: command.targetCaseNo })
      })
      if (duplicate) throw new DomainRuleViolation('case_number_exists', `Case number '${command.targetCaseNo}' already exists`)
      const targetCase = await manager.getRepository(LifecycleCaseEntity).save(manager.getRepository(LifecycleCaseEntity).create({
        ...scopedColumns(command.scope),
        caseNo: requiredText(command.targetCaseNo, 'targetCaseNo'),
        title: command.targetTitle?.trim() || `${caseEntity.title} - BOM`,
        caseType: 'bom',
        customerCode: caseEntity.customerCode,
        productFamily: caseEntity.productFamily,
        stage: 'inquiry_draft',
        flowTemplateKey: FULL_LIFECYCLE_V4.templateKey,
        flowTemplateVersion: FULL_LIFECYCLE_V4.version,
        flowRouteRevision: 0,
        flowDecisions: {},
        status: 'draft',
        revision: 1,
        blockers: [],
        versionBundle: {
          inquiryRevision: inquiry.revision,
          inquirySourceCaseRevision: caseEntity.revision
        }
      }))
      const sourceRepository = manager.getRepository(LifecycleSourceDocumentEntity)
      await this.caseProjects.reserve(manager, command.scope, targetCase.id)
      const sources = await sourceRepository.find({ where: scopedWhere<LifecycleSourceDocumentEntity>(command.scope, { caseId: caseEntity.id }) })
      const copiedSources = await sourceRepository.save(sources.map((source) => sourceRepository.create({
        ...scopedColumns(command.scope),
        caseId: targetCase.id,
        sourceType: source.sourceType,
        name: source.name,
        fileId: source.fileId,
        contentHash: source.contentHash,
        status: source.status,
        platformStatus: source.platformStatus,
        processingProgress: source.processingProgress,
        processMessage: source.processMessage,
        processorType: source.processorType,
        snapshotRevision: source.snapshotRevision,
        chunkCount: source.chunkCount,
        recognitionProvider: source.recognitionProvider,
        recognitionConfidence: source.recognitionConfidence,
        recognitionSnapshot: source.recognitionSnapshot,
        knowledgebaseId: source.knowledgebaseId,
        knowledgeDocumentId: source.knowledgeDocumentId,
        folderId: source.folderId,
        folderPathSnapshot: source.folderPathSnapshot
      })))
      const snapshot = await this.buildSnapshot(
        manager,
        caseEntity,
        inquiry,
        classification,
        agreement,
        candidate,
        sources,
        command.scope
      )
      const handoff = await manager.getRepository(SalesInquiryHandoffEntity).save(manager.getRepository(SalesInquiryHandoffEntity).create({
        ...scopedColumns(command.scope),
        caseId: caseEntity.id,
        target: 'bom_case',
        status: 'completed',
        targetCaseId: targetCase.id,
        snapshot,
        contentHash: hashJson(snapshot),
        sourceCaseRevision: caseEntity.revision,
        handedOffAt: new Date(),
        handedOffById: command.scope.userId
      }))
      targetCase.versionBundle = {
        ...targetCase.versionBundle,
        inquiryHandoffId: handoff.id,
        inquiryHandoffContentHash: handoff.contentHash
      }
      await manager.getRepository(LifecycleCaseEntity).save(targetCase)
      const relation = await manager.getRepository(LifecycleCaseRelationEntity).save(manager.getRepository(LifecycleCaseRelationEntity).create({
        ...scopedColumns(command.scope),
        sourceCaseId: caseEntity.id,
        targetCaseId: targetCase.id,
        relationType: 'inquiry_to_bom',
        metadata: { handoffId: handoff.id, referencePbomRootId: candidate.pbomRootId }
      }))
      inquiry.currentHandoffId = handoff.id
      inquiry.status = 'handed_off'
      caseEntity.status = 'locked'
      caseEntity.stage = 'closed'
      return {
        aggregateType: 'SalesInquiryHandoff',
        aggregateId: handoff.id,
        changedIds: [handoff.id, relation.id, targetCase.id, ...copiedSources.map((source) => source.id)],
        targetCaseId: targetCase.id
      }
    })
    if (!receipt.targetCaseId) throw new DomainRuleViolation('handoff_target_missing', 'BOM handoff has no target Case')
    const targetWorkspaceProjectId = await this.caseProjects.completeCreation(command.scope, receipt.targetCaseId)
    return { ...receipt, targetWorkspaceProjectId }
  }

  handoffToIpd(command: HandoffInquiryToIpdCommand): Promise<SalesInquiryMutationResult> {
    return this.mutate(command, 'handoff_inquiry_to_ipd', 'SalesInquiryHandedOffToIpd', async (manager, caseEntity, inquiry) => {
      const existing = await manager.getRepository(SalesInquiryHandoffEntity).findOne({
        where: scopedWhere<SalesInquiryHandoffEntity>(command.scope, { caseId: caseEntity.id, target: 'ipd' })
      })
      if (existing) return { aggregateType: 'SalesInquiryHandoff', aggregateId: existing.id, changedIds: [existing.id] }
      const classification = await this.requireProductRoute(manager, caseEntity.id, 'new_product', command.scope)
      const snapshot: JsonObject = {
        sourceCaseId: caseEntity.id,
        sourceCaseNo: caseEntity.caseNo,
        sourceCaseRevision: caseEntity.revision,
        customerCode: caseEntity.customerCode ?? '',
        productFamily: caseEntity.productFamily ?? '',
        applicationScenario: inquiry.applicationScenario,
        quantity: inquiry.quantity,
        classification: {
          productRoute: classification.productRoute,
          driveType: classification.driveType,
          factsHash: classification.factsHash
        },
        targetReference: requiredText(command.targetReference, 'targetReference')
      }
      const handoff = await manager.getRepository(SalesInquiryHandoffEntity).save(manager.getRepository(SalesInquiryHandoffEntity).create({
        ...scopedColumns(command.scope),
        caseId: caseEntity.id,
        target: 'ipd',
        status: 'completed',
        targetReference: command.targetReference,
        snapshot,
        contentHash: hashJson(snapshot),
        sourceCaseRevision: caseEntity.revision,
        handedOffAt: new Date(),
        handedOffById: command.scope.userId
      }))
      const relation = await manager.getRepository(LifecycleCaseRelationEntity).save(manager.getRepository(LifecycleCaseRelationEntity).create({
        ...scopedColumns(command.scope),
        sourceCaseId: caseEntity.id,
        targetReference: command.targetReference,
        relationType: 'inquiry_to_ipd',
        metadata: { handoffId: handoff.id }
      }))
      inquiry.currentHandoffId = handoff.id
      inquiry.status = 'ipd_handed_off'
      caseEntity.status = 'locked'
      caseEntity.stage = 'closed'
      return { aggregateType: 'SalesInquiryHandoff', aggregateId: handoff.id, changedIds: [handoff.id, relation.id] }
    })
  }

  private mutate(
    command: SalesInquiryMutationCommand,
    actionKey: string,
    eventType: string,
    work: (
      manager: EntityManager,
      caseEntity: LifecycleCaseEntity,
      inquiry: SalesInquiryEntity
    ) => Promise<{ aggregateType: string; aggregateId: string; changedIds: string[]; targetCaseId?: string }>
  ): Promise<SalesInquiryMutationResult> {
    return this.dataSource.transaction(async (manager) => {
      const replay = await this.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      this.assertAction(actionKey)
      const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
        where: scopedWhere<LifecycleCaseEntity>(command.scope, { id: command.caseId }),
        lock: { mode: 'pessimistic_write' }
      })
      if (!caseEntity) throw new DomainRuleViolation('case_not_found', `Lifecycle case '${command.caseId}' was not found`)
      if (caseEntity.caseType !== 'sales_inquiry' || caseEntity.flowTemplateKey !== SALES_INQUIRY_V1.templateKey || caseEntity.flowTemplateVersion !== SALES_INQUIRY_V1.version) {
        throw new DomainRuleViolation('case_type_not_supported', 'This operation requires a sales_inquiry@1 Case')
      }
      if (caseEntity.revision !== command.expectedRevision) throw new RevisionConflict(command.expectedRevision, caseEntity.revision)
      const inquiry = await manager.getRepository(SalesInquiryEntity).findOne({
        where: scopedWhere<SalesInquiryEntity>(command.scope, { caseId: caseEntity.id }),
        lock: { mode: 'pessimistic_write' }
      })
      if (!inquiry) throw new DomainRuleViolation('sales_inquiry_not_found', `Sales inquiry for Case '${caseEntity.id}' was not found`)
      if (inquiry.currentHandoffId) throw new DomainRuleViolation('sales_inquiry_closed', 'The sales inquiry has already been handed off and is immutable')
      const result = await work(manager, caseEntity, inquiry)
      inquiry.revision += 1
      caseEntity.revision += 1
      caseEntity.versionBundle = { ...caseEntity.versionBundle, inquiryRevision: inquiry.revision }
      await manager.getRepository(SalesInquiryEntity).save(inquiry)
      await manager.getRepository(LifecycleCaseEntity).save(caseEntity)
      const receipt = this.receipt(caseEntity, result.aggregateType, result.aggregateId, inquiry.status, result.changedIds, result.targetCaseId)
      await this.record(manager, command.scope, command.idempotencyKey, eventType, result.aggregateId, receipt, {
        changeSummary: command.changeSummary,
        ...(result.targetCaseId ? { targetCaseId: result.targetCaseId } : {})
      })
      return receipt
    })
  }

  private async invalidateDerived(manager: EntityManager, caseEntity: LifecycleCaseEntity, inquiry: SalesInquiryEntity, scope: LifecycleScope) {
    const classifications = await manager.getRepository(SalesInquiryClassificationEntity).find({
      where: scopedWhere<SalesInquiryClassificationEntity>(scope, { caseId: caseEntity.id, current: true })
    })
    for (const classification of classifications) classification.current = false
    if (classifications.length) await manager.getRepository(SalesInquiryClassificationEntity).save(classifications)
    const agreements = await manager.getRepository(SalesInquiryAgreementEntity).find({
      where: scopedWhere<SalesInquiryAgreementEntity>(scope, { caseId: caseEntity.id })
    })
    for (const agreement of agreements.filter((agreement) => agreement.status !== 'superseded')) agreement.status = 'superseded'
    if (agreements.length) await manager.getRepository(SalesInquiryAgreementEntity).save(agreements)
    inquiry.technicalReviewCompletedAt = undefined
    inquiry.selectedCandidateId = undefined
    inquiry.currentAgreementId = undefined
    const decisions: FlowRouteDecisionMap = { ...caseEntity.flowDecisions }
    delete decisions['sales-inquiry-route-router']
    if (caseEntity.flowDecisions['sales-inquiry-route-router']) caseEntity.flowRouteRevision += 1
    caseEntity.flowDecisions = decisions
  }

  private async requireProductRoute(
    manager: EntityManager,
    caseId: string,
    productRoute: SalesInquiryClassificationEntity['productRoute'],
    scope: LifecycleScope
  ) {
    const classification = await manager.getRepository(SalesInquiryClassificationEntity).findOne({
      where: scopedWhere<SalesInquiryClassificationEntity>(scope, { caseId, current: true }),
      order: { revision: 'DESC' }
    })
    if (!classification || classification.productRoute !== productRoute) {
      throw new DomainRuleViolation('inquiry_product_route_mismatch', `This action requires product route '${productRoute}'`)
    }
    return classification
  }

  private async requireBomProductRoute(manager: EntityManager, caseId: string, scope: LifecycleScope) {
    const classification = await manager.getRepository(SalesInquiryClassificationEntity).findOne({
      where: scopedWhere<SalesInquiryClassificationEntity>(scope, { caseId, current: true }),
      order: { revision: 'DESC' }
    })
    if (!classification || !['standard', 'derivative'].includes(classification.productRoute)) {
      throw new DomainRuleViolation('inquiry_bom_route_required', 'Reference PBOM and BOM handoff require a standard or derivative product route')
    }
    return classification
  }

  private async requireSelectedCandidate(manager: EntityManager, caseId: string, inquiry: SalesInquiryEntity, scope: LifecycleScope) {
    if (!inquiry.selectedCandidateId) throw new DomainRuleViolation('inquiry_candidate_not_selected', 'Select one reference PBOM before BOM handoff')
    const candidate = await manager.getRepository(SalesInquiryCandidateEntity).findOne({
      where: scopedWhere<SalesInquiryCandidateEntity>(scope, { id: inquiry.selectedCandidateId, caseId, matchRevision: inquiry.currentMatchRevision })
    })
    if (!candidate || candidate.decision !== 'selected') throw new DomainRuleViolation('inquiry_candidate_not_selected', 'The selected PBOM candidate is no longer current')
    return candidate
  }

  private async requireApprovedAgreement(manager: EntityManager, caseId: string, inquiry: SalesInquiryEntity, scope: LifecycleScope) {
    if (!inquiry.currentAgreementId) throw new DomainRuleViolation('inquiry_agreement_not_approved', 'Approve the technical agreement before BOM handoff')
    const agreement = await manager.getRepository(SalesInquiryAgreementEntity).findOne({
      where: scopedWhere<SalesInquiryAgreementEntity>(scope, { id: inquiry.currentAgreementId, caseId })
    })
    if (!agreement || agreement.status !== 'approved') throw new DomainRuleViolation('inquiry_agreement_not_approved', 'Approve the current technical agreement before BOM handoff')
    return agreement
  }

  private async buildSnapshot(
    manager: EntityManager,
    caseEntity: LifecycleCaseEntity,
    inquiry: SalesInquiryEntity,
    classification: SalesInquiryClassificationEntity,
    agreement: SalesInquiryAgreementEntity,
    candidate: SalesInquiryCandidateEntity,
    sources: LifecycleSourceDocumentEntity[],
    scope: LifecycleScope
  ): Promise<JsonObject> {
    const [parameters, deviations] = await Promise.all([
      manager.getRepository(SalesInquiryParameterEntity).find({
        where: scopedWhere<SalesInquiryParameterEntity>(scope, { caseId: caseEntity.id, confirmed: true }),
        order: { parameterKey: 'ASC' }
      }),
      manager.getRepository(SalesInquiryDeviationEntity).find({
        where: scopedWhere<SalesInquiryDeviationEntity>(scope, { caseId: caseEntity.id }),
        order: { deviationKey: 'ASC' }
      })
    ])
    return buildSalesInquiryBomHandoffSnapshot({
      caseEntity,
      inquiry,
      classification,
      parameters,
      deviations,
      candidate,
      agreement,
      sources
    })
  }

  private assertAction(actionKey: string) {
    if (!SALES_INQUIRY_ACTIONS.has(actionKey)) throw new DomainRuleViolation('flow_node_not_available', `Action '${actionKey}' is not available in sales_inquiry@1`)
  }

  private async replay(manager: EntityManager, idempotencyKey: string, scope: LifecycleScope): Promise<SalesInquiryMutationResult | undefined> {
    const event = await manager.getRepository(OutboxEventEntity).findOne({
      where: scopedWhere<OutboxEventEntity>(scope, { idempotencyKey, scopeKey: lifecycleScopeKey(scope) })
    })
    const receipt = event?.payload?.['receipt']
    if (!isReceipt(receipt)) return undefined
    const targetCaseId = typeof event?.payload?.['targetCaseId'] === 'string' ? event.payload['targetCaseId'] : undefined
    return {
      aggregateType: receipt.aggregateType,
      aggregateId: receipt.aggregateId,
      caseId: receipt.caseId,
      revision: receipt.revision,
      status: receipt.status,
      stage: receipt.stage,
      changedIds: Array.isArray(receipt.changedIds) ? receipt.changedIds.filter((value): value is string => typeof value === 'string') : [],
      ...(targetCaseId ? { targetCaseId } : {})
    }
  }

  private async record(
    manager: EntityManager,
    scope: LifecycleScope,
    idempotencyKey: string,
    eventType: string,
    aggregateId: string,
    receipt: SalesInquiryMutationResult,
    payload: JsonObject
  ) {
    await manager.getRepository(OutboxEventEntity).save(manager.getRepository(OutboxEventEntity).create({
      ...scopedColumns(scope),
      caseId: receipt.caseId,
      eventType,
      aggregateType: receipt.aggregateType,
      aggregateId,
      idempotencyKey,
      scopeKey: lifecycleScopeKey(scope),
      payload: { ...payload, receipt: receiptJson(receipt) },
      status: 'pending',
      attemptCount: 0
    }))
  }

  private receipt(
    caseEntity: LifecycleCaseEntity,
    aggregateType: string,
    aggregateId: string,
    status: string,
    changedIds: string[],
    targetCaseId?: string
  ): SalesInquiryMutationResult {
    return {
      aggregateType,
      aggregateId,
      caseId: caseEntity.id,
      revision: caseEntity.revision,
      status,
      stage: caseEntity.stage,
      changedIds,
      ...(targetCaseId ? { targetCaseId } : {})
    }
  }
}

function scoreCandidate(parameters: SalesInquiryParameterEntity[], features: PbomFeatureValueEntity[]): SalesInquiryCandidateScore {
  const reference = new Map(features.map((feature) => [feature.featureKey, feature]))
  let matchedCount = 0
  let mismatchCount = 0
  let missingCount = 0
  const differences: JsonObject[] = []
  for (const parameter of parameters) {
    const feature = reference.get(parameter.parameterKey)
    if (!feature) {
      missingCount += 1
      differences.push({ parameterKey: parameter.parameterKey, kind: 'missing_reference', demandValue: parameter.normalizedValue })
      continue
    }
    if (equivalentJson(parameter.normalizedValue, feature.normalizedValue)) {
      matchedCount += 1
    } else {
      mismatchCount += 1
      differences.push({
        parameterKey: parameter.parameterKey,
        kind: 'mismatch',
        demandValue: parameter.normalizedValue,
        referenceValue: feature.normalizedValue,
        unit: parameter.unit ?? feature.unit ?? ''
      })
    }
  }
  const comparable = Math.max(1, matchedCount + mismatchCount + missingCount)
  const featureScore = matchedCount / comparable
  const score = Math.round((0.25 + featureScore * 0.75) * 10000) / 10000
  return {
    score,
    matchedCount,
    mismatchCount,
    missingCount,
    differences,
    breakdown: { productFamilyScore: 0.25, featureScore, comparableFeatureCount: comparable }
  }
}

function assertParameterValue(valueType: string, value: JsonValue, key: string) {
  const valid = valueType === 'number'
    ? typeof value === 'number' && Number.isFinite(value)
    : valueType === 'boolean'
      ? typeof value === 'boolean'
      : typeof value === 'string' && value.trim().length > 0
  if (!valid) throw new DomainRuleViolation('invalid_inquiry_parameter_value', `Parameter '${key}' requires a ${valueType} value`, [key])
}

function requiredText(value: string, field: string) {
  const result = value.trim()
  if (!result) throw new DomainRuleViolation('required_value_missing', `'${field}' is required`, [field])
  return result
}

function renderAgreement(content: JsonObject) {
  const reference = isJsonObject(content['referencePbom']) ? content['referencePbom'] : {}
  const parameters = Array.isArray(content['parameters']) ? content['parameters'] : []
  const deviations = Array.isArray(content['deviations']) ? content['deviations'] : []
  const lines = [
    `Technical agreement for ${String(content['caseNo'] ?? '')}`,
    `Customer: ${String(content['customerCode'] ?? '')}`,
    `Product family: ${String(content['productFamily'] ?? '')}`,
    `Application scenario: ${String(content['applicationScenario'] ?? '')}`,
    `Quantity: ${String(content['quantity'] ?? '')}`,
    `Product route: ${String(content['productRoute'] ?? '')}`,
    `Reference PBOM: ${String(reference['itemNumber'] ?? '')} / ${String(reference['version'] ?? '')}`,
    '',
    'Confirmed parameters:'
  ]
  for (const item of parameters) {
    if (!isJsonObject(item)) continue
    lines.push(`- ${String(item['key'] ?? '')}: ${String(item['value'] ?? '')} ${String(item['unit'] ?? '')}`.trim())
  }
  lines.push('', 'Deviation dispositions:')
  for (const item of deviations) {
    if (!isJsonObject(item)) continue
    lines.push(`- [${String(item['status'] ?? '')}/${String(item['severity'] ?? '')}] ${String(item['title'] ?? item['key'] ?? '')}: ${String(item['disposition'] ?? '')}`.trim())
  }
  return lines.join('\n')
}

function hashJson(value: JsonObject) {
  return createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex')
}

function canonicalize(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (isJsonObject(value)) {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, canonicalize(item)]))
  }
  return value
}

function equivalentJson(left: JsonValue, right: JsonValue) {
  return JSON.stringify(canonicalize(left)) === JSON.stringify(canonicalize(right))
}

function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function receiptJson(receipt: SalesInquiryMutationResult): JsonObject {
  return {
    aggregateType: receipt.aggregateType,
    aggregateId: receipt.aggregateId,
    caseId: receipt.caseId,
    revision: receipt.revision,
    status: receipt.status,
    stage: receipt.stage,
    changedIds: receipt.changedIds ?? [],
    ...(receipt.workspaceProjectId ? { workspaceProjectId: receipt.workspaceProjectId } : {}),
    ...(receipt.targetCaseId ? { targetCaseId: receipt.targetCaseId } : {})
  }
}

type ReceiptPayload = JsonObject & {
  aggregateType: string
  aggregateId: string
  caseId: string
  revision: number
  status: string
  stage: OperationReceipt['stage']
  changedIds?: JsonValue[]
}

function isReceipt(value: JsonValue | undefined): value is ReceiptPayload {
  if (!isJsonObject(value)) return false
  return typeof value['aggregateType'] === 'string'
    && typeof value['aggregateId'] === 'string'
    && typeof value['caseId'] === 'string'
    && typeof value['revision'] === 'number'
    && typeof value['status'] === 'string'
    && typeof value['stage'] === 'string'
}
