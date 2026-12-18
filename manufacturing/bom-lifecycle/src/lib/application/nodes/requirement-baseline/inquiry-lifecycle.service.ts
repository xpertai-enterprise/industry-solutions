import { DOCUMENT_BLUEPRINT_VERSIONS } from '../../../document-bom/blueprints'
import { CaseProjectService } from '../../core/case-project/case-project.service'
import { DocumentBomCaseEntity } from '../../../document-bom/runtime/document-bom.entities'
import { Injectable, Optional } from '@nestjs/common'
import { In, type EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../../domain/errors'
import { FlowTemplateRegistry } from '../../../domain/flow-template.registry'
import { isUploadSourceTypeAllowed } from '../../../domain/source-document-type.catalog'
import { classifyConfidence } from '../../../domain/policies'
import { unresolvedExtractionBlockingIssues } from '../../../domain/requirement-extraction-blockers'
import { currentRequirementsForRun } from '../../../domain/requirement-run-projection'
import { RequirementBaselineAggregate } from '../../../domain/requirement-baseline.aggregate'
import type { JsonObject, LifecycleScope, OperationReceipt, RequirementFact } from '../../../domain/types'
import {
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  RequirementBaselineEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity,
  RequirementItemEntity
} from '../../../infrastructure/entities'
import type {
  CaseMutationCommand,
  CreateLifecycleCaseCommand,
  RegisterSourceCommand,
  RegisterSourcesCommand,
  SyncSourceCommand,
  StartBaselineCommand,
  UpdateRequirementValueCommand,
  UpsertRequirementCommand
} from '../../core/commands'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { CaseMasterDataContextService, contextVersionBundle } from '../master-data-context/case-master-data-context.service'
import { CaseFeatureSnapshotService } from '../pbom-selection/case-feature-snapshot.service'
import { scopedColumns, scopedWhere } from '../../core/scope'
import { findActiveExtractionRun, findPendingSupplementRuns } from './requirement-extraction-run-selection'
import { BomEvolutionEventService } from '../../../evolution/bom-evolution-event.service'

@Injectable()
export class InquiryLifecycleService {
  constructor(
    private readonly store: LifecycleStore,
    private readonly flowTemplates: FlowTemplateRegistry,
    private readonly masterDataContext: CaseMasterDataContextService,
    private readonly featureSnapshots: CaseFeatureSnapshotService,
    private readonly caseProjects: CaseProjectService,
    @Optional() private readonly evolutionEvents?: BomEvolutionEventService
  ) {}

  async createCase(command: CreateLifecycleCaseCommand): Promise<OperationReceipt> {
    const receipt = await this.store.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`${command.scope.tenantId}:${command.scope.organizationId}:document-case:${command.caseNo}`])
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const duplicate = await manager.getRepository(LifecycleCaseEntity).findOne({
        where: scopedWhere<LifecycleCaseEntity>(command.scope, { caseNo: command.caseNo })
      })
      if (duplicate) throw new DomainRuleViolation('case_number_exists', `Case number '${command.caseNo}' already exists`)
      const flowTemplate = this.flowTemplates.requireForCreation(command.flowTemplateKey)
      if (command.caseType !== 'bom' || flowTemplate.caseType !== command.caseType) {
        throw new DomainRuleViolation('case_template_type_mismatch', `Template '${flowTemplate.templateKey}' cannot create '${command.caseType}' Cases`)
      }
      const entity = await manager.getRepository(LifecycleCaseEntity).save(manager.getRepository(LifecycleCaseEntity).create({
        ...scopedColumns(command.scope),
        caseNo: command.caseNo,
        title: command.title,
        caseType: command.caseType,
        customerCode: command.customerCode,
        productFamily: command.productFamily,
        flowTemplateKey: flowTemplate.templateKey,
        flowTemplateVersion: flowTemplate.version,
        flowRouteRevision: 0,
        flowDecisions: {},
        stage: 'inquiry_draft',
        status: 'draft',
        revision: 1,
        blockers: [],
        versionBundle: { inquiryRevision: 1 }
      }))
      const documentBlueprint = DOCUMENT_BLUEPRINT_VERSIONS.find((item) => item.templateKey === flowTemplate.templateKey && item.version === flowTemplate.version)
      if (documentBlueprint) await manager.getRepository(DocumentBomCaseEntity).save(manager.getRepository(DocumentBomCaseEntity).create({ ...scopedColumns(command.scope), caseId: entity.id, kind: documentBlueprint.kind, revision: 1, productsConfirmed: false }))
      const receipt = this.store.receipt(entity, 'LifecycleCase', entity.id, entity.status)
      receipt.workspaceProjectId = await this.caseProjects.reserve(manager, command.scope, entity.id)
      await this.store.record(manager, { caseId: entity.id, eventType: 'LifecycleCaseCreated', aggregateType: 'LifecycleCase', aggregateId: entity.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
    const workspaceProjectId = await this.caseProjects.completeCreation(command.scope, receipt.caseId)
    return { ...receipt, workspaceProjectId }
  }

  registerSource(command: RegisterSourceCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'register_source')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      await assertSourceRegistrationOpen(manager, caseEntity, command.scope)
      assertSourceTypeAllowed(caseEntity, command.sourceType)
      const repository = manager.getRepository(LifecycleSourceDocumentEntity)
      const existing = await repository.findOne({
        where: scopedWhere<LifecycleSourceDocumentEntity>(command.scope, {
          caseId: command.caseId,
          knowledgeDocumentId: command.knowledgeDocumentId
        })
      })
      const source = await repository.save(repository.create({
        ...(existing ?? scopedColumns(command.scope)), id: existing?.id,
        caseId: command.caseId, sourceType: command.sourceType, name: command.name,
        contentHash: command.contentHash, recognitionProvider: command.recognitionProvider,
        recognitionConfidence: command.recognitionConfidence,
        knowledgebaseId: command.knowledgebaseId, knowledgeDocumentId: command.knowledgeDocumentId,
        platformStatus: command.platformStatus, processingProgress: command.processingProgress,
        processMessage: command.processMessage, processorType: command.processorType,
        snapshotRevision: command.snapshotRevision, chunkCount: command.chunkCount,
        folderId: command.folderId, folderPathSnapshot: command.folderPathSnapshot,
        status: sourceStatus(command.platformStatus)
      }))
      aggregate.transition(caseEntity.stage === 'inquiry_draft' ? 'evidence_processing' : caseEntity.stage)
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'SourceDocument', source.id, source.status, [source.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'SourceDocumentRegistered', aggregateType: 'SourceDocument', aggregateId: source.id, idempotencyKey: command.idempotencyKey, payload: { changeSummary: command.changeSummary }, receipt, scope: command.scope })
      return receipt
    })
  }

  registerSources(command: RegisterSourcesCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'register_all_sources')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      await assertSourceRegistrationOpen(manager, caseEntity, command.scope)
      const uniqueSources = [...new Map(command.sources.map((source) => [source.knowledgeDocumentId, source])).values()]
      for (const source of uniqueSources) assertSourceTypeAllowed(caseEntity, source.sourceType)
      const repository = manager.getRepository(LifecycleSourceDocumentEntity)
      const existing = uniqueSources.length ? await repository.find({
        where: uniqueSources.map((source) => scopedWhere<LifecycleSourceDocumentEntity>(command.scope, {
          caseId: command.caseId,
          knowledgeDocumentId: source.knowledgeDocumentId
        }))
      }) : []
      const linkedDocumentIds = new Set(existing.map((source) => source.knowledgeDocumentId))
      const createdIds: string[] = []
      for (const source of uniqueSources) {
        if (linkedDocumentIds.has(source.knowledgeDocumentId)) continue
        const saved = await repository.save(repository.create({
          ...scopedColumns(command.scope),
          caseId: command.caseId,
          sourceType: source.sourceType,
          name: source.name,
          contentHash: source.contentHash,
          recognitionProvider: source.recognitionProvider,
          recognitionConfidence: source.recognitionConfidence,
          knowledgebaseId: source.knowledgebaseId,
          knowledgeDocumentId: source.knowledgeDocumentId,
          platformStatus: source.platformStatus,
          processingProgress: source.processingProgress,
          processMessage: source.processMessage,
          processorType: source.processorType,
          snapshotRevision: source.snapshotRevision,
          chunkCount: source.chunkCount,
          folderId: source.folderId,
          folderPathSnapshot: source.folderPathSnapshot,
          status: sourceStatus(source.platformStatus)
        }))
        createdIds.push(saved.id)
      }
      const savedCase = createdIds.length
        ? await this.store.saveAggregate(manager, caseEntity, (() => {
          aggregate.transition(caseEntity.stage === 'inquiry_draft' ? 'evidence_processing' : caseEntity.stage)
          return aggregate
        })())
        : caseEntity
      const receipt = this.store.receipt(savedCase, 'SourceDocumentBatch', savedCase.id, savedCase.status, createdIds)
      await this.store.record(manager, {
        caseId: savedCase.id,
        eventType: 'SourceDocumentBatchRegistered',
        aggregateType: 'SourceDocumentBatch',
        aggregateId: savedCase.id,
        idempotencyKey: command.idempotencyKey,
        payload: {
          changeSummary: command.changeSummary,
          requestedCount: uniqueSources.length,
          linkedCount: createdIds.length,
          skippedCount: uniqueSources.length - createdIds.length
        },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }

  syncSource(command: SyncSourceCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'sync_source')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const repository = manager.getRepository(LifecycleSourceDocumentEntity)
      const source = await repository.findOne({
        where: scopedWhere<LifecycleSourceDocumentEntity>(command.scope, {
          id: command.sourceDocumentId,
          caseId: command.caseId,
          knowledgebaseId: command.knowledgebaseId,
          knowledgeDocumentId: command.knowledgeDocumentId
        })
      })
      if (!source) throw new DomainRuleViolation('source_not_found', 'The linked source document was not found in this case')
      source.name = command.name
      source.contentHash = command.contentHash
      source.platformStatus = command.platformStatus
      source.processingProgress = command.processingProgress
      source.processMessage = command.processMessage
      source.processorType = command.processorType
      source.snapshotRevision = command.snapshotRevision
      source.chunkCount = command.chunkCount
      source.recognitionProvider = command.recognitionProvider
      source.status = sourceStatus(command.platformStatus)
      await repository.save(source)
      aggregate.transition(caseEntity.stage === 'inquiry_draft' ? 'evidence_processing' : caseEntity.stage)
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'SourceDocument', source.id, source.status, [source.id])
      await this.store.record(manager, {
        caseId: saved.id,
        eventType: 'SourceDocumentStatusSynced',
        aggregateType: 'SourceDocument',
        aggregateId: source.id,
        idempotencyKey: command.idempotencyKey,
        payload: { changeSummary: command.changeSummary, platformStatus: command.platformStatus ?? null },
        receipt,
        scope: command.scope
      })
      await this.evolutionEvents?.ocrOutcome(manager, {
        source,
        caseId: saved.id,
        idempotencyKey: command.idempotencyKey,
        scope: command.scope
      })
      return receipt
    })
  }

  async startBaseline(command: StartBaselineCommand): Promise<OperationReceipt> {
    const result = await this.ensureDraftBaseline(command)
    return {
      aggregateType: 'RequirementBaseline',
      aggregateId: result.baselineId,
      caseId: result.caseId,
      revision: result.caseRevision,
      status: result.status,
      stage: result.stage,
      changedIds: [result.baselineId],
      nextAction: result.nextAction
    }
  }

  ensureDraftBaseline(command: StartBaselineCommand) {
    return this.store.transaction(async (manager) => {
      const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
        where: scopedWhere<LifecycleCaseEntity>(command.scope, { id: command.caseId }),
        lock: { mode: 'pessimistic_write' }
      })
      if (!caseEntity) throw new DomainRuleViolation('case_not_found', `Lifecycle case '${command.caseId}' was not found`)
      this.store.assertActionAvailable(caseEntity, 'start_baseline')
      if (caseEntity.baselineId) {
        const current = await manager.getRepository(RequirementBaselineEntity).findOne({
          where: scopedWhere<RequirementBaselineEntity>(command.scope, {
            id: caseEntity.baselineId,
            caseId: command.caseId
          })
        })
        if (current?.status === 'draft') return baselineEnsureResult(caseEntity, current, 'existing_active')
        if (current) throw new DomainRuleViolation('baseline_start_closed', 'The current requirement baseline is already locked or superseded')
      }

      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) {
        const replayedBaseline = await manager.getRepository(RequirementBaselineEntity).findOne({
          where: scopedWhere<RequirementBaselineEntity>(command.scope, {
            id: replay.aggregateId,
            caseId: command.caseId
          })
        })
        if (replayedBaseline) return baselineEnsureResult(caseEntity, replayedBaseline, 'idempotent_replay')
      }
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const masterDataContext = await this.masterDataContext.ensureForCase(
        manager,
        caseEntity,
        command.scope,
        undefined,
        'Frozen when the requirement baseline was started'
      )
      const count = await manager.getRepository(RequirementBaselineEntity).count({ where: scopedWhere<RequirementBaselineEntity>(command.scope, { caseId: command.caseId }) })
      const baseline = await manager.getRepository(RequirementBaselineEntity).save(manager.getRepository(RequirementBaselineEntity).create({
        ...scopedColumns(command.scope), caseId: command.caseId, revision: count + 1, status: 'draft', changeSummary: command.changeSummary
      }))
      aggregate.bind('baselineId', baseline.id, { requirementBaselineRevision: baseline.revision })
      aggregate.bindVersions(contextVersionBundle(masterDataContext))
      aggregate.transition('difference_review')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'RequirementBaseline', baseline.id, baseline.status, [baseline.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'RequirementBaselineStarted', aggregateType: 'RequirementBaseline', aggregateId: baseline.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return baselineEnsureResult(saved, baseline, 'created')
    })
  }

  upsertRequirement(command: UpsertRequirementCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'update_requirement_value')
      if (caseEntity.baselineId !== command.baselineId) throw new DomainRuleViolation('baseline_not_editable', 'Only the current draft baseline can be edited')
      const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({ where: scopedWhere<RequirementBaselineEntity>(command.scope, { id: command.baselineId, caseId: command.caseId }) })
      if (!baseline || baseline.status !== 'draft') throw new DomainRuleViolation('baseline_not_editable', 'Requirement baseline is not a draft')
      const repository = manager.getRepository(RequirementItemEntity)
      const requirementScopeId = command.scopeId?.trim() || command.productLineKey?.trim() || 'case'
      const existing = await repository.findOne({ where: scopedWhere<RequirementItemEntity>(command.scope, {
        baselineId: command.baselineId, scopeId: requirementScopeId, requirementKey: command.requirementKey
      }) })
      const item = await repository.save(repository.create({
        ...(existing ?? scopedColumns(command.scope)), id: existing?.id, caseId: command.caseId, baselineId: command.baselineId,
        requirementKey: command.requirementKey, scopeId: requirementScopeId, productLineKey: command.productLineKey, category: command.category,
        rawValue: command.rawValue, normalizedValue: command.normalizedValue, unit: command.unit, status: command.status,
        riskLevel: command.riskLevel, confidence: command.confidence,
        confidenceBand: classifyConfidence(command.confidence, command.riskLevel), evidence: command.evidence
      }))
      // Requirement candidates are child records of the draft baseline. Their
      // identity is (tenant scope, baselineId, applicability scope, requirementKey), so repeated Agent
      // calls overwrite the same candidate without advancing or asserting the
      // lifecycle Case revision for every extracted field.
      const receipt = this.store.receipt(caseEntity, 'RequirementItem', item.id, item.status, [item.id])
      await this.store.record(manager, {
        caseId: caseEntity.id,
        eventType: existing ? 'RequirementUpdated' : 'RequirementProposed',
        aggregateType: 'RequirementItem',
        aggregateId: item.id,
        idempotencyKey: command.idempotencyKey,
        payload: { changeSummary: command.changeSummary },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }

  updateRequirementValue(command: UpdateRequirementValueCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'update_requirement_value')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const repository = manager.getRepository(RequirementItemEntity)
      const item = await repository.findOne({ where: scopedWhere<RequirementItemEntity>(command.scope, { id: command.requirementId, caseId: command.caseId, baselineId: caseEntity.baselineId }) })
      if (!item) throw new DomainRuleViolation('requirement_not_editable', 'Requirement is not part of the editable baseline')
      const editableBaseline = caseEntity.baselineId ? await manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(command.scope, { id: caseEntity.baselineId, caseId: command.caseId, status: 'draft' })
      }) : null
      if (!editableBaseline) throw new DomainRuleViolation('requirement_not_editable', 'Requirement baseline is not an editable draft')
      const before = requirementSnapshot(item)
      item.status = 'candidate'
      item.normalizedValue = command.normalizedValue
      item.reviewComment = command.comment
      item.reviewedById = command.scope.userId
      item.reviewedAt = new Date()
      item.evidence = [...(item.evidence ?? []), { sourceType: 'human', evidenceText: `Human correction: ${command.comment}` }]
      await repository.save(item)
      await this.evolutionEvents?.requirementReviewed(manager, {
        item,
        before,
        reasonCode: 'other',
        reviewMode: 'individual',
        idempotencyKey: command.idempotencyKey,
        scope: command.scope
      })
      aggregate.transition('difference_review')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'RequirementItem', item.id, 'candidate', [item.id])
      await this.store.record(manager, {
        caseId: saved.id,
        eventType: 'RequirementValueCorrected',
        aggregateType: 'RequirementItem',
        aggregateId: item.id,
        idempotencyKey: command.idempotencyKey,
        payload: { changeSummary: command.changeSummary, comment: command.comment },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }

  lockBaseline(command: CaseMutationCommand & { baselineId: string }): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'lock_baseline')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
        where: scopedWhere<RequirementBaselineEntity>(command.scope, { id: command.baselineId, caseId: command.caseId }),
        lock: { mode: 'pessimistic_write' }
      })
      if (!baseline || baseline.status !== 'draft' || caseEntity.baselineId !== baseline.id) throw new DomainRuleViolation('baseline_not_lockable', 'Only the current draft baseline can be locked')
      const items = await manager.getRepository(RequirementItemEntity).find({ where: scopedWhere<RequirementItemEntity>(command.scope, { baselineId: baseline.id, caseId: command.caseId }) })
      const extractionRun = await findActiveExtractionRun(manager, baseline, command.scope)
      const currentItems = currentRequirementsForRun(items, extractionRun?.id)
      const pendingSupplements = await findPendingSupplementRuns(manager, baseline, command.scope)
      const terminatedSupplementIds = pendingSupplements.map((run) => run.id)
      if (pendingSupplements.length) {
        const terminatedAt = new Date()
        for (const run of pendingSupplements) {
          run.status = 'failed'
          run.failureMessage = 'Supplemental extraction was stopped because the requirement baseline was locked.'
          run.completedAt = terminatedAt
          run.diagnostics = {
            ...(run.diagnostics ?? {}),
            termination: {
              code: 'baseline_locked',
              terminatedAt: terminatedAt.toISOString(),
              changeSummary: command.changeSummary
            }
          }
        }
        await manager.getRepository(RequirementExtractionRunEntity).save(pendingSupplements)
        await manager.getRepository(RequirementExtractionSourceEntity).update(
          scopedWhere<RequirementExtractionSourceEntity>(command.scope, {
            runId: In(terminatedSupplementIds),
            status: 'collecting'
          }),
          {
            status: 'failed',
            errorCode: 'baseline_locked',
            errorMessage: 'Source extraction was stopped because the requirement baseline was locked.',
            completedAt: terminatedAt
          }
        )
      }
      const acceptedAt = new Date()
      const candidateItems = currentItems.filter((item) => item.status === 'candidate')
      for (const item of candidateItems) {
        const before = requirementSnapshot(item)
        item.status = 'confirmed'
        item.reviewComment = 'Accepted together with the current extraction snapshot when the requirement baseline was locked.'
        item.reviewedById = command.scope.userId
        item.reviewedAt = acceptedAt
        item.evidence = [...(item.evidence ?? []), {
          sourceType: 'human',
          evidenceText: 'The responsible user accepted this extracted value by locking the requirement baseline.'
        }]
        await manager.getRepository(RequirementItemEntity).save(item)
        await this.evolutionEvents?.requirementReviewed(manager, {
          item,
          before,
          reasonCode: 'accepted',
          reviewMode: 'batch',
          idempotencyKey: `${command.idempotencyKey}:lock:${item.id}`,
          scope: command.scope
        })
      }
      if (extractionRun) {
        if (extractionRun.status !== 'completed') {
          throw new DomainRuleViolation('requirement_extraction_incomplete', 'The latest governed requirement extraction run is not finalized')
        }
        const extractionBlockers = extractionRun.diagnostics?.['blockingIssues']
        const unresolvedExtractionBlockers = Array.isArray(extractionBlockers)
          ? unresolvedExtractionBlockingIssues(
              extractionBlockers.filter((issue): issue is JsonObject => Boolean(issue) && typeof issue === 'object' && !Array.isArray(issue)),
              currentItems
            )
          : []
        if (unresolvedExtractionBlockers.length) {
          throw new DomainRuleViolation(
            'requirement_extraction_blocked',
            'Resolve extraction coverage, conflict, invalid and unmapped blockers before locking the baseline',
            unresolvedExtractionBlockers.flatMap((issue) => typeof issue['target'] === 'string' ? [issue['target']] : [])
          )
        }
      }
      const baselineAggregate = RequirementBaselineAggregate.restore(baseline)
      baselineAggregate.lock(currentItems.map(toRequirementFact), command.scope.userId, command.changeSummary)
      Object.assign(baseline, baselineAggregate.snapshot)
      await manager.getRepository(RequirementBaselineEntity).save(baseline)
      const featureSnapshot = await this.featureSnapshots.buildLockedBaselineSnapshot(manager, {
        caseEntity,
        baseline,
        requirements: currentItems,
        scope: command.scope
      })
      aggregate.bindVersions({ caseFeatureSnapshotRevision: featureSnapshot.revision })
      aggregate.transition('baseline_locked')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'RequirementBaseline', baseline.id, baseline.status, [baseline.id, ...terminatedSupplementIds])
      await this.store.record(manager, {
        caseId: saved.id,
        eventType: 'RequirementBaselineLocked',
        aggregateType: 'RequirementBaseline',
        aggregateId: baseline.id,
        idempotencyKey: command.idempotencyKey,
        payload: {
          featureSnapshotId: featureSnapshot.id,
          featureSnapshotHash: featureSnapshot.contentHash,
          terminatedSupplementCount: terminatedSupplementIds.length,
          terminatedSupplementIds
        },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }
}

