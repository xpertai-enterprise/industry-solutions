import { getSuperBomFeatures } from '../../../domain/super-bom-model'
import { activeFamilyPbomWhere } from '../../core/pbom-family-scope'
import { Injectable, Optional } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { createHash } from 'node:crypto'
import { DataSource, type EntityManager, In } from 'typeorm'
import type { RunPbomMatchCommand, SelectPbomCandidateCommand } from '../../core/commands'
import { DomainRuleViolation } from '../../../domain/errors'
import { buildPbomFacetCascade, PBOM_FACET_CONTRACT_VERSION } from '../../../domain/pbom-facets'
import { assessPbomCandidate, PBOM_MATCH_ALGORITHM_VERSION } from '../../../domain/pbom-matching'
import { fusePbomRecall, PBOM_RECALL_FUSION_VERSION } from '../../../domain/pbom-recall'
import { parseSuperBomModel } from '../../../domain/super-bom-model'
import type { JsonObject, JsonValue, LifecycleScope } from '../../../domain/types'
import {
  CaseFeatureItemEntity,
  CaseFeatureSnapshotEntity,
  LifecycleCaseEntity,
  PbomFeatureValueEntity,
  PbomMatchCandidateEntity,
  PbomMatchRunEntity,
  PbomNodeEntity,
  PbomRootEntity,
  PbomSelectionEntity,
  RequirementBaselineEntity,
  SuperBomVersionEntity
} from '../../../infrastructure/entities'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { PbomRecallService, type PbomRecallRuntime } from './pbom-recall.service'
import { scopedColumns, scopedWhere } from '../../core/scope'
import { BomEvolutionRuntimeService } from '../../../evolution/bom-evolution-runtime.service'
import { BomEvolutionEventService } from '../../../evolution/bom-evolution-event.service'

export const PBOM_MULTI_MATCH_ALGORITHM_VERSION = `${PBOM_MATCH_ALGORITHM_VERSION}+${PBOM_RECALL_FUSION_VERSION}+${PBOM_FACET_CONTRACT_VERSION}+family-scope-v1`
export const PBOM_SELECTION_POLICY_VERSION = 'pbom-selection-policy@2'

@Injectable()
export class PbomSelectionService {
  constructor(
    private readonly store: LifecycleStore,
    private readonly recallService: PbomRecallService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() private readonly evolutionRuntime?: BomEvolutionRuntimeService,
    @Optional() private readonly evolutionEvents?: BomEvolutionEventService
  ) {}

