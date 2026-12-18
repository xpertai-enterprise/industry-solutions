import { Injectable } from '@nestjs/common'
import { In, type EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../../domain/errors'
import { parseRequirementExtractionContract, stableJson } from '../../../domain/requirement-extraction'
import type { JsonObject, LifecycleScope } from '../../../domain/types'
import {
  LifecycleSourceDocumentEntity,
  RequirementBaselineEntity,
  RequirementCandidateEntity,
  RequirementExtractionContractEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity,
  RequirementItemEntity,
  RequirementObservationEntity,
  type RequirementSupplementReason
} from '../../../infrastructure/entities'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { findActiveExtractionRun, findPendingSupplementRun } from './requirement-extraction-run-selection'
import { scopedColumns, scopedWhere } from '../../core/scope'

export interface StartRequirementSupplementInput {
  caseId: string
  baselineId: string
  baseRunId?: string
  requestId: string
  targetRequirementKeys?: string[]
  sourceDocumentIds?: string[]
  reason: RequirementSupplementReason
  changeSummary: string
  scope: LifecycleScope
}

type RequirementSupplementStartDisposition = 'created' | 'idempotent_replay' | 'existing_pending'

interface RequirementSupplementStartResultOptions {
  disposition: RequirementSupplementStartDisposition
  inheritedObservationCount?: number
  inheritedSourceCount?: number
  requestedTargetRequirementKeys?: string[]
  requestedSourceDocumentIds?: string[]
}

/** Creates immutable child extraction rounds without reopening a completed run. */
@Injectable()
export class RequirementExtractionSupplementService {
  constructor(private readonly store: LifecycleStore) {}

  startSupplement(input: StartRequirementSupplementInput) {
    return this.store.transaction(async (manager) => {
      const caseEntity = await this.store.requireCase(manager, input.caseId, input.scope)
      this.store.assertActionAvailable(caseEntity, 'run_inquiry_agent')
      const baselineRepository = manager.getRepository(RequirementBaselineEntity)
      const baseline = await baselineRepository.findOne({
        where: scopedWhere<RequirementBaselineEntity>(input.scope, { id: input.baselineId, caseId: input.caseId }),
        lock: { mode: 'pessimistic_write' }
      })
      if (!baseline || baseline.status !== 'draft' || caseEntity.baselineId !== baseline.id) {
        throw new DomainRuleViolation('baseline_not_supplementable', 'Only the current editable requirement baseline can receive a supplemental extraction run')
      }

      const runRepository = manager.getRepository(RequirementExtractionRunEntity)
      const replay = await runRepository.findOne({
        where: scopedWhere<RequirementExtractionRunEntity>(input.scope, {
          baselineId: input.baselineId,
          requestId: input.requestId
        })
      })
      if (replay) {
        return this.startResult(replay, {
          disposition: 'idempotent_replay',
          requestedTargetRequirementKeys: input.targetRequirementKeys,
          requestedSourceDocumentIds: input.sourceDocumentIds
        })
      }

      const pending = await findPendingSupplementRun(manager, baseline, input.scope)
      if (pending) {
        return this.startResult(pending, {
          disposition: 'existing_pending',
          requestedTargetRequirementKeys: input.targetRequirementKeys,
          requestedSourceDocumentIds: input.sourceDocumentIds
        })
      }
      const active = await findActiveExtractionRun(manager, baseline, input.scope)
      const baseRun = input.baseRunId
        ? await runRepository.findOne({
            where: scopedWhere<RequirementExtractionRunEntity>(input.scope, {
              id: input.baseRunId,
              baselineId: baseline.id,
              caseId: input.caseId
            })
          })
        : active
      if (!baseRun || baseRun.status !== 'completed') {
        throw new DomainRuleViolation('supplement_base_run_not_completed', 'Supplemental extraction requires a completed base run')
      }
      if (active && active.id !== baseRun.id) {
        throw new DomainRuleViolation('supplement_base_run_not_active', 'Supplemental extraction must branch from the currently active extraction run', [active.id])
      }

      const contractEntity = await manager.getRepository(RequirementExtractionContractEntity).findOne({
        where: scopedWhere<RequirementExtractionContractEntity>(input.scope, { id: baseRun.contractId })
      })
      if (!contractEntity) throw new DomainRuleViolation('extraction_contract_not_found', 'Requirement extraction contract was not found')
      const contract = parseRequirementExtractionContract(contractEntity.snapshot)
      const contractKeys = new Set(contract.fields.map((field) => field.key))
      const targetRequirementKeys = await this.resolveTargetRequirementKeys(manager, input, baseRun, contractKeys)
      const unknownKeys = targetRequirementKeys.filter((key) => !contractKeys.has(key))
      if (unknownKeys.length) {
        throw new DomainRuleViolation(
          'supplement_contract_extension_required',
          'Supplement targets must already exist in the immutable extraction contract; extend the Super BOM profile and create a new baseline for new fields',
          unknownKeys
        )
      }

      const governedSources = await manager.getRepository(LifecycleSourceDocumentEntity).find({
        where: scopedWhere<LifecycleSourceDocumentEntity>(input.scope, { caseId: input.caseId })
      })
      if (!governedSources.length) throw new DomainRuleViolation('extraction_sources_empty', 'At least one governed source is required')
      const governedIds = new Set(governedSources.map((source) => source.id))
      const targetSourceDocumentIds = [...new Set(input.sourceDocumentIds?.length
        ? input.sourceDocumentIds
        : governedSources.map((source) => source.id))]
      const invalidSourceIds = targetSourceDocumentIds.filter((id) => !governedIds.has(id))
      if (invalidSourceIds.length) {
        throw new DomainRuleViolation('supplement_source_not_governed', 'Every supplemental source must be governed by this Case', invalidSourceIds)
      }

      const run = await runRepository.save(runRepository.create({
        ...scopedColumns(input.scope),
        caseId: input.caseId,
        baselineId: input.baselineId,
        contractId: baseRun.contractId,
        requestId: input.requestId,
        status: 'collecting',
        mode: baseRun.mode ?? 'production',
        kind: 'supplemental',
        baseRunId: baseRun.id,
        rootRunId: baseRun.rootRunId ?? baseRun.id,
        sequence: Math.max(1, baseRun.sequence ?? 1) + 1,
        targetRequirementKeys,
        targetSourceDocumentIds,
        supplementReason: input.reason,
        diagnostics: {
          supplement: {
            baseRunId: baseRun.id,
            reason: input.reason,
            targetRequirementKeys,
            targetSourceDocumentIds,
            changeSummary: input.changeSummary
          }
        }
      }))

      const baseObservations = await manager.getRepository(RequirementObservationEntity).find({
        where: scopedWhere<RequirementObservationEntity>(input.scope, { runId: baseRun.id })
      })
      const observationRepository = manager.getRepository(RequirementObservationEntity)
      if (baseObservations.length) {
        await observationRepository.save(baseObservations.map((observation) => observationRepository.create({
          ...scopedColumns(input.scope),
          runId: run.id,
          caseId: run.caseId,
          baselineId: run.baselineId,
          sourceDocumentId: observation.sourceDocumentId,
          observationKey: `inherit:${observation.originObservationId ?? observation.id}`,
          originObservationId: observation.originObservationId ?? observation.id,
          provenance: 'inherited',
          rawAttribute: observation.rawAttribute,
          suggestedRequirementKey: observation.suggestedRequirementKey,
          mappedRequirementKey: observation.mappedRequirementKey,
          rawValue: observation.rawValue,
          rawUnit: observation.rawUnit,
          scopeId: observation.scopeId,
          productLineKey: observation.productLineKey,
          equipmentTag: observation.equipmentTag,
          polarity: observation.polarity,
          recognitionConfidence: observation.recognitionConfidence,
          agentMappingConfidence: observation.agentMappingConfidence,
          status: observation.status,
          evidence: observation.evidence,
          validationMessage: observation.validationMessage
        })))
      }

      const baseSourceStates = await manager.getRepository(RequirementExtractionSourceEntity).find({
        where: scopedWhere<RequirementExtractionSourceEntity>(input.scope, { runId: baseRun.id })
      })
      const targetedSources = new Set(targetSourceDocumentIds)
      const inheritedStates = baseSourceStates.filter((state) => !targetedSources.has(state.sourceDocumentId))
      const sourceRepository = manager.getRepository(RequirementExtractionSourceEntity)
      if (inheritedStates.length) {
        await sourceRepository.save(inheritedStates.map((state) => sourceRepository.create({
          ...scopedColumns(input.scope),
          runId: run.id,
          caseId: run.caseId,
          baselineId: run.baselineId,
          sourceDocumentId: state.sourceDocumentId,
          inheritedFromSourceStateId: state.inheritedFromSourceStateId ?? state.id,
          sourceName: state.sourceName,
          status: state.status,
          observationCount: state.observationCount,
          retrievalAttemptCount: state.retrievalAttemptCount,
          successfulRetrievalCount: state.successfulRetrievalCount,
          searchedRequirementKeys: state.searchedRequirementKeys,
          gapSearchAttemptCount: state.gapSearchAttemptCount,
          gapSearchRequirementKeys: state.gapSearchRequirementKeys,
          changeSummary: `Inherited from extraction run ${baseRun.id}`,
          errorCode: state.errorCode,
          errorMessage: state.errorMessage,
          lastRetrievalAt: state.lastRetrievalAt,
          completedAt: state.completedAt
        })))
      }

      if (!baseline.activeExtractionRunId) {
        baseline.activeExtractionRunId = baseRun.id
        await baselineRepository.save(baseline)
      }
      return this.startResult(run, {
        disposition: 'created',
        inheritedObservationCount: baseObservations.length,
        inheritedSourceCount: inheritedStates.length,
        requestedTargetRequirementKeys: targetRequirementKeys,
        requestedSourceDocumentIds: targetSourceDocumentIds
      })
    })
  }

  getDiff(input: { caseId: string; baselineId: string; runId: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const run = await manager.getRepository(RequirementExtractionRunEntity).findOne({
        where: scopedWhere<RequirementExtractionRunEntity>(input.scope, {
          id: input.runId,
          caseId: input.caseId,
          baselineId: input.baselineId,
          kind: 'supplemental'
        })
      })
      if (!run?.baseRunId) throw new DomainRuleViolation('supplement_run_not_found', 'Supplemental extraction run was not found')
      const repository = manager.getRepository(RequirementCandidateEntity)
      const [before, after] = await Promise.all([
        repository.find({ where: scopedWhere<RequirementCandidateEntity>(input.scope, { runId: run.baseRunId, active: true }) }),
        repository.find({ where: scopedWhere<RequirementCandidateEntity>(input.scope, { runId: run.id, active: true }) })
      ])
      const byField = (items: RequirementCandidateEntity[]) => new Map(items.map((item) => [`${item.scopeId}|${item.requirementKey}`, item]))
      const beforeByField = byField(before)
      const afterByField = byField(after)
      const keys = [...new Set([...beforeByField.keys(), ...afterByField.keys()])].sort()
      const changes = keys.map((key) => {
        const previous = beforeByField.get(key)
        const current = afterByField.get(key)
        const changeType = !previous ? 'added' : !current ? 'removed' : stableJson(previous.normalizedValue) !== stableJson(current.normalizedValue) || previous.status !== current.status ? 'changed' : 'unchanged'
        return {
          scopeId: current?.scopeId ?? previous?.scopeId ?? 'case',
          requirementKey: current?.requirementKey ?? previous?.requirementKey ?? key,
          changeType,
          previousValue: previous?.normalizedValue ?? null,
          currentValue: current?.normalizedValue ?? null,
          previousConfidence: previous?.decisionConfidence ?? null,
          currentConfidence: current?.decisionConfidence ?? null,
          confidenceImproved: Boolean(previous && current && current.decisionConfidence > previous.decisionConfidence)
        }
      })
      return {
        runId: run.id,
        baseRunId: run.baseRunId,
        status: run.status,
        sequence: run.sequence,
        targetRequirementKeys: run.targetRequirementKeys,
        summary: {
          added: changes.filter((item) => item.changeType === 'added').length,
          changed: changes.filter((item) => item.changeType === 'changed').length,
          removed: changes.filter((item) => item.changeType === 'removed').length,
          unchanged: changes.filter((item) => item.changeType === 'unchanged').length,
          confidenceImproved: changes.filter((item) => item.confidenceImproved).length
        },
        changes: changes.filter((item) => item.changeType !== 'unchanged' || item.confidenceImproved).slice(0, 100)
      }
    })
  }

  private async resolveTargetRequirementKeys(
    manager: EntityManager,
    input: StartRequirementSupplementInput,
    baseRun: RequirementExtractionRunEntity,
    contractKeys: Set<string>
  ) {
    const requested = [...new Set((input.targetRequirementKeys ?? []).map((key) => key.trim()).filter(Boolean))]
    if (requested.length) return requested
    const fieldDiagnostics = Array.isArray(baseRun.diagnostics['fieldDiagnostics']) ? baseRun.diagnostics['fieldDiagnostics'] : []
    const diagnosticKeys = fieldDiagnostics.flatMap((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || item['status'] === 'mapped') return []
      return typeof item['fieldKey'] === 'string' ? [item['fieldKey']] : []
    })
    const lowConfidence = await manager.getRepository(RequirementItemEntity).find({
      where: scopedWhere<RequirementItemEntity>(input.scope, {
        caseId: input.caseId,
        baselineId: input.baselineId,
        extractionRunId: baseRun.id,
        confidenceBand: In(['low', 'medium'])
      })
    })
    const derived = [...new Set([...diagnosticKeys, ...lowConfidence.map((item) => item.requirementKey)])]
      .filter((key) => contractKeys.has(key))
    if (!derived.length) {
      throw new DomainRuleViolation('supplement_targets_empty', 'Select at least one contract field for supplemental extraction')
    }
    return derived
  }

  private startResult(run: RequirementExtractionRunEntity, options: RequirementSupplementStartResultOptions) {
    const requestedTargetRequirementKeys = [...new Set(options.requestedTargetRequirementKeys ?? [])]
    const requestedSourceDocumentIds = [...new Set(options.requestedSourceDocumentIds ?? [])]
    const targetRequirementKeys = run.targetRequirementKeys ?? []
    const targetSourceDocumentIds = run.targetSourceDocumentIds ?? []
    const targetKeySet = new Set(targetRequirementKeys)
    const targetSourceSet = new Set(targetSourceDocumentIds)
    const uncoveredTargetRequirementKeys = requestedTargetRequirementKeys.filter((key) => !targetKeySet.has(key))
    const uncoveredSourceDocumentIds = requestedSourceDocumentIds.filter((id) => !targetSourceSet.has(id))
    const resumable = uncoveredTargetRequirementKeys.length === 0 && uncoveredSourceDocumentIds.length === 0
    const existingPending = options.disposition === 'existing_pending'
    return {
      id: run.id,
      runId: run.id,
      caseId: run.caseId,
      baselineId: run.baselineId,
      contractId: run.contractId,
      status: run.status,
      mode: run.mode ?? 'production',
      kind: run.kind,
      baseRunId: run.baseRunId ?? null,
      rootRunId: run.rootRunId ?? null,
      sequence: run.sequence,
      requestId: run.requestId,
      reason: run.supplementReason ?? null,
      targetRequirementKeys,
      targetSourceDocumentIds,
      requestedTargetRequirementKeys,
      requestedSourceDocumentIds,
      uncoveredTargetRequirementKeys,
      uncoveredSourceDocumentIds,
      disposition: options.disposition,
      created: options.disposition === 'created',
      replayed: options.disposition === 'idempotent_replay',
      resumed: existingPending,
      resumable,
      inheritedObservationCount: options.inheritedObservationCount ?? 0,
      inheritedSourceCount: options.inheritedSourceCount ?? 0,
      message: existingPending
        ? resumable
          ? `A supplemental extraction run is already in progress. Resume the returned runId ${run.id}; do not create or guess another run identifier.`
          : `A supplemental extraction run is already in progress, but it does not cover every requested target. Use the returned runId ${run.id} only for its immutable targets; complete or fail it before starting another supplemental run for uncovered targets.`
        : options.disposition === 'idempotent_replay'
          ? `The same start request was already accepted. Continue with the returned runId ${run.id}.`
          : `Supplemental extraction run ${run.id} was created.`,
      nextAction: existingPending && !resumable
        ? 'Do not write uncovered targets into this immutable run. Complete or explicitly fail the current pending supplement, then start a new supplement for the uncovered targets.'
        : 'Use exactly the returned runId. Search only the targeted fields in the selected governed sources, append evidence-bounded Observations, resolve candidates, inspect the diff, then finalize the supplemental run.'
    }
  }
}
