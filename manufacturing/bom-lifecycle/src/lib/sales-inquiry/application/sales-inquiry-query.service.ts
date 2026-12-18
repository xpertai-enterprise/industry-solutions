import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import type { LifecycleScope } from '../../domain/types'
import { scopedWhere } from '../../application/core/scope'
import { LifecycleCaseEntity } from '../../infrastructure/entities'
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
import {
  SALES_INQUIRY_PARAMETER_CATALOG_VERSION,
  SALES_INQUIRY_PARAMETER_DEFINITIONS
} from '../domain/inquiry-parameter.catalog'

@Injectable()
export class SalesInquiryQueryService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async getOverview(caseId: string, scope: LifecycleScope, manager = this.dataSource.manager) {
    const [lifecycleCase, inquiry] = await Promise.all([
      manager.getRepository(LifecycleCaseEntity).findOne({
        where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
      }),
      manager.getRepository(SalesInquiryEntity).findOne({
        where: scopedWhere<SalesInquiryEntity>(scope, { caseId })
      })
    ])
    if (!lifecycleCase || !inquiry) return null
    const [parameters, classification, candidates, deviations, agreement, handoff] = await Promise.all([
      manager.getRepository(SalesInquiryParameterEntity).find({ where: scopedWhere<SalesInquiryParameterEntity>(scope, { caseId }) }),
      manager.getRepository(SalesInquiryClassificationEntity).findOne({
        where: scopedWhere<SalesInquiryClassificationEntity>(scope, { caseId, current: true }),
        order: { revision: 'DESC' }
      }),
      inquiry.currentMatchRevision > 0
        ? manager.getRepository(SalesInquiryCandidateEntity).find({
            where: scopedWhere<SalesInquiryCandidateEntity>(scope, { caseId, matchRevision: inquiry.currentMatchRevision }),
            order: { rank: 'ASC' }
          })
        : Promise.resolve([]),
      manager.getRepository(SalesInquiryDeviationEntity).find({ where: scopedWhere<SalesInquiryDeviationEntity>(scope, { caseId }) }),
      inquiry.currentAgreementId
        ? manager.getRepository(SalesInquiryAgreementEntity).findOne({ where: scopedWhere<SalesInquiryAgreementEntity>(scope, { id: inquiry.currentAgreementId, caseId }) })
        : Promise.resolve(null),
      inquiry.currentHandoffId
        ? manager.getRepository(SalesInquiryHandoffEntity).findOne({ where: scopedWhere<SalesInquiryHandoffEntity>(scope, { id: inquiry.currentHandoffId, caseId }) })
        : Promise.resolve(null)
    ])
    const values = new Map(parameters.map((parameter) => [parameter.parameterKey, parameter]))
    const missingRequiredKeys = SALES_INQUIRY_PARAMETER_DEFINITIONS
      .filter((definition) => definition.required && !values.get(definition.key)?.confirmed)
      .map((definition) => definition.key)
    return {
      id: inquiry.id,
      caseId,
      caseRevision: lifecycleCase.revision,
      status: inquiry.status,
      revision: inquiry.revision,
      parameterCatalogVersion: inquiry.parameterCatalogVersion,
      applicationScenario: inquiry.applicationScenario,
      quantity: inquiry.quantity,
      requestedDeliveryDate: inquiry.requestedDeliveryDate ?? null,
      salesOwnerId: inquiry.salesOwnerId ?? null,
      notes: inquiry.notes ?? null,
      intakeComplete: Boolean(inquiry.applicationScenario.trim() && inquiry.quantity > 0),
      parameterCount: parameters.length,
      confirmedParameterCount: parameters.filter((parameter) => parameter.confirmed).length,
      requiredParameterCount: SALES_INQUIRY_PARAMETER_DEFINITIONS.filter((definition) => definition.required).length,
      missingRequiredKeys,
      parametersConfirmed: Boolean(inquiry.parametersConfirmedAt && missingRequiredKeys.length === 0),
      classification: classification ? classificationView(classification) : null,
      technicalReviewComplete: Boolean(inquiry.technicalReviewCompletedAt),
      openDeviationCount: deviations.filter((deviation) => deviation.status === 'open').length,
      highRiskOpenDeviationCount: deviations.filter((deviation) => deviation.status === 'open' && ['high', 'critical'].includes(deviation.severity)).length,
      candidateCount: candidates.length,
      selectedCandidate: candidates.find((candidate) => candidate.id === inquiry.selectedCandidateId)
        ? candidateView(candidates.find((candidate) => candidate.id === inquiry.selectedCandidateId)!)
        : null,
      agreement: agreement ? agreementView(agreement) : null,
      handoff: handoff ? handoffView(handoff) : null
    }
  }

  async getWorkspace(caseId: string, scope: LifecycleScope) {
    const manager = this.dataSource.manager
    const overview = await this.getOverview(caseId, scope)
    if (!overview) return null
    const inquiry = await manager.getRepository(SalesInquiryEntity).findOneOrFail({
      where: scopedWhere<SalesInquiryEntity>(scope, { caseId })
    })
    const [parameters, candidates, deviations, agreements, relations] = await Promise.all([
      manager.getRepository(SalesInquiryParameterEntity).find({
        where: scopedWhere<SalesInquiryParameterEntity>(scope, { caseId }),
        order: { groupKey: 'ASC', parameterKey: 'ASC' }
      }),
      inquiry.currentMatchRevision > 0
        ? manager.getRepository(SalesInquiryCandidateEntity).find({
            where: scopedWhere<SalesInquiryCandidateEntity>(scope, { caseId, matchRevision: inquiry.currentMatchRevision }),
            order: { rank: 'ASC' }
          })
        : Promise.resolve([]),
      manager.getRepository(SalesInquiryDeviationEntity).find({
        where: scopedWhere<SalesInquiryDeviationEntity>(scope, { caseId }),
        order: { severity: 'DESC', deviationKey: 'ASC' }
      }),
      manager.getRepository(SalesInquiryAgreementEntity).find({
        where: scopedWhere<SalesInquiryAgreementEntity>(scope, { caseId }),
        order: { revision: 'DESC' }
      }),
      manager.getRepository(LifecycleCaseRelationEntity).find({ where: scopedWhere<LifecycleCaseRelationEntity>(scope, { sourceCaseId: caseId }) })
    ])
    const parameterValues = new Map(parameters.map((parameter) => [parameter.parameterKey, parameter]))
    return {
      overview,
      catalog: {
        version: SALES_INQUIRY_PARAMETER_CATALOG_VERSION,
        definitions: SALES_INQUIRY_PARAMETER_DEFINITIONS.map((definition) => ({
          ...definition,
          value: parameterValues.has(definition.key) ? parameterView(parameterValues.get(definition.key)!) : null
        }))
      },
      candidates: candidates.map(candidateView),
      deviations: deviations.map((deviation) => ({
        id: deviation.id,
        deviationKey: deviation.deviationKey,
        title: deviation.title,
        severity: deviation.severity,
        demandValue: deviation.demandValue ?? null,
        referenceValue: deviation.referenceValue ?? null,
        disposition: deviation.disposition,
        status: deviation.status,
        reviewedById: deviation.reviewedById ?? null,
        reviewedAt: deviation.reviewedAt?.toISOString() ?? null
      })),
      agreements: agreements.map(agreementView),
      relations: relations.map((relation) => ({
        id: relation.id,
        relationType: relation.relationType,
        targetCaseId: relation.targetCaseId ?? null,
        targetReference: relation.targetReference ?? null,
        metadata: relation.metadata
      }))
    }
  }
}

