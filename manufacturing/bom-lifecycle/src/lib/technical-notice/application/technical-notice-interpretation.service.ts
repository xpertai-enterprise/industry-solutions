import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { In, type EntityManager } from 'typeorm'
import { buildCaseFeatureProjection } from '../../domain/case-feature-snapshot'
import { DomainRuleViolation, RevisionConflict } from '../../domain/errors'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import {
  hashTechnicalNoticeValue,
  technicalNoticeItemPayloadSchema,
  type TechnicalNoticeInterpretationContract,
  type TechnicalNoticeEvidence,
  type TechnicalNoticeItemPayload
} from '../../domain/technical-notice-interpretation'
import type { JsonObject, JsonValue, LifecycleScope } from '../../domain/types'
import {
  CaseFeatureItemEntity,
  CaseFeatureSnapshotEntity,
  CaseMasterDataContextEntity,
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  PbomRootEntity,
  PbomNodeEntity,
  PbomSelectionEntity,
  RequirementBaselineEntity,
  RequirementItemEntity
} from '../../infrastructure/entities'
import { LifecycleStore } from '../../application/core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import {
  BomChangePlanEntity,
  ComponentReferenceResolutionEntity,
  TechnicalNoticeInterpretationEntity,
  TechnicalNoticeInterpretationItemEntity,
  TechnicalNoticeOperationReceiptEntity,
  type TechnicalNoticeItemKind
} from '../infrastructure/technical-notice.entities'
import { TechnicalNoticeInterpretationContractBuilder } from './technical-notice-contract.builder'
import {
  buildTechnicalNoticeReviewTree,
  type TechnicalNoticeReviewItemRow
} from './technical-notice-review-tree'

const NOTICE_REVIEW_TEMPLATE_REVISION = 5

export interface NoticePutItemCommand {
  clientItemId: string
  item: TechnicalNoticeItemPayload
  evidence: TechnicalNoticeEvidence[]
}

export interface NoticePutCommand {
  targetId: string
  /** Optional Agent planning context. A stale lower value may be safely rebased once. */
  baseRevision?: number
  action: 'notice_put_facts' | 'notice_put_change' | 'notice_put_non_bom'
  operationId: string
  changeSummary: string
  items: NoticePutItemCommand[]
  scope: LifecycleScope
}

export interface NoticeFailureCommand {
  targetId: string
  baseRevision?: number
  action: 'notice_fail_source'
  operationId: string
  changeSummary: string
  sourceId: string
  failureCode: 'unreadable' | 'processing_failed' | 'incomplete' | 'unsupported_format' | 'evidence_unavailable'
  reason: string
  retryable: boolean
  evidence: TechnicalNoticeEvidence[]
  scope: LifecycleScope
}

export interface ReviewNoticeItemCommand {
  targetId: string
  itemId: string
  expectedRevision: number
  expectedItemRevision: number
  operationId: string
  decision: 'accepted' | 'excluded'
  correctedItem?: TechnicalNoticeItemPayload
  scope: LifecycleScope
}

@Injectable()
export class TechnicalNoticeInterpretationService {
  constructor(
    private readonly store: LifecycleStore,
    private readonly contractBuilder: TechnicalNoticeInterpretationContractBuilder
  ) {}

  activate(input: { caseId: string; expectedCaseRevision: number; operationId: string; scope: LifecycleScope }) {
    return this.store.transaction((manager) => this.activateInTransaction(manager, input))
  }

