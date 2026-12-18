import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import type { LifecycleScope, OperationReceipt } from '../../../domain/types'
import { DomainRuleViolation } from '../../../domain/errors'
import { technicalNoticeItemPayloadSchema } from '../../../domain/technical-notice-interpretation'
import { LifecycleCaseEntity, PbomRootEntity, PbomSelectionEntity } from '../../../infrastructure/entities'
import { scopedWhere } from '../../core/scope'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { PbomSelectionService } from '../pbom-selection/pbom-selection.service'
import { BomChangePlanService } from '../../../technical-notice/application/bom-change-plan.service'
import { TechnicalNoticeInterpretationService } from '../../../technical-notice/application/technical-notice-interpretation.service'
import {
  BomChangePlanEntity,
  TechnicalNoticeInterpretationEntity,
  TechnicalNoticeInterpretationItemEntity
} from '../../../technical-notice/infrastructure/technical-notice.entities'

export interface PrepareTechnicalNoticeBomReviewCommand {
  caseId: string
  expectedCaseRevision: number
  operationId: string
  scope: LifecycleScope
}

export interface FreezeTechnicalNoticeReferencePbomCommand {
  targetId: string
  operationId: string
  changeSummary: string
  scope: LifecycleScope
}

/**
 * Resumable v5 orchestration for reversible preparation work. Human authority
 * remains exclusively on BOM-change plan review and confirmation.
 */
@Injectable()
export class TechnicalNoticeBomReviewPreparationService {
  constructor(
    private readonly store: LifecycleStore,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly interpretations: TechnicalNoticeInterpretationService,
    private readonly pbomSelection: PbomSelectionService,
    private readonly plans: BomChangePlanService
  ) {}

  /**
   * First deterministic preparation gate: freeze the notice target identity,
   * then select the unique exact eligible PBOM before deep extraction begins.
   */
  async freezeReferencePbom(command: FreezeTechnicalNoticeReferencePbomCommand): Promise<OperationReceipt> {
    const replay = await this.store.transaction((manager) => this.store.replay(manager, command.operationId, command.scope))
    if (replay) return replay
    let state = await this.requireStateByTarget(command.targetId, command.scope)
    this.store.assertActionAvailable(state.caseEntity, 'prepare_notice_bom_review')
    if (!state.selection) {
      // A failed exact match must not freeze a wrong identity baseline. Validate
      // the extracted identity against the active roots in the frozen Super BOM
      // first, so the Agent may correct its facts and retry within the same
      // interpretation revision.
      await this.assertExactReferenceIdentityExists(state.interpretation!, command.scope)
      await this.interpretations.freezeReferenceIdentitySnapshot({
        targetId: command.targetId,
        operationId: derivedOperationId(command.operationId, 'freeze-reference-identity'),
        changeSummary: command.changeSummary,
        scope: command.scope
      })
      state = await this.requireState(state.caseEntity.id, command.scope)
      await this.pbomSelection.runMatch({
        caseId: state.caseEntity.id,
        expectedRevision: state.caseEntity.revision,
        changeSummary: command.changeSummary,
        idempotencyKey: derivedOperationId(command.operationId, 'select-reference-pbom'),
        manualFilters: {},
        developmentOverride: false,
        selectionPolicy: 'auto_best_eligible',
        scope: command.scope
      })
      state = await this.requireState(state.caseEntity.id, command.scope)
    }
    if (!state.selection) {
      throw new DomainRuleViolation(
        'reference_pbom_not_found',
        'No exact eligible reference PBOM matches target_bom_number and the optional explicit version. Correct governed master data or restart the parse with corrected identity evidence.'
      )
    }
    return this.recordReferencePbomFrozen(command, state.caseEntity, state.selection)
  }

