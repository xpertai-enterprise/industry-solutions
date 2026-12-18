import { Injectable, Optional } from '@nestjs/common'
import type { CapabilityExecutionPlan, EvolutionRuntimeObservationInput } from '@xpert-ai/contracts'
import type { EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../../domain/errors'
import {
  buildConfidenceBreakdown,
  buildRequirementExtractionContract,
  buildTechnicalNoticeRequirementExtractionContract,
  confidenceBreakdownToJson,
  contractSnapshotToJson,
  extractionKey,
  normalizeObservation,
  parseRequirementExtractionContract,
  projectRequirementExtractionContractForReview,
  requirementContractFieldAppliesToScope,
  requireVisualExtractionRule,
  stableJson,
  visualExtractionRulesForFields,
  type RequirementEvolutionPolicies,
  type RequirementConfidenceBreakdown,
  type RequirementContractField,
  type RequirementExtractionContractSnapshot,
  type RequirementVisualExtractionRule
} from '../../../domain/requirement-extraction'
import type { EvidenceAgentContext, EvidenceReference, JsonObject, JsonValue, LifecycleScope } from '../../../domain/types'
import { unresolvedExtractionBlockingIssues } from '../../../domain/requirement-extraction-blockers'
import {
  buildRequirementFieldDiagnostics,
  currentRequirementsForRun,
  historicalRequirementsForRun
} from '../../../domain/requirement-run-projection'
import {
  LifecycleSourceDocumentEntity,
  LifecycleCaseEntity,
  RequirementBaselineEntity,
  RequirementCandidateEntity,
  RequirementConflictGroupEntity,
  RequirementExtractionContractEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity,
  RequirementItemEntity,
  RequirementObservationEntity
} from '../../../infrastructure/entities'
import { CaseMasterDataContextService } from '../master-data-context/case-master-data-context.service'
import { RequirementExtractionActivationService } from './requirement-extraction-activation.service'
import { RequirementExtractionDelegationService } from './requirement-extraction-delegation.service'
import { RequirementExtractionSourceStateService } from './requirement-extraction-source-state.service'
import {
  findActiveExtractionRun,
  findCurrentPendingInitialRun,
  findPendingSupplementRun,
  isPendingExtractionRun
} from './requirement-extraction-run-selection'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../core/scope'
import { BomEvolutionRuntimeService } from '../../../evolution/bom-evolution-runtime.service'

export interface RequirementObservationInput {
  caseId: string
  baselineId: string
  runId: string
  sourceDocumentId: string
  observationKey: string
  rawAttribute: string
  suggestedRequirementKey?: string
  rawValue: JsonValue
  rawUnit?: string
  scopeId?: string
  productLineKey?: string
  equipmentTag?: string
  polarity: 'asserted' | 'negated' | 'exception'
  recognitionConfidence?: number
  agentMappingConfidence?: number
  visualExtractionRuleId?: string
  evidence: EvidenceReference
  finalizeSource?: boolean
  changeSummary: string
  scope: LifecycleScope
}

@Injectable()
export class RequirementExtractionService {
  constructor(
    private readonly store: LifecycleStore,
    private readonly masterDataContext: CaseMasterDataContextService,
    private readonly sourceStates: RequirementExtractionSourceStateService,
    private readonly activation: RequirementExtractionActivationService,
    @Optional() private readonly evolutionRuntime?: BomEvolutionRuntimeService,
    @Optional() private readonly delegation?: RequirementExtractionDelegationService
  ) {}

  /**
   * Starts one initial computation for a draft business baseline. The baseline
   * row lock makes duplicate clicks deterministic: the same request is replayed,
   * while a different request reuses the current non-terminal Run.
   */
  async beginExtraction(input: {
    caseId: string
    baselineId: string
    requestId: string
    mode?: 'production' | 'test'
    changeSummary?: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const caseEntity = await this.store.requireCase(manager, input.caseId, input.scope)
      this.store.assertActionAvailable(caseEntity, 'run_inquiry_agent')
      const baseline = await this.requireDraftBaseline(manager, input.caseId, input.baselineId, input.scope)
      if (caseEntity.baselineId !== input.baselineId) {
        throw new DomainRuleViolation('baseline_not_extractable', 'Only the current draft requirement baseline can be extracted')
      }
      const runRepository = manager.getRepository(RequirementExtractionRunEntity)
      const replay = await runRepository.findOne({
        where: scopedWhere<RequirementExtractionRunEntity>(input.scope, {
          baselineId: input.baselineId,
          requestId: input.requestId
        })
      })
      if (replay) {
        return {
          disposition: 'replayed' as const,
          run: this.runView(replay, await this.requireContract(manager, replay.contractId, input.scope))
        }
      }

      const existing = await findCurrentPendingInitialRun(manager, baseline, input.scope)
      if (existing) {
        return {
          disposition: 'existing_active' as const,
          run: this.runView(existing, await this.requireContract(manager, existing.contractId, input.scope))
        }
      }

      const contract = await this.ensureContract(manager, {
        caseId: input.caseId,
        baselineId: input.baselineId,
        productFamily: caseEntity.productFamily,
        scope: input.scope
      })
      const executionId = `bom-requirement-extraction:${input.requestId}`
      const evolutionPlan = await this.evolutionRuntime?.resolveAndPin({
        executionId,
        subjectKey: input.caseId,
        scope: input.scope
      })
      const run = await runRepository.save(runRepository.create({
        ...scopedColumns(input.scope),
        caseId: input.caseId,
        baselineId: input.baselineId,
        contractId: contract.id,
        requestId: input.requestId,
        status: 'collecting',
        kind: 'initial',
        mode: input.mode ?? 'production',
        rootRunId: undefined,
        sequence: 1,
        targetRequirementKeys: [],
        targetSourceDocumentIds: [],
        diagnostics: {
          request: {
            mode: input.mode ?? 'production',
            changeSummary: input.changeSummary ?? 'Start governed requirement extraction'
          },
          ...(evolutionPlan ? { evolution: {
            executionId,
            bundleId: evolutionPlan.bundle.bundleId,
            bundleHash: evolutionPlan.bundle.bundleHash,
            executionMode: evolutionPlan.executionMode
          } } : {})
        }
      }))
      return {
        disposition: 'created' as const,
        run: this.runView(run, contract)
      }
    })
  }

  /**
   * Supersedes the exact current extraction Run selected by the user. The
   * baseline lock and current-run comparison reject stale View actions instead
   * of terminating a newer initial or supplemental attempt by accident.
   * Superseded is terminal even if platform cancellation later fails.
   */
  supersedeRun(input: {
    caseId: string
    baselineId: string
    runId: string
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const baseline = await this.requireDraftBaseline(manager, input.caseId, input.baselineId, input.scope)
      const run = await manager.getRepository(RequirementExtractionRunEntity).findOne({
        where: scopedWhere<RequirementExtractionRunEntity>(input.scope, {
          id: input.runId,
          caseId: input.caseId,
          baselineId: input.baselineId
        }),
        lock: { mode: 'pessimistic_write' }
      })
      if (!run) {
        throw new DomainRuleViolation('extraction_run_not_found', 'The selected extraction Run was not found')
      }
      if (!isPendingExtractionRun(run)) {
        throw new DomainRuleViolation('extraction_run_not_restartable', 'Only a non-terminal extraction Run can be terminated and restarted')
      }
      const current = run.kind === 'supplemental'
        ? await findPendingSupplementRun(manager, baseline, input.scope)
        : await findCurrentPendingInitialRun(manager, baseline, input.scope)
      if (!current || current.id !== run.id) {
        throw new DomainRuleViolation(
          'extraction_run_restart_stale',
          'The selected extraction Run is no longer current; refresh before restarting'
        )
      }
      run.status = 'superseded'
      run.failureMessage = 'Superseded by an explicit user restart.'
      run.completedAt = new Date()
      run.diagnostics = {
        ...(run.diagnostics ?? {}),
        superseded: {
          at: run.completedAt.toISOString(),
          ...(input.scope.userId ? { by: input.scope.userId } : {}),
          changeSummary: input.changeSummary
        }
      }
      await manager.getRepository(RequirementExtractionRunEntity).save(run)
      return {
        disposition: 'superseded' as const,
        run: this.runView(run, await this.requireContract(manager, run.contractId, input.scope))
      }
    })
  }

  linkAssistantExecution(input: {
    runId: string
    taskId?: string
    executionId?: string
    conversationId?: string
    threadId?: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireRun(manager, input.runId, input.scope)
      if (run.status === 'superseded') return { linked: false, reason: 'superseded' as const }
      run.taskId = input.taskId
      run.executionId = input.executionId
      run.conversationId = input.conversationId
      run.threadId = input.threadId
      await manager.getRepository(RequirementExtractionRunEntity).save(run)
      return { linked: true }
    })
  }

  failRun(input: { runId: string; message: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireRun(manager, input.runId, input.scope)
      if (run.status === 'completed' || run.status === 'discarded' || run.status === 'superseded') return
      run.status = 'failed'
      run.failureMessage = input.message.slice(0, 4000)
      run.completedAt = new Date()
      await manager.getRepository(RequirementExtractionRunEntity).save(run)
    })
  }

  getContract(input: {
    caseId: string
    baselineId: string
    runId: string
    page?: number
    pageSize?: number
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireRunForBaseline(manager, input, input.scope)
      const contract = await this.requireContract(manager, run.contractId, input.scope)
      const snapshot = parseRequirementExtractionContract(contract.snapshot)
      const page = Math.max(1, input.page ?? 1)
      const pageSize = Math.min(50, Math.max(1, input.pageSize ?? 20))
      const start = (page - 1) * pageSize
      const fields = snapshot.fields.slice(start, start + pageSize)
      return {
        runId: run.id,
        status: run.status,
        contract: this.contractSummary(contract, snapshot),
        fields,
        visualExtractionRules: visualExtractionRulesForFields(snapshot, fields.map((field) => field.key)),
        total: snapshot.fields.length,
        page,
        pageSize,
        nextAction: 'List governed sources, then search each exact source. The first exact-source retrieval starts source extraction automatically.'
      }
    })
  }

  beginSource(input: {
    caseId: string
    baselineId: string
    runId: string
    sourceDocumentId: string
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireWritableRunForBaseline(manager, input, input.scope)
      const source = await this.requireSource(manager, input.caseId, input.sourceDocumentId, input.scope)
      const existing = await this.sourceStates.find(manager, run.id, source.id, input.scope)
      if (existing) return sourceStateResult(existing, true)
      if (run.status !== 'collecting') {
        throw new DomainRuleViolation('extraction_run_not_collecting', 'Extraction run is not accepting new source work')
      }
      if (!['recognized', 'reviewed'].includes(source.status)) {
        throw new DomainRuleViolation('source_not_ready', `Source '${source.name}' is not ready for extraction`)
      }
      const state = await this.sourceStates.begin(manager, run, source, input.changeSummary, input.scope)
      return sourceStateResult(state, false)
    })
  }

  private async ensureSourceStarted(
    manager: EntityManager,
    input: {
      caseId: string
      baselineId: string
      runId: string
      sourceDocumentId: string
      changeSummary: string
      scope: LifecycleScope
    }
  ) {
    const run = await this.requireCollectingRun(manager, input, input.scope)
    const source = await this.requireSource(manager, input.caseId, input.sourceDocumentId, input.scope)
    const existing = await this.sourceStates.find(manager, run.id, source.id, input.scope)
    if (existing) return { run, source, state: existing }
    if (!['recognized', 'reviewed'].includes(source.status)) {
      throw new DomainRuleViolation('source_not_ready', `Source '${source.name}' is not ready for extraction`)
    }
    const state = await this.sourceStates.begin(manager, run, source, input.changeSummary, input.scope)
    return { run, source, state }
  }

  getSourceRetrievalBoundary(input: {
    caseId: string
    baselineId: string
    runId: string
    sourceDocumentId: string
    requirementKeys?: string[]
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const { run, source, state } = await this.ensureSourceStarted(manager, input)
      await this.sourceStates.requireSearchable(manager, run.id, source.id, input.scope)
      if (!source.knowledgebaseId || !source.knowledgeDocumentId) {
        throw new DomainRuleViolation(
          'source_knowledge_reference_missing',
          'The governed source is not linked to an Xpert KnowledgeDocument'
        )
      }
      const visualExtractionRules = input.requirementKeys?.length
        ? visualExtractionRulesForFields(
            parseRequirementExtractionContract((await this.requireContract(manager, run.contractId, input.scope)).snapshot),
            input.requirementKeys
          )
        : []
      return {
        sourceDocumentId: source.id,
        sourceName: source.name,
        sourceType: source.sourceType,
        knowledgebaseId: source.knowledgebaseId,
        knowledgeDocumentId: source.knowledgeDocumentId,
        folderPath: source.folderPathSnapshot ?? null,
        snapshotRevision: source.snapshotRevision ?? null,
        recognitionConfidence: source.recognitionConfidence ?? null,
        sourceStatus: state.status,
        visualExtractionRules
      }
    })
  }

  /**
   * Returns the lifecycle-side allow-list used to correlate folder-scoped
   * retrieval hits. This does not turn a folder hit into evidence: each hit
   * must still be opened through getSourceRetrievalBoundary, which
   * idempotently starts extraction for that exact document when needed.
   */
  getRetrievalScopeBoundary(input: {
    caseId: string
    baselineId: string
    runId: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireCollectingRun(manager, input, input.scope)
      const sources = await manager.getRepository(LifecycleSourceDocumentEntity).find({
        where: scopedWhere<LifecycleSourceDocumentEntity>(input.scope, { caseId: input.caseId }),
        order: { updatedAt: 'DESC' }
      })
      return {
        runId: run.id,
        caseId: input.caseId,
        sources: sources.map((source) => ({
          sourceDocumentId: source.id,
          sourceName: source.name,
          sourceType: source.sourceType,
          status: source.status,
          knowledgebaseId: source.knowledgebaseId ?? null,
          knowledgeDocumentId: source.knowledgeDocumentId ?? null,
          folderPath: source.folderPathSnapshot ?? null,
          snapshotRevision: source.snapshotRevision ?? null,
          chunkCount: source.chunkCount ?? null,
          recognitionConfidence: source.recognitionConfidence ?? null
        }))
      }
    })
  }

  async upsertObservation(input: RequirementObservationInput) {
    if (input.rawValue === null) {
      throw new DomainRuleViolation(
        'observation_value_required',
        'no_result must remain a missing-field diagnostic and cannot be persisted as a null Observation'
      )
    }
    const runtimeObservations: EvolutionRuntimeObservationInput[] = []
    const result = await this.store.transaction(async (manager) => {
      const run = await this.requireCollectingRun(manager, input, input.scope)
      const source = await this.requireSource(manager, input.caseId, input.sourceDocumentId, input.scope)
      const searchableSourceState = await this.sourceStates.requireSearchable(manager, run.id, source.id, input.scope)
      const contract = await this.requireContract(manager, run.contractId, input.scope)
      const snapshot = parseRequirementExtractionContract(contract.snapshot)
      const evolutionPlan = await this.evolutionPlan(run, input.scope)
      const productionPolicies = evolutionPlan
        ? await this.evolutionPoliciesForPlan(evolutionPlan, input.scope, false)
        : {}
      const startedAt = performance.now()
      const normalization = normalizeObservation(snapshot, input, productionPolicies)
      const latencyMs = performance.now() - startedAt
      const applicableVisualExtractionRules = normalization.field
        ? visualExtractionRulesForFields(snapshot, [normalization.field.key])
        : []
      if (applicableVisualExtractionRules.length && !input.visualExtractionRuleId) {
        throw new DomainRuleViolation(
          'visual_confirmation_required',
          `Contract field ${normalization.field?.key ?? 'unknown'} has an applicable drawing extraction rule and cannot be saved from OCR/text alone`
        )
      }
      const visualExtractionRule = input.visualExtractionRuleId
        ? this.resolveVisualExtractionRule(snapshot, input.visualExtractionRuleId, normalization.field?.key)
        : undefined
      if (visualExtractionRule) requireVisualConfirmationLocator(input.evidence.locator)
      for (const assignment of evolutionPlan?.assignments ?? []) {
        if (!assignment.deploymentId || (assignment.targetId !== 'bom.feature_binding' && assignment.targetId !== 'bom.normalization_policy')) continue
        const success = assignment.targetId === 'bom.feature_binding'
          ? Boolean(normalization.field)
          : normalization.status === 'mapped' && normalization.normalizedValue !== undefined
        runtimeObservations.push({
          observationId: extractionKey([run.id, input.observationKey, assignment.targetId, evolutionPlan!.bundle.bundleId]),
          targetId: assignment.targetId,
          scope: input.scope.organizationId
            ? { type: 'organization', key: input.scope.organizationId }
            : { type: 'tenant', key: input.scope.tenantId ?? '_system' },
          executionId: evolutionPlan!.executionId,
          bundleId: evolutionPlan!.bundle.bundleId,
          deploymentId: assignment.deploymentId,
          subjectKey: input.caseId,
          channel: assignment.channel,
          success,
          severeError: !success && normalization.status === 'invalid',
          latencyMs,
          cost: 0,
          correctionRequired: !success,
          observedAt: new Date().toISOString()
        })
      }
      if (evolutionPlan?.shadowBundle) {
        const shadowPolicies = await this.evolutionPoliciesForPlan(evolutionPlan, input.scope, true)
        const shadowStartedAt = performance.now()
        const shadow = normalizeObservation(snapshot, input, shadowPolicies)
        const shadowLatencyMs = performance.now() - shadowStartedAt
        for (const assignment of evolutionPlan.shadowAssignments ?? []) {
          if (assignment.targetId !== 'bom.feature_binding' && assignment.targetId !== 'bom.normalization_policy') continue
          const correctionRequired = assignment.targetId === 'bom.feature_binding'
            ? normalization.field?.key !== shadow.field?.key
            : JSON.stringify({ value: normalization.normalizedValue, unit: normalization.unit })
              !== JSON.stringify({ value: shadow.normalizedValue, unit: shadow.unit })
          const severeError = normalization.status === 'mapped' && shadow.status !== 'mapped'
          const candidateSuccess = assignment.targetId === 'bom.feature_binding'
            ? Boolean(shadow.field) : shadow.status === 'mapped' && shadow.normalizedValue !== undefined
          runtimeObservations.push({
            observationId: extractionKey([run.id, input.observationKey, assignment.targetId, evolutionPlan.shadowBundle.bundleId]),
            targetId: assignment.targetId,
            scope: input.scope.organizationId
              ? { type: 'organization', key: input.scope.organizationId }
              : { type: 'tenant', key: input.scope.tenantId ?? '_system' },
            executionId: evolutionPlan.executionId,
            bundleId: evolutionPlan.shadowBundle.bundleId,
            deploymentId: assignment.deploymentId,
            subjectKey: input.caseId,
            channel: 'shadow',
            success: candidateSuccess && !severeError,
            severeError,
            latencyMs: shadowLatencyMs,
            cost: 0,
            correctionRequired,
            observedAt: new Date().toISOString()
          })
        }
      }
      const repository = manager.getRepository(RequirementObservationEntity)
      const existing = await repository.findOne({
        where: scopedWhere<RequirementObservationEntity>(input.scope, {
          runId: run.id,
          observationKey: input.observationKey
        })
      })
      const scopeId = normalizedScopeId(input.scopeId, input.productLineKey, input.equipmentTag)
      let supersedesObservationId: string | undefined
      if (!existing && run.kind === 'supplemental' && normalization.field?.key && run.targetRequirementKeys.includes(normalization.field.key)) {
        const inherited = await repository.find({
          where: scopedWhere<RequirementObservationEntity>(input.scope, {
            runId: run.id,
            scopeId,
            provenance: 'inherited'
          })
        })
        const replaced = inherited.filter((item) =>
          item.mappedRequirementKey === normalization.field?.key || item.suggestedRequirementKey === normalization.field?.key)
        supersedesObservationId = replaced[0]?.originObservationId ?? replaced[0]?.id
        if (replaced.length) await repository.remove(replaced)
      }
      const evidence: EvidenceReference = {
        ...input.evidence,
        ...(input.evidence.agentContext
          ? { agentContext: evidenceAgentContextForRun(input.evidence.agentContext, run.conversationId) }
          : {}),
        sourceDocumentId: source.id,
        knowledgebaseId: input.evidence.knowledgebaseId ?? source.knowledgebaseId,
        knowledgeDocumentId: input.evidence.knowledgeDocumentId ?? source.knowledgeDocumentId,
        snapshotRevision: input.evidence.snapshotRevision ?? source.snapshotRevision,
        recognitionConfidence: input.recognitionConfidence ?? input.evidence.recognitionConfidence,
        locator: visualExtractionRule
          ? visualExtractionEvidenceLocator(input.evidence.locator, visualExtractionRule, snapshot)
          : input.evidence.locator
      }
      const observation = await repository.save(repository.create({
        ...(existing ?? scopedColumns(input.scope)),
        id: existing?.id,
        runId: run.id,
        caseId: input.caseId,
        baselineId: input.baselineId,
        sourceDocumentId: source.id,
        observationKey: input.observationKey,
        originObservationId: existing?.originObservationId,
        supersedesObservationId: existing?.supersedesObservationId ?? supersedesObservationId,
        provenance: existing?.provenance ?? (supersedesObservationId ? 'replacement' : run.kind === 'supplemental' ? 'new' : 'original'),
        rawAttribute: input.rawAttribute,
        suggestedRequirementKey: input.suggestedRequirementKey,
        mappedRequirementKey: normalization.field?.key,
        rawValue: input.rawValue,
        rawUnit: input.rawUnit,
        scopeId,
        productLineKey: input.productLineKey,
        equipmentTag: input.equipmentTag,
        polarity: input.polarity,
        recognitionConfidence: input.recognitionConfidence,
        agentMappingConfidence: input.agentMappingConfidence,
        status: normalization.status === 'mapped' ? 'mapped' : normalization.status,
        evidence,
        validationMessage: normalization.message
      }))
      const observationCount = await repository.count({
        where: scopedWhere<RequirementObservationEntity>(input.scope, { runId: run.id, sourceDocumentId: source.id })
      })
      const remainingRequirementKeys = missingSourceRequirementKeys(run, snapshot, searchableSourceState)
      const sourceState = await this.sourceStates.recordObservationWrite(manager, {
        runId: run.id,
        sourceDocumentId: source.id,
        observationCount,
        // A specialist sees only one bounded field group. It cannot terminalize
        // the whole document until server-owned exact coverage is complete.
        finalizeSource: Boolean(input.finalizeSource) && remainingRequirementKeys.length === 0,
        changeSummary: input.changeSummary,
        scope: input.scope
      })
      const sourceFinalized = sourceState.status === 'completed'
      return {
        observationId: observation.id,
        runId: run.id,
        status: observation.status,
        mappedRequirementKey: observation.mappedRequirementKey ?? null,
        visualExtractionRuleId: visualExtractionRule?.id ?? null,
        sourceStatus: sourceState.status,
        sourceFinalized,
        sourceFinalizationDeferred: Boolean(input.finalizeSource) && remainingRequirementKeys.length > 0,
        remainingRequirementKeys,
        message: observation.status === 'mapped'
          ? sourceFinalized
            ? 'Observation saved and mapped to the published extraction contract; source extraction finalized in the same transaction.'
            : 'Observation saved and mapped to the published extraction contract.'
          : sourceFinalized
            ? 'Observation retained outside the production requirement namespace for governance review; source extraction finalized in the same transaction.'
            : 'Observation retained outside the production requirement namespace for governance review.',
        nextAction: sourceFinalized
          ? 'Search the next governed source, or resolve candidates after every source is terminal.'
          : 'Save the next evidence-bounded observation with finalizeSource=false. The server completes this source only after exact coverage of every target field.'
      }
    })
    if (this.evolutionRuntime && runtimeObservations.length) {
      await Promise.allSettled(runtimeObservations.map((observation) =>
        this.evolutionRuntime!.recordObservation(input.scope, observation)
      ))
    }
    return result
  }

  /**
   * Preserves the legacy explicit-finalize tool without allowing a bounded
   * specialist group to terminalize a whole source before exact coverage.
   */
  finalizeSource(input: {
    caseId: string
    baselineId: string
    runId: string
    sourceDocumentId: string
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireWritableRunForBaseline(manager, input, input.scope)
      const source = await this.requireSource(manager, input.caseId, input.sourceDocumentId, input.scope)
      const existing = await this.sourceStates.find(manager, run.id, source.id, input.scope)
      if (existing?.status === 'failed') return sourceStateResult(existing, true)
      if (run.status !== 'collecting') {
        throw new DomainRuleViolation('extraction_run_not_collecting', 'Extraction run is not accepting source finalization')
      }
      if (!existing) {
        throw new DomainRuleViolation('source_not_started', 'Search the exact governed source before finalizing it')
      }
      const contractEntity = await this.requireContract(manager, run.contractId, input.scope)
      const contract = parseRequirementExtractionContract(contractEntity.snapshot)
      const remainingRequirementKeys = missingSourceRequirementKeys(run, contract, existing)
      if (remainingRequirementKeys.length) {
        return {
          ...sourceStateResult(existing, false),
          coverageComplete: false,
          finalizationDeferred: true,
          remainingRequirementKeys,
          message: 'Source finalization was deferred because this bounded specialist group does not cover every target requirement key.',
          nextAction: 'Return the bounded group result. The coordinator must delegate the remaining server-planned field coverage.'
        }
      }
      if (existing.status === 'completed') return sourceStateResult(existing, true)
      const observationCount = await manager.getRepository(RequirementObservationEntity).count({
        where: scopedWhere<RequirementObservationEntity>(input.scope, { runId: run.id, sourceDocumentId: source.id })
      })
      const state = await this.sourceStates.complete(manager, {
        runId: run.id,
        sourceDocumentId: source.id,
        observationCount,
        changeSummary: input.changeSummary,
        scope: input.scope
      })
      return sourceStateResult(state, false)
    })
  }

  reportSourceFailure(input: {
    caseId: string
    baselineId: string
    runId: string
    sourceDocumentId: string
    errorCode: string
    message: string
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireWritableRunForBaseline(manager, input, input.scope)
      const source = await this.requireSource(manager, input.caseId, input.sourceDocumentId, input.scope)
      const existing = await this.sourceStates.find(manager, run.id, source.id, input.scope)
      if (existing?.status === 'completed' || existing?.status === 'failed') return sourceStateResult(existing, true)
      /**
       * A successful exact-source retrieval proves that the governed document is
       * readable for this Run. A later empty field query is a legitimate no-result,
       * not a document-wide failure, so it must not remove the source from the
       * remaining deterministic coverage plan.
       */
      if ((existing?.successfulRetrievalCount ?? 0) > 0) {
        throw new DomainRuleViolation(
          'source_failure_not_allowed_after_successful_retrieval',
          'A source with a successful exact retrieval cannot be failed because a later field query is empty or incomplete'
        )
      }
      if (run.status !== 'collecting') {
        throw new DomainRuleViolation('extraction_run_not_collecting', 'Extraction run is not accepting source failure reports')
      }
      if (!existing) await this.sourceStates.begin(manager, run, source, input.changeSummary, input.scope)
      const state = await this.sourceStates.fail(manager, {
        runId: run.id,
        sourceDocumentId: source.id,
        errorCode: input.errorCode,
        message: input.message,
        changeSummary: input.changeSummary,
        scope: input.scope
      })
      return sourceStateResult(state, false)
    })
  }

  /**
   * Records one exact field-by-source search and server-finalizes the source
   * only when every target key for this Run has been searched successfully.
   */
  recordSourceRetrieval(input: {
    caseId: string
    baselineId: string
    runId: string
    sourceDocumentId: string
    requirementKeys: string[]
    successful: boolean
    gapPass?: boolean
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireCollectingRun(manager, input, input.scope)
      await this.requireSource(manager, input.caseId, input.sourceDocumentId, input.scope)
      await this.sourceStates.requireSearchable(manager, run.id, input.sourceDocumentId, input.scope)
      let state = await this.sourceStates.recordRetrieval(manager, {
        runId: run.id,
        sourceDocumentId: input.sourceDocumentId,
        requirementKeys: input.requirementKeys,
        successful: input.successful,
        gapPass: input.gapPass ?? false,
        changeSummary: input.changeSummary,
        scope: input.scope
      })
      const contractEntity = await this.requireContract(manager, run.contractId, input.scope)
      const contract = parseRequirementExtractionContract(contractEntity.snapshot)
      if (state.status !== 'failed' && missingSourceRequirementKeys(run, contract, state).length === 0) {
        const observationCount = await manager.getRepository(RequirementObservationEntity).count({
          where: scopedWhere<RequirementObservationEntity>(input.scope, {
            runId: run.id,
            sourceDocumentId: input.sourceDocumentId
          })
        })
        state = await this.sourceStates.complete(manager, {
          runId: run.id,
          sourceDocumentId: input.sourceDocumentId,
          observationCount,
          changeSummary: 'Completed source after deterministic exact field coverage',
          scope: input.scope
        })
      }
      return sourceStateResult(state, false)
    })
  }

  /**
   * Returns the server-owned field-by-source delegation plan. Exact-source
   * searches are tracked by searchedRequirementKeys; the legacy gap-search
   * marker is intentionally ignored because it cannot prove coverage.
   */
  getDelegationPlan(input: {
    caseId: string
    baselineId: string
    runId: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireRunForBaseline(manager, input, input.scope)
      if (run.status !== 'collecting') {
        return {
          runId: run.id,
          runStatus: run.status,
          status: 'not_applicable' as const,
          groups: [],
          remainingPairCount: 0,
          nextAction: null
        }
      }
      const [governedSources, states, contractEntity] = await Promise.all([
        manager.getRepository(LifecycleSourceDocumentEntity).find({
          where: scopedWhere<LifecycleSourceDocumentEntity>(input.scope, { caseId: input.caseId })
        }),
        this.sourceStates.list(manager, run.id, input.scope),
        this.requireContract(manager, run.contractId, input.scope)
      ])
      const contract = parseRequirementExtractionContract(contractEntity.snapshot)
      const plan = this.delegationPlanner().build({ run, contract, sources: governedSources, sourceStates: states })
      return {
        runId: run.id,
        runStatus: run.status,
        status: plan.groups.length ? 'delegation_required' as const : 'ready' as const,
        groups: plan.groups,
        remainingPairCount: plan.remainingPairCount,
        targetRequirementKeys: plan.targetRequirementKeys,
        nextAction: plan.groups.length ? 'delegate_specialist' as const : 'resolve_candidates' as const
      }
    })
  }

  resolveCandidates(input: {
    caseId: string
    baselineId: string
    runId: string
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireWritableRunForBaseline(manager, input, input.scope)
      if (run.status === 'review_ready' || run.status === 'completed' || run.status === 'resolving') {
        return this.candidateResolutionView(manager, run, input.scope, true)
      }
      if (run.status !== 'collecting') {
        throw new DomainRuleViolation('extraction_run_not_collecting', 'Extraction run is not available for candidate resolution')
      }
      const governedSources = await manager.getRepository(LifecycleSourceDocumentEntity).find({
        where: scopedWhere<LifecycleSourceDocumentEntity>(input.scope, { caseId: input.caseId })
      })
      if (!governedSources.length) {
        throw new DomainRuleViolation('extraction_sources_empty', 'At least one governed source is required before candidate resolution')
      }
      const states = await this.sourceStates.list(manager, run.id, input.scope)
      const stateBySource = new Map(states.map((state) => [state.sourceDocumentId, state]))
      const contractEntity = await this.requireContract(manager, run.contractId, input.scope)
      const contract = parseRequirementExtractionContract(contractEntity.snapshot)
      const plan = this.delegationPlanner().build({ run, contract, sources: governedSources, sourceStates: states })
      if (plan.groups.length) {
        return {
          status: 'delegation_required' as const,
          runId: run.id,
          groups: plan.groups,
          remainingPairCount: plan.remainingPairCount,
          nextAction: 'delegate_specialist' as const
        }
      }
      const unfinishedSourceIds = governedSources
        .filter((source) => !terminalSourceState(stateBySource.get(source.id)?.status))
        .map((source) => source.id)
      if (unfinishedSourceIds.length) {
        return {
          runId: run.id,
          status: run.status,
          ready: false,
          replayed: false,
          unfinishedSourceIds,
          message: 'Candidate resolution is waiting for every governed source to be completed or explicitly failed.',
          nextAction: 'Finalize or explicitly fail the listed sources, then call resolve_requirement_candidates again.'
        }
      }
      const claim = await manager.getRepository(RequirementExtractionRunEntity).update(
        scopedWhere<RequirementExtractionRunEntity>(input.scope, { id: run.id, status: 'collecting' }),
        { status: 'resolving' }
      )
      if (!claim.affected) {
        const current = await this.requireRun(manager, run.id, input.scope)
        return this.candidateResolutionView(manager, current, input.scope, true)
      }
      run.status = 'resolving'
      const evolutionPolicies = await this.evolutionPolicies(run, input.scope)
      const observations = await manager.getRepository(RequirementObservationEntity).find({
        where: scopedWhere<RequirementObservationEntity>(input.scope, { runId: run.id })
      })
      await this.deactivatePreviousResolution(manager, run, input.scope)
      const mapped = new Map<string, ResolvedObservation[]>()
      let invalidCount = 0
      let unmappedCount = 0
      for (const observation of observations) {
        const normalization = normalizeObservation(contract, observation, evolutionPolicies)
        observation.status = normalization.status === 'mapped' ? 'mapped' : normalization.status
        observation.mappedRequirementKey = normalization.field?.key
        observation.validationMessage = normalization.message
        await manager.getRepository(RequirementObservationEntity).save(observation)
        if (!normalization.field || normalization.normalizedValue === undefined) {
          const nonProjectableStatus = normalization.status === 'unmapped' ? 'unmapped' : 'invalid'
          if (nonProjectableStatus === 'unmapped') unmappedCount += 1
          else invalidCount += 1
          await this.saveNonProjectableCandidate(manager, run, observation, nonProjectableStatus, input.scope)
          continue
        }
        const key = `${observation.scopeId}|${normalization.field.key}`
        const items = mapped.get(key) ?? []
        items.push({ observation, field: normalization.field, normalizedValue: normalization.normalizedValue, unit: normalization.unit, mappingConfidence: normalization.mappingConfidence, normalizationConfidence: normalization.normalizationConfidence })
        mapped.set(key, items)
      }

      let candidateCount = invalidCount + unmappedCount
      let conflictCount = 0
      for (const items of mapped.values()) {
        const outcome = await this.resolveGroup(manager, run, items, input.scope)
        candidateCount += outcome.candidateCount
        conflictCount += outcome.conflictCount
      }
      run.status = 'review_ready'
      run.diagnostics = preserveEvolution(run.diagnostics, await this.computeDiagnostics(manager, run, contract, input.scope))
      await manager.getRepository(RequirementExtractionRunEntity).save(run)
      return {
        runId: run.id,
        status: run.status,
        ready: true,
        replayed: false,
        observationCount: observations.length,
        candidateCount,
        conflictCount,
        unmappedCount,
        invalidCount,
        message: 'Observations were deterministically normalized and projected into review candidates.',
        nextAction: 'Read extraction diagnostics, then finalize the extraction run.'
      }
    })
  }

  getDiagnostics(input: { caseId: string; baselineId: string; runId: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireRunForBaseline(manager, input, input.scope)
      const contractEntity = await this.requireContract(manager, run.contractId, input.scope)
      const contract = parseRequirementExtractionContract(contractEntity.snapshot)
      const diagnostics = await this.computeDiagnostics(manager, run, contract, input.scope)
      const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(input.scope, { id: input.baselineId, caseId: input.caseId })
      })
      const active = baseline ? await findActiveExtractionRun(manager, baseline, input.scope) : null
      const currentEnoughToPersist = !active
        || active.id === run.id
        || active.createdAt.getTime() <= run.createdAt.getTime()
      if (currentEnoughToPersist && !['completed', 'failed', 'discarded', 'superseded'].includes(run.status)) {
        run.diagnostics = preserveEvolution(run.diagnostics, diagnostics)
        await manager.getRepository(RequirementExtractionRunEntity).save(run)
      }
      return { run: this.runView(run, contractEntity), diagnostics }
    })
  }

  getLatestDiagnostics(input: { caseId: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
        where: scopedWhere<LifecycleCaseEntity>(input.scope, { id: input.caseId })
      })
      if (!caseEntity?.baselineId) return undefined
      const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(input.scope, {
          id: caseEntity.baselineId,
          caseId: input.caseId
        })
      })
      if (!baseline) return undefined
      const run = await findActiveExtractionRun(manager, baseline, input.scope)
      if (!run) return undefined
      const pendingSupplement = await findPendingSupplementRun(manager, baseline, input.scope)
      const contractEntity = await this.requireContract(manager, run.contractId, input.scope)
      // Project legacy snapshots for read-only diagnostics without changing their stored form.
      const projection = projectRequirementExtractionContractForReview(contractEntity.snapshot)
      if (!projection) return undefined
      const contract = projection.snapshot
      const diagnostics = await this.computeDiagnostics(manager, run, contract, input.scope)
      return {
        run: this.runView(run, contractEntity, contract),
        diagnostics,
        pendingSupplement: pendingSupplement ? this.runView(pendingSupplement, contractEntity, contract) : null,
        contractCompatibility: projection.compatibility
      }
    })
  }

  getRunByRequest(input: { caseId: string; requestId: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const run = await manager.getRepository(RequirementExtractionRunEntity).findOne({
        where: scopedWhere<RequirementExtractionRunEntity>(input.scope, {
          caseId: input.caseId,
          requestId: input.requestId
        })
      })
      if (!run) return undefined
      const contract = await this.requireContract(manager, run.contractId, input.scope)
      return this.runView(run, contract)
    })
  }

  listRuns(input: { caseId: string; baselineId?: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const caseEntity = await this.store.requireCase(manager, input.caseId, input.scope)
      const baselineId = input.baselineId ?? caseEntity.baselineId
      if (!baselineId) return []
      const runs = await manager.getRepository(RequirementExtractionRunEntity).find({
        where: scopedWhere<RequirementExtractionRunEntity>(input.scope, {
          caseId: input.caseId,
          baselineId
        }),
        order: { createdAt: 'DESC', id: 'DESC' }
      })
      const contracts = new Map<string, RequirementExtractionContractEntity>()
      return Promise.all(runs.map(async (run) => {
        let contract = contracts.get(run.contractId)
        if (!contract) {
          contract = await this.requireContract(manager, run.contractId, input.scope)
          contracts.set(run.contractId, contract)
        }
        return this.runView(run, contract)
      }))
    })
  }

  /**
   * Classifies durable task correlations without rewriting legacy rows. A
   * pending Run older than the active snapshot remains auditable but is
   * excluded from the current-run UX and labeled as a historical orphan.
   */
  classifyRunRequests(input: { caseId: string; requestIds: string[]; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const requestIds = new Set(input.requestIds)
      const caseEntity = await this.store.requireCase(manager, input.caseId, input.scope)
      if (!caseEntity.baselineId || !requestIds.size) return {}
      const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(input.scope, {
          id: caseEntity.baselineId,
          caseId: input.caseId
        })
      })
      if (!baseline) return {}
      const [runs, active] = await Promise.all([
        manager.getRepository(RequirementExtractionRunEntity).find({
          where: scopedWhere<RequirementExtractionRunEntity>(input.scope, {
            baselineId: baseline.id,
            caseId: input.caseId
          })
        }),
        findActiveExtractionRun(manager, baseline, input.scope)
      ])
      return Object.fromEntries(runs
        .filter((run) => requestIds.has(run.requestId))
        .map((run) => [run.requestId, {
          runId: run.id,
          runStatus: run.status,
          historicalOrphan: Boolean(run.status === 'superseded' || (isPendingExtractionRun(run)
            && active
            && active.createdAt.getTime() > run.createdAt.getTime())),
          historicalLabel: run.status === 'superseded' || (isPendingExtractionRun(run)
            && active
            && active.createdAt.getTime() > run.createdAt.getTime())
            ? 'Historical suspended run; it does not affect the current snapshot.'
            : null
        }]))
    })
  }

  finalizeExtraction(input: {
    caseId: string
    baselineId: string
    runId: string
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const run = await this.requireWritableRunForBaseline(manager, input, input.scope)
      if (run.status !== 'review_ready') {
        throw new DomainRuleViolation('extraction_not_resolved', 'Resolve candidates before finalizing the extraction run')
      }
      const contractEntity = await this.requireContract(manager, run.contractId, input.scope)
      const contract = parseRequirementExtractionContract(contractEntity.snapshot)
      const diagnostics = await this.computeDiagnostics(manager, run, contract, input.scope)
      const missingSources = stringArray(diagnostics['missingSourceIds'])
      if (missingSources.length) {
        throw new DomainRuleViolation('extraction_sources_incomplete', 'Every governed source must be completed or explicitly reported as failed', missingSources)
      }
      run.status = 'completed'
      run.diagnostics = preserveEvolution(run.diagnostics, { ...diagnostics, changeSummary: input.changeSummary })
      run.completedAt = new Date()
      await manager.getRepository(RequirementExtractionRunEntity).save(run)
      const mode = run.mode ?? 'production'
      if (mode === 'production') {
        await this.activation.activateCompletedRun(manager, run, input.scope, input.changeSummary)
      }
      return {
        baselineId: run.baselineId,
        extractionRunId: run.id,
        runId: run.id,
        mode,
        status: run.status,
        effective: mode === 'production',
        diagnostics: run.diagnostics,
        message: mode === 'production'
          ? 'Production extraction finalized and became the active requirement snapshot.'
          : 'Test extraction finalized as an isolated candidate snapshot. It has not changed the active requirements or Case stage.',
        nextAction: mode === 'production' ? 'review_requirements' : 'promote_or_discard'
      }
    })
  }

  private async candidateResolutionView(
    manager: EntityManager,
    run: RequirementExtractionRunEntity,
    scope: LifecycleScope,
    replayed: boolean
  ) {
    const [observationCount, candidates, conflictCount] = await Promise.all([
      manager.getRepository(RequirementObservationEntity).count({
        where: scopedWhere<RequirementObservationEntity>(scope, { runId: run.id })
      }),
      manager.getRepository(RequirementCandidateEntity).find({
        where: scopedWhere<RequirementCandidateEntity>(scope, { runId: run.id, active: true })
      }),
      manager.getRepository(RequirementConflictGroupEntity).count({
        where: scopedWhere<RequirementConflictGroupEntity>(scope, { runId: run.id, active: true, status: 'open' })
      })
    ])
    return {
      runId: run.id,
      status: run.status,
      kind: run.kind ?? 'initial',
      baseRunId: run.baseRunId ?? null,
      rootRunId: run.rootRunId ?? run.id,
      sequence: run.sequence ?? 1,
      targetRequirementKeys: run.targetRequirementKeys ?? [],
      targetSourceDocumentIds: run.targetSourceDocumentIds ?? [],
      supplementReason: run.supplementReason ?? null,
      ready: run.status === 'review_ready' || run.status === 'completed',
      replayed,
      observationCount,
      candidateCount: candidates.length,
      conflictCount,
      unmappedCount: candidates.filter((candidate) => candidate.status === 'unmapped').length,
      invalidCount: candidates.filter((candidate) => candidate.status === 'invalid').length,
      message: run.status === 'resolving'
        ? 'Candidate resolution is already in progress.'
        : 'Candidate resolution already produced the current review result.',
      nextAction: run.status === 'resolving'
        ? 'Wait for the current resolution call, then read extraction diagnostics.'
        : 'Read extraction diagnostics, then finalize the extraction run.'
    }
  }

  private async resolveGroup(
    manager: EntityManager,
    run: RequirementExtractionRunEntity,
    items: ResolvedObservation[],
    scope: LifecycleScope
  ) {
    const byValue = new Map<string, ResolvedObservation[]>()
    for (const item of items) {
      const key = stableJson(item.normalizedValue)
      const values = byValue.get(key) ?? []
      values.push(item)
      byValue.set(key, values)
    }
    const candidateRepository = manager.getRepository(RequirementCandidateEntity)
    const candidates: RequirementCandidateEntity[] = []
    for (const [valueKey, grouped] of byValue) {
      const first = grouped[0]
      const consistency = grouped.length / items.length
      const breakdowns = grouped.map((item) => buildConfidenceBreakdown({
        recognitionConfidence: item.observation.recognitionConfidence,
        mappingConfidence: item.mappingConfidence,
        normalizationConfidence: item.normalizationConfidence,
        scopeId: item.observation.scopeId,
        evidence: item.observation.evidence,
        field: item.field,
        consistency
      }))
      const confidence = averageBreakdowns(breakdowns)
      const candidateKey = extractionKey([first.observation.scopeId, first.field.key, valueKey])
      const existing = await candidateRepository.findOne({
        where: scopedWhere<RequirementCandidateEntity>(scope, { runId: run.id, candidateKey })
      })
      const candidate = await candidateRepository.save(candidateRepository.create({
        ...(existing ?? scopedColumns(scope)),
        id: existing?.id,
        runId: run.id,
        caseId: run.caseId,
        baselineId: run.baselineId,
        candidateKey,
        scopeId: first.observation.scopeId,
        productLineKey: first.observation.productLineKey,
        requirementKey: first.field.key,
        category: first.field.category,
        rawValues: grouped.map((item) => item.observation.rawValue),
        normalizedValue: first.normalizedValue,
        unit: first.unit,
        status: byValue.size > 1 ? 'conflict' : 'candidate',
        riskLevel: first.field.riskLevel,
        decisionConfidence: confidence.decision,
        confidenceBreakdown: confidenceBreakdownToJson(confidence),
        observationIds: grouped.map((item) => item.observation.id),
        evidence: grouped.map((item) => item.observation.evidence),
        active: true
      }))
      candidates.push(candidate)
    }

    const first = items[0]
    if (candidates.length > 1) {
      const conflictKey = extractionKey([first.observation.scopeId, first.field.key])
      const repository = manager.getRepository(RequirementConflictGroupEntity)
      const existing = await repository.findOne({
        where: scopedWhere<RequirementConflictGroupEntity>(scope, { runId: run.id, conflictKey })
      })
      const conflict = await repository.save(repository.create({
        ...(existing ?? scopedColumns(scope)),
        id: existing?.id,
        runId: run.id,
        caseId: run.caseId,
        baselineId: run.baselineId,
        conflictKey,
        scopeId: first.observation.scopeId,
        requirementKey: first.field.key,
        candidateIds: candidates.map((candidate) => candidate.id),
        reasonCode: 'different_normalized_values',
        reason: 'Governed sources contain different normalized values for the same requirement and applicability scope.',
        status: 'open',
        active: true
      }))
      return { candidateCount: candidates.length, conflictCount: 1 }
    }

    return { candidateCount: 1, conflictCount: 0 }
  }

  private async saveNonProjectableCandidate(
    manager: EntityManager,
    run: RequirementExtractionRunEntity,
    observation: RequirementObservationEntity,
    status: 'unmapped' | 'invalid',
    scope: LifecycleScope
  ) {
    const repository = manager.getRepository(RequirementCandidateEntity)
    const candidateKey = extractionKey([status, observation.id])
    const existing = await repository.findOne({
      where: scopedWhere<RequirementCandidateEntity>(scope, { runId: run.id, candidateKey })
    })
    await repository.save(repository.create({
      ...(existing ?? scopedColumns(scope)),
      id: existing?.id,
      runId: run.id,
      caseId: run.caseId,
      baselineId: run.baselineId,
      candidateKey,
      scopeId: observation.scopeId,
      productLineKey: observation.productLineKey,
      requirementKey: observation.suggestedRequirementKey ?? `unmapped:${observation.rawAttribute}`,
      category: 'unmapped',
      rawValues: [observation.rawValue],
      normalizedValue: observation.rawValue,
      unit: observation.rawUnit,
      status,
      riskLevel: 'high',
      decisionConfidence: 0,
      confidenceBreakdown: confidenceBreakdownToJson(emptyConfidence()),
      observationIds: [observation.id],
      evidence: [observation.evidence],
      active: true
    }))
  }

  private async deactivatePreviousResolution(manager: EntityManager, run: RequirementExtractionRunEntity, scope: LifecycleScope) {
    await manager.getRepository(RequirementCandidateEntity).update(
      scopedWhere<RequirementCandidateEntity>(scope, { runId: run.id }),
      { active: false }
    )
    await manager.getRepository(RequirementConflictGroupEntity).update(
      scopedWhere<RequirementConflictGroupEntity>(scope, { runId: run.id }),
      { active: false }
    )
  }

  private async computeDiagnostics(
    manager: EntityManager,
    run: RequirementExtractionRunEntity,
    contract: RequirementExtractionContractSnapshot,
    scope: LifecycleScope
  ): Promise<JsonObject> {
    const observationRepository = manager.getRepository(RequirementObservationEntity)
    const candidateRepository = manager.getRepository(RequirementCandidateEntity)
    const conflictRepository = manager.getRepository(RequirementConflictGroupEntity)
    const requirementRepository = manager.getRepository(RequirementItemEntity)
    const sourceRepository = manager.getRepository(LifecycleSourceDocumentEntity)
    const extractionSourceRepository = manager.getRepository(RequirementExtractionSourceEntity)
    const [observations, candidates, conflicts, requirements, sources, sourceStates] = await Promise.all([
      observationRepository.find({ where: scopedWhere<RequirementObservationEntity>(scope, { runId: run.id }) }),
      candidateRepository.find({ where: scopedWhere<RequirementCandidateEntity>(scope, { runId: run.id, active: true }) }),
      conflictRepository.find({ where: scopedWhere<RequirementConflictGroupEntity>(scope, { runId: run.id, active: true }) }),
      requirementRepository.find({ where: scopedWhere<RequirementItemEntity>(scope, { baselineId: run.baselineId }) }),
      sourceRepository.find({ where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { caseId: run.caseId }) }),
      extractionSourceRepository.find({ where: scopedWhere<RequirementExtractionSourceEntity>(scope, { runId: run.id }) })
    ])
    const currentRequirements = currentRequirementsForRun(requirements, run.id)
    const historicalRequirements = historicalRequirementsForRun(requirements, run.id)
    const scopes = [...new Set(observations.map((item) => item.scopeId))]
    if (!scopes.length) scopes.push('case')
    const mappedKeys = new Set(observations.filter((item) => item.status === 'mapped').map((item) => `${item.scopeId}|${item.mappedRequirementKey}`))
    const rawMissingRequired = scopes.flatMap((scopeId) => contract.fields
      .filter((field) => requirementContractFieldAppliesToScope(field, contract.contractVersion, scopeId))
      .filter((field) => field.required && !mappedKeys.has(`${scopeId}|${field.key}`))
      .map((field) => `${scopeId}:${field.key}`))
    const stateBySource = new Map(sourceStates.map((state) => [state.sourceDocumentId, state]))
    const missingSourceIds = sources
      .filter((source) => !terminalSourceState(stateBySource.get(source.id)?.status))
      .map((source) => source.id)
    const sourceFailures = sourceStates.filter((state) => state.status === 'failed').length
    const rawBlockingIssues: JsonObject[] = [
      ...rawMissingRequired.map((target) => ({ code: 'required_field_missing', target })),
      ...conflicts.map((item) => ({ code: 'requirement_conflict', target: `${item.scopeId}:${item.requirementKey}` })),
      ...observations.filter((item) => item.status === 'invalid').map((item) => ({ code: 'invalid_observation', target: item.rawAttribute })),
      ...observations.filter((item) => item.status === 'unmapped').map((item) => ({ code: 'unmapped_observation', target: item.rawAttribute })),
      ...missingSourceIds.map((target) => ({ code: 'source_not_processed', target }))
    ]
    const blockingIssues = unresolvedExtractionBlockingIssues(rawBlockingIssues, currentRequirements)
    const missingRequired = blockingIssues
      .filter((issue) => issue['code'] === 'required_field_missing')
      .map((issue) => String(issue['target']))
    const unresolvedConflictCount = blockingIssues.filter((issue) => issue['code'] === 'requirement_conflict').length
    const fieldDiagnostics = buildRequirementFieldDiagnostics({
      fields: contract.fields,
      contractVersion: contract.contractVersion,
      scopeIds: scopes,
      observations,
      sourceStates,
      requirements,
      runId: run.id
    })
    return {
      contractVersion: contract.contractVersion,
      productFamily: contract.productFamily,
      superBomVersionId: contract.superBomVersionId,
      ...(contract.ontologyVersion ? { ontologyVersion: contract.ontologyVersion } : {}),
      expectedFieldCount: fieldDiagnostics.length,
      observationCount: observations.length,
      mappedObservationCount: observations.filter((item) => item.status === 'mapped').length,
      unmappedObservationCount: observations.filter((item) => item.status === 'unmapped').length,
      invalidObservationCount: observations.filter((item) => item.status === 'invalid').length,
      candidateCount: candidates.filter((item) => item.status === 'candidate').length,
      conflictCount: unresolvedConflictCount,
      requirementCount: currentRequirements.length,
      historicalRequirementCount: historicalRequirements.length,
      confirmedRequirementCount: currentRequirements.filter((item) => item.status === 'confirmed').length,
      missingFieldCount: fieldDiagnostics.filter((item) => item.status !== 'mapped').length,
      fieldDiagnostics: fieldDiagnostics as JsonValue[],
      missingRequiredCount: missingRequired.length,
      missingRequired,
      governedSourceCount: sources.length,
      terminalSourceCount: sources.length - missingSourceIds.length,
      failedSourceCount: sourceFailures,
      missingSourceIds,
      fieldCoverage: fieldDiagnostics.length ? Math.min(1, mappedKeys.size / fieldDiagnostics.length) : 0,
      blockingIssues: blockingIssues as JsonValue[],
      reviewReady: missingSourceIds.length === 0 && observations.length > 0,
      nextAction: blockingIssues.length
        ? 'Resolve conflicts, unmapped/invalid observations, required-field gaps and source failures before locking the baseline.'
        : 'Review and confirm projected requirements before locking the baseline.'
    }
  }

  private async ensureContract(
    manager: EntityManager,
    input: { caseId: string; baselineId: string; productFamily?: string; scope: LifecycleScope }
  ) {
    const repository = manager.getRepository(RequirementExtractionContractEntity)
    const existing = await repository.findOne({
      where: scopedWhere<RequirementExtractionContractEntity>(input.scope, { baselineId: input.baselineId })
    })
    if (existing) return existing
    const context = await this.masterDataContext.requireCurrent(manager, input.caseId, input.scope)
    const superBom = context.snapshot['superBom']
    const model = superBom && typeof superBom === 'object' && !Array.isArray(superBom)
      ? superBom['model']
      : undefined
    if (!model || typeof model !== 'object' || Array.isArray(model)) {
      throw new DomainRuleViolation('case_master_data_snapshot_invalid', 'The frozen Case master data context does not contain a valid Super BOM model')
    }
    const baseSnapshot = buildRequirementExtractionContract(input.productFamily, {
      masterDataContextId: context.id,
      selectionMode: context.selectionMode,
      productFamily: context.productFamily,
      superBomVersionId: context.superBomVersionId,
      superBomContentHash: context.superBomContentHash,
      superBomModel: model as JsonObject,
      ontologyVersion: context.ontologySemanticVersion,
      ontologyContentHash: context.ontologyContentHash
    })
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(input.scope, { id: input.caseId })
    })
    if (!caseEntity) throw new DomainRuleViolation('case_not_found', `Lifecycle case '${input.caseId}' was not found`)
    const snapshot = caseEntity.flowTemplateKey === 'technical_notice_bom_change'
      ? buildTechnicalNoticeRequirementExtractionContract(baseSnapshot)
      : baseSnapshot
    return repository.save(repository.create({
      ...scopedColumns(input.scope),
      caseId: input.caseId,
      baselineId: input.baselineId,
      masterDataContextId: context.id,
      productFamily: snapshot.productFamily,
      contractVersion: snapshot.contractVersion,
      superBomVersionId: snapshot.superBomVersionId,
      superBomContentHash: snapshot.superBomContentHash,
      ontologyVersion: snapshot.ontologyVersion,
      ontologyContentHash: snapshot.ontologyContentHash,
      requirementProfileVersion: snapshot.requirementProfileVersion,
      normalizationVersion: snapshot.normalizationVersion,
      snapshot: contractSnapshotToJson(snapshot)
    }))
  }

  private async requireDraftBaseline(manager: EntityManager, caseId: string, baselineId: string, scope: LifecycleScope) {
    const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
      where: scopedWhere<RequirementBaselineEntity>(scope, { id: baselineId, caseId }),
      lock: { mode: 'pessimistic_write' }
    })
    if (!baseline) throw new DomainRuleViolation('baseline_not_extractable', 'Requirement baseline was not found in the current scope')
    if (baseline.status === 'locked') {
      throw new DomainRuleViolation(
        'requirement_baseline_locked',
        'Requirement baseline is locked and no longer accepts extraction updates'
      )
    }
    if (baseline.status !== 'draft') throw new DomainRuleViolation('baseline_not_extractable', 'Requirement baseline is not an editable draft')
    return baseline
  }

  private async requireContract(manager: EntityManager, id: string, scope: LifecycleScope) {
    const contract = await manager.getRepository(RequirementExtractionContractEntity).findOne({
      where: scopedWhere<RequirementExtractionContractEntity>(scope, { id })
    })
    if (!contract) throw new DomainRuleViolation('extraction_contract_not_found', 'Requirement extraction contract was not found')
    return contract
  }

  private async requireRun(manager: EntityManager, id: string, scope: LifecycleScope) {
    const run = await manager.getRepository(RequirementExtractionRunEntity).findOne({
      where: scopedWhere<RequirementExtractionRunEntity>(scope, { id })
    })
    if (!run) throw new DomainRuleViolation('extraction_run_not_found', 'Requirement extraction run was not found')
    return run
  }

  private async requireRunForBaseline(
    manager: EntityManager,
    input: { caseId: string; baselineId: string; runId: string },
    scope: LifecycleScope
  ) {
    if (input.runId === input.caseId || input.runId === input.baselineId) {
      throw new DomainRuleViolation(
        'extraction_run_identifier_misused',
        'runId must be an extraction Run UUID returned by the extraction service; it cannot be caseId or baselineId'
      )
    }
    const run = await this.requireRun(manager, input.runId, scope)
    if (run.caseId !== input.caseId || run.baselineId !== input.baselineId) {
      throw new DomainRuleViolation('extraction_run_scope_mismatch', 'Extraction run does not belong to this Case and baseline')
    }
    return run
  }

  private async requireCollectingRun(
    manager: EntityManager,
    input: { caseId: string; baselineId: string; runId: string },
    scope: LifecycleScope
  ) {
    const run = await this.requireWritableRunForBaseline(manager, input, scope)
    if (run.status !== 'collecting') throw new DomainRuleViolation('extraction_run_not_collecting', 'Extraction run is not accepting source observations')
    return run
  }

  private async requireWritableRunForBaseline(
    manager: EntityManager,
    input: { caseId: string; baselineId: string; runId: string },
    scope: LifecycleScope
  ) {
    const baseline = await this.requireDraftBaseline(manager, input.caseId, input.baselineId, scope)
    const run = await this.requireRunForBaseline(manager, input, scope)
    if (run.status === 'superseded') {
      throw new DomainRuleViolation('extraction_run_superseded', 'A superseded extraction Run cannot accept late writes')
    }
    const active = await findActiveExtractionRun(manager, baseline, scope)
    if (run.kind === 'supplemental' && run.baseRunId !== active?.id) {
      throw new DomainRuleViolation(
        'extraction_run_obsolete',
        'A supplemental Run can only write against the current active extraction snapshot'
      )
    }
    if (active && active.id !== run.id && active.createdAt.getTime() > run.createdAt.getTime()) {
      throw new DomainRuleViolation(
        'extraction_run_obsolete',
        'This extraction Run is older than the current active snapshot and cannot overwrite newer results'
      )
    }
    return run
  }

  private delegationPlanner() {
    return this.delegation ?? new RequirementExtractionDelegationService()
  }

  private async requireSource(manager: EntityManager, caseId: string, id: string, scope: LifecycleScope) {
    const source = await manager.getRepository(LifecycleSourceDocumentEntity).findOne({
      where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { id, caseId })
    })
    if (!source) throw new DomainRuleViolation('source_not_found', 'Source document is not governed by this Case')
    return source
  }

  private async evolutionPlan(run: RequirementExtractionRunEntity, scope: LifecycleScope) {
    const evolution = run.diagnostics['evolution']
    if (!this.evolutionRuntime || !evolution || typeof evolution !== 'object' || Array.isArray(evolution)) return undefined
    const executionId = typeof evolution['executionId'] === 'string' ? evolution['executionId'] : undefined
    return executionId ? this.evolutionRuntime.getPinnedPlan(executionId, scope) : undefined
  }

  private async evolutionPolicies(run: RequirementExtractionRunEntity, scope: LifecycleScope): Promise<RequirementEvolutionPolicies> {
    const plan = await this.evolutionPlan(run, scope)
    return plan ? this.evolutionPoliciesForPlan(plan, scope, false) : {}
  }

  private async evolutionPoliciesForPlan(
    plan: CapabilityExecutionPlan,
    scope: LifecycleScope,
    shadow: boolean
  ): Promise<RequirementEvolutionPolicies> {
    if (!this.evolutionRuntime) return {}
    const [productionFeatureBinding, productionNormalization, shadowFeatureBinding, shadowNormalization] = await Promise.all([
      this.evolutionRuntime.getProductionArtifact(plan, 'bom.feature_binding', scope),
      this.evolutionRuntime.getProductionArtifact(plan, 'bom.normalization_policy', scope),
      shadow ? this.evolutionRuntime.getShadowArtifact(plan, 'bom.feature_binding', scope) : undefined,
      shadow ? this.evolutionRuntime.getShadowArtifact(plan, 'bom.normalization_policy', scope) : undefined
    ])
    const featureBinding = shadowFeatureBinding ?? productionFeatureBinding
    const normalization = shadowNormalization ?? productionNormalization
    return {
      featureBindings: featureBinding.kind === 'bom.feature_binding'
        ? featureBinding.bindings.map((item) => ({
            sourceAttributeCode: item.sourceAttributeCode,
            featureKey: item.featureKey,
            superBomVersionId: item.superBomVersionId,
            priority: item.priority,
            active: item.active
          }))
        : undefined,
      normalization: normalization.kind === 'bom.normalization_policy'
        ? {
            valueAliases: normalization.valueAliases,
            booleanTrueAliases: normalization.booleanTrueAliases,
            booleanFalseAliases: normalization.booleanFalseAliases,
            unitMappings: normalization.unitMappings,
            unknownUnitPolicy: normalization.unknownUnitPolicy
          }
        : undefined
    }
  }

  private runView(
    run: RequirementExtractionRunEntity,
    contract: RequirementExtractionContractEntity,
    snapshot?: RequirementExtractionContractSnapshot
  ) {
    return {
      id: run.id,
      extractionRunId: run.id,
      caseId: run.caseId,
      baselineId: run.baselineId,
      contractId: run.contractId,
      status: run.status,
      mode: run.mode ?? 'production',
      effective: Boolean(run.promotedAt),
      kind: run.kind ?? 'initial',
      baseRunId: run.baseRunId ?? null,
      rootRunId: run.rootRunId ?? run.id,
      sequence: run.sequence ?? 1,
      targetRequirementKeys: run.targetRequirementKeys ?? [],
      targetSourceDocumentIds: run.targetSourceDocumentIds ?? [],
      supplementReason: run.supplementReason ?? null,
      requestId: run.requestId,
      taskId: run.taskId ?? null,
      executionId: run.executionId ?? null,
      conversationId: run.conversationId ?? null,
      threadId: run.threadId ?? null,
      contract: this.contractSummary(contract, snapshot ?? parseRequirementExtractionContract(contract.snapshot)),
      diagnostics: run.diagnostics,
      failureMessage: run.failureMessage ?? null,
      startedAt: run.createdAt?.toISOString?.() ?? null,
      completedAt: run.completedAt?.toISOString() ?? null,
      promotedAt: run.promotedAt?.toISOString() ?? null,
      discardedAt: run.discardedAt?.toISOString() ?? null,
      nextAction: run.status === 'collecting' || run.status === 'resolving' || run.status === 'review_ready'
        ? 'poll_diagnostics'
        : run.status === 'completed' && (run.mode ?? 'production') === 'test' && !run.promotedAt
          ? 'promote_or_discard'
          : run.status === 'discarded' || run.status === 'superseded'
            ? 'start_requirement_extraction'
            : null
    }
  }

  private contractSummary(entity: RequirementExtractionContractEntity, snapshot: RequirementExtractionContractSnapshot) {
    return {
      id: entity.id,
      contractVersion: snapshot.contractVersion,
      productFamily: snapshot.productFamily,
      productFamilySelection: snapshot.productFamilySelection,
      masterDataContextId: snapshot.masterDataContextId,
      superBomVersionId: snapshot.superBomVersionId,
      superBomContentHash: snapshot.superBomContentHash,
      ontologyVersion: snapshot.ontologyVersion,
      ontologyContentHash: snapshot.ontologyContentHash,
      requirementProfileVersion: snapshot.requirementProfileVersion,
      normalizationVersion: snapshot.normalizationVersion,
      terminology: snapshot.terminology,
      terminologyGuidance: snapshot.terminologyGuidance,
      fieldCount: snapshot.fields.length,
      visualExtractionRuleCount: snapshot.visualExtractionRules.length,
      retrievalPolicy: snapshot.retrievalPolicy
    }
  }

  private resolveVisualExtractionRule(
    snapshot: RequirementExtractionContractSnapshot,
    ruleId: string,
    featureKey?: string
  ) {
    if (!featureKey) {
      throw new DomainRuleViolation(
        'visual_extraction_rule_unmapped',
        'A visual extraction rule cannot be recorded for an Observation that does not map to a contract field'
      )
    }
    try {
      return requireVisualExtractionRule(snapshot, ruleId, featureKey)
    } catch (error) {
      throw new DomainRuleViolation(
        'visual_extraction_rule_invalid',
        error instanceof Error ? error.message : 'The visual extraction rule is not valid for this Observation'
      )
    }
  }
}