  /** Creates a new interpretation artifact without overwriting frozen history. */
  async restart(input: {
    caseId: string
    expectedCaseRevision: number
    operationId: string
    rotateReferenceIdentitySnapshot?: boolean
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const replay = await this.replayActivatedInterpretation(manager, input.caseId, input.operationId, input.scope)
      if (replay) return replay
      const caseEntity = await this.requireNoticeReviewCase(manager, input.caseId, input.scope, true)
      this.store.aggregate(caseEntity).assertRevision(input.expectedCaseRevision)
      if (caseEntity.technicalBomId) throw new DomainRuleViolation('notice_reparse_immutable', 'A Case with a materialized Technical BOM cannot be reparsed')
      const currentPlan = await manager.getRepository(BomChangePlanEntity).findOne({
        where: scopedWhere<BomChangePlanEntity>(input.scope, { caseId: input.caseId, current: true })
      })
      if (currentPlan && ['confirmed', 'materialized'].includes(currentPlan.status)) {
        throw new DomainRuleViolation('notice_reparse_immutable', 'A confirmed or materialized BOM change plan cannot be reparsed')
      }
      const interpretations = await manager.getRepository(TechnicalNoticeInterpretationEntity).find({
        where: scopedWhere<TechnicalNoticeInterpretationEntity>(input.scope, { caseId: input.caseId, current: true })
      })
      for (const interpretation of interpretations) {
        interpretation.current = false
        interpretation.status = 'superseded'
      }
      if (interpretations.length) await manager.getRepository(TechnicalNoticeInterpretationEntity).save(interpretations)
      const plans = await manager.getRepository(BomChangePlanEntity).find({
        where: scopedWhere<BomChangePlanEntity>(input.scope, { caseId: input.caseId, current: true })
      })
      for (const plan of plans) {
        plan.current = false
        plan.status = 'superseded'
      }
      if (plans.length) await manager.getRepository(BomChangePlanEntity).save(plans)
      const resolutions = await manager.getRepository(ComponentReferenceResolutionEntity).find({
        where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, { caseId: input.caseId, current: true })
      })
      for (const resolution of resolutions) resolution.current = false
      if (resolutions.length) await manager.getRepository(ComponentReferenceResolutionEntity).save(resolutions)
      let activationCase = caseEntity
      let restartAudit: JsonObject | undefined
      if (input.rotateReferenceIdentitySnapshot) {
        const selections = await manager.getRepository(PbomSelectionEntity).find({
          where: scopedWhere<PbomSelectionEntity>(input.scope, { caseId: input.caseId, current: true })
        })
        for (const selection of selections) selection.current = false
        if (selections.length) await manager.getRepository(PbomSelectionEntity).save(selections)
        const previousPointers = {
          baselineId: caseEntity.baselineId ?? null,
          pbomMatchRunId: caseEntity.pbomMatchRunId ?? null,
          pbomSelectionId: caseEntity.pbomSelectionId ?? null,
          selectedPbomRootId: caseEntity.selectedPbomRootId ?? null
        }
        const aggregate = this.store.aggregate(caseEntity)
        aggregate.restartNoticePreparation()
        activationCase = await this.store.saveAggregate(manager, caseEntity, aggregate)
        restartAudit = toJsonObject({
          referenceIdentitySnapshotRotated: true,
          previousPointers,
          preservedArtifactPolicy: 'immutable_history'
        })
      }
      return this.activateInTransaction(manager, {
        ...input,
        expectedCaseRevision: activationCase.revision,
        restartAudit
      }, { caseEntity: activationCase, skipReplay: true })
    })
  }

  /** Creates a corrected interpretation revision without mutating frozen history. */
  async reviseChangeIntent(input: {
    caseId: string
    itemId: string
    correctedChange: Extract<TechnicalNoticeItemPayload, { kind: 'clause' }>['value']
    expectedCaseRevision: number
    operationId: string
    changeSummary: string
    scope: LifecycleScope
  }) {
    const snapshot = await this.store.transaction(async (manager) => {
      const current = await this.findCurrent(manager, input.caseId, input.scope)
      if (!current) throw new DomainRuleViolation('notice_interpretation_not_found', 'Current technical-notice interpretation was not found')
      const items = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
        where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(input.scope, { interpretationId: current.id }),
        order: { kind: 'ASC', itemKey: 'ASC', id: 'ASC' }
      })
      const selected = items.find((item) => item.id === input.itemId)
      if (!selected || selected.kind !== 'clause') throw new DomainRuleViolation('notice_change_intent_not_found', 'The selected BOM change intent was not found')
      const corrected = technicalNoticeItemPayloadSchema.parse({
        kind: 'clause',
        value: { ...input.correctedChange, clauseId: input.correctedChange.clauseId ?? selected.itemKey }
      })
      if (corrected.kind !== 'clause') throw new DomainRuleViolation('notice_change_intent_invalid', 'The corrected payload must remain a BOM change intent')
      return { items, selectedId: selected.id, corrected }
    })

    const activated = await this.restart({
      caseId: input.caseId,
      expectedCaseRevision: input.expectedCaseRevision,
      operationId: derivedOperationId(input.operationId, 'restart'),
      scope: input.scope
    })
    const targetId = String(activated.targetId)
    const nextRevision = await this.store.transaction(async (manager) => {
      const interpretation = await this.requireTarget(manager, targetId, input.scope)
      const repository = manager.getRepository(TechnicalNoticeInterpretationItemEntity)
      const cloned = snapshot.items.filter((item) => item.kind !== 'contract_feature').map((item) => repository.create({
        ...scopedColumns(input.scope),
        interpretationId: interpretation.id,
        caseId: interpretation.caseId,
        kind: item.kind,
        itemKey: item.itemKey,
        payload: item.id === snapshot.selectedId ? snapshot.corrected : item.payload,
        evidence: item.evidence,
        reviewStatus: item.id === snapshot.selectedId ? 'accepted' : item.reviewStatus,
        revision: 1,
        lastOperationId: input.operationId
      }))
      const saved = cloned.length ? await repository.save(cloned) : []
      interpretation.revision += 1
      interpretation.status = 'draft'
      interpretation.finishedAt = undefined
      await this.refreshCounters(manager, interpretation, input.scope)
      await this.recordToolEvent(
        manager,
        interpretation,
        input.operationId,
        'TechnicalNoticeChangeIntentRevised',
        interpretation.id,
        { previousItemId: snapshot.selectedId, correctedItemKey: snapshot.corrected.value.clauseId ?? '' },
        saved.map((item) => item.id),
        input.changeSummary,
        input.scope
      )
      return interpretation.revision
    })
    return this.finish({
      targetId,
      baseRevision: nextRevision,
      action: 'notice_finish_extraction',
      operationId: derivedOperationId(input.operationId, 'finish'),
      changeSummary: input.changeSummary,
      scope: input.scope
    })
  }

  getContext(targetId: string, scope: LifecycleScope) {
    return this.store.transaction(async (manager) => {
      const interpretation = await this.requireTarget(manager, targetId, scope)
      return this.contextDtoWithReferencePbom(manager, interpretation, scope)
    })
  }

  /**
   * Freezes the minimal target-BOM identity as an immutable matching baseline.
   * This deliberately happens before Feature and change-clause extraction so
   * PBOM selection cannot be delayed by downstream interpretation diagnostics.
   */
  freezeReferenceIdentitySnapshot(input: {
    targetId: string
    operationId: string
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, input.operationId, input.scope)
      if (replay) return replay
      const interpretation = await this.requireEditable(manager, input.targetId, undefined, input.scope)
      const caseEntity = await this.requireNoticeReviewCase(manager, interpretation.caseId, input.scope)
      this.store.assertActionAvailable(caseEntity, 'prepare_notice_bom_review')
      const identityItems = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
        where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(input.scope, {
          interpretationId: interpretation.id,
          kind: 'identity'
        }),
        order: { itemKey: 'ASC', id: 'ASC' }
      })
      const targetBom = identityItems.find((item) => identityField(item.payload) === 'target_bom_number')
      if (!targetBom) {
        throw new DomainRuleViolation(
          'target_bom_number_missing',
          'Extract target_bom_number before freezing the reference PBOM'
        )
      }

      const aggregate = this.store.aggregate(caseEntity)
      let baseline: RequirementBaselineEntity | null = null
      let snapshot: CaseFeatureSnapshotEntity | null = null
      if (caseEntity.baselineId) {
        baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
          where: scopedWhere<RequirementBaselineEntity>(input.scope, {
            id: caseEntity.baselineId,
            caseId: caseEntity.id,
            status: 'locked'
          })
        })
        snapshot = await manager.getRepository(CaseFeatureSnapshotEntity).findOne({
          where: scopedWhere<CaseFeatureSnapshotEntity>(input.scope, {
            caseId: caseEntity.id,
            baselineId: caseEntity.baselineId,
            status: 'locked'
          }),
          order: { revision: 'DESC' }
        })
        const identityRequirements = await manager.getRepository(RequirementItemEntity).find({
          where: scopedWhere<RequirementItemEntity>(input.scope, {
            caseId: caseEntity.id,
            baselineId: caseEntity.baselineId,
            category: 'pbom_identity'
          })
        })
        const expectedIdentity = new Map<string, JsonValue>()
        for (const item of identityItems) {
          const payload = item.payload as TechnicalNoticeItemPayload
          if (payload.kind !== 'identity') continue
          const requirementKey = identityRequirementKey(payload.value.field)
          if (requirementKey) expectedIdentity.set(requirementKey, payload.value.normalizedValue)
        }
        const frozenIdentity = new Map(identityRequirements.map((item) => [item.requirementKey, item.normalizedValue]))
        const identityMatches = ['pbom_item_number', 'pbom_version'].every((key) => {
          const expectedValue = expectedIdentity.get(key)
          const frozenValue = frozenIdentity.get(key)
          if (expectedValue === undefined || frozenValue === undefined) return expectedValue === frozenValue
          return hashTechnicalNoticeValue(frozenValue) === hashTechnicalNoticeValue(expectedValue)
        })
        if (!baseline || !snapshot || !identityMatches) {
          throw new DomainRuleViolation(
            'reference_pbom_identity_snapshot_conflict',
            'The Case already contains a different locked PBOM identity snapshot; start a new parse revision'
          )
        }
      } else {
        const created = await this.createCompatibilityFeatureSnapshot(
          manager,
          caseEntity,
          interpretation,
          input.scope,
          ['identity'],
          'Technical-notice target identity for early reference-PBOM selection'
        )
        baseline = created.baseline
        snapshot = created.snapshot
        aggregate.bind('baselineId', baseline.id, {
          requirementBaselineRevision: baseline.revision,
          caseFeatureSnapshotRevision: snapshot.revision
        })
        aggregate.transition('baseline_locked')
      }

      const savedCase = caseEntity.baselineId
        ? caseEntity
        : await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.operationReceipt(savedCase, interpretation, [interpretation.id, baseline.id, snapshot.id])
      receipt.status = 'reference_identity_frozen'
      receipt.nextAction = 'Automatically select the unique best exact eligible reference PBOM before deep extraction.'
      await this.store.record(manager, {
        caseId: caseEntity.id,
        eventType: 'TechnicalNoticeReferenceIdentityFrozen',
        aggregateType: 'TechnicalNoticeInterpretation',
        aggregateId: interpretation.id,
        idempotencyKey: input.operationId,
        payload: {
          changeSummary: input.changeSummary,
          baselineId: baseline.id,
          featureSnapshotId: snapshot.id,
          targetBomIdentityHash: hashTechnicalNoticeValue(toJsonObject(targetBom.payload))
        },
        receipt,
        scope: input.scope
      })
      return receipt
    })
  }

  list(input: {
    targetId: string
    kind: 'features' | 'work' | 'clauses' | 'diagnostics' | 'reference_pbom'
    cursor?: string
    limit: number
    expectedRevision?: number
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const interpretation = await this.requireTarget(manager, input.targetId, input.scope)
      if (input.expectedRevision !== undefined && input.expectedRevision !== interpretation.revision) {
        throw new RevisionConflict(input.expectedRevision, interpretation.revision)
      }
      const offset = decodeCursor(input.cursor)
      const limit = Math.min(100, Math.max(1, input.limit))
      if (input.kind === 'reference_pbom') {
        const selection = await manager.getRepository(PbomSelectionEntity).findOne({
          where: scopedWhere<PbomSelectionEntity>(input.scope, { caseId: interpretation.caseId, current: true }),
          order: { revision: 'DESC' }
        })
        if (!selection) {
          throw new DomainRuleViolation(
            'reference_pbom_not_frozen',
            'Freeze the exact reference PBOM before reading its component hierarchy'
          )
        }
        const root = await manager.getRepository(PbomRootEntity).findOne({
          where: scopedWhere<PbomRootEntity>(input.scope, { id: selection.rootId, status: 'active' })
        })
        if (!root || root.contentHash !== selection.rootContentHash) {
          throw new DomainRuleViolation('reference_pbom_stale', 'The frozen reference PBOM no longer matches its immutable content hash')
        }
        const [nodes, total] = await manager.getRepository(PbomNodeEntity).findAndCount({
          where: scopedWhere<PbomNodeEntity>(input.scope, { rootId: root.id }),
          order: { sortIndex: 'ASC', level: 'ASC', nodeKey: 'ASC' },
          skip: offset,
          take: limit
        })
        return pageDto(nodes.map((node) => ({
          rootId: root.id,
          rootItemNumber: root.itemNumber,
          rootVersion: root.version,
          rootRevision: root.revision,
          rootContentHash: root.contentHash,
          nodeKey: node.nodeKey,
          parentNodeKey: node.parentNodeKey ?? null,
          level: node.level,
          sortIndex: node.sortIndex,
          itemNumber: node.itemNumber,
          name: node.name,
          description: node.description ?? null,
          quantity: node.quantity,
          unit: node.unit,
          componentRole: stringAttribute(node.attributes, 'componentRole'),
          nodeType: stringAttribute(node.attributes, 'nodeType'),
          materialClass: stringAttribute(node.attributes, 'materialClass')
        })), total, offset, limit, interpretation.revision)
      }
      if (input.kind === 'work') {
        const [sources, total] = await manager.getRepository(LifecycleSourceDocumentEntity).findAndCount({
          where: scopedWhere<LifecycleSourceDocumentEntity>(input.scope, { id: In(interpretation.sourceDocumentIds), caseId: interpretation.caseId }),
          order: { createdAt: 'ASC', id: 'ASC' },
          skip: offset,
          take: limit
        })
        return pageDto(sources.map((source) => ({
          sourceId: source.id,
          sourceType: source.sourceType,
          name: source.name,
          contentHash: source.contentHash ?? null,
          status: source.status,
          sourceRole: source.sourceType === 'technical_notice' ? 'change_intent_authority' : sourceRole(source.sourceType)
        })), total, offset, limit, interpretation.revision)
      }
      const kinds: TechnicalNoticeItemKind[] = input.kind === 'features'
        ? ['contract_feature', 'feature']
        : input.kind === 'clauses'
          ? ['clause', 'non_bom']
          : ['source_failure']
      const itemWhere = input.kind === 'diagnostics'
        ? [
            scopedWhere<TechnicalNoticeInterpretationItemEntity>(input.scope, {
              interpretationId: interpretation.id,
              kind: 'source_failure'
            }),
            scopedWhere<TechnicalNoticeInterpretationItemEntity>(input.scope, {
              interpretationId: interpretation.id,
              kind: 'feature',
              reviewStatus: 'conflict'
            })
          ]
        : scopedWhere<TechnicalNoticeInterpretationItemEntity>(input.scope, {
            interpretationId: interpretation.id,
            kind: In(kinds)
          })
      const [items, total] = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).findAndCount({
        where: itemWhere,
        order: { kind: 'ASC', itemKey: 'ASC', id: 'ASC' },
        skip: offset,
        take: limit
      })
      const evidenceSourceIds = [...new Set(items.flatMap((item) => item.evidence.map((anchor) => anchor.sourceDocumentId)))]
      const evidenceSources = evidenceSourceIds.length
        ? await manager.getRepository(LifecycleSourceDocumentEntity).find({
          where: scopedWhere<LifecycleSourceDocumentEntity>(input.scope, {
            caseId: interpretation.caseId,
            id: In(evidenceSourceIds)
          })
        })
        : []
      const evidenceSourcesById = new Map(evidenceSources.map((source) => [source.id, source]))
      const rows = items.map((item) => ({
        id: item.id,
        kind: item.kind,
        itemKey: item.itemKey,
        payload: item.payload,
        evidenceCount: item.evidence.length,
        evidence: item.evidence.slice(0, 3).map((anchor) => {
          const source = evidenceSourcesById.get(anchor.sourceDocumentId)
          return {
            ...anchor,
            sourceName: source?.name ?? null,
            knowledgebaseId: source?.knowledgebaseId ?? null,
            knowledgeDocumentId: source?.knowledgeDocumentId ?? null
          }
        }),
        reviewStatus: item.reviewStatus,
        revision: item.revision
      }))
      if (input.kind === 'diagnostics' && offset === 0) {
        rows.unshift(...interpretation.blockers.map((blocker, index) => ({
          id: `${interpretation.id}:blocker:${index}`,
          kind: 'source_failure' as const,
          itemKey: String(blocker['code'] ?? 'blocker'),
          payload: blocker,
          evidenceCount: 0,
          evidence: [],
          reviewStatus: 'conflict' as const,
          revision: interpretation.revision
        })))
      }
      return pageDto(rows, total + interpretation.blockers.length, offset, limit, interpretation.revision)
    })
  }

  put(command: NoticePutCommand) {
    return this.store.transaction(async (manager) => {
      const interpretation = await this.requireEditable(manager, command.targetId, undefined, command.scope)
      const replay = await this.replay(manager, command.targetId, command.operationId, command.scope)
      if (replay) return replay
      const rebasedFromRevision = this.safeRebaseFrom(interpretation, command.baseRevision)
      const repository = manager.getRepository(TechnicalNoticeInterpretationItemEntity)
      const previousRejections = await this.previousPutRejections(manager, interpretation.id, command.scope)
      const currentSelection = await manager.getRepository(PbomSelectionEntity).findOne({
        where: scopedWhere<PbomSelectionEntity>(command.scope, {
          caseId: interpretation.caseId,
          current: true
        })
      })
      if (!currentSelection && command.action !== 'notice_put_facts') {
        throw new DomainRuleViolation(
          'reference_pbom_required_before_deep_extraction',
          'Freeze the exact reference PBOM before extracting BOM-change or non-BOM clauses'
        )
      }
      const frozenIdentityRequirements = command.action === 'notice_put_facts'
        ? await this.frozenReferenceIdentityRequirements(manager, interpretation.caseId, command.scope)
        : undefined
      const seenItemKeys = new Set<string>()
      const changedIds: string[] = []
      const results: JsonObject[] = []

      for (const candidate of command.items) {
        const candidateFingerprint = putCandidateFingerprint(candidate.item)
        const previous = previousRejections.get(candidateFingerprint)
        if (previous) {
          results.push({
            ...previous,
            clientItemId: candidate.clientItemId,
            status: 'duplicate_rejection',
            retryable: false,
            nextAction: 'stop_retrying_and_open_human_review'
          })
          continue
        }
        try {
          if (!candidate.evidence.length) {
            throw new DomainRuleViolation('notice_evidence_required', 'Every interpretation item requires at least one governed evidence anchor')
          }
          await this.assertGovernedEvidence(manager, interpretation, candidate.evidence, command.scope)
          const parsed = technicalNoticeItemPayloadSchema.parse(candidate.item)
          if (!putActionAcceptsKind(command.action, parsed.kind)) {
            throw new DomainRuleViolation(
              'notice_put_action_kind_mismatch',
              `Tool '${command.action}' does not accept '${parsed.kind}' items`
            )
          }
          if (!currentSelection && parsed.kind === 'feature') {
            throw new DomainRuleViolation(
              'reference_pbom_required_before_features',
              'Freeze the exact reference PBOM before extracting dynamic Features'
            )
          }
          const normalized = this.normalizePayload(
            interpretation,
            parsed,
            candidate.clientItemId
          )
          if (frozenIdentityRequirements && normalized.kind === 'identity'
            && ['target_bom_number', 'target_bom_version'].includes(normalized.value.field)) {
            const requirementKey = identityRequirementKey(normalized.value.field)
            const frozenIdentity = requirementKey
              ? frozenIdentityRequirements.get(requirementKey)
              : undefined
            if (!frozenIdentity
              || hashTechnicalNoticeValue(frozenIdentity.normalizedValue) !== hashTechnicalNoticeValue(normalized.value.normalizedValue)) {
              throw new DomainRuleViolation(
                'reference_pbom_identity_frozen',
                'Target BOM identity is immutable after its locked baseline snapshot is created; start a new parse revision to correct it'
              )
            }
          }
          const itemKey = itemKeyFor(normalized)
          const featureDiagnostic = featureContractDiagnostic(interpretation, normalized)
          if (seenItemKeys.has(`${normalized.kind}:${itemKey}`)) {
            results.push({
              clientItemId: candidate.clientItemId,
              status: 'rejected',
              code: 'duplicate_batch_item',
              message: `The batch contains more than one item for '${itemKey}'`,
              retryable: false,
              candidateFingerprint,
              nextAction: 'remove_duplicate_and_submit_one_item'
            })
            continue
          }
          seenItemKeys.add(`${normalized.kind}:${itemKey}`)
          const existing = await repository.findOne({
            where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(command.scope, {
              interpretationId: interpretation.id,
              kind: normalized.kind,
              itemKey
            })
          })
          const item = await repository.save(repository.create({
            ...(existing ?? scopedColumns(command.scope)),
            id: existing?.id,
            interpretationId: interpretation.id,
            caseId: interpretation.caseId,
            kind: normalized.kind,
            itemKey,
            payload: normalized,
            evidence: candidate.evidence,
            reviewStatus: featureDiagnostic ? 'conflict' : 'candidate',
            revision: (existing?.revision ?? 0) + 1,
            lastOperationId: command.operationId
          }))
          changedIds.push(item.id)
          results.push({
            clientItemId: candidate.clientItemId,
            status: existing ? 'updated' : 'created',
            itemId: item.id,
            itemKey,
            ...(featureDiagnostic ? { diagnostic: featureDiagnostic, requiresReview: true } : {})
          })
        } catch (error) {
          if (!(error instanceof DomainRuleViolation)) throw error
          const rejection = putRejection(candidate, candidateFingerprint, error)
          results.push(rejection)
          previousRejections.set(candidateFingerprint, rejection)
        }
      }

      if (changedIds.length) {
        interpretation.revision += 1
        interpretation.status = 'draft'
        interpretation.finishedAt = undefined
        await this.refreshCounters(manager, interpretation, command.scope)
      }
      const rejected = results.filter((result) => result['status'] === 'rejected' || result['status'] === 'duplicate_rejection')
      const blockers = rejected.map((result) => toJsonObject({
        code: result['code'],
        clientItemId: result['clientItemId'],
        featureKey: result['featureKey'],
        receivedValue: result['receivedValue'],
        allowedOptions: result['allowedOptions'],
        message: result['message'],
        retryable: false
      }))
      const status = rejected.length ? changedIds.length ? 'partial' : 'rejected' : 'saved'
      const receipt = toJsonObject({
        ...this.toolReceipt(interpretation, status, changedIds, blockers),
        ...(rebasedFromRevision === undefined ? {} : { rebasedFromRevision }),
        acceptedCount: changedIds.length,
        rejectedCount: rejected.length,
        results,
        nextAction: rejected.length ? 'human_review_rejected_items' : 'notice_context'
      })
      await this.persistReceipt(manager, interpretation, command.operationId, command.action, receipt, command.scope)
      await this.recordToolEvent(
        manager,
        interpretation,
        command.operationId,
        'TechnicalNoticeInterpretationBatchProcessed',
        interpretation.id,
        receipt,
        changedIds,
        command.changeSummary,
        command.scope
      )
      return receipt
    })
  }

  reviewItem(command: ReviewNoticeItemCommand) {
    return this.store.transaction(async (manager) => {
      const interpretation = await this.requireEditable(manager, command.targetId, undefined, command.scope)
      const replay = await this.replay(manager, command.targetId, command.operationId, command.scope)
      if (replay) return replay
      if (interpretation.revision !== command.expectedRevision) {
        throw new RevisionConflict(command.expectedRevision, interpretation.revision)
      }
      const repository = manager.getRepository(TechnicalNoticeInterpretationItemEntity)
      const item = await repository.findOne({
        where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(command.scope, {
          id: command.itemId,
          interpretationId: interpretation.id,
          caseId: interpretation.caseId
        })
      })
      if (!item) throw new DomainRuleViolation('notice_item_not_found', 'The technical-notice interpretation item was not found')
      if (item.revision !== command.expectedItemRevision) throw new RevisionConflict(command.expectedItemRevision, item.revision)
      if (!['clause', 'non_bom'].includes(item.kind)) {
        throw new DomainRuleViolation('notice_item_review_not_allowed', 'Only BOM-change and non-BOM clauses support explicit row review')
      }
      if (command.correctedItem) {
        const parsedCorrection = technicalNoticeItemPayloadSchema.parse(command.correctedItem)
        const corrected = parsedCorrection.kind === 'clause' || parsedCorrection.kind === 'non_bom'
          ? { ...parsedCorrection, value: { ...parsedCorrection.value, clauseId: parsedCorrection.value.clauseId ?? item.itemKey } } as TechnicalNoticeItemPayload
          : parsedCorrection
        if (corrected.kind !== item.kind) {
          throw new DomainRuleViolation('notice_item_kind_mismatch', 'A corrected item must preserve the original clause kind')
        }
        item.payload = this.normalizePayload(interpretation, corrected, command.operationId)
      }
      item.reviewStatus = command.decision
      item.revision += 1
      item.lastOperationId = command.operationId
      await repository.save(item)
      interpretation.revision += 1
      const blockers = await this.validateFinish(manager, interpretation, command.scope)
      interpretation.blockers = blockers
      interpretation.blockerCount = blockers.length
      interpretation.status = blockers.length ? 'draft' : 'review_ready'
      await manager.getRepository(TechnicalNoticeInterpretationEntity).save(interpretation)
      const receipt = this.toolReceipt(interpretation, 'item_reviewed', [item.id], blockers)
      await this.persistReceipt(manager, interpretation, command.operationId, 'notice_review_item', receipt, command.scope)
      await this.recordToolEvent(
        manager,
        interpretation,
        command.operationId,
        'TechnicalNoticeInterpretationItemReviewed',
        item.id,
        toJsonObject(receipt),
        [item.id],
        'Review technical-notice interpretation item',
        command.scope
      )
      return receipt
    })
  }

  fail(command: NoticeFailureCommand) {
    return this.store.transaction(async (manager) => {
      const interpretation = await this.requireEditable(manager, command.targetId, undefined, command.scope)
      const replay = await this.replay(manager, command.targetId, command.operationId, command.scope)
      if (replay) return replay
      const rebasedFromRevision = this.safeRebaseFrom(interpretation, command.baseRevision)
      if (!interpretation.sourceDocumentIds.includes(command.sourceId)) {
        throw new DomainRuleViolation('notice_source_not_governed', 'The failed source does not belong to the frozen interpretation source set')
      }
      if (command.evidence.length) await this.assertGovernedEvidence(manager, interpretation, command.evidence, command.scope)
      const repository = manager.getRepository(TechnicalNoticeInterpretationItemEntity)
      const existing = await repository.findOne({
        where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(command.scope, {
          interpretationId: interpretation.id,
          kind: 'source_failure',
          itemKey: command.sourceId
        })
      })
      const item = await repository.save(repository.create({
        ...(existing ?? scopedColumns(command.scope)),
        id: existing?.id,
        interpretationId: interpretation.id,
        caseId: interpretation.caseId,
        kind: 'source_failure',
        itemKey: command.sourceId,
        payload: {
          sourceId: command.sourceId,
          failureCode: command.failureCode,
          reason: command.reason,
          retryable: command.retryable
        },
        evidence: command.evidence,
        reviewStatus: command.retryable ? 'candidate' : 'accepted',
        revision: (existing?.revision ?? 0) + 1,
        lastOperationId: command.operationId
      }))
      interpretation.revision += 1
      interpretation.status = 'draft'
      await this.refreshCounters(manager, interpretation, command.scope)
      const receipt = {
        ...this.toolReceipt(interpretation, 'failure_recorded', [item.id]),
        ...(rebasedFromRevision === undefined ? {} : { rebasedFromRevision })
      }
      await this.persistReceipt(manager, interpretation, command.operationId, command.action, receipt, command.scope)
      await this.recordToolEvent(
        manager,
        interpretation,
        command.operationId,
        'TechnicalNoticeSourceFailureRecorded',
        item.id,
        toJsonObject(receipt),
        [item.id],
        command.changeSummary,
        command.scope
      )
      return receipt
    })
  }

  finish(input: {
    targetId: string
    baseRevision?: number
    action: 'notice_finish_extraction'
    operationId: string
    changeSummary: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const interpretation = await this.requireEditable(manager, input.targetId, undefined, input.scope)
      const replay = await this.replay(manager, input.targetId, input.operationId, input.scope)
      if (replay) return replay
      const rebasedFromRevision = this.safeRebaseFrom(interpretation, input.baseRevision)
      const blockers = await this.validateFinish(manager, interpretation, input.scope)
      interpretation.blockers = blockers
      interpretation.blockerCount = blockers.length
      interpretation.status = blockers.length ? 'draft' : 'review_ready'
      interpretation.finishedAt = new Date()
      await manager.getRepository(TechnicalNoticeInterpretationEntity).save(interpretation)
      const receipt = {
        ...this.toolReceipt(interpretation, interpretation.status, [interpretation.id], blockers),
        ...(rebasedFromRevision === undefined ? {} : { rebasedFromRevision })
      }
      await this.persistReceipt(manager, interpretation, input.operationId, input.action, receipt, input.scope)
      await this.recordToolEvent(
        manager,
        interpretation,
        input.operationId,
        'TechnicalNoticeInterpretationFinished',
        interpretation.id,
        toJsonObject(receipt),
        [interpretation.id],
        input.changeSummary,
        input.scope
      )
      return receipt
    })
  }

  confirm(input: {
    targetId: string
    expectedRevision: number
    expectedCaseRevision: number
    operationId: string
    reason: string
    confirmationMode?: 'human' | 'system_preparation'
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, input.operationId, input.scope)
      if (replay) return replay
      const interpretation = await this.requireTarget(manager, input.targetId, input.scope)
      if (interpretation.revision !== input.expectedRevision) throw new RevisionConflict(input.expectedRevision, interpretation.revision)
      if (interpretation.status !== 'review_ready') throw new DomainRuleViolation('notice_interpretation_not_ready', 'Finish and resolve all interpretation blockers before confirmation')
      const caseEntity = await this.requireNoticeReviewCase(manager, interpretation.caseId, input.scope)
      const confirmationMode = input.confirmationMode ?? 'human'
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(input.expectedCaseRevision)
      let baseline: RequirementBaselineEntity | null = null
      let snapshot: CaseFeatureSnapshotEntity | null = null
      if (caseEntity.baselineId) {
        baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
          where: scopedWhere<RequirementBaselineEntity>(input.scope, {
            id: caseEntity.baselineId,
            caseId: caseEntity.id,
            status: 'locked'
          })
        })
        snapshot = await manager.getRepository(CaseFeatureSnapshotEntity).findOne({
          where: scopedWhere<CaseFeatureSnapshotEntity>(input.scope, {
            caseId: caseEntity.id,
            baselineId: caseEntity.baselineId,
            status: 'locked'
          }),
          order: { revision: 'DESC' }
        })
        if (!baseline || !snapshot) {
          throw new DomainRuleViolation('reference_pbom_identity_snapshot_missing', 'The frozen reference-PBOM identity snapshot no longer exists')
        }
      } else {
        const created = await this.createCompatibilityFeatureSnapshot(manager, caseEntity, interpretation, input.scope)
        baseline = created.baseline
        snapshot = created.snapshot
      }
      interpretation.status = 'confirmed'
      interpretation.confirmedAt = new Date()
      interpretation.confirmedById = confirmationMode === 'human' ? input.scope.userId : undefined
      interpretation.confirmationMode = confirmationMode
      interpretation.confirmationReason = input.reason
      await manager.getRepository(TechnicalNoticeInterpretationEntity).save(interpretation)
      if (!caseEntity.baselineId) {
        aggregate.bind('baselineId', baseline.id, { requirementBaselineRevision: baseline.revision, caseFeatureSnapshotRevision: snapshot.revision })
        aggregate.transition('baseline_locked')
      } else {
        aggregate.touch()
      }
      const savedCase = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.operationReceipt(savedCase, interpretation, [interpretation.id, baseline.id, snapshot.id])
      receipt.nextAction = confirmationMode === 'system_preparation'
        ? 'Automatically match and freeze the best exact eligible reference PBOM.'
        : 'Run PBOM matching and require one human-confirmed PBOM selection.'
      await this.store.record(manager, {
        caseId: interpretation.caseId,
        eventType: 'TechnicalNoticeInterpretationConfirmed',
        aggregateType: 'TechnicalNoticeInterpretation',
        aggregateId: interpretation.id,
        idempotencyKey: input.operationId,
        payload: {
          reason: input.reason,
          confirmationMode,
          compatibilityProjection: { baselineId: baseline.id, featureSnapshotId: snapshot.id }
        },
        receipt,
        scope: input.scope
      })
      return receipt
    })
  }

  async getCurrent(caseId: string, scope: LifecycleScope) {
    return this.store.transaction(async (manager) => {
      const interpretation = await this.findCurrent(manager, caseId, scope)
      return interpretation ? this.contextDtoWithReferencePbom(manager, interpretation, scope) : undefined
    })
  }

  /**
   * Projects interpreted Features and BOM-change clauses onto the selected
   * PBOM, falling back to the Case-frozen Super BOM before human selection.
   * Ambiguous and unmatched items remain explicit review work.
   */
  async getReviewTree(caseId: string, scope: LifecycleScope) {
    return this.store.transaction(async (manager) => {
      const interpretation = await this.findCurrent(manager, caseId, scope)
      if (!interpretation) return undefined
      const context = await manager.getRepository(CaseMasterDataContextEntity).findOne({
        where: scopedWhere<CaseMasterDataContextEntity>(scope, {
          id: interpretation.masterDataContextId,
          caseId: interpretation.caseId
        })
      })
      if (!context) throw new DomainRuleViolation('case_master_data_context_missing', 'The frozen master-data context no longer exists')
      const superBomValue = context.snapshot['superBom']
      const superBomSnapshot = superBomValue && typeof superBomValue === 'object' && !Array.isArray(superBomValue)
        ? superBomValue as JsonObject
        : undefined
      const superBomModel = parseSuperBomModel(superBomSnapshot?.['model'])
      const items = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
        where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(scope, {
          interpretationId: interpretation.id,
          kind: In(['feature', 'clause'])
        }),
        order: { kind: 'ASC', itemKey: 'ASC', id: 'ASC' }
      })
      const sourceIds = [...new Set(items.flatMap((item) => item.evidence.map((anchor) => anchor.sourceDocumentId)))]
      const sources = sourceIds.length
        ? await manager.getRepository(LifecycleSourceDocumentEntity).find({
          where: scopedWhere<LifecycleSourceDocumentEntity>(scope, {
            caseId: interpretation.caseId,
            id: In(sourceIds)
          })
        })
        : []
      const sourcesById = new Map(sources.map((source) => [source.id, source]))
      const selection = await manager.getRepository(PbomSelectionEntity).findOne({
        where: scopedWhere<PbomSelectionEntity>(scope, { caseId: interpretation.caseId, current: true }),
        order: { revision: 'DESC' }
      })
      const selectedRoot = selection
        ? await manager.getRepository(PbomRootEntity).findOne({
          where: scopedWhere<PbomRootEntity>(scope, { id: selection.rootId })
        })
        : undefined
      const selectedNodes = selectedRoot
        ? await manager.getRepository(PbomNodeEntity).find({
          where: scopedWhere<PbomNodeEntity>(scope, { rootId: selectedRoot.id }),
          order: { sortIndex: 'ASC', level: 'ASC' }
        })
        : []
      const model = selectedNodes.length ? {
        ...superBomModel,
        nodes: selectedNodes.map((node) => ({
          nodeKey: node.nodeKey,
          ...(node.parentNodeKey ? { parentNodeKey: node.parentNodeKey } : {}),
          nodeType: pbomReviewNodeType(node.level, node.attributes),
          description: node.name,
          specification: node.itemNumber,
          quantity: node.quantity,
          unit: node.unit,
          baseIncluded: true,
          position: node.sortIndex,
          metadata: {
            ...primitiveMetadata(node.attributes),
            materialNumber: node.itemNumber,
            itemNumber: node.itemNumber,
            ...(node.material ? { material: node.material } : {}),
            ...(node.dimension ? { dimension: node.dimension } : {}),
            ...(node.referenceDesignator ? { referenceDesignator: node.referenceDesignator } : {})
          },
          evidenceIds: []
        }))
      } : superBomModel
      const rows: TechnicalNoticeReviewItemRow[] = items.map((item) => ({
        id: item.id,
        kind: item.kind,
        itemKey: item.itemKey,
        payload: toJsonObject(item.payload),
        evidenceCount: item.evidence.length,
        evidence: item.evidence.slice(0, 10).map((anchor) => {
          const source = sourcesById.get(anchor.sourceDocumentId)
          return toJsonObject({
            ...anchor,
            sourceName: source?.name ?? null,
            knowledgebaseId: source?.knowledgebaseId ?? null,
            knowledgeDocumentId: source?.knowledgeDocumentId ?? null
          })
        }),
        reviewStatus: item.reviewStatus,
        revision: item.revision
      }))
      return buildTechnicalNoticeReviewTree({
        interpretationId: interpretation.id,
        interpretationRevision: interpretation.revision,
        superBom: {
          versionId: context.superBomVersionId,
          familyCode: context.superBomFamilyCode,
          familyName: context.superBomFamilyName,
          version: context.superBomVersion,
          revision: context.superBomRevision,
          contentHash: context.superBomContentHash
        },
        selectedPbom: selection && selectedRoot ? {
          rootId: selectedRoot.id,
          itemNumber: selectedRoot.itemNumber,
          name: selectedRoot.name,
          version: selectedRoot.version,
          revision: selectedRoot.revision,
          sourceSystem: selectedRoot.sourceSystem,
          sourceFileName: selectedRoot.sourceFileName
        } : undefined,
        structureSource: selectedNodes.length ? 'selected_pbom' : 'super_bom',
        model,
        items: rows
      })
    })
  }

  private async activateInTransaction(
    manager: EntityManager,
    input: {
      caseId: string
      expectedCaseRevision: number
      operationId: string
      scope: LifecycleScope
      restartAudit?: JsonObject
    },
    options: { caseEntity?: LifecycleCaseEntity; skipReplay?: boolean } = {}
  ) {
    if (!options.skipReplay) {
      const replay = await this.replayActivatedInterpretation(manager, input.caseId, input.operationId, input.scope)
      if (replay) return replay
    }
    const caseEntity = options.caseEntity
      ?? await this.requireNoticeReviewCase(manager, input.caseId, input.scope)
    this.store.aggregate(caseEntity).assertRevision(input.expectedCaseRevision)
    const existing = await this.findCurrent(manager, input.caseId, input.scope)
    if (existing) return this.contextDto(existing)
    const context = await manager.getRepository(CaseMasterDataContextEntity).findOne({
      where: scopedWhere<CaseMasterDataContextEntity>(input.scope, { caseId: input.caseId, current: true }),
      order: { revision: 'DESC' }
    })
    if (!context) throw new DomainRuleViolation('case_master_data_context_missing', 'Bind the Case master-data context before technical-notice interpretation')
    const allSources = await manager.getRepository(LifecycleSourceDocumentEntity).find({
      where: scopedWhere<LifecycleSourceDocumentEntity>(input.scope, { caseId: input.caseId }),
      order: { createdAt: 'ASC', id: 'ASC' }
    })
    // Golden/output BOM fixtures are evaluation answers, not interpretation evidence.
    // The selected governed PBOM supplies current structure during plan compilation.
    const sources = allSources.filter((source) => source.sourceType !== 'bom')
    if (!sources.some((source) => source.sourceType === 'technical_notice')) {
      throw new DomainRuleViolation('technical_notice_source_missing', 'At least one governed technical-notice document is required')
    }
    const frozen = this.contractBuilder.build(context)
    const artifactRevision = await manager.getRepository(TechnicalNoticeInterpretationEntity).count({
      where: scopedWhere<TechnicalNoticeInterpretationEntity>(input.scope, { caseId: input.caseId })
    }) + 1
    const repository = manager.getRepository(TechnicalNoticeInterpretationEntity)
    const interpretation = await repository.save(repository.create({
      ...scopedColumns(input.scope),
      caseId: input.caseId,
      artifactRevision,
      revision: 1,
      current: true,
      status: 'draft',
      masterDataContextId: context.id,
      superBomVersionId: context.superBomVersionId,
      superBomVersion: context.superBomVersion,
      superBomContentHash: context.superBomContentHash,
      contractSnapshotHash: frozen.contentHash,
      contractSnapshot: frozen.contract,
      sourceDocumentIds: sources.map((source) => source.id),
      blockers: []
    }))
    const itemRepository = manager.getRepository(TechnicalNoticeInterpretationItemEntity)
    if (frozen.contract.featureContracts.length) {
      await itemRepository.save(frozen.contract.featureContracts.map((feature) => itemRepository.create({
        ...scopedColumns(input.scope),
        interpretationId: interpretation.id,
        caseId: input.caseId,
        kind: 'contract_feature',
        itemKey: feature.featureKey,
        payload: toJsonObject(feature),
        evidence: [],
        reviewStatus: 'accepted',
        revision: 1
      })))
    }
    const receipt = this.toolReceipt(interpretation, 'activated', [interpretation.id])
    await this.store.record(manager, {
      caseId: input.caseId,
      eventType: 'TechnicalNoticeInterpretationActivated',
      aggregateType: 'TechnicalNoticeInterpretation',
      aggregateId: interpretation.id,
      idempotencyKey: input.operationId,
      payload: {
        contractSnapshotHash: frozen.contentHash,
        sourceCount: sources.length,
        excludedBomSourceCount: allSources.length - sources.length,
        ...(input.restartAudit ? { restart: input.restartAudit } : {})
      },
      receipt: this.operationReceipt(caseEntity, interpretation, [interpretation.id]),
      scope: input.scope
    })
    return { ...this.contextDto(interpretation), receipt }
  }

  private async replayActivatedInterpretation(
    manager: EntityManager,
    caseId: string,
    operationId: string,
    scope: LifecycleScope
  ) {
    const replay = await this.store.replay(manager, operationId, scope)
    if (!replay) return undefined
    const interpretation = await manager.getRepository(TechnicalNoticeInterpretationEntity).findOne({
      where: scopedWhere<TechnicalNoticeInterpretationEntity>(scope, {
        id: replay.aggregateId,
        caseId
      })
    })
    if (!interpretation) {
      throw new DomainRuleViolation(
        'notice_reparse_replay_missing',
        'The idempotent reparse receipt exists but its interpretation artifact is missing'
      )
    }
    return { ...this.contextDto(interpretation), receipt: replay }
  }

  private async frozenReferenceIdentityRequirements(
    manager: EntityManager,
    caseId: string,
    scope: LifecycleScope
  ) {
    const caseEntity = await this.store.requireCase(manager, caseId, scope)
    if (!caseEntity.baselineId) return undefined
    const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({
      where: scopedWhere<RequirementBaselineEntity>(scope, {
        id: caseEntity.baselineId,
        caseId,
        status: 'locked'
      })
    })
    if (!baseline) return undefined
    const snapshot = await manager.getRepository(CaseFeatureSnapshotEntity).findOne({
      where: scopedWhere<CaseFeatureSnapshotEntity>(scope, {
        caseId,
        baselineId: baseline.id,
        status: 'locked'
      }),
      order: { revision: 'DESC' }
    })
    if (!snapshot) {
      throw new DomainRuleViolation(
        'reference_pbom_identity_snapshot_missing',
        'The locked reference-PBOM identity baseline has no immutable Feature snapshot'
      )
    }
    const requirements = await manager.getRepository(RequirementItemEntity).find({
      where: scopedWhere<RequirementItemEntity>(scope, {
        caseId,
        baselineId: baseline.id,
        category: 'pbom_identity'
      })
    })
    return new Map(requirements.map((requirement) => [requirement.requirementKey, requirement]))
  }

  private normalizePayload(
    interpretation: TechnicalNoticeInterpretationEntity,
    item: TechnicalNoticeItemPayload,
    stableItemId: string
  ): TechnicalNoticeItemPayload {
    if (item.kind === 'feature') {
      const contract = interpretation.contractSnapshot.featureContracts.find((feature) => feature.featureKey === item.value.featureKey)
      if (!contract) throw new DomainRuleViolation('unmapped_feature', `Feature '${item.value.featureKey}' is not in the frozen Super BOM contract`)
      if (contract.ownerKind !== item.value.ownerType || (contract.ownerRef && contract.ownerRef !== item.value.ownerRef)) {
        throw new DomainRuleViolation('feature_owner_mismatch', `Feature '${item.value.featureKey}' is not applicable to the supplied target owner`)
      }
      assertFeatureValue(contract, item.value.normalizedValue)
      if (item.value.unit && contract.unit && normalizedUnit(item.value.unit) !== normalizedUnit(contract.unit)) {
        throw new DomainRuleViolation('feature_unit_mismatch', `Feature '${item.value.featureKey}' must use unit '${contract.unit}'`)
      }
    }
    if (item.kind === 'clause' || item.kind === 'non_bom') {
      return {
        ...item,
        value: {
          ...item.value,
          clauseId: item.value.clauseId ?? `clause-${createHash('sha256').update(`${interpretation.id}:${stableItemId}`).digest('hex').slice(0, 20)}`
        }
      } as TechnicalNoticeItemPayload
    }
    return item
  }

  private async validateFinish(
    manager: EntityManager,
    interpretation: TechnicalNoticeInterpretationEntity,
    scope: LifecycleScope
  ): Promise<JsonObject[]> {
    const items = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
      where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(scope, { interpretationId: interpretation.id })
    })
    const blockers: JsonObject[] = []
    const identityFields = new Set(items.filter((item) => item.kind === 'identity').map((item) => identityField(item.payload)))
    if (!identityFields.has('target_bom_number')) blockers.push({ code: 'target_bom_number_missing', message: 'Target BOM identity must be extracted and reviewed.' })
    const featureKeys = new Set(items.filter((item) => item.kind === 'feature').map((item) => featureKey(item.payload)))
    for (const feature of interpretation.contractSnapshot.featureContracts) {
      if (feature.required && feature.missingPolicy === 'block' && !featureKeys.has(feature.featureKey)) {
        blockers.push({ code: 'required_feature_missing', target: feature.featureKey, message: `Required dynamic Feature '${feature.name}' is missing.` })
      }
    }
    const failedSourceIds = new Set(items.filter((item) => item.kind === 'source_failure').map((item) => item.itemKey))
    const retryableSourceFailures = new Set(items
      .filter((item) => item.kind === 'source_failure' && sourceFailureRetryable(item.payload))
      .map((item) => item.itemKey))
    const sources = await manager.getRepository(LifecycleSourceDocumentEntity).find({
      where: scopedWhere<LifecycleSourceDocumentEntity>(scope, { id: In(interpretation.sourceDocumentIds), caseId: interpretation.caseId })
    })
    for (const source of sources) {
      if (!['recognized', 'reviewed'].includes(source.status) && !failedSourceIds.has(source.id)) {
        blockers.push({ code: 'source_unresolved', target: source.id, message: `Source '${source.name}' is neither ready nor explicitly failed.` })
      }
      if (retryableSourceFailures.has(source.id)) {
        blockers.push({ code: 'source_retry_pending', target: source.id, message: `Source '${source.name}' has a retryable failure that must be retried or explicitly marked terminal.` })
      }
    }
    if (!items.some((item) => item.kind === 'clause' || item.kind === 'non_bom')) {
      blockers.push({ code: 'notice_clause_disposition_missing', message: 'Finish requires at least one governed BOM or non-BOM clause disposition.' })
    }
    return blockers
  }

  private async assertGovernedEvidence(
    manager: EntityManager,
    interpretation: TechnicalNoticeInterpretationEntity,
    evidence: TechnicalNoticeEvidence[],
    scope: LifecycleScope
  ) {
    const sourceIds = [...new Set(evidence.map((anchor) => anchor.sourceDocumentId))]
    if (sourceIds.some((sourceId) => !interpretation.sourceDocumentIds.includes(sourceId))) {
      throw new DomainRuleViolation('notice_evidence_out_of_scope', 'Evidence references a document outside the frozen interpretation source set')
    }
    const sources = await manager.getRepository(LifecycleSourceDocumentEntity).find({
      where: scopedWhere<LifecycleSourceDocumentEntity>(scope, {
        caseId: interpretation.caseId,
        id: In(sourceIds)
      })
    })
    const byId = new Map(sources.map((source) => [source.id, source]))
    for (const anchor of evidence) {
      const source = byId.get(anchor.sourceDocumentId)
      if (!source) throw new DomainRuleViolation('notice_evidence_out_of_scope', 'Evidence source is not governed by the current Case')
      if (source.sourceType !== anchor.sourceType) {
        throw new DomainRuleViolation('notice_evidence_source_mismatch', 'Evidence source type does not match the governed Source document')
      }
      if (anchor.contentHash && source.contentHash && anchor.contentHash !== source.contentHash) {
        throw new DomainRuleViolation('notice_evidence_stale', 'Evidence content hash does not match the frozen governed Source document')
      }
    }
  }

  private async createCompatibilityFeatureSnapshot(
    manager: EntityManager,
    caseEntity: LifecycleCaseEntity,
    interpretation: TechnicalNoticeInterpretationEntity,
    scope: LifecycleScope,
    itemKinds: Array<'identity' | 'feature'> = ['identity', 'feature'],
    changeSummary = 'Dynamic technical-notice interpretation compatibility projection'
  ) {
    const baselineRepository = manager.getRepository(RequirementBaselineEntity)
    const baselineRevision = await baselineRepository.count({ where: scopedWhere<RequirementBaselineEntity>(scope, { caseId: caseEntity.id }) }) + 1
    const baseline = await baselineRepository.save(baselineRepository.create({
      ...scopedColumns(scope),
      caseId: caseEntity.id,
      revision: baselineRevision,
      status: 'locked',
      changeSummary,
      lockedAt: new Date(),
      lockedById: scope.userId
    }))
    const interpretationItems = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
      where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(scope, {
        interpretationId: interpretation.id,
        kind: In(itemKinds)
      })
    })
    const requirementRepository = manager.getRepository(RequirementItemEntity)
    const requirements: RequirementItemEntity[] = []
    for (const item of interpretationItems) {
      const mapped = toRequirement(item, baseline.id, interpretation.caseId, scope)
      if (mapped) requirements.push(await requirementRepository.save(requirementRepository.create(mapped)))
    }
    const context = await manager.getRepository(CaseMasterDataContextEntity).findOne({
      where: scopedWhere<CaseMasterDataContextEntity>(scope, { id: interpretation.masterDataContextId, caseId: interpretation.caseId })
    })
    if (!context) throw new DomainRuleViolation('case_master_data_context_missing', 'The frozen master-data context no longer exists')
    const superBom = context.snapshot['superBom']
    const model = superBom && typeof superBom === 'object' && !Array.isArray(superBom) ? superBom['model'] : undefined
    const projection = buildCaseFeatureProjection(model as JsonObject, requirements.map((item) => ({
      id: item.id,
      scopeId: item.scopeId,
      requirementKey: item.requirementKey,
      normalizedValue: item.normalizedValue,
      unit: item.unit,
      status: item.status,
      confidence: item.confidence,
      confidenceBand: item.confidenceBand,
      evidenceCount: item.evidence.length
    })))
    const snapshotRepository = manager.getRepository(CaseFeatureSnapshotEntity)
    const snapshotRevision = await snapshotRepository.count({ where: scopedWhere<CaseFeatureSnapshotEntity>(scope, { caseId: caseEntity.id }) }) + 1
    const snapshot = await snapshotRepository.save(snapshotRepository.create({
      ...scopedColumns(scope),
      caseId: caseEntity.id,
      baselineId: baseline.id,
      masterDataContextId: context.id,
      revision: snapshotRevision,
      status: 'locked',
      superBomVersionId: context.superBomVersionId,
      superBomVersion: context.superBomVersion,
      ontologyVersion: context.ontologySemanticVersion,
      contentHash: projection.contentHash,
      featureCount: projection.featureCount,
      confirmedCount: projection.confirmedCount,
      missingRequiredForMatchCount: projection.missingRequiredForMatchCount,
      validationIssues: projection.issues,
      lockedAt: new Date()
    }))
    const featureRepository = manager.getRepository(CaseFeatureItemEntity)
    if (projection.items.length) await featureRepository.save(projection.items.map((item) => featureRepository.create({
      ...scopedColumns(scope),
      snapshotId: snapshot.id,
      caseId: caseEntity.id,
      baselineId: baseline.id,
      ...item
    })))
    return { baseline, snapshot }
  }

  private async refreshCounters(manager: EntityManager, interpretation: TechnicalNoticeInterpretationEntity, scope: LifecycleScope) {
    const items = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
      where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(scope, { interpretationId: interpretation.id })
    })
    interpretation.identityCount = items.filter((item) => item.kind === 'identity').length
    interpretation.featureCount = items.filter((item) => item.kind === 'feature').length
    interpretation.clauseCount = items.filter((item) => item.kind === 'clause').length
    interpretation.nonBomCount = items.filter((item) => item.kind === 'non_bom').length
    interpretation.sourceFailureCount = items.filter((item) => item.kind === 'source_failure').length
    await manager.getRepository(TechnicalNoticeInterpretationEntity).save(interpretation)
  }

  private async requireNoticeReviewCase(
    manager: EntityManager,
    caseId: string,
    scope: LifecycleScope,
    forUpdate = false
  ) {
    const entity = forUpdate
      ? await manager.getRepository(LifecycleCaseEntity).findOne({
        where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId }),
        lock: { mode: 'pessimistic_write' }
      })
      : await this.store.requireCase(manager, caseId, scope)
    if (!entity) throw new DomainRuleViolation('case_not_found', `Lifecycle case '${caseId}' was not found`)
    if (entity.flowTemplateKey !== 'technical_notice_bom_change' || entity.flowTemplateVersion < NOTICE_REVIEW_TEMPLATE_REVISION) {
      throw new DomainRuleViolation('flow_node_not_available', 'Technical-notice interpretation requires the current notice-change review flow')
    }
    return entity
  }

  private findCurrent(manager: EntityManager, caseId: string, scope: LifecycleScope) {
    return manager.getRepository(TechnicalNoticeInterpretationEntity).findOne({
      where: scopedWhere<TechnicalNoticeInterpretationEntity>(scope, { caseId, current: true }),
      order: { createdAt: 'DESC', id: 'DESC' }
    })
  }

  private async requireTarget(manager: EntityManager, targetId: string, scope: LifecycleScope, lock = false) {
    const entity = await manager.getRepository(TechnicalNoticeInterpretationEntity).findOne({
      where: scopedWhere<TechnicalNoticeInterpretationEntity>(scope, { id: targetId, current: true }),
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {})
    })
    if (!entity) throw new DomainRuleViolation('notice_interpretation_not_found', 'Current technical-notice interpretation was not found')
    await this.requireNoticeReviewCase(manager, entity.caseId, scope)
    return entity
  }

  private async requireEditable(manager: EntityManager, targetId: string, expectedRevision: number | undefined, scope: LifecycleScope) {
    const entity = await this.requireTarget(manager, targetId, scope, true)
    if (expectedRevision !== undefined && entity.revision !== expectedRevision) {
      throw new RevisionConflict(expectedRevision, entity.revision)
    }
    if (!['draft', 'review_ready'].includes(entity.status)) throw new DomainRuleViolation('notice_interpretation_not_editable', 'Only the current draft interpretation is editable')
    return entity
  }

  private safeRebaseFrom(entity: TechnicalNoticeInterpretationEntity, baseRevision?: number) {
    if (baseRevision === undefined || baseRevision === entity.revision) return undefined
    if (baseRevision > entity.revision) throw new RevisionConflict(baseRevision, entity.revision)
    return baseRevision
  }

  private contextDto(entity: TechnicalNoticeInterpretationEntity) {
    return {
      targetId: entity.id,
      caseId: entity.caseId,
      status: entity.status,
      artifactRevision: entity.artifactRevision ?? null,
      revision: entity.revision,
      contractSnapshotHash: entity.contractSnapshotHash,
      sourceSnapshotHash: hashTechnicalNoticeValue([...entity.sourceDocumentIds].sort()),
      superBom: entity.contractSnapshot.superBomSnapshot,
      counts: {
        sources: entity.sourceDocumentIds.length,
        dynamicFeatures: entity.contractSnapshot.featureContracts.length,
        identities: entity.identityCount,
        features: entity.featureCount,
        clauses: entity.clauseCount,
        nonBomClauses: entity.nonBomCount,
        sourceFailures: entity.sourceFailureCount,
        blockers: entity.blockerCount
      },
      busy: false,
      availableReads: ['features', 'work', 'clauses', 'diagnostics'],
      nextAction: entity.status === 'confirmed'
        ? 'pbom_selection'
        : entity.status === 'review_ready'
          ? 'human_confirm'
          : 'continue_interpretation'
    }
  }

  private async contextDtoWithReferencePbom(
    manager: EntityManager,
    entity: TechnicalNoticeInterpretationEntity,
    scope: LifecycleScope
  ) {
    const caseEntity = await this.store.requireCase(manager, entity.caseId, scope)
    const selection = await manager.getRepository(PbomSelectionEntity).findOne({
      where: scopedWhere<PbomSelectionEntity>(scope, { caseId: entity.caseId, current: true }),
      order: { revision: 'DESC' }
    })
    const root = selection
      ? await manager.getRepository(PbomRootEntity).findOne({
        where: scopedWhere<PbomRootEntity>(scope, { id: selection.rootId })
      })
      : null
    const base = this.contextDto(entity)
    return {
      ...base,
      caseRevision: caseEntity.revision,
      referencePbom: selection && root ? {
        status: 'frozen',
        selectionId: selection.id,
        selectionMode: selection.selectionMode,
        selectionPolicyVersion: selection.selectionPolicyVersion,
        itemNumber: root.itemNumber,
        name: root.name,
        version: root.version,
        revision: root.revision,
        contentHash: selection.rootContentHash,
        nodeCount: root.nodeCount,
        justification: selection.justification
      } : { status: 'not_frozen' },
      availableReads: selection && root
        ? [...base.availableReads, 'reference_pbom']
        : base.availableReads,
      nextAction: selection && root
        ? entity.status === 'confirmed' ? 'compile_change_plan' : 'extract_against_reference_pbom'
        : entity.identityCount > 0 ? 'freeze_reference_pbom' : base.nextAction
    }
  }

  private toolReceipt(entity: TechnicalNoticeInterpretationEntity, status: string, changedIds: string[], blockers: JsonObject[] = []) {
    return {
      targetId: entity.id,
      caseId: entity.caseId,
      status,
      artifactRevision: entity.artifactRevision ?? null,
      revision: entity.revision,
      changedIds,
      blockers,
      nextAction: blockers.length ? 'notice_list(kind=diagnostics)' : entity.status === 'review_ready' ? 'human_confirm' : 'notice_context'
    }
  }

  private operationReceipt(caseEntity: LifecycleCaseEntity, interpretation: TechnicalNoticeInterpretationEntity, changedIds: string[]) {
    return this.store.receipt(caseEntity, 'TechnicalNoticeInterpretation', interpretation.id, interpretation.status, changedIds)
  }

  private async recordToolEvent(
    manager: EntityManager,
    interpretation: TechnicalNoticeInterpretationEntity,
    operationId: string,
    eventType: string,
    aggregateId: string,
    toolReceipt: JsonObject,
    changedIds: string[],
    changeSummary: string,
    scope: LifecycleScope
  ) {
    const caseEntity = await this.store.requireCase(manager, interpretation.caseId, scope)
    await this.store.record(manager, {
      caseId: interpretation.caseId,
      eventType,
      aggregateType: 'TechnicalNoticeInterpretation',
      aggregateId,
      // Tool operation IDs are target-scoped in the receipt table. Namespace
      // the shared Outbox key as well so another Case may safely use the same
      // concise Agent-generated operation label.
      idempotencyKey: `${interpretation.caseId}:${operationId}`,
      payload: { targetRevision: interpretation.revision, changeSummary, toolReceipt },
      receipt: this.operationReceipt(caseEntity, interpretation, changedIds),
      scope
    })
  }

  private async previousPutRejections(
    manager: EntityManager,
    targetId: string,
    scope: LifecycleScope
  ) {
    const receipts = await manager.getRepository(TechnicalNoticeOperationReceiptEntity).find({
      where: scopedWhere<TechnicalNoticeOperationReceiptEntity>(scope, {
        targetId,
        action: In(['notice_put_facts', 'notice_put_change', 'notice_put_non_bom'])
      }),
      order: { createdAt: 'DESC' },
      take: 100
    })
    const result = new Map<string, JsonObject>()
    for (const receipt of receipts) {
      const items = Array.isArray(receipt.receipt['results']) ? receipt.receipt['results'] : []
      for (const item of items) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue
        const fingerprint = typeof item['candidateFingerprint'] === 'string' ? item['candidateFingerprint'] : undefined
        const status = item['status']
        if (fingerprint && (status === 'rejected' || status === 'duplicate_rejection') && !result.has(fingerprint)) {
          result.set(fingerprint, item as JsonObject)
        }
      }
    }
    return result
  }

  private async replay(manager: EntityManager, targetId: string, operationId: string, scope: LifecycleScope) {
    const entity = await manager.getRepository(TechnicalNoticeOperationReceiptEntity).findOne({
      where: scopedWhere<TechnicalNoticeOperationReceiptEntity>(scope, { targetId, operationId })
    })
    return entity?.receipt
  }

  private async persistReceipt(
    manager: EntityManager,
    interpretation: TechnicalNoticeInterpretationEntity,
    operationId: string,
    action: string,
    receipt: JsonObject,
    scope: LifecycleScope
  ) {
    await manager.getRepository(TechnicalNoticeOperationReceiptEntity).save(
      manager.getRepository(TechnicalNoticeOperationReceiptEntity).create({
        ...scopedColumns(scope),
        targetId: interpretation.id,
        caseId: interpretation.caseId,
        operationId,
        action,
        receipt
      })
    )
  }
}