  async prepare(command: PrepareTechnicalNoticeBomReviewCommand): Promise<OperationReceipt> {
    const replay = await this.store.transaction((manager) => this.store.replay(manager, command.operationId, command.scope))
    if (replay) return replay

    let state = await this.requireState(command.caseId, command.scope)
    this.store.assertActionAvailable(state.caseEntity, 'prepare_notice_bom_review')
    this.store.aggregate(state.caseEntity).assertRevision(command.expectedCaseRevision)

    if (state.plan) return this.recordPrepared(command, state.plan)
    if (!state.interpretation) {
      throw new DomainRuleViolation('notice_interpretation_required', 'Finish the technical-notice interpretation before preparing BOM review')
    }
    if (!state.selection) {
      throw new DomainRuleViolation(
        'reference_pbom_required',
        'Freeze the exact reference PBOM immediately after target-BOM identity extraction and before deep change extraction'
      )
    }

    if (state.interpretation.status === 'review_ready') {
      await this.interpretations.confirm({
        targetId: state.interpretation.id,
        expectedRevision: state.interpretation.revision,
        expectedCaseRevision: state.caseEntity.revision,
        operationId: derivedOperationId(command.operationId, 'freeze-interpretation'),
        reason: 'System-frozen interpretation snapshot for automatic reference-PBOM preparation.',
        confirmationMode: 'system_preparation',
        scope: command.scope
      })
      state = await this.requireState(command.caseId, command.scope)
    } else if (state.interpretation.status !== 'confirmed') {
      throw new DomainRuleViolation(
        'notice_interpretation_not_ready',
        'Finish and resolve all technical-notice interpretation blockers before preparing BOM review'
      )
    }

    if (!state.plan) {
      await this.plans.compile({
        caseId: command.caseId,
        expectedCaseRevision: state.caseEntity.revision,
        operationId: derivedOperationId(command.operationId, 'compile-plan'),
        scope: command.scope
      })
      state = await this.requireState(command.caseId, command.scope)
    }

    if (!state.plan) throw new DomainRuleViolation('bom_change_plan_not_found', 'BOM change-plan preparation did not create a current plan')
    return this.recordPrepared(command, state.plan)
  }