export function evidenceAgentContextForRun(
  context: EvidenceAgentContext,
  runConversationId?: string | null
): EvidenceAgentContext {
  const conversationId = typeof runConversationId === 'string' && runConversationId.trim()
    ? runConversationId.trim()
    : context.conversationId
  return {
    ...context,
    ...(conversationId ? { conversationId } : {})
  }
}

interface ResolvedObservation {
  observation: RequirementObservationEntity
  field: RequirementContractField
  normalizedValue: JsonValue
  unit?: string
  mappingConfidence: number
  normalizationConfidence: number
}

export function visualExtractionEvidenceLocator(
  locator: JsonObject | undefined,
  rule: RequirementVisualExtractionRule,
  contract: RequirementExtractionContractSnapshot
): JsonObject {
  return {
    ...(locator ?? {}),
    visualExtractionRule: {
      id: rule.id,
      featureKey: rule.featureKey,
      superBomVersionId: contract.superBomVersionId,
      superBomContentHash: contract.superBomContentHash
    }
  }
}

function requireVisualConfirmationLocator(locator: JsonObject | undefined) {
  const visualAssetId = locator?.['visualAssetId']
  const confirmation = locator?.['visualConfirmation']
  if (
    typeof visualAssetId !== 'string'
    || !visualAssetId.trim()
    || !confirmation
    || typeof confirmation !== 'object'
    || Array.isArray(confirmation)
    || confirmation['tool'] !== 'knowledge_document_view_images'
  ) {
    throw new DomainRuleViolation(
      'visual_confirmation_required',
      'A drawing-rule Observation requires a verified visualAssetId and knowledge_document_view_images confirmation receipt'
    )
  }
}