function pbomReviewNodeType(level: number, attributes: JsonObject): 'assembly' | 'material' | 'operation' {
  const value = typeof attributes['nodeType'] === 'string' ? attributes['nodeType'] : undefined
  return value === 'assembly' || value === 'material' || value === 'operation'
    ? value
    : level === 0 ? 'assembly' : 'material'
}

function primitiveMetadata(value: JsonObject): Record<string, string | number | boolean | null> {
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string | number | boolean | null] => {
    const item = entry[1]
    return item === null || ['string', 'number', 'boolean'].includes(typeof item)
  }))
}

function stringAttribute(attributes: JsonObject, key: string) {
  const value = attributes[key]
  return typeof value === 'string' && value.trim() ? value : null
}

function itemKeyFor(item: TechnicalNoticeItemPayload) {
  if (item.kind === 'identity') return item.value.field
  if (item.kind === 'feature') return `${item.value.featureKey}:${item.value.ownerType}:${item.value.ownerRef ?? 'root'}`
  return item.value.clauseId!
}

function identityField(payload: JsonObject | TechnicalNoticeItemPayload) {
  const value = 'value' in payload && payload['value'] && typeof payload['value'] === 'object' && !Array.isArray(payload['value'])
    ? payload['value'] as JsonObject
    : undefined
  return typeof value?.['field'] === 'string' ? value['field'] : undefined
}