  private async requireState(caseId: string, scope: LifecycleScope) {
    const manager = this.dataSource.manager
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity) throw new DomainRuleViolation('case_not_found', `Lifecycle case '${caseId}' was not found`)
    if (caseEntity.flowTemplateKey !== 'technical_notice_bom_change' || caseEntity.flowTemplateVersion < 5) {
      throw new DomainRuleViolation('flow_node_not_available', 'Combined technical-notice BOM preparation requires the current notice-change review flow')
    }
    const [interpretation, selection, plan] = await Promise.all([
      manager.getRepository(TechnicalNoticeInterpretationEntity).findOne({
        where: scopedWhere<TechnicalNoticeInterpretationEntity>(scope, { caseId, current: true }),
        order: { revision: 'DESC' }
      }),
      manager.getRepository(PbomSelectionEntity).findOne({
        where: scopedWhere<PbomSelectionEntity>(scope, { caseId, current: true }),
        order: { revision: 'DESC' }
      }),
      manager.getRepository(BomChangePlanEntity).findOne({
        where: scopedWhere<BomChangePlanEntity>(scope, { caseId, current: true }),
        order: { revision: 'DESC' }
      })
    ])
    return { caseEntity, interpretation, selection, plan }
  }

  private async requireStateByTarget(targetId: string, scope: LifecycleScope) {
    const interpretation = await this.dataSource.manager.getRepository(TechnicalNoticeInterpretationEntity).findOne({
      where: scopedWhere<TechnicalNoticeInterpretationEntity>(scope, { id: targetId, current: true })
    })
    if (!interpretation) {
      throw new DomainRuleViolation('notice_interpretation_not_found', 'Current technical-notice interpretation was not found')
    }
    const state = await this.requireState(interpretation.caseId, scope)
    if (state.interpretation?.id !== targetId) {
      throw new DomainRuleViolation('notice_interpretation_stale', 'The requested technical-notice interpretation is no longer current')
    }
    return state
  }

  private async assertExactReferenceIdentityExists(
    interpretation: TechnicalNoticeInterpretationEntity,
    scope: LifecycleScope
  ) {
    const manager = this.dataSource.manager
    const items = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
      where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(scope, {
        interpretationId: interpretation.id,
        kind: 'identity'
      }),
      order: { itemKey: 'ASC', id: 'ASC' }
    })
    const identityValue = (field: string) => {
      const payload = items.map((item) => technicalNoticeItemPayloadSchema.safeParse(item.payload))
        .find((result) => result.success && result.data.kind === 'identity' && result.data.value.field === field)
      const value = payload?.success && payload.data.kind === 'identity'
        ? payload.data.value.normalizedValue
        : undefined
      return typeof value === 'string' ? value.trim() : value == null ? undefined : String(value).trim()
    }
    const targetNumber = identityValue('target_bom_number')
    const targetVersion = identityValue('target_bom_version')
    if (!targetNumber) {
      throw new DomainRuleViolation('target_bom_number_missing', 'Extract target_bom_number before freezing the reference PBOM')
    }
    const activeRoots = await manager.getRepository(PbomRootEntity).find({
      where: scopedWhere<PbomRootEntity>(scope, {
        superBomVersionId: interpretation.contractSnapshot.superBomSnapshot.versionId,
        status: 'active'
      }),
      order: { itemNumber: 'ASC', version: 'ASC', revision: 'DESC', id: 'ASC' }
    })
    const exact = activeRoots.filter((root) => root.itemNumber === targetNumber
      && (!targetVersion || root.version === targetVersion))
    if (exact.length) return

    const available = activeRoots.slice(0, 20).map((root) =>
      `${root.itemNumber}@${root.version} (${root.name})`
    )
    throw new DomainRuleViolation(
      'reference_pbom_identity_not_exact',
      `Extracted target PBOM identity '${targetNumber}${targetVersion ? `@${targetVersion}` : ''}' does not exactly match an active PBOM in the frozen Super BOM. Re-read the notice for an explicit production-material/BOM line, update target_bom_number and target_bom_version, then retry. Active governed identifiers: ${available.join('; ') || 'none'}. Do not use a work order, product model, drawing number, notice number, or file-name suffix as target_bom_number.`
    )
  }

  private recordReferencePbomFrozen(
    command: FreezeTechnicalNoticeReferencePbomCommand,
    caseEntity: LifecycleCaseEntity,
    selection: PbomSelectionEntity
  ) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.operationId, command.scope)
      if (replay) return replay
      const currentCase = await this.store.requireCase(manager, caseEntity.id, command.scope)
      const receipt = this.store.receipt(currentCase, 'PbomSelection', selection.id, 'reference_pbom_frozen', [selection.id, selection.rootId])
      receipt.nextAction = 'Read notice_list(kind=reference_pbom), then extract Features and BOM change intents against this immutable hierarchy.'
      await this.store.record(manager, {
        caseId: currentCase.id,
        eventType: 'TechnicalNoticeReferencePbomFrozen',
        aggregateType: 'PbomSelection',
        aggregateId: selection.id,
        idempotencyKey: command.operationId,
        payload: {
          changeSummary: command.changeSummary,
          selectionMode: selection.selectionMode,
          selectionPolicyVersion: selection.selectionPolicyVersion,
          rootId: selection.rootId,
          rootContentHash: selection.rootContentHash,
          featureSnapshotHash: selection.featureSnapshotHash
        },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }

  private recordPrepared(
    command: PrepareTechnicalNoticeBomReviewCommand,
    plan: BomChangePlanEntity
  ) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.operationId, command.scope)
      if (replay) return replay
      const currentCase = await this.store.requireCase(manager, command.caseId, command.scope)
      const receipt = this.store.receipt(currentCase, 'BomChangePlan', plan.id, plan.status, [plan.id, plan.pbomSelectionId, plan.interpretationId])
      receipt.nextAction = plan.status === 'no_effective_change'
        ? 'The notice has no effective BOM operation against the frozen PBOM; finish in the governed no-BOM-change terminal without creating a Technical BOM.'
        : plan.conflictCount > 0
        ? 'Resolve plan conflicts and review every effective BOM operation.'
        : 'Review every effective BOM operation, then confirm the complete change plan.'
      await this.store.record(manager, {
        caseId: command.caseId,
        eventType: 'TechnicalNoticeBomReviewPrepared',
        aggregateType: 'BomChangePlan',
        aggregateId: plan.id,
        idempotencyKey: command.operationId,
        payload: {
          interpretationId: plan.interpretationId,
          pbomSelectionId: plan.pbomSelectionId,
          selectedPbomRevisionId: plan.selectedPbomRevisionId,
          selectedPbomContentHash: plan.selectedPbomContentHash,
          planContentHash: plan.contentHash
        },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }
}

function derivedOperationId(base: string, suffix: string) {
  const candidate = `${base}:${suffix}`
  if (candidate.length <= 128) return candidate
  const digest = createHash('sha256').update(candidate).digest('hex').slice(0, 20)
  return `${base.slice(0, 106)}:${digest}`
}
