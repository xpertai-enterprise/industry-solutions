import { Injectable } from '@nestjs/common'
import type { EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../../domain/errors'
import type { JsonObject, LifecycleScope, OperationReceipt, RiskLevel } from '../../../domain/types'
import {
  LifecycleCaseEntity,
  RequirementBaselineEntity,
  RequirementCandidateEntity,
  RequirementConflictGroupEntity,
  RequirementExtractionRunEntity,
  RequirementItemEntity
} from '../../../infrastructure/entities'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { scopedWhere } from '../../core/scope'

type ActivateRunInput = {
  caseId: string
  baselineId: string
  runId: string
  expectedRevision: number
  idempotencyKey: string
  changeSummary: string
  scope: LifecycleScope
}

type DiscardRunInput = Omit<ActivateRunInput, 'expectedRevision'>

@Injectable()
export class RequirementExtractionActivationService {
  constructor(private readonly store: LifecycleStore) {}

  promote(input: ActivateRunInput) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, input.idempotencyKey, input.scope)
      if (replay) return activationReceipt(replay, 'idempotent_replay')

      const caseEntity = await this.requireCaseForUpdate(manager, input.caseId, input.scope)
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(input.expectedRevision)
      const baseline = await this.requireCurrentDraftBaseline(manager, input.caseId, input.baselineId, input.scope)
      const run = await this.requireRunForUpdate(manager, input, input.scope)
      if (run.status !== 'completed') {
        throw new DomainRuleViolation('extraction_run_not_promotable', 'Only a completed extraction run can be promoted')
      }
      if (baseline.activeExtractionRunId === run.id) {
        return {
          baselineId: baseline.id,
          extractionRunId: run.id,
          mode: run.mode ?? 'production',
          status: run.status,
          effective: true,
          disposition: 'existing_active' as const,
          caseRevision: caseEntity.revision,
          nextAction: 'review_requirements'
        }
      }

      await this.activateCompletedRun(manager, run, input.scope, input.changeSummary)
      aggregate.touch()
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'RequirementExtractionRun', run.id, 'active', [baseline.id, run.id])
      await this.store.record(manager, {
        caseId: saved.id,
        eventType: 'RequirementExtractionRunPromoted',
        aggregateType: 'RequirementExtractionRun',
        aggregateId: run.id,
        idempotencyKey: input.idempotencyKey,
        payload: { mode: run.mode ?? 'production', changeSummary: input.changeSummary },
        receipt,
        scope: input.scope
      })
      return activationReceipt(receipt, 'promoted', run.mode ?? 'production')
    })
  }

  discard(input: DiscardRunInput) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, input.idempotencyKey, input.scope)
      if (replay) return discardReceipt(replay, 'idempotent_replay')

      const caseEntity = await this.requireCaseForUpdate(manager, input.caseId, input.scope)
      const baseline = await this.requireBaseline(manager, input.caseId, input.baselineId, input.scope)
      const run = await this.requireRunForUpdate(manager, input, input.scope)
      if ((run.mode ?? 'production') !== 'test') {
        throw new DomainRuleViolation('production_run_not_discardable', 'Only a test extraction run can be discarded')
      }
      if (baseline.activeExtractionRunId === run.id || run.promotedAt) {
        throw new DomainRuleViolation('active_run_not_discardable', 'An effective extraction run cannot be discarded')
      }
      if (run.status === 'discarded') {
        return {
          baselineId: baseline.id,
          extractionRunId: run.id,
          mode: 'test' as const,
          status: run.status,
          effective: false,
          disposition: 'already_discarded' as const,
          caseRevision: caseEntity.revision,
          nextAction: 'start_requirement_extraction'
        }
      }
      if (run.status !== 'completed' && run.status !== 'failed') {
        throw new DomainRuleViolation('extraction_run_not_discardable', 'Wait for the test extraction run to finish or fail before discarding it')
      }

      run.status = 'discarded'
      run.discardedAt = new Date()
      run.discardedById = input.scope.userId
      run.diagnostics = {
        ...(run.diagnostics ?? {}),
        discard: {
          discardedAt: run.discardedAt.toISOString(),
          changeSummary: input.changeSummary
        }
      }
      await manager.getRepository(RequirementExtractionRunEntity).save(run)
      const receipt = this.store.receipt(caseEntity, 'RequirementExtractionRun', run.id, 'discarded', [baseline.id, run.id])
      await this.store.record(manager, {
        caseId: caseEntity.id,
        eventType: 'RequirementExtractionRunDiscarded',
        aggregateType: 'RequirementExtractionRun',
        aggregateId: run.id,
        idempotencyKey: input.idempotencyKey,
        payload: { mode: 'test', changeSummary: input.changeSummary },
        receipt,
        scope: input.scope
      })
      return discardReceipt(receipt, 'discarded')
    })
  }

  async activateCompletedRun(
    manager: EntityManager,
    run: RequirementExtractionRunEntity,
    scope: LifecycleScope,
    changeSummary: string
  ) {
    if (run.status !== 'completed') {
      throw new DomainRuleViolation('extraction_run_not_promotable', 'Only a completed extraction run can become effective')
    }
    const baseline = await this.requireCurrentDraftBaseline(manager, run.caseId, run.baselineId, scope)
    await this.assertActivationFreshness(manager, baseline, run, scope)
    await this.materializeCandidates(manager, run, scope)
    baseline.activeExtractionRunId = run.id
    run.promotedAt = run.promotedAt ?? new Date()
    run.promotedById = run.promotedById ?? scope.userId
    run.diagnostics = {
      ...(run.diagnostics ?? {}),
      promotion: {
        promotedAt: run.promotedAt.toISOString(),
        changeSummary
      }
    }
    await manager.getRepository(RequirementBaselineEntity).save(baseline)
    await manager.getRepository(RequirementExtractionRunEntity).save(run)
  }

  /**
   * Prevents late finalization or promotion from moving the active pointer
   * backwards. Supplemental results are valid only while their immutable base
   * Run is still the baseline's current active snapshot.
   */
  private async assertActivationFreshness(
    manager: EntityManager,
    baseline: RequirementBaselineEntity,
    run: RequirementExtractionRunEntity,
    scope: LifecycleScope
  ) {
    if (run.kind === 'supplemental' && run.baseRunId !== baseline.activeExtractionRunId) {
      throw new DomainRuleViolation(
        'extraction_run_obsolete',
        'Supplemental extraction can only activate against its current active base Run'
      )
    }
    if (!baseline.activeExtractionRunId || baseline.activeExtractionRunId === run.id) return
    const active = await manager.getRepository(RequirementExtractionRunEntity).findOne({
      where: scopedWhere<RequirementExtractionRunEntity>(scope, {
        id: baseline.activeExtractionRunId,
        baselineId: baseline.id,
        caseId: baseline.caseId
      })
    })
    if (active && active.createdAt.getTime() > run.createdAt.getTime()) {
      throw new DomainRuleViolation(
        'extraction_run_obsolete',
        'An older extraction Run cannot replace a newer active snapshot'
      )
    }
  }

  private async materializeCandidates(manager: EntityManager, run: RequirementExtractionRunEntity, scope: LifecycleScope) {
    const candidateRepository = manager.getRepository(RequirementCandidateEntity)
    const requirementRepository = manager.getRepository(RequirementItemEntity)
    const [candidates, previousRequirements, conflicts] = await Promise.all([
      candidateRepository.find({
        where: scopedWhere<RequirementCandidateEntity>(scope, { runId: run.id, active: true }),
        order: { scopeId: 'ASC', requirementKey: 'ASC', id: 'ASC' }
      }),
      requirementRepository.find({
        where: scopedWhere<RequirementItemEntity>(scope, { caseId: run.caseId, baselineId: run.baselineId })
      }),
      manager.getRepository(RequirementConflictGroupEntity).find({
        where: scopedWhere<RequirementConflictGroupEntity>(scope, { runId: run.id, active: true })
      })
    ])
    const conflictByKey = new Map(conflicts.map((conflict) => [`${conflict.scopeId}|${conflict.requirementKey}`, conflict]))
    const groups = new Map<string, RequirementCandidateEntity[]>()
    for (const candidate of candidates) {
      if (candidate.status === 'invalid' || candidate.status === 'unmapped') continue
      const key = `${candidate.scopeId}|${candidate.requirementKey}`
      groups.set(key, [...(groups.get(key) ?? []), candidate])
    }

    const projectedKeys = new Set<string>()
    for (const [key, group] of groups) {
      const first = group[0]
      const existing = previousRequirements.find((item) => `${item.scopeId}|${item.requirementKey}` === key)
      projectedKeys.add(key)
      if (existing?.status === 'confirmed' || existing?.status === 'rejected') continue

      const isConflict = group.length > 1 || group.some((candidate) => candidate.status === 'conflict')
      const conflict = conflictByKey.get(key)
      const confidence = Math.max(...group.map((candidate) => candidate.decisionConfidence))
      const riskLevel = isConflict ? elevateRisk(first.riskLevel) : first.riskLevel
      await requirementRepository.save(requirementRepository.create({
        ...(existing ?? {}),
        id: existing?.id,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        scopeKey: first.scopeKey,
        caseId: run.caseId,
        baselineId: run.baselineId,
        scopeId: first.scopeId,
        productLineKey: first.productLineKey,
        requirementKey: first.requirementKey,
        category: first.category,
        rawValue: isConflict ? group.map((candidate) => candidate.rawValues) : first.rawValues,
        normalizedValue: isConflict
          ? { alternatives: group.map((candidate) => candidate.normalizedValue), conflictGroupId: conflict?.id ?? null }
          : first.normalizedValue,
        unit: first.unit,
        status: isConflict ? 'conflict' : 'candidate',
        riskLevel,
        confidence,
        confidenceBand: confidence >= 0.9 && riskLevel === 'low' ? 'high' : confidence >= 0.75 ? 'medium' : 'low',
        confidenceBreakdown: first.confidenceBreakdown,
        evidence: group.flatMap((candidate) => candidate.evidence),
        extractionRunId: run.id,
        extractionContractId: run.contractId,
        reviewedById: undefined,
        reviewedAt: undefined,
        reviewComment: undefined
      }))
    }

    for (const item of previousRequirements) {
      const key = `${item.scopeId}|${item.requirementKey}`
      if (projectedKeys.has(key) || !item.extractionRunId || item.extractionRunId === run.id) continue
      if (item.status === 'confirmed' || item.status === 'rejected') continue
      item.status = 'conflict'
      item.reviewComment = 'Evidence is stale because the promoted extraction run did not reproduce this requirement.'
      await requirementRepository.save(item)
    }
  }

  private async requireCaseForUpdate(manager: EntityManager, caseId: string, scope: LifecycleScope) {
    const entity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId }),
      lock: { mode: 'pessimistic_write' }
    })
    if (!entity) throw new DomainRuleViolation('case_not_found', 'Lifecycle Case was not found')
    return entity
  }

  private async requireBaseline(manager: EntityManager, caseId: string, baselineId: string, scope: LifecycleScope) {
    const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
      where: scopedWhere<RequirementBaselineEntity>(scope, { id: baselineId, caseId }),
      lock: { mode: 'pessimistic_write' }
    })
    if (!baseline) throw new DomainRuleViolation('baseline_not_found', 'Requirement baseline was not found')
    return baseline
  }

  private async requireCurrentDraftBaseline(manager: EntityManager, caseId: string, baselineId: string, scope: LifecycleScope) {
    const baseline = await this.requireBaseline(manager, caseId, baselineId, scope)
    if (baseline.status !== 'draft') throw new DomainRuleViolation('baseline_not_editable', 'Requirement baseline is not an editable draft')
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (caseEntity?.baselineId !== baseline.id) throw new DomainRuleViolation('baseline_not_current', 'Requirement baseline is not current for this Case')
    return baseline
  }

  private async requireRunForUpdate(
    manager: EntityManager,
    input: { caseId: string; baselineId: string; runId: string },
    scope: LifecycleScope
  ) {
    const run = await manager.getRepository(RequirementExtractionRunEntity).findOne({
      where: scopedWhere<RequirementExtractionRunEntity>(scope, {
        id: input.runId,
        caseId: input.caseId,
        baselineId: input.baselineId
      }),
      lock: { mode: 'pessimistic_write' }
    })
    if (!run) throw new DomainRuleViolation('extraction_run_not_found', 'Requirement extraction run was not found')
    return run
  }
}

function activationReceipt(
  receipt: OperationReceipt,
  disposition: 'promoted' | 'idempotent_replay',
  mode: 'production' | 'test' = 'test'
) {
  return {
    baselineId: receipt.changedIds?.[0] ?? null,
    extractionRunId: receipt.aggregateId,
    mode,
    status: 'completed' as const,
    effective: true,
    disposition,
    caseRevision: receipt.revision,
    nextAction: 'review_requirements'
  }
}

function discardReceipt(receipt: OperationReceipt, disposition: 'discarded' | 'idempotent_replay') {
  return {
    extractionRunId: receipt.aggregateId,
    mode: 'test' as const,
    status: 'discarded' as const,
    effective: false,
    disposition,
    caseRevision: receipt.revision,
    nextAction: 'start_requirement_extraction'
  }
}

function elevateRisk(value: RiskLevel): RiskLevel {
  return value === 'low' ? 'medium' : 'high'
}