  async runMatch(command: RunPbomMatchCommand, recallRuntime?: PbomRecallRuntime) {
    const evolutionExecutionId = `bom-pbom-match:${command.idempotencyKey}`
    const evolutionPlan = await this.evolutionRuntime?.resolveAndPin({
      executionId: evolutionExecutionId,
      subjectKey: command.caseId,
      scope: command.scope
    })
    const pbomPolicy = evolutionPlan
      ? await this.evolutionRuntime?.getProductionArtifact(evolutionPlan, 'bom.pbom_matching_policy', command.scope)
      : undefined
    const recommendationThreshold = pbomPolicy?.kind === 'bom.pbom_matching_policy'
      ? pbomPolicy.recommendationThreshold
      : 0.85
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      const selectionPolicy = command.selectionPolicy ?? 'manual'
      this.store.assertActionAvailable(caseEntity, selectionPolicy === 'auto_best_eligible' ? 'prepare_notice_bom_review' : 'run_pbom_match')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const developmentOverride = command.developmentOverride === true
      const technicalNoticeIdentityMode = caseEntity.flowTemplateKey === 'technical_notice_bom_change'
      if (selectionPolicy === 'auto_best_eligible'
        && (!technicalNoticeIdentityMode || caseEntity.flowTemplateVersion < 5)) {
        throw new DomainRuleViolation(
          'pbom_auto_selection_not_allowed',
          'Automatic reference-PBOM selection is available only in technical_notice_bom_change@5 or later'
        )
      }
      if (technicalNoticeIdentityMode && developmentOverride) {
        throw new DomainRuleViolation(
          'pbom_development_override_not_allowed',
          'Technical-notice PBOM matching must use governed identity recall; development override cannot bypass its matching gate'
        )
      }
      if (developmentOverride && !developmentOverrideAllowed()) {
        throw new DomainRuleViolation('pbom_development_override_disabled', 'PBOM development overrides are disabled in this deployment')
      }
      if (!caseEntity.baselineId) {
        throw new DomainRuleViolation('pbom_match_not_allowed', 'PBOM matching requires the current locked Requirement Baseline')
      }
      const lockedBaseline = await manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(command.scope, { id: caseEntity.baselineId, caseId: caseEntity.id, status: 'locked' })
      })
      if (!lockedBaseline) throw new DomainRuleViolation('pbom_match_not_allowed', 'PBOM matching requires the current locked Requirement Baseline')
      if (caseEntity.technicalBomId) throw new DomainRuleViolation('pbom_match_frozen', 'PBOM matching cannot be rerun after Technical BOM creation')
      if (caseEntity.pbomSelectionId) throw new DomainRuleViolation('pbom_already_selected', 'A PBOM is already selected for this Case')
      const snapshot = await manager.getRepository(CaseFeatureSnapshotEntity).findOne({
        where: scopedWhere<CaseFeatureSnapshotEntity>(command.scope, { caseId: caseEntity.id, baselineId: caseEntity.baselineId }),
        order: { revision: 'DESC' }
      })
      if (!snapshot) throw new DomainRuleViolation('case_feature_snapshot_missing', 'Lock the Requirement Baseline to create a Case Feature snapshot before PBOM matching')
      if (!developmentOverride && !technicalNoticeIdentityMode && (snapshot.missingRequiredForMatchCount > 0 || snapshot.validationIssues.some((item) => item.severity === 'error'))) {
        throw new DomainRuleViolation('case_feature_snapshot_blocked', 'Case Feature snapshot still has required matching Features that are missing or invalid')
      }
      const caseFeatures = await manager.getRepository(CaseFeatureItemEntity).find({
        where: scopedWhere<CaseFeatureItemEntity>(command.scope, { snapshotId: snapshot.id }),
        order: { scopeId: 'ASC', featureKey: 'ASC' }
      })
      const allRoots = await manager.getRepository(PbomRootEntity).find({
        where: activeFamilyPbomWhere(command.scope, (await this.requireModelVersion(manager, command.scope, snapshot.superBomVersionId)).familyId),
        order: { updatedAt: 'DESC' }
      })
      const allRootIds = allRoots.map((item) => item.id)
      const allFeatures = allRootIds.length ? await manager.getRepository(PbomFeatureValueEntity).find({
        where: scopedWhere<PbomFeatureValueEntity>(command.scope, { rootId: In(allRootIds) })
      }) : []
      const facetState = await this.buildFacetState(
        manager,
        command.scope,
        snapshot,
        caseFeatures,
        allRoots,
        allFeatures,
        command.manualFilters,
        developmentOverride
      )
      if (developmentOverride && facetState.unresolvedRequiredFeatureKeys.length > 0) {
        throw new DomainRuleViolation(
          'pbom_development_overrides_incomplete',
          'Choose a temporary development value for every missing or invalid required Feature before generating PBOM candidates'
        )
      }
      if (facetState.remainingPbomCount === 0 && !technicalNoticeIdentityMode) {
        throw new DomainRuleViolation('pbom_filter_no_candidates', 'The current Feature filters leave no PBOM candidate; clear the conflicting downstream filters and try again')
      }
      const recallScope = resolvePbomRecallRootIds(
        allRootIds,
        facetState.remainingRootIds,
        technicalNoticeIdentityMode
      )
      const remainingRootIds = new Set(recallScope.rootIds)
      const roots = allRoots.filter((item) => remainingRootIds.has(item.id))
      const rootIds = roots.map((item) => item.id)
      const features = allFeatures.filter((item) => remainingRootIds.has(item.rootId))
      const nodes = rootIds.length ? await manager.getRepository(PbomNodeEntity).find({
        where: scopedWhere<PbomNodeEntity>(command.scope, { rootId: In(rootIds) }),
        order: { rootId: 'ASC', sortIndex: 'ASC' }
      }) : []
      const caseFeatureValues = caseFeatures.map((item) => {
        const overrideValue = developmentOverrideValue(facetState.acceptedDevelopmentOverrides, item.featureKey)
        return {
          featureKey: item.featureKey,
          featureName: item.featureName,
          normalizedValue: overrideValue ?? item.normalizedValue,
          unit: item.unit,
          status: overrideValue === undefined ? item.status : 'confirmed' as const,
          requiredForMatch: item.requiredForMatch,
          matchPolicy: item.matchPolicy,
          confidence: overrideValue === undefined ? item.confidence : 0
        }
      })
      const baseAssessed = roots.map((root) => ({
        root,
        assessment: assessPbomCandidate(
          caseFeatureValues,
          features.filter((item) => item.rootId === root.id).map((item) => ({
            featureKey: item.featureKey,
            featureName: item.featureName,
            normalizedValue: item.normalizedValue,
            unit: item.unit
          })),
          { developmentOverride, recommendationThreshold }
        )
      })).sort(compareAssessedPbomCandidates)
      const featureRank = new Map(baseAssessed.map((item, index) => [item.root.id, index + 1]))
      const recall = await this.recallService.recall({
        caseEntity,
        roots,
        caseFeatures,
        candidateFeatures: features,
        nodes,
        scope: command.scope,
        runtime: recallRuntime
      })
      const assessed = baseAssessed.map(({ root, assessment }) => {
        const exactHit = recall.exactHits.get(root.id)
        const knowledgebaseHit = recall.knowledgebaseHits.get(root.id)
        const fused = fusePbomRecall(assessment, [
          { provider: 'feature', rank: featureRank.get(root.id) ?? roots.length, score: assessment.score },
          ...(exactHit ? [exactHit] : []),
          ...(knowledgebaseHit ? [knowledgebaseHit] : [])
        ], recall.availableProviders)
        const identityEligible = technicalNoticeIdentityMode
          && technicalNoticeIdentityMatches(root, recall.technicalNoticeIdentityHints)
        return {
          root,
          assessment: identityEligible ? {
            ...fused,
            eligible: true,
            decision: 'review' as const,
            scoreBreakdown: {
              ...fused.scoreBreakdown,
              identitySelectionMode: 'technical_notice_exact',
              identityMatched: true
            }
          } : fused
        }
      }).sort(compareAssessedPbomCandidates)

      const automaticAssessment = selectionPolicy === 'auto_best_eligible'
        ? selectAutomaticReferenceCandidate(assessed)
        : undefined

      const revision = await manager.getRepository(PbomMatchRunEntity).count({ where: scopedWhere<PbomMatchRunEntity>(command.scope, { caseId: caseEntity.id }) }) + 1
      const runRepository = manager.getRepository(PbomMatchRunEntity)
      const run = await runRepository.save(runRepository.create({
        ...scopedColumns(command.scope), caseId: caseEntity.id, baselineId: caseEntity.baselineId,
        featureSnapshotId: snapshot.id, featureSnapshotHash: snapshot.contentHash,
        masterDataContextId: snapshot.masterDataContextId, superBomVersionId: snapshot.superBomVersionId,
        revision, status: 'completed', algorithmVersion: PBOM_MULTI_MATCH_ALGORITHM_VERSION,
        requestedRecallMode: 'multi', recallProviders: recall.availableProviders,
        retrievalMode: recall.retrievalMode,
        recallWarnings: [
          ...recall.warnings,
          ...(developmentOverride ? ['development_override_active'] : []),
          ...(recallScope.expandedForTechnicalNoticeIdentity
            ? ['technical_notice_identity_recall_broadened_after_zero_feature_candidates']
            : [])
        ],
        recallTrace: {
          ...recall.trace,
          technicalNoticeIdentityMode,
          selectionPolicy,
          selectionPolicyVersion: PBOM_SELECTION_POLICY_VERSION,
          automaticSelectionOutcome: selectionPolicy === 'auto_best_eligible'
            ? automaticAssessment ? 'selected' : 'no_exact_eligible_candidate'
            : 'not_requested',
          developmentOverride,
          developmentOverrideSnapshot: facetState.acceptedDevelopmentOverrides,
          governedFeatureSnapshotHash: snapshot.contentHash,
          facetContractVersion: facetState.contractVersion,
          facetSnapshotHash: facetState.facetSnapshotHash,
          baselineEligiblePbomCount: facetState.baselineEligiblePbomCount,
          filteredPbomCount: facetState.remainingPbomCount,
          technicalNoticeIdentityRecallExpanded: recallScope.expandedForTechnicalNoticeIdentity,
          clearedManualFilters: facetState.clearedManualFilters,
          ...(evolutionPlan ? {
            evolution: {
              executionId: evolutionExecutionId,
              bundleId: evolutionPlan.bundle.bundleId,
              bundleHash: evolutionPlan.bundle.bundleHash,
              executionMode: evolutionPlan.executionMode
            }
          } : {})
        },
        manualFilterSnapshot: facetState.acceptedFilters,
        facetContractVersion: facetState.contractVersion,
        facetSnapshotHash: facetState.facetSnapshotHash,
        candidateCount: assessed.length, completedAt: new Date()
      }))
      const candidateRepository = manager.getRepository(PbomMatchCandidateEntity)
      const candidates = await candidateRepository.save(assessed.map(({ root, assessment }, index) => candidateRepository.create({
        ...scopedColumns(command.scope), matchRunId: run.id, caseId: caseEntity.id, rootId: root.id,
        rank: index + 1, ...assessment
      })))
      aggregate.bind('pbomMatchRunId', run.id, { pbomMatchAlgorithmVersion: PBOM_MULTI_MATCH_ALGORITHM_VERSION })
      let automaticSelection: PbomSelectionEntity | undefined
      let automaticCandidate: PbomMatchCandidateEntity | undefined
      if (automaticAssessment) {
        automaticCandidate = candidates.find((candidate) => candidate.rootId === automaticAssessment.root.id)
        if (!automaticCandidate) throw new DomainRuleViolation('pbom_auto_selection_candidate_missing', 'The highest-ranked exact PBOM candidate was not persisted')
        const selectionRepository = manager.getRepository(PbomSelectionEntity)
        const selectionRevision = await selectionRepository.count({
          where: scopedWhere<PbomSelectionEntity>(command.scope, { caseId: caseEntity.id })
        }) + 1
        automaticSelection = await selectionRepository.save(selectionRepository.create({
          ...scopedColumns(command.scope),
          caseId: caseEntity.id,
          baselineId: caseEntity.baselineId,
          matchRunId: run.id,
          candidateId: automaticCandidate.id,
          rootId: automaticAssessment.root.id,
          revision: selectionRevision,
          current: true,
          featureSnapshotHash: run.featureSnapshotHash,
          rootContentHash: automaticAssessment.root.contentHash,
          justification: `Automatically selected the highest-ranked exact eligible PBOM candidate (rank ${automaticCandidate.rank}, score ${automaticCandidate.score.toFixed(6)}, confidence ${automaticCandidate.confidence.toFixed(6)}).`,
          selectionMode: 'auto_best_eligible',
          selectionPolicyVersion: PBOM_SELECTION_POLICY_VERSION,
          selectedAt: new Date()
        }))
        automaticCandidate.decision = 'selected'
        await candidateRepository.save(automaticCandidate)
        run.status = 'selected'
        run.selectedCandidateId = automaticCandidate.id
        await runRepository.save(run)
        aggregate.bind('selectedPbomRootId', automaticAssessment.root.id)
        aggregate.bind('pbomSelectionId', automaticSelection.id, {
          pbomVersion: automaticAssessment.root.version,
          pbomSelectionRevision: automaticSelection.revision,
          pbomRootRevision: automaticAssessment.root.revision,
          pbomContentHash: automaticAssessment.root.contentHash,
          pbomMatchAlgorithmVersion: run.algorithmVersion,
          pbomSelectionPolicyVersion: PBOM_SELECTION_POLICY_VERSION
        })
      }
      aggregate.touch()
      const savedCase = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(
        savedCase,
        automaticSelection ? 'PbomSelection' : 'PbomMatchRun',
        automaticSelection?.id ?? run.id,
        automaticSelection ? 'selected' : run.status,
        [...candidates.map((item) => item.id), ...(automaticSelection ? [automaticSelection.id] : [])]
      )
      receipt.nextAction = automaticSelection
        ? 'Compile the BOM change plan against the immutable automatically selected PBOM revision.'
        : selectionPolicy === 'auto_best_eligible'
          ? 'No exact eligible reference PBOM was found. Correct governed PBOM master data or the notice identity, then prepare the review again.'
          : developmentOverride
        ? 'Development override active: review and explicitly select a test PBOM candidate to continue the downstream flow.'
        : candidates.some((item) => item.eligible)
          ? 'Review eligible PBOM candidates and explicitly select one.'
          : 'Maintain PBOM Feature profiles or resolve the Case Feature mismatch, then rerun matching.'
      await this.store.record(manager, {
        caseId: caseEntity.id, eventType: 'PbomCandidatesMatched', aggregateType: 'PbomMatchRun', aggregateId: run.id,
        idempotencyKey: command.idempotencyKey, payload: {
          changeSummary: command.changeSummary,
          algorithmVersion: PBOM_MULTI_MATCH_ALGORITHM_VERSION,
          recallProviders: recall.availableProviders,
          retrievalMode: recall.retrievalMode ?? null,
          warningCount: recall.warnings.length,
          manualFilterCount: Object.keys(facetState.acceptedManualFilters).length,
          developmentOverride,
          developmentOverrideCount: Object.keys(facetState.acceptedDevelopmentOverrides).length,
          selectionPolicy,
          selectionPolicyVersion: PBOM_SELECTION_POLICY_VERSION,
          automaticallySelectedCandidateId: automaticCandidate?.id ?? null,
          facetContractVersion: facetState.contractVersion,
          facetSnapshotHash: facetState.facetSnapshotHash
        },
        receipt, scope: command.scope
      })
      if (automaticSelection && automaticCandidate) {
        await this.store.record(manager, {
          caseId: caseEntity.id,
          eventType: 'PbomCandidateAutoSelected',
          aggregateType: 'PbomSelection',
          aggregateId: automaticSelection.id,
          idempotencyKey: derivedIdempotencyKey(command.idempotencyKey, 'auto-select'),
          payload: {
            selectionMode: automaticSelection.selectionMode,
            selectionPolicyVersion: automaticSelection.selectionPolicyVersion,
            candidateId: automaticCandidate.id,
            rank: automaticCandidate.rank,
            score: automaticCandidate.score,
            confidence: automaticCandidate.confidence,
            rootId: automaticSelection.rootId,
            rootContentHash: automaticSelection.rootContentHash,
            candidateScores: candidates.map((candidate) => ({
              candidateId: candidate.id,
              rootId: candidate.rootId,
              rank: candidate.rank,
              eligible: candidate.eligible,
              score: candidate.score,
              confidence: candidate.confidence,
              identityMatched: candidate.scoreBreakdown['identityMatched'] === true
            }))
          },
          receipt,
          scope: command.scope
        })
        await this.evolutionEvents?.pbomCandidateSelected(manager, {
          run,
          selected: automaticCandidate,
          reasonCode: 'recommended_correct',
          idempotencyKey: derivedIdempotencyKey(command.idempotencyKey, 'evolution-auto-select'),
          scope: command.scope
        })
      }
      return receipt
    })
  }

  selectCandidate(command: SelectPbomCandidateCommand) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'select_pbom_candidate')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      if (!caseEntity.baselineId || caseEntity.technicalBomId) {
        throw new DomainRuleViolation('pbom_selection_not_allowed', 'PBOM selection is allowed only after Baseline lock and before Technical BOM creation')
      }
      const lockedBaseline = await manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(command.scope, { id: caseEntity.baselineId, caseId: caseEntity.id, status: 'locked' })
      })
      if (!lockedBaseline) throw new DomainRuleViolation('pbom_selection_not_allowed', 'PBOM selection requires the current locked Requirement Baseline')
      if (caseEntity.pbomSelectionId) throw new DomainRuleViolation('pbom_already_selected', 'The Case already has an immutable PBOM selection')
      const run = await manager.getRepository(PbomMatchRunEntity).findOne({
        where: scopedWhere<PbomMatchRunEntity>(command.scope, { id: command.matchRunId, caseId: caseEntity.id, baselineId: caseEntity.baselineId })
      })
      if (!run || run.id !== caseEntity.pbomMatchRunId) throw new DomainRuleViolation('pbom_match_run_stale', 'Select a candidate from the latest PBOM match run')
      const candidate = await manager.getRepository(PbomMatchCandidateEntity).findOne({
        where: scopedWhere<PbomMatchCandidateEntity>(command.scope, { id: command.candidateId, matchRunId: run.id, caseId: caseEntity.id })
      })
      if (!candidate) throw new DomainRuleViolation('pbom_candidate_not_found', 'PBOM candidate was not found in this match run')
      const developmentOverride = run.recallTrace['developmentOverride'] === true && developmentOverrideAllowed()
      if (!candidate.eligible && !developmentOverride) throw new DomainRuleViolation('pbom_candidate_ineligible', 'A PBOM candidate with blocking Feature differences cannot be selected')
      const root = await manager.getRepository(PbomRootEntity).findOne({ where: scopedWhere<PbomRootEntity>(command.scope, { id: candidate.rootId }) })
      if (!root) throw new DomainRuleViolation('pbom_root_not_found', 'Selected PBOM root no longer exists')
      const revision = await manager.getRepository(PbomSelectionEntity).count({ where: scopedWhere<PbomSelectionEntity>(command.scope, { caseId: caseEntity.id }) }) + 1
      const selectionRepository = manager.getRepository(PbomSelectionEntity)
      const selection = await selectionRepository.save(selectionRepository.create({
        ...scopedColumns(command.scope), caseId: caseEntity.id, baselineId: caseEntity.baselineId,
        matchRunId: run.id, candidateId: candidate.id, rootId: root.id, revision, current: true,
        featureSnapshotHash: run.featureSnapshotHash, rootContentHash: root.contentHash,
        justification: command.justification.trim(), selectionMode: 'manual',
        selectionPolicyVersion: PBOM_SELECTION_POLICY_VERSION,
        selectedById: command.scope.userId, selectedAt: new Date()
      }))
      candidate.decision = 'selected'
      await manager.getRepository(PbomMatchCandidateEntity).save(candidate)
      run.status = 'selected'
      run.selectedCandidateId = candidate.id
      await manager.getRepository(PbomMatchRunEntity).save(run)
      aggregate.bind('selectedPbomRootId', root.id)
      aggregate.bind('pbomSelectionId', selection.id, {
        pbomVersion: root.version,
        pbomSelectionRevision: selection.revision,
        pbomRootRevision: root.revision,
        pbomContentHash: root.contentHash,
        pbomMatchAlgorithmVersion: run.algorithmVersion
      })
      aggregate.touch()
      await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(caseEntity, 'PbomSelection', selection.id, 'selected', [root.id, candidate.id])
      receipt.nextAction = 'Create the Technical BOM draft from the immutable selected PBOM revision.'
      await this.store.record(manager, {
        caseId: caseEntity.id, eventType: 'PbomCandidateSelected', aggregateType: 'PbomSelection', aggregateId: selection.id,
        idempotencyKey: command.idempotencyKey,
        payload: { changeSummary: command.changeSummary, justification: command.justification, developmentOverride },
        receipt, scope: command.scope
      })
      await this.evolutionEvents?.pbomCandidateSelected(manager, {
        run,
        selected: candidate,
        reasonCode: command.reasonCode,
        idempotencyKey: command.idempotencyKey,
        scope: command.scope
      })
      return receipt
    })
  }

  async getCurrent(caseId: string, scope: LifecycleScope, page = 1, pageSize = 20) {
    const manager = this.dataSource.manager
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({ where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId }) })
    if (!caseEntity) return undefined
    const snapshot = caseEntity.baselineId ? await manager.getRepository(CaseFeatureSnapshotEntity).findOne({
      where: scopedWhere<CaseFeatureSnapshotEntity>(scope, { caseId, baselineId: caseEntity.baselineId }),
      order: { revision: 'DESC' }
    }) : undefined
    const baseline = caseEntity.baselineId ? await manager.getRepository(RequirementBaselineEntity).findOne({
      where: scopedWhere<RequirementBaselineEntity>(scope, { id: caseEntity.baselineId, caseId })
    }) : undefined
    const run = caseEntity.pbomMatchRunId ? await manager.getRepository(PbomMatchRunEntity).findOne({ where: scopedWhere<PbomMatchRunEntity>(scope, { id: caseEntity.pbomMatchRunId, caseId }) }) : undefined
    const selection = caseEntity.pbomSelectionId ? await manager.getRepository(PbomSelectionEntity).findOne({ where: scopedWhere<PbomSelectionEntity>(scope, { id: caseEntity.pbomSelectionId, caseId }) }) : undefined
    const [candidates, total] = run ? await manager.getRepository(PbomMatchCandidateEntity).findAndCount({
      where: scopedWhere<PbomMatchCandidateEntity>(scope, { matchRunId: run.id, caseId }),
      order: { rank: 'ASC' }, skip: (Math.max(1, page) - 1) * Math.min(50, pageSize), take: Math.min(50, pageSize)
    }) : [[], 0]
    const roots = candidates.length ? await manager.getRepository(PbomRootEntity).find({ where: scopedWhere<PbomRootEntity>(scope, { id: In(candidates.map((item) => item.rootId)) }) }) : []
    return {
      gate: {
        stage: caseEntity.stage,
        baselineId: caseEntity.baselineId ?? null,
        featureSnapshotReady: Boolean(snapshot),
        missingRequiredForMatchCount: snapshot?.missingRequiredForMatchCount ?? null,
        featureErrorCount: snapshot?.validationIssues.filter((item) => item.severity === 'error').length ?? null,
        selected: Boolean(selection),
        developmentOverrideAllowed: developmentOverrideAllowed(),
        developmentOverrideActive: run?.recallTrace['developmentOverride'] === true,
        canRun: baseline?.status === 'locked'
          && Boolean(snapshot)
          && (caseEntity.flowTemplateKey === 'technical_notice_bom_change'
            || (snapshot!.missingRequiredForMatchCount === 0
              && snapshot!.validationIssues.every((item) => item.severity !== 'error')))
          && !caseEntity.technicalBomId
          && !selection
      },
      run: run ? runDto(run) : null,
      selection: selection ? selectionDto(selection) : null,
      candidates: candidates.map((candidate) => candidateDto(candidate, roots.find((root) => root.id === candidate.rootId))),
      total,
      page: Math.max(1, page),
      pageSize: Math.min(50, pageSize)
    }
  }

  async getFacetState(caseId: string, scope: LifecycleScope, manualFilters?: JsonObject, developmentOverride = false) {
    const manager = this.dataSource.manager
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity?.baselineId) return undefined
    const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
      where: scopedWhere<RequirementBaselineEntity>(scope, { id: caseEntity.baselineId, caseId })
    })
    const snapshot = await manager.getRepository(CaseFeatureSnapshotEntity).findOne({
      where: scopedWhere<CaseFeatureSnapshotEntity>(scope, { caseId, baselineId: caseEntity.baselineId }),
      order: { revision: 'DESC' }
    })
    if (!snapshot) return undefined
    const [caseFeatures, roots] = await Promise.all([
      manager.getRepository(CaseFeatureItemEntity).find({
        where: scopedWhere<CaseFeatureItemEntity>(scope, { snapshotId: snapshot.id }),
        order: { scopeId: 'ASC', featureKey: 'ASC' }
      }),
      manager.getRepository(PbomRootEntity).find({
        where: activeFamilyPbomWhere(scope, (await this.requireModelVersion(manager, scope, snapshot.superBomVersionId)).familyId),
        order: { updatedAt: 'DESC' }
      })
    ])
    const rootIds = roots.map((item) => item.id)
    const features = rootIds.length ? await manager.getRepository(PbomFeatureValueEntity).find({
      where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId: In(rootIds) })
    }) : []
    const effectiveDevelopmentOverride = developmentOverride && developmentOverrideAllowed()
    const facets = await this.buildFacetState(
      manager,
      scope,
      snapshot,
      caseFeatures,
      roots,
      features,
      manualFilters,
      effectiveDevelopmentOverride
    )
    return {
      ...facets,
      featureSnapshotId: snapshot.id,
      featureSnapshotRevision: snapshot.revision,
      featureSnapshotHash: snapshot.contentHash,
      superBomVersionId: snapshot.superBomVersionId,
      developmentOverrideAllowed: developmentOverrideAllowed(),
      generationReady: baseline?.status === 'locked'
        && (caseEntity.flowTemplateKey === 'technical_notice_bom_change'
          || (effectiveDevelopmentOverride
          ? facets.unresolvedRequiredFeatureKeys.length === 0
          : snapshot.missingRequiredForMatchCount === 0
            && snapshot.validationIssues.every((item) => item.severity !== 'error')))
        && !caseEntity.technicalBomId
        && !caseEntity.pbomSelectionId
        && (caseEntity.flowTemplateKey === 'technical_notice_bom_change'
          ? roots.length > 0
          : facets.remainingPbomCount > 0)
    }
  }

  async getCandidateDetail(caseId: string, candidateId: string, scope: LifecycleScope) {
    const manager = this.dataSource.manager
    const candidate = await manager.getRepository(PbomMatchCandidateEntity).findOne({ where: scopedWhere<PbomMatchCandidateEntity>(scope, { id: candidateId, caseId }) })
    if (!candidate) return undefined
    const root = await manager.getRepository(PbomRootEntity).findOne({ where: scopedWhere<PbomRootEntity>(scope, { id: candidate.rootId }) })
    if (!root) return undefined
    const [nodes, features] = await Promise.all([
      manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(scope, { rootId: root.id }), order: { sortIndex: 'ASC' } }),
      manager.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId: root.id }), order: { featureKey: 'ASC' } })
    ])
    return {
      candidate: candidateDto(candidate, root),
      root: rootSummary(root),
      features: features.map((item) => ({ featureKey: item.featureKey, featureName: item.featureName, normalizedValue: item.normalizedValue, unit: item.unit })),
      nodes: nodes.map((item) => ({ nodeKey: item.nodeKey, parentNodeKey: item.parentNodeKey, level: item.level, itemNumber: item.itemNumber, name: item.name, description: item.description, quantity: item.quantity, unit: item.unit }))
    }
  }

  private async requireModelVersion(manager: EntityManager, scope: LifecycleScope, versionId: string) {
    const version = await manager.getRepository(SuperBomVersionEntity).findOne({
      where: scopedWhere<SuperBomVersionEntity>(scope, { id: versionId, status: In(['published', 'superseded']) })
    })
    if (!version) throw new DomainRuleViolation('super_bom_version_missing', 'The published Super BOM version bound to this Case no longer exists')
    return version
  }

  private async buildFacetState(
    manager: EntityManager,
    scope: LifecycleScope,
    snapshot: CaseFeatureSnapshotEntity,
    caseFeatures: CaseFeatureItemEntity[],
    roots: PbomRootEntity[],
    features: PbomFeatureValueEntity[],
    manualFilters?: JsonObject,
    developmentOverride = false
  ) {
    const version = await this.requireModelVersion(manager, scope, snapshot.superBomVersionId)
    const model = parseSuperBomModel(version.model)
    const result = buildPbomFacetCascade({
      definitions: getSuperBomFeatures(model).filter(feature => feature.ownerKind === 'root'),
      roots: roots.map((item) => ({ id: item.id })),
      candidateFeatures: features.map((item) => ({
        rootId: item.rootId,
        featureKey: item.featureKey,
        normalizedValue: item.normalizedValue
      })),
      caseFeatures: caseFeatures.map((item) => ({
        featureKey: item.featureKey,
        normalizedValue: item.normalizedValue,
        status: item.status,
        requiredForMatch: item.requiredForMatch
      })),
      manualFilters,
      developmentOverride
    })
    const facetSnapshotHash = createHash('sha256').update(stableJson({
      contractVersion: result.contractVersion,
      superBomVersionId: version.id,
      superBomContentHash: version.contentHash ?? null,
      featureSnapshotHash: snapshot.contentHash,
      roots: roots.map((item) => ({ id: item.id, contentHash: item.contentHash })).sort((left, right) => left.id.localeCompare(right.id)),
      developmentOverride,
      acceptedFilters: result.acceptedFilters
    })).digest('hex')
    return { ...result, facetSnapshotHash }
  }

}