function baselineEnsureResult(
  caseEntity: LifecycleCaseEntity,
  baseline: RequirementBaselineEntity,
  disposition: 'created' | 'existing_active' | 'idempotent_replay'
) {
  return {
    caseId: caseEntity.id,
    caseRevision: caseEntity.revision,
    baselineId: baseline.id,
    baselineRevision: baseline.revision,
    status: baseline.status,
    stage: caseEntity.stage,
    disposition,
    nextAction: 'start_requirement_extraction' as const
  }
}

async function assertSourceRegistrationOpen(manager: EntityManager, caseEntity: LifecycleCaseEntity, scope: LifecycleScope) {
  if (!caseEntity.baselineId) return
  const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
    where: scopedWhere<RequirementBaselineEntity>(scope, { id: caseEntity.baselineId, caseId: caseEntity.id })
  })
  if (baseline && baseline.status !== 'draft') {
    throw new DomainRuleViolation('source_registration_closed', 'Sources can only be registered before the requirement baseline is locked')
  }
}

export function assertSourceTypeAllowed(caseEntity: LifecycleCaseEntity, sourceType: string): void {
  if (
    caseEntity.flowTemplateKey === 'technical_notice_bom_change'
    && !isUploadSourceTypeAllowed(caseEntity.flowTemplateKey, sourceType)
  ) {
    throw new DomainRuleViolation(
      'technical_notice_source_required',
      'The technical-notice BOM-change template requires a technical notice and only accepts contract or BOM supporting documents'
    )
  }
}

function toRequirementFact(item: RequirementItemEntity): RequirementFact {
  return { id: item.id, requirementKey: item.requirementKey, productLineKey: item.productLineKey, category: item.category, rawValue: item.rawValue, normalizedValue: item.normalizedValue, unit: item.unit, status: item.status, riskLevel: item.riskLevel, confidence: item.confidence, confidenceBand: item.confidenceBand, evidence: item.evidence ?? [] }
}

function requirementSnapshot(item: RequirementItemEntity): JsonObject {
  return { requirementKey: item.requirementKey, normalizedValue: item.normalizedValue, status: item.status, confidenceBand: item.confidenceBand }
}

function sourceStatus(platformStatus?: string): LifecycleSourceDocumentEntity['status'] {
  if (platformStatus === 'finish') return 'recognized'
  if (platformStatus === 'error' || platformStatus === 'cancel') return 'failed'
  if (platformStatus && ['waiting', 'validate', 'running', 'transformed', 'splitted', 'understood', 'embedding'].includes(platformStatus)) {
    return 'processing'
  }
  return 'registered'
}