function identityRequirementKey(field: string) {
  return ({
    target_bom_number: 'pbom_item_number',
    target_bom_version: 'pbom_version',
    target_product_hint: 'product_family'
  } as Record<string, string | undefined>)[field]
}

function featureKey(payload: JsonObject | TechnicalNoticeItemPayload) {
  const value = 'value' in payload && payload['value'] && typeof payload['value'] === 'object' && !Array.isArray(payload['value'])
    ? payload['value'] as JsonObject
    : undefined
  return typeof value?.['featureKey'] === 'string' ? value['featureKey'] : undefined
}

function sourceFailureRetryable(payload: JsonObject | TechnicalNoticeItemPayload) {
  return (payload as JsonObject)['retryable'] === true
}

function putActionAcceptsKind(action: NoticePutCommand['action'], kind: TechnicalNoticeItemKind) {
  if (action === 'notice_put_facts') return kind === 'identity' || kind === 'feature'
  if (action === 'notice_put_change') return kind === 'clause'
  return kind === 'non_bom'
}

function toRequirement(
  item: TechnicalNoticeInterpretationItemEntity,
  baselineId: string,
  caseId: string,
  scope: LifecycleScope
) {
  const payload = item.payload as TechnicalNoticeItemPayload
  if (payload.kind === 'identity') {
    const requirementKey = identityRequirementKey(payload.value.field)
    if (!requirementKey) return undefined
    return {
      ...scopedColumns(scope), caseId, baselineId, requirementKey, scopeId: 'case', category: 'pbom_identity',
      rawValue: payload.value.rawValue, normalizedValue: payload.value.normalizedValue,
      status: 'confirmed' as const, riskLevel: 'medium' as const, confidence: payload.value.confidence,
      confidenceBand: confidenceBand(payload.value.confidence), evidence: item.evidence
    }
  }
  if (payload.kind !== 'feature') return undefined
  return {
    ...scopedColumns(scope), caseId, baselineId, requirementKey: payload.value.featureKey,
    scopeId: payload.value.ownerType === 'root' ? 'case' : `${payload.value.ownerType}:${payload.value.ownerRef}`,
    category: 'dynamic_feature', rawValue: payload.value.rawValue, normalizedValue: payload.value.normalizedValue,
    unit: payload.value.unit, status: 'confirmed' as const, riskLevel: 'medium' as const,
    confidence: payload.value.confidence, confidenceBand: confidenceBand(payload.value.confidence), evidence: item.evidence
  }
}