function runDto(entity: PbomMatchRunEntity) { return { id: entity.id, caseId: entity.caseId, baselineId: entity.baselineId, featureSnapshotId: entity.featureSnapshotId, featureSnapshotHash: entity.featureSnapshotHash, masterDataContextId: entity.masterDataContextId, superBomVersionId: entity.superBomVersionId, revision: entity.revision, status: entity.status, algorithmVersion: entity.algorithmVersion, requestedRecallMode: entity.requestedRecallMode, recallProviders: entity.recallProviders, retrievalMode: entity.retrievalMode ?? null, recallWarnings: entity.recallWarnings, recallTrace: entity.recallTrace, manualFilterSnapshot: entity.manualFilterSnapshot, facetContractVersion: entity.facetContractVersion, facetSnapshotHash: entity.facetSnapshotHash ?? null, candidateCount: entity.candidateCount, selectedCandidateId: entity.selectedCandidateId ?? null, completedAt: entity.completedAt?.toISOString() } }
function selectionDto(entity: PbomSelectionEntity) { return { id: entity.id, caseId: entity.caseId, baselineId: entity.baselineId, matchRunId: entity.matchRunId, candidateId: entity.candidateId, rootId: entity.rootId, revision: entity.revision, featureSnapshotHash: entity.featureSnapshotHash, rootContentHash: entity.rootContentHash, justification: entity.justification, selectionMode: entity.selectionMode, selectionPolicyVersion: entity.selectionPolicyVersion, selectedById: entity.selectedById ?? null, selectedAt: entity.selectedAt?.toISOString() } }
function candidateDto(entity: PbomMatchCandidateEntity, root?: PbomRootEntity) { return { id: entity.id, matchRunId: entity.matchRunId, rootId: entity.rootId, rank: entity.rank, score: entity.score, confidence: entity.confidence, eligible: entity.eligible, decision: entity.decision, matchedCount: entity.matchedCount, mismatchCount: entity.mismatchCount, missingCount: entity.missingCount, differences: entity.differences, scoreBreakdown: entity.scoreBreakdown, recallProviders: entity.recallProviders, recallEvidence: entity.recallEvidence, root: root ? rootSummary(root) : null } }
function rootSummary(entity: PbomRootEntity) { return { id: entity.id, rootExternalKey: entity.rootExternalKey, itemNumber: entity.itemNumber, name: entity.name, description: entity.description, version: entity.version, revision: entity.revision, productFamily: entity.productFamily, sourceType: entity.sourceType, sourceSystem: entity.sourceSystem, superBomVersionId: entity.superBomVersionId, superBomVersion: entity.superBomVersion, nodeCount: entity.nodeCount, featureCount: entity.featureCount, contentHash: entity.contentHash } }