function normalizedScopeId(scopeId?: string, productLineKey?: string, equipmentTag?: string) {
  return scopeId?.trim() || productLineKey?.trim() || equipmentTag?.trim() || 'case'
}

/**
 * Computes the exact field coverage still missing for one governed source.
 * Source terminal state is deliberately not trusted here: older executions may
 * have completed a document from the local view of one delegated field group.
 */
function missingSourceRequirementKeys(
  run: RequirementExtractionRunEntity,
  contract: RequirementExtractionContractSnapshot,
  state: RequirementExtractionSourceEntity
) {
  const targetKeys = run.kind === 'supplemental' && run.targetRequirementKeys.length
    ? run.targetRequirementKeys
    : contract.fields.map((field) => field.key)
  const searched = new Set(state.searchedRequirementKeys)
  return targetKeys.filter((key) => !searched.has(key))
}

function sourceStateResult(state: RequirementExtractionSourceEntity, replayed: boolean) {
  const collecting = state.status === 'collecting'
  const completed = state.status === 'completed'
  return {
    runId: state.runId,
    sourceDocumentId: state.sourceDocumentId,
    status: state.status,
    observationCount: state.observationCount,
    retrievalAttemptCount: state.retrievalAttemptCount,
    successfulRetrievalCount: state.successfulRetrievalCount,
    replayed,
    errorCode: state.errorCode ?? null,
    message: replayed
      ? `Source extraction is already ${state.status}; the current result was returned without changing state.`
      : collecting
        ? 'Source extraction started. Save one evidence-bounded observation per tool call.'
        : completed
          ? 'Source extraction finalized.'
          : 'Source failure recorded; the run remains recoverable and will expose this blocker in diagnostics.',
    nextAction: collecting
      ? 'upsert_requirement_observation'
      : completed
        ? 'Search the next governed source, or resolve candidates after every source is terminal.'
        : 'Resolve remaining sources, then read extraction diagnostics.'
  }
}