function confidenceBand(value?: number): 'high' | 'medium' | 'low' {
  return value !== undefined && value >= 0.85 ? 'high' : value !== undefined && value >= 0.6 ? 'medium' : 'low'
}

function sourceRole(sourceType: string) {
  if (['technical_agreement', 'contract', 'drawing'].includes(sourceType)) return 'corroborating_source'
  if (sourceType === 'bom') return 'golden_or_reference_bom'
  return 'governed_source'
}

function assertFeatureValue(
  contract: TechnicalNoticeInterpretationContract['featureContracts'][number],
  value: JsonValue
) {
  const validType = contract.valueType === 'string'
    ? typeof value === 'string'
    : contract.valueType === 'number'
      ? typeof value === 'number' && Number.isFinite(value)
      : contract.valueType === 'boolean'
        ? typeof value === 'boolean'
        : contract.valueType === 'enum'
          ? !Array.isArray(value) && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
          : Array.isArray(value)
  if (!validType) {
    throw new DomainRuleViolation('feature_value_type_mismatch', `Feature '${contract.featureKey}' requires value type '${contract.valueType}'`)
  }
  if (!['enum', 'multi_enum'].includes(contract.valueType) || !contract.options.length) return
}

function featureContractDiagnostic(
  interpretation: TechnicalNoticeInterpretationEntity,
  item: TechnicalNoticeItemPayload
): JsonObject | undefined {
  if (item.kind !== 'feature') return undefined
  const contract = interpretation.contractSnapshot.featureContracts.find((feature) => feature.featureKey === item.value.featureKey)
  if (!contract || !['enum', 'multi_enum'].includes(contract.valueType) || !contract.options.length) return undefined
  const allowed = new Set(contract.options.flatMap(optionCandidates).map(hashTechnicalNoticeValue))
  const supplied = contract.valueType === 'multi_enum' && Array.isArray(item.value.normalizedValue)
    ? item.value.normalizedValue
    : [item.value.normalizedValue]
  if (supplied.every((value) => allowed.has(hashTechnicalNoticeValue(value)))) return undefined
  return {
    code: 'feature_value_outside_super_bom_options',
    featureKey: item.value.featureKey,
    receivedValue: item.value.normalizedValue,
    allowedOptions: contract.options,
    severity: 'review',
    message: `The notice value for '${contract.name}' is outside the frozen Super BOM option set. It is preserved as evidence and does not change the already frozen reference PBOM.`
  }
}