function stableJson(value: JsonValue) { return JSON.stringify(canonicalJson(value)) }
function canonicalJson(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(canonicalJson)
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalJson(value[key])]))
  }
  return value
}

function developmentOverrideAllowed() {
  return process.env['NODE_ENV'] !== 'production'
    || process.env['BOM_LIFECYCLE_ENABLE_DEV_OVERRIDE'] === 'true'
}

function developmentOverrideValue(values: JsonObject, featureKey: string) {
  const entry = Object.entries(values).find(([key]) => normalizeFeatureKey(key) === normalizeFeatureKey(featureKey))
  return entry?.[1]
}

interface AssessedPbomCandidate {
  root: PbomRootEntity
  assessment: {
    eligible: boolean
    score: number
    confidence: number
    scoreBreakdown: JsonObject
  }
}

/** Stable ordering used by both candidate display and automatic reference selection. */
export function compareAssessedPbomCandidates(left: AssessedPbomCandidate, right: AssessedPbomCandidate) {
  const leftIdentity = left.assessment.scoreBreakdown['identityMatched'] === true
  const rightIdentity = right.assessment.scoreBreakdown['identityMatched'] === true
  return Number(right.assessment.eligible) - Number(left.assessment.eligible)
    || Number(rightIdentity) - Number(leftIdentity)
    || right.assessment.score - left.assessment.score
    || right.assessment.confidence - left.assessment.confidence
    || right.root.revision - left.root.revision
    || rootTimestamp(right.root) - rootTimestamp(left.root)
    || left.root.id.localeCompare(right.root.id)
}