function classificationView(entity: SalesInquiryClassificationEntity) {
  return {
    id: entity.id,
    revision: entity.revision,
    productRoute: entity.productRoute,
    driveType: entity.driveType,
    confidence: entity.confidence,
    reason: entity.reason,
    factsHash: entity.factsHash,
    confirmedById: entity.confirmedById ?? null,
    confirmedAt: entity.confirmedAt.toISOString()
  }
}

function parameterView(entity: SalesInquiryParameterEntity) {
  return {
    id: entity.id,
    parameterKey: entity.parameterKey,
    rawValue: entity.rawValue,
    normalizedValue: entity.normalizedValue,
    unit: entity.unit ?? null,
    source: entity.source,
    confirmed: entity.confirmed,
    evidence: entity.evidence
  }
}

function candidateView(entity: SalesInquiryCandidateEntity) {
  return {
    id: entity.id,
    matchRevision: entity.matchRevision,
    pbomRootId: entity.pbomRootId,
    pbomItemNumber: entity.pbomItemNumber,
    pbomName: entity.pbomName,
    pbomVersion: entity.pbomVersion,
    pbomContentHash: entity.pbomContentHash,
    rank: entity.rank,
    score: entity.score,
    matchedCount: entity.matchedCount,
    mismatchCount: entity.mismatchCount,
    missingCount: entity.missingCount,
    decision: entity.decision,
    differences: entity.differences,
    scoreBreakdown: entity.scoreBreakdown,
    selectionJustification: entity.selectionJustification ?? null,
    selectedById: entity.selectedById ?? null,
    selectedAt: entity.selectedAt?.toISOString() ?? null
  }
}

function agreementView(entity: SalesInquiryAgreementEntity) {
  return {
    id: entity.id,
    revision: entity.revision,
    status: entity.status,
    content: entity.content,
    renderedText: entity.renderedText,
    contentHash: entity.contentHash,
    approvedById: entity.approvedById ?? null,
    approvedAt: entity.approvedAt?.toISOString() ?? null
  }
}

function handoffView(entity: SalesInquiryHandoffEntity) {
  return {
    id: entity.id,
    target: entity.target,
    status: entity.status,
    targetCaseId: entity.targetCaseId ?? null,
    targetReference: entity.targetReference ?? null,
    contentHash: entity.contentHash,
    sourceCaseRevision: entity.sourceCaseRevision,
    handedOffAt: entity.handedOffAt.toISOString()
  }
}