function terminalSourceState(status?: string) {
  return status === 'completed' || status === 'failed'
}

function averageBreakdowns(items: RequirementConfidenceBreakdown[]): RequirementConfidenceBreakdown {
  if (!items.length) return emptyConfidence()
  const sum = items.reduce((result, item) => ({
    recognition: result.recognition + item.recognition,
    mapping: result.mapping + item.mapping,
    normalization: result.normalization + item.normalization,
    scope: result.scope + item.scope,
    evidence: result.evidence + item.evidence,
    authority: result.authority + item.authority,
    consistency: result.consistency + item.consistency,
    decision: result.decision + item.decision
  }), emptyConfidence())
  const average = (value: number) => Math.round(value / items.length * 10_000) / 10_000
  return {
    recognition: average(sum.recognition),
    mapping: average(sum.mapping),
    normalization: average(sum.normalization),
    scope: average(sum.scope),
    evidence: average(sum.evidence),
    authority: average(sum.authority),
    consistency: average(sum.consistency),
    decision: average(sum.decision)
  }
}

function emptyConfidence(): RequirementConfidenceBreakdown {
  return { recognition: 0, mapping: 0, normalization: 0, scope: 0, evidence: 0, authority: 0, consistency: 0, decision: 0 }
}

function stringArray(value: JsonValue | undefined) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function preserveEvolution(current: JsonObject, diagnostics: JsonObject): JsonObject {
  return current['evolution'] ? { ...diagnostics, evolution: current['evolution'] } : diagnostics
}