/** Never falls back from governed exact identity to a merely similar Feature candidate. */
export function selectAutomaticReferenceCandidate<T extends AssessedPbomCandidate>(candidates: T[]) {
  return [...candidates].sort(compareAssessedPbomCandidates)
    .find(({ assessment }) => assessment.eligible && assessment.scoreBreakdown['identityMatched'] === true)
}

function rootTimestamp(root: PbomRootEntity) {
  return (root.synchronizedAt ?? root.importedAt ?? root.updatedAt)?.getTime() ?? 0
}

function derivedIdempotencyKey(base: string, suffix: string) {
  const candidate = `${base}:${suffix}`
  if (candidate.length <= 128) return candidate
  const digest = createHash('sha256').update(candidate).digest('hex').slice(0, 20)
  return `${base.slice(0, 106)}:${digest}`
}

function normalizeFeatureKey(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9._\u4e00-\u9fff-]+/g, '_')
}

export function technicalNoticeIdentityMatches(
  root: PbomRootEntity,
  hints: { itemNumbers: string[]; versions: string[]; productFamilies: string[] }
) {
  const normalizeIdentity = (value: string | undefined) => value?.trim().toLowerCase().replace(/[\s_./-]+/g, '') ?? ''
  const itemKeys = [root.itemNumber, root.rootExternalKey].map(normalizeIdentity)
  const itemMatches = hints.itemNumbers.some((value) => {
    const normalized = normalizeIdentity(value)
    if (!normalized) return false
    return itemKeys.includes(normalized)
  })
  const versionMatches = !hints.versions.length || hints.versions.some((value) => normalizeIdentity(value) === normalizeIdentity(root.version))
  // Descriptions and product-family text remain recall/ranking evidence only.
  // Eligibility requires an exact governed item number/external key, plus an
  // exact version whenever the notice declares one.
  return itemMatches && versionMatches
}

/**
 * Selects the Standard PBOM roots that deterministic recall may inspect.
 *
 * A technical-notice Case may have zero strict Feature-facet candidates because
 * its authoritative PBOM identity is carried by the notice rather than by a
 * complete sales Feature snapshot. In that one mode, recall is broadened to all
 * active roots so exact identity hints can still produce reviewable candidates.
 */
export function resolvePbomRecallRootIds(
  allRootIds: readonly string[],
  facetRootIds: readonly string[],
  technicalNoticeIdentityMode: boolean
) {
  if (facetRootIds.length > 0) {
    return {
      rootIds: [...new Set(facetRootIds)],
      expandedForTechnicalNoticeIdentity: false
    }
  }
  if (technicalNoticeIdentityMode) {
    return {
      rootIds: [...new Set(allRootIds)],
      expandedForTechnicalNoticeIdentity: allRootIds.length > 0
    }
  }
  return { rootIds: [], expandedForTechnicalNoticeIdentity: false }
}
