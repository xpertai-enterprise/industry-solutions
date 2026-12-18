import type { LearningEventInput } from '@xpert-ai/contracts'
import { Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'
import type { EntityManager } from 'typeorm'
import type { JsonObject, LifecycleScope } from '../domain/types'
import {
  LifecycleSourceDocumentEntity,
  PbomMatchCandidateEntity,
  PbomMatchRunEntity,
  RequirementExtractionRunEntity,
  RequirementItemEntity
} from '../infrastructure/entities'
import { scopedWhere } from '../application/core/scope'
import { BomEvolutionOutboxService } from './bom-evolution-outbox.service'

export type RequirementReviewReasonCode =
  | 'accepted'
  | 'wrong_feature'
  | 'wrong_unit'
  | 'wrong_enum'
  | 'wrong_format'
  | 'wrong_scope'
  | 'insufficient_evidence'
  | 'source_conflict'
  | 'unsupported_value'
  | 'other'

export type PbomSelectionReasonCode =
  | 'recommended_correct'
  | 'better_candidate'
  | 'no_eligible_candidate'
  | 'ranking_error'
  | 'eligibility_rule_error'
  | 'master_data_gap'
  | 'custom_engineering_required'
  | 'insufficient_evidence'
  | 'other'

@Injectable()
export class BomEvolutionEventService {
  constructor(private readonly outbox: BomEvolutionOutboxService) {}

  async requirementReviewed(manager: EntityManager, input: {
    item: RequirementItemEntity
    before: JsonObject
    reasonCode: RequirementReviewReasonCode
    reviewMode: 'individual' | 'batch'
    idempotencyKey: string
    scope: LifecycleScope
  }) {
    const bundle = await requirementBundle(manager, input.item, input.scope)
    if (!bundle) return
    const targets = requirementTargets(input.reasonCode, input.before, input.item)
    for (const targetId of targets) {
      const event = learningEvent({
        targetId,
        decisionPoint: targetId === 'bom.feature_binding'
          ? 'requirement_feature_binding_review'
          : 'requirement_normalization_review',
        subjectRef: `bom-case:${input.item.caseId}:requirement:${input.item.id}`,
        inputFingerprint: hashValue({
          requirementKey: input.item.requirementKey,
          rawValue: input.before['rawValue'],
          unit: input.before['unit'] ?? null,
          extractionRunId: input.item.extractionRunId ?? null
        }),
        predictionSummary: JSON.stringify({
          requirementKey: `${input.before['requirementKey'] ?? input.item.requirementKey}`,
          status: `${input.before['status'] ?? 'candidate'}`,
          normalizedValueType: valueType(input.before['normalizedValue']),
          unit: safeCode(input.before['unit'])
        }),
        finalOutcomeSummary: JSON.stringify({
          requirementKey: input.item.requirementKey,
          status: input.item.status,
          normalizedValueType: valueType(input.item.normalizedValue),
          unit: safeCode(input.item.unit),
          reviewMode: input.reviewMode
        }),
        confidence: input.item.confidence ?? 0.5,
        reasonCodes: [input.reasonCode],
        bundle,
        eventType: 'prediction_reviewed',
        trustLevel: input.reasonCode === 'accepted' ? 'L2' : 'L3',
        idempotencyKey: `${input.idempotencyKey}:${targetId}`,
        scope: input.scope
      })
      await this.outbox.append(manager, { caseId: input.item.caseId, targetId, event, scope: input.scope })
    }
  }

  async pbomCandidateSelected(manager: EntityManager, input: {
    run: PbomMatchRunEntity
    selected: PbomMatchCandidateEntity
    reasonCode: PbomSelectionReasonCode
    idempotencyKey: string
    scope: LifecycleScope
  }) {
    const predicted = await manager.getRepository(PbomMatchCandidateEntity).findOne({
      where: scopedWhere<PbomMatchCandidateEntity>(input.scope, { matchRunId: input.run.id, rank: 1 })
    })
    const bundle = bundleFromJson(input.run.recallTrace['evolution'])
    if (!bundle) return
    const targetId = 'bom.pbom_matching_policy'
    const event = learningEvent({
      targetId,
      decisionPoint: 'pbom_candidate_selection_review',
      subjectRef: `bom-case:${input.run.caseId}:pbom-match:${input.run.id}`,
      inputFingerprint: hashValue({ featureSnapshotHash: input.run.featureSnapshotHash, algorithmVersion: input.run.algorithmVersion }),
      predictionSummary: JSON.stringify({
        candidateId: predicted?.id ?? null,
        rank: predicted?.rank ?? null,
        score: predicted?.score ?? null,
        eligible: predicted?.eligible ?? null,
        algorithmVersion: input.run.algorithmVersion
      }),
      finalOutcomeSummary: JSON.stringify({
        candidateId: input.selected.id,
        rank: input.selected.rank,
        score: input.selected.score,
        eligible: input.selected.eligible
      }),
      confidence: input.selected.confidence,
      reasonCodes: [input.reasonCode],
      bundle,
      eventType: 'prediction_reviewed',
      trustLevel: input.reasonCode === 'recommended_correct' ? 'L2' : 'L3',
      idempotencyKey: `${input.idempotencyKey}:${targetId}`,
      scope: input.scope
    })
    await this.outbox.append(manager, { caseId: input.run.caseId, targetId, event, scope: input.scope })
  }

  async ocrOutcome(manager: EntityManager, input: {
    source: LifecycleSourceDocumentEntity
    caseId: string
    idempotencyKey: string
    scope: LifecycleScope
  }) {
    if (!input.source.processorType && !input.source.recognitionProvider) return
    const targetId = 'bom.ocr_routing_policy'
    const status = input.source.status
    const event = learningEvent({
      targetId,
      decisionPoint: 'ocr_routing_outcome',
      subjectRef: `bom-case:${input.caseId}:source:${input.source.id}`,
      inputFingerprint: hashValue({
        knowledgeDocumentId: input.source.knowledgeDocumentId,
        contentHash: input.source.contentHash ?? null
      }),
      predictionSummary: JSON.stringify({
        processorType: safeCode(input.source.processorType),
        recognitionProvider: safeCode(input.source.recognitionProvider)
      }),
      finalOutcomeSummary: JSON.stringify({
        status,
        recognitionConfidenceBand: confidenceBand(input.source.recognitionConfidence)
      }),
      confidence: input.source.recognitionConfidence ?? 0.5,
      reasonCodes: [`document_processing_${status}`],
      bundle: {
        executionId: `ocr:${input.source.id}`,
        bundleId: 'bom.ocr_routing_policy:observation-only',
        bundleHash: hashValue({ targetId, processorType: input.source.processorType ?? 'default' })
      },
      eventType: 'business_outcome',
      trustLevel: status === 'recognized' || status === 'reviewed' ? 'L2' : 'L1',
      idempotencyKey: `${input.idempotencyKey}:${targetId}`,
      scope: input.scope
    })
    await this.outbox.append(manager, { caseId: input.caseId, targetId, event, scope: input.scope })
  }
}

interface BundleReference {
  executionId?: string
  bundleId: string
  bundleHash: string
}

function learningEvent(input: {
  targetId: string
  decisionPoint: string
  subjectRef: string
  inputFingerprint: string
  predictionSummary: string
  finalOutcomeSummary: string
  confidence: number
  reasonCodes: string[]
  bundle: BundleReference
  eventType: LearningEventInput['eventType']
  trustLevel: LearningEventInput['trustLevel']
  idempotencyKey: string
  scope: LifecycleScope
}): LearningEventInput {
  return {
    eventType: input.eventType,
    schemaVersion: '1.0.0',
    idempotencyKey: input.idempotencyKey,
    eventTime: new Date().toISOString(),
    scope: input.scope.organizationId
      ? { type: 'organization', key: input.scope.organizationId }
      : { type: 'tenant', key: input.scope.tenantId ?? '_system' },
    executionId: input.bundle.executionId,
    targetId: input.targetId,
    decisionPoint: input.decisionPoint,
    subjectRef: input.subjectRef,
    inputFingerprint: input.inputFingerprint,
    predictionSummary: input.predictionSummary,
    finalOutcomeSummary: input.finalOutcomeSummary,
    confidence: Math.min(1, Math.max(0, input.confidence)),
    reasonCodes: input.reasonCodes,
    capabilityVersionBundleId: input.bundle.bundleId,
    bundleHash: input.bundle.bundleHash,
    trustLevel: input.trustLevel,
    classification: 'confidential',
    redactionStatus: 'redacted'
  }
}

async function requirementBundle(manager: EntityManager, item: RequirementItemEntity, scope: LifecycleScope) {
  if (!item.extractionRunId) return null
  const run = await manager.getRepository(RequirementExtractionRunEntity).findOne({
    where: scopedWhere<RequirementExtractionRunEntity>(scope, { id: item.extractionRunId })
  })
  return bundleFromJson(run?.diagnostics?.['evolution'])
}

function bundleFromJson(value: unknown): BundleReference | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (!('bundleId' in value) || typeof value.bundleId !== 'string' || !value.bundleId ||
      !('bundleHash' in value) || typeof value.bundleHash !== 'string' || !value.bundleHash) return null
  return {
    executionId: 'executionId' in value && typeof value.executionId === 'string' ? value.executionId : undefined,
    bundleId: value.bundleId,
    bundleHash: value.bundleHash
  }
}

function requirementTargets(reason: RequirementReviewReasonCode, before: JsonObject, item: RequirementItemEntity) {
  const targets = new Set<string>(['bom.feature_binding'])
  if (
    ['wrong_unit', 'wrong_enum', 'wrong_format', 'unsupported_value'].includes(reason)
    || JSON.stringify(before['normalizedValue']) !== JSON.stringify(item.normalizedValue)
  ) targets.add('bom.normalization_policy')
  return [...targets]
}

function valueType(value: unknown) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function safeCode(value: unknown) {
  return typeof value === 'string' ? value.slice(0, 80) : null
}

function confidenceBand(value?: number) {
  if (typeof value !== 'number') return 'unknown'
  return value >= 0.9 ? 'high' : value >= 0.7 ? 'medium' : 'low'
}

function hashValue(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