function putCandidateFingerprint(item: TechnicalNoticeItemPayload) {
  const value = item.kind === 'feature'
    ? {
        featureKey: item.value.featureKey,
        ownerType: item.value.ownerType,
        ownerRef: item.value.ownerRef,
        normalizedValue: item.value.normalizedValue
      }
    : item.kind === 'identity'
      ? { field: item.value.field, normalizedValue: item.value.normalizedValue }
      : item.value
  return createHash('sha256').update(JSON.stringify({
    kind: item.kind,
    itemKey: itemKeyFor(item),
    value
  })).digest('hex')
}

function putRejection(
  candidate: NoticePutItemCommand,
  candidateFingerprint: string,
  error: DomainRuleViolation
): JsonObject {
  const base: JsonObject = {
    clientItemId: candidate.clientItemId,
    status: 'rejected',
    code: error.code,
    message: error.message,
    retryable: false,
    candidateFingerprint,
    nextAction: 'correct_input_or_open_human_review'
  }
  return base
}

function optionCandidates(value: JsonValue): JsonValue[] {
  if (!value || Array.isArray(value) || typeof value !== 'object') return [value]
  const result = ['value', 'key', 'code', 'id', 'label', 'name']
    .map((key) => value[key])
    .filter((candidate): candidate is JsonValue => candidate !== undefined)
  return result.length ? result : [value]
}

function normalizedUnit(value: string) {
  return value.replace(/\s+/g, '').toLowerCase()
}

function pageDto<T>(items: T[], total: number, offset: number, limit: number, revision: number) {
  return {
    items,
    total,
    revision,
    nextCursor: offset + items.length < total ? encodeCursor(offset + items.length) : null
  }
}

function encodeCursor(offset: number) {
  return Buffer.from(String(offset), 'utf8').toString('base64url')
}

function decodeCursor(cursor?: string) {
  if (!cursor) return 0
  const value = Number(Buffer.from(cursor, 'base64url').toString('utf8'))
  if (!Number.isSafeInteger(value) || value < 0) throw new DomainRuleViolation('invalid_cursor', 'The notice-list cursor is invalid')
  return value
}

function toJsonObject(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}

function derivedOperationId(operationId: string, suffix: string) {
  return createHash('sha256').update(`${operationId}:${suffix}`).digest('hex')
}
