import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { EntityManager } from 'typeorm'
import { DomainRuleViolation, RevisionConflict } from '../../domain/errors'
import {
  parseTechnicalNoticeChangeIntent,
  technicalNoticeItemPayloadSchema,
  type ComponentReferenceIntent,
  type TechnicalNoticeClausePayload,
  type TechnicalNoticeChangeIntent,
  type TechnicalNoticeItemPayload
} from '../../domain/technical-notice-interpretation'
import type { JsonObject, JsonValue, LifecycleScope } from '../../domain/types'
import {
  PbomFeatureValueEntity,
  PbomNodeEntity,
  PbomRootEntity,
  PbomSelectionEntity
} from '../../infrastructure/entities'
import { LifecycleStore } from '../../application/core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import {
  BomChangePlanEntity,
  ComponentReferenceResolutionEntity,
  TechnicalNoticeInterpretationEntity,
  TechnicalNoticeInterpretationItemEntity
} from '../infrastructure/technical-notice.entities'
import { NoticeComponentResolutionService } from './notice-component-resolution.service'

export const BOM_CHANGE_PLAN_COMPILER_VERSION = 'bom-change-plan-compiler@1'

@Injectable()
export class BomChangePlanService {
  constructor(
    private readonly store: LifecycleStore,
    private readonly referenceResolution: NoticeComponentResolutionService
  ) {}

  compile(input: {
    caseId: string
    expectedCaseRevision: number
    operationId: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, input.operationId, input.scope)
      if (replay) return replay
      const caseEntity = await this.requireSupportedCase(manager, input.caseId, input.scope)
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(input.expectedCaseRevision)
      const interpretation = await manager.getRepository(TechnicalNoticeInterpretationEntity).findOne({
        where: scopedWhere<TechnicalNoticeInterpretationEntity>(input.scope, { caseId: input.caseId, current: true, status: 'confirmed' }),
        order: { revision: 'DESC' }
      })
      if (!interpretation) throw new DomainRuleViolation('notice_interpretation_not_confirmed', 'Confirm the current technical-notice interpretation before compiling a BOM change plan')
      const selection = await manager.getRepository(PbomSelectionEntity).findOne({
        where: scopedWhere<PbomSelectionEntity>(input.scope, { caseId: input.caseId, current: true }),
        order: { revision: 'DESC' }
      })
      if (!selection) throw new DomainRuleViolation('pbom_selection_required', 'Select one PBOM revision before compiling a BOM change plan')
      const root = await manager.getRepository(PbomRootEntity).findOne({
        where: scopedWhere<PbomRootEntity>(input.scope, { id: selection.rootId })
      })
      if (!root || root.contentHash !== selection.rootContentHash) throw new DomainRuleViolation('pbom_selection_stale', 'The selected PBOM revision is stale')
      const nodes = await manager.getRepository(PbomNodeEntity).find({
        where: scopedWhere<PbomNodeEntity>(input.scope, { rootId: root.id }),
        order: { sortIndex: 'ASC', nodeKey: 'ASC' }
      })
      const rootFeatures = await manager.getRepository(PbomFeatureValueEntity).find({
        where: scopedWhere<PbomFeatureValueEntity>(input.scope, { rootId: root.id }),
        order: { featureKey: 'ASC' }
      })
      const sourceItems = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
        where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(input.scope, {
          interpretationId: interpretation.id
        }),
        order: { kind: 'ASC', itemKey: 'ASC' }
      })
      const clauseItems = sourceItems
        .filter((item) => item.kind === 'clause')
        .map((item) => ({ entity: item, payload: technicalNoticeItemPayloadSchema.parse(item.payload) }))
        .filter((item) => item.payload.kind === 'clause') as Array<{
          entity: TechnicalNoticeInterpretationItemEntity
          payload: Extract<TechnicalNoticeItemPayload, { kind: 'clause' }>
        }>
      const clauses = clauseItems.filter(({ entity }) => entity.reviewStatus !== 'excluded')
      const operations: JsonObject[] = []
      const conflicts: JsonObject[] = []
      const materialSnapshotHashes: string[] = []
      const substitutionRulesHashes: string[] = []
      const excludedClauses: JsonObject[] = sourceItems.filter((item) => item.kind === 'non_bom').map((item) => {
        const parsed = technicalNoticeItemPayloadSchema.parse(item.payload)
        const value = parsed.kind === 'non_bom' ? parsed.value : undefined
        return {
          clauseId: value?.clauseId ?? item.itemKey,
          disposition: 'non_bom',
          processingCategory: value?.category ?? 'other_non_bom',
          processingDisposition: value?.disposition ?? 'Retained outside the BOM change plan.',
          rawText: value?.rawText ?? '',
          payload: toJsonObject(item.payload),
          evidence: item.evidence.map((entry) => toJsonObject(entry)),
          evidenceCount: item.evidence.length
        }
      })
      excludedClauses.push(...clauseItems.filter(({ entity }) => entity.reviewStatus === 'excluded').map(({ entity, payload }) => ({
        clauseId: payload.value.clauseId ?? entity.itemKey,
        disposition: 'interpretation_excluded',
        payload: toJsonObject(entity.payload),
        evidence: entity.evidence.map((entry) => toJsonObject(entry)),
        evidenceCount: entity.evidence.length
      })))
      for (const { entity, payload } of clauses) {
        let clause = parseTechnicalNoticeChangeIntent(payload.value)
        const clauseId = clause.clauseId ?? entity.itemKey
        const evidence = entity.evidence
        if (clause.sourceComponent) {
          const candidates = matchNodesByHints(nodes, clause.sourceComponent)
          await this.referenceResolution.persistComponentReference(manager, {
            caseId: input.caseId,
            interpretationId: interpretation.id,
            clauseId,
            referenceRole: 'source_component',
            intent: clause.sourceComponent,
            candidates: candidates.map((node) => ({ nodeKey: node.nodeKey, itemNumber: node.itemNumber, name: node.name, level: node.level })),
            pbomContentHash: root.contentHash,
            evidence,
            scope: input.scope
          })
        }
        if (clause.destinationParent) {
          const candidates = matchNodesByHints(nodes, clause.destinationParent)
          await this.referenceResolution.persistComponentReference(manager, {
            caseId: input.caseId,
            interpretationId: interpretation.id,
            clauseId,
            referenceRole: 'destination_parent',
            intent: clause.destinationParent,
            candidates: candidates.map((node) => ({ nodeKey: node.nodeKey, itemNumber: node.itemNumber, name: node.name, level: node.level })),
            pbomContentHash: root.contentHash,
            evidence,
            scope: input.scope
          })
        }
        if (clause.replacementMaterial) {
          const sourceNode = clause.sourceComponent ? matchNodesByHints(nodes, clause.sourceComponent)[0] : undefined
          const resolution = await this.referenceResolution.resolveReplacement(manager, {
            caseId: input.caseId,
            interpretationId: interpretation.id,
            clauseId,
            productFamilyKey: root.productFamily,
            superBomVersion: root.superBomVersion,
            pbomRootId: root.id,
            pbomContentHash: root.contentHash,
            intent: clause.replacementMaterial,
            evidence,
            sourceMaterialNo: sourceNode?.itemNumber,
            materialClass: typeof sourceNode?.attributes?.['objectClassRef'] === 'string' ? sourceNode.attributes['objectClassRef'] : typeof sourceNode?.attributes?.['materialClass'] === 'string' ? sourceNode.attributes['materialClass'] : undefined,
            componentRole: sourceNode ? stringAttribute(sourceNode.attributes, 'role') ?? stringAttribute(sourceNode.attributes, 'nodeRole') : clause.sourceComponent?.componentRole,
            nodeType: sourceNode ? stringAttribute(sourceNode.attributes, 'nodeType') : clause.sourceComponent?.nodeType,
            featureSnapshot: Object.fromEntries(rootFeatures.map((item) => [item.featureKey, item.normalizedValue])) as JsonObject,
            scope: input.scope
          })
          await this.referenceResolution.persist(manager, {
            caseId: input.caseId,
            interpretationId: interpretation.id,
            clauseId,
            productFamilyKey: root.productFamily,
            superBomVersion: root.superBomVersion,
            pbomRootId: root.id,
            pbomContentHash: root.contentHash,
            intent: clause.replacementMaterial,
            evidence,
            sourceMaterialNo: sourceNode?.itemNumber,
            materialClass: typeof sourceNode?.attributes?.['objectClassRef'] === 'string' ? sourceNode.attributes['objectClassRef'] : typeof sourceNode?.attributes?.['materialClass'] === 'string' ? sourceNode.attributes['materialClass'] : undefined,
            componentRole: clause.sourceComponent?.componentRole,
            nodeType: clause.sourceComponent?.nodeType,
            scope: input.scope
          }, resolution)
          materialSnapshotHashes.push(resolution.materialSnapshotHash)
          substitutionRulesHashes.push(resolution.substitutionRulesHash)
          if (resolution.status !== 'resolved' || !resolution.material) {
            const pending = compileClause(
              clause,
              evidence.map((item) => toJsonObject(item)),
              nodes,
              rootFeatures,
              interpretation
            )
            conflicts.push({
              conflictKey: `${resolution.conflictCode ?? 'replacement_material_unresolved'}:${clauseId}`,
              code: resolution.conflictCode ?? 'replacement_material_unresolved',
              clauseId,
              referenceRole: 'replacement_material',
              materialIntent: toJsonObject(clause.replacementMaterial),
              candidates: resolution.candidates,
              ...(pending.operation ? { proposedOperation: { ...pending.operation, reviewStatus: 'needs_review' } } : {}),
              ...(pending.conflict ? { pendingConflict: pending.conflict } : {}),
              evidence: evidence.map((item) => toJsonObject(item))
            })
            continue
          }
          clause = {
            ...clause,
            replacementMaterial: {
              ...clause.replacementMaterial,
              materialNumber: resolution.material.materialNo,
              materialName: resolution.material.materialName ?? clause.replacementMaterial.materialName
            }
          }
        }
        const compiled = compileClause(
          clause,
          evidence.map((item) => toJsonObject(item)),
          nodes,
          rootFeatures,
          interpretation
        )
        if (compiled.operations?.length) operations.push(...compiled.operations)
        else if (compiled.operation) operations.push(compiled.operation)
        if (compiled.conflicts?.length) conflicts.push(...compiled.conflicts)
        else if (compiled.conflict) conflicts.push(compiled.conflict)
        if (compiled.excludedClause) excludedClauses.push(compiled.excludedClause)
      }
      const duplicateConflicts = detectDuplicateOperationConflicts(operations)
      if (duplicateConflicts.length) {
        const blockedOperationKeys = new Set(duplicateConflicts.flatMap((item) => stringArray(item['operationKeys'])))
        conflicts.push(...duplicateConflicts)
        for (let index = operations.length - 1; index >= 0; index -= 1) {
          if (blockedOperationKeys.has(String(operations[index]['operationKey']))) operations.splice(index, 1)
        }
      }
      const referenceResolutions = await manager.getRepository(ComponentReferenceResolutionEntity).find({
        where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, { interpretationId: interpretation.id, current: true }),
        order: { clauseId: 'ASC', referenceRole: 'ASC', id: 'ASC' }
      })
      const referenceResolutionHash = hashJson(referenceResolutions.map((item) => ({
        clauseId: item.clauseId,
        role: item.referenceRole,
        status: item.status,
        selectedNodeKey: item.selectedNodeKey,
        selectedMaterialNo: item.selectedMaterialNo,
        selectedPolicyId: item.selectedPolicyId,
        candidates: item.candidates,
        pbomContentHash: item.pbomContentHash,
        materialSnapshotHash: item.materialSnapshotHash,
        substitutionRulesHash: item.substitutionRulesHash
      })))
      const materialSnapshotHash = hashJson([...new Set(materialSnapshotHashes)].sort())
      const substitutionRulesHash = hashJson([...new Set(substitutionRulesHashes)].sort())
      const currentPlans = await manager.getRepository(BomChangePlanEntity).find({
        where: scopedWhere<BomChangePlanEntity>(input.scope, { caseId: input.caseId, current: true })
      })
      for (const plan of currentPlans) {
        plan.current = false
        plan.status = 'superseded'
      }
      if (currentPlans.length) await manager.getRepository(BomChangePlanEntity).save(currentPlans)
      const revision = await manager.getRepository(BomChangePlanEntity).count({
        where: scopedWhere<BomChangePlanEntity>(input.scope, { caseId: input.caseId })
      }) + 1
      const contentHash = hashJson({
        interpretationId: interpretation.id,
        interpretationRevision: interpretation.revision,
        interpretationHash: interpretationSnapshotHash(interpretation, sourceItems),
        selectedPbomRevisionId: root.id,
        selectedPbomContentHash: root.contentHash,
        referenceResolutionHash,
        materialSnapshotHash,
        substitutionRulesHash,
        operations,
        excludedClauses,
        conflicts,
        compilerVersion: BOM_CHANGE_PLAN_COMPILER_VERSION
      })
      const status = conflicts.length ? 'draft' : operations.length ? 'review_ready' : 'no_effective_change'
      const repository = manager.getRepository(BomChangePlanEntity)
      const plan = await repository.save(repository.create({
        ...scopedColumns(input.scope),
        caseId: input.caseId,
        revision,
        current: true,
        status,
        interpretationId: interpretation.id,
        interpretationHash: interpretationSnapshotHash(interpretation, sourceItems),
        pbomSelectionId: selection.id,
        selectedPbomRevisionId: root.id,
        selectedPbomContentHash: root.contentHash,
        superBomContentHash: interpretation.superBomContentHash,
        referenceResolutionHash,
        materialSnapshotHash,
        substitutionRulesHash,
        compilerVersion: BOM_CHANGE_PLAN_COMPILER_VERSION,
        operations,
        excludedClauses,
        conflicts,
        operationCount: operations.length,
        conflictCount: conflicts.length,
        newMaterialCount: operations.filter((operation) => operation['requiresNewMaterial'] === true).length,
        contentHash
      }))
      aggregate.touch()
      const savedCase = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(savedCase, 'BomChangePlan', plan.id, plan.status, [plan.id])
      receipt.nextAction = conflicts.length
        ? 'Resolve every BOM change-plan conflict in the Workbench.'
        : operations.length
          ? 'Review and confirm the BOM change plan.'
          : 'Confirm a governed no-BOM-change disposition; do not create a duplicate Technical BOM.'
      await this.store.record(manager, {
        caseId: input.caseId,
        eventType: 'BomChangePlanCompiled',
        aggregateType: 'BomChangePlan',
        aggregateId: plan.id,
        idempotencyKey: input.operationId,
        payload: {
          operationCount: operations.length,
          conflictCount: conflicts.length,
          excludedClauseCount: excludedClauses.length,
          contentHash
        },
        receipt,
        scope: input.scope
      })
      return receipt
    })
  }

  getCurrent(input: { caseId: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const plan = await manager.getRepository(BomChangePlanEntity).findOne({
        where: scopedWhere<BomChangePlanEntity>(input.scope, { caseId: input.caseId, current: true }),
        order: { revision: 'DESC' }
      })
      return plan ? planDto(plan) : undefined
    })
  }

  listOperations(input: { caseId: string; cursor?: string; limit: number; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const plan = await this.requireCurrent(manager, input.caseId, input.scope)
      const offset = decodeCursor(input.cursor)
      const limit = Math.min(100, Math.max(1, input.limit))
      const items = plan.operations.slice(offset, offset + limit)
      return {
        items,
        total: plan.operations.length,
        revision: plan.revision,
        nextCursor: offset + items.length < plan.operations.length ? encodeCursor(offset + items.length) : null
      }
    })
  }

  listReferenceResolutions(input: { caseId: string; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const items = await manager.getRepository(ComponentReferenceResolutionEntity).find({
        where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, { caseId: input.caseId, current: true }),
        order: { clauseId: 'ASC', referenceRole: 'ASC', id: 'ASC' }
      })
      return items.map((item) => toJsonObject(item))
    })
  }

  update(input: {
    caseId: string
    planId: string
    expectedPlanRevision: number
    expectedCaseRevision: number
    operationId: string
    command?: 'select_source_node' | 'select_destination_parent' | 'select_replacement_material' | 'mark_new_material_required' | 'exclude_operation' | 'resolve_conflict' | 'edit_change_intent'
    conflictKey?: string
    targetNodeKey?: string
    formalMaterialNo?: string
    excludeClauseId?: string
    operationKeys?: string[]
    decision?: 'accepted' | 'excluded'
    reason: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, input.operationId, input.scope)
      if (replay) return replay
      const caseEntity = await this.requireSupportedCase(manager, input.caseId, input.scope)
      if (input.operationKeys?.length) {
        throw new DomainRuleViolation(
          'legacy_plan_review_not_available',
          'Exact operations are auto-validated; users may only resolve governed exceptions or exclude an operation'
        )
      }
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(input.expectedCaseRevision)
      const plan = await this.requireCurrent(manager, input.caseId, input.scope, input.planId)
      if (plan.revision !== input.expectedPlanRevision) throw new RevisionConflict(input.expectedPlanRevision, plan.revision)
      if (!['draft', 'review_ready'].includes(plan.status)) throw new DomainRuleViolation('bom_change_plan_not_editable', 'Only the current draft BOM change plan is editable')
      let operations = [...plan.operations]
      let conflicts = [...plan.conflicts]
      let excludedClauses = [...plan.excludedClauses]
      if (input.command === 'select_replacement_material' && input.conflictKey && input.formalMaterialNo) {
        const conflict = conflicts.find((item) => item['conflictKey'] === input.conflictKey)
        if (!conflict) throw new DomainRuleViolation('bom_change_conflict_not_found', 'The selected BOM change conflict does not exist')
        const candidates = Array.isArray(conflict['candidates']) ? conflict['candidates'] : []
        const selected = candidates.find((candidate) => candidate && typeof candidate === 'object' && !Array.isArray(candidate) && candidate['materialNo'] === input.formalMaterialNo) as JsonObject | undefined
        if (!selected) throw new DomainRuleViolation('replacement_material_invalid', 'The selected formal material is not a governed candidate')
        const pendingConflict = objectValue(conflict['pendingConflict'])
        const proposed = objectValue(conflict['proposedOperation']) ?? objectValue(pendingConflict?.['proposedOperation'])
        if (!proposed) throw new DomainRuleViolation('bom_change_operation_missing', 'The material conflict does not contain a proposed operation')
        const resolvedOperation = {
          ...proposed,
          replacementMaterial: { materialNumber: input.formalMaterialNo, materialName: selected['materialName'] ?? '' },
          requiresNewMaterial: false,
          reviewStatus: pendingConflict ? 'needs_review' : 'accepted',
          matchMode: pendingConflict ? 'material_resolved_structure_pending' : 'human_selected_formal_material',
          humanResolution: input.reason
        } as JsonObject
        operations = pendingConflict ? operations : [...operations, resolvedOperation]
        await this.referenceResolution.resolveByHuman(manager, {
          interpretationId: plan.interpretationId,
          clauseId: String(conflict['clauseId']),
          referenceRole: 'replacement_material',
          selectedKey: input.formalMaterialNo,
          reason: input.reason,
          scope: input.scope
        })
        conflicts = conflicts.filter((item) => item['conflictKey'] !== input.conflictKey)
        if (pendingConflict) conflicts.push({
          ...pendingConflict,
          conflictKey: `${String(pendingConflict['code'])}:${String(conflict['clauseId'])}:after-material`,
          proposedOperation: resolvedOperation,
          referenceRole: String(pendingConflict['code']).startsWith('destination_parent') ? 'destination_parent' : 'source_component'
        })
      } else if (input.command === 'mark_new_material_required' && input.conflictKey) {
        const conflict = conflicts.find((item) => item['conflictKey'] === input.conflictKey)
        if (!conflict) throw new DomainRuleViolation('bom_change_conflict_not_found', 'The selected BOM change conflict does not exist')
        if (conflict['code'] !== 'replacement_material_not_found') {
          throw new DomainRuleViolation('new_material_decision_not_available', 'A new material request is allowed only after an available material master returned no governed match')
        }
        const pendingConflict = objectValue(conflict['pendingConflict'])
        const proposed = objectValue(conflict['proposedOperation']) ?? objectValue(pendingConflict?.['proposedOperation'])
        if (!proposed) throw new DomainRuleViolation('bom_change_operation_missing', 'The material conflict does not contain a proposed operation')
        const resolvedOperation = {
          ...proposed,
          requiresNewMaterial: true,
          reviewStatus: pendingConflict ? 'needs_review' : 'accepted',
          matchMode: pendingConflict ? 'new_material_structure_pending' : 'human_new_material_required',
          humanResolution: input.reason
        } as JsonObject
        operations = pendingConflict ? operations : [...operations, resolvedOperation]
        await this.referenceResolution.resolveByHuman(manager, {
          interpretationId: plan.interpretationId,
          clauseId: String(conflict['clauseId']),
          referenceRole: 'replacement_material',
          markNewMaterialRequired: true,
          reason: input.reason,
          scope: input.scope
        })
        conflicts = conflicts.filter((item) => item['conflictKey'] !== input.conflictKey)
        if (pendingConflict) conflicts.push({
          ...pendingConflict,
          conflictKey: `${String(pendingConflict['code'])}:${String(conflict['clauseId'])}:after-new-material`,
          proposedOperation: resolvedOperation,
          referenceRole: String(pendingConflict['code']).startsWith('destination_parent') ? 'destination_parent' : 'source_component'
        })
      } else if (input.conflictKey && input.targetNodeKey) {
        const conflict = conflicts.find((item) => item['conflictKey'] === input.conflictKey)
        if (!conflict) throw new DomainRuleViolation('bom_change_conflict_not_found', 'The selected BOM change conflict does not exist')
        const candidateKeys = Array.isArray(conflict['candidateNodeKeys']) ? conflict['candidateNodeKeys'] : []
        if (!candidateKeys.includes(input.targetNodeKey)) throw new DomainRuleViolation('bom_change_target_invalid', 'The selected node is not a governed conflict candidate')
        const operation = conflict['proposedOperation']
        if (!operation || typeof operation !== 'object' || Array.isArray(operation)) throw new DomainRuleViolation('bom_change_operation_missing', 'The conflict does not contain a proposed operation')
        const operationValue = operation as JsonObject
        const destinationParent = input.command === 'select_destination_parent' || String(conflict['code']).startsWith('destination_parent')
        operations = [...operations, {
          ...operationValue,
          ...(destinationParent ? { parentNodeKey: input.targetNodeKey } : { targetNodeKey: input.targetNodeKey }),
          operationKey: destinationParent && typeof operationValue['targetNodeKey'] === 'string'
            ? String(operationValue['operationKey'])
            : resolvedOperationKey(operationValue, input.targetNodeKey),
          reviewStatus: 'accepted',
          matchMode: 'human_resolved',
          humanResolution: input.reason
        }]
        await this.referenceResolution.resolveByHuman(manager, {
          interpretationId: plan.interpretationId,
          clauseId: String(conflict['clauseId']),
          referenceRole: destinationParent ? 'destination_parent' : 'source_component',
          selectedKey: input.targetNodeKey,
          reason: input.reason,
          scope: input.scope
        })
        conflicts = conflicts.filter((item) => item['conflictKey'] !== input.conflictKey)
      } else if (input.operationKeys?.length && input.decision) {
        const requested = new Set(input.operationKeys)
        const present = new Set(operations.map((item) => String(item['operationKey'])))
        const missing = [...requested].filter((key) => !present.has(key))
        if (missing.length) throw new DomainRuleViolation('bom_change_operation_not_found', `Plan operation '${missing[0]}' was not found`)
        if (input.decision === 'accepted') {
          operations = operations.map((item) => requested.has(String(item['operationKey']))
            ? { ...item, reviewStatus: 'accepted', humanReviewReason: input.reason }
            : item)
        } else {
          const excluded = operations.filter((item) => requested.has(String(item['operationKey'])))
          operations = operations.filter((item) => !requested.has(String(item['operationKey'])))
          excludedClauses = [...excludedClauses, ...excluded.map((item) => ({
            clauseId: item['clauseId'] ?? null,
            operationKey: item['operationKey'] ?? null,
            disposition: 'human_excluded_operation',
            reason: input.reason
          }))]
        }
      } else if (input.excludeClauseId || (input.command === 'exclude_operation' && input.conflictKey)) {
        const excludeClauseId = input.excludeClauseId ?? String(conflicts.find((item) => item['conflictKey'] === input.conflictKey)?.['clauseId'] ?? '')
        const conflict = conflicts.find((item) => item['clauseId'] === excludeClauseId)
        const operation = operations.find((item) => item['clauseId'] === excludeClauseId)
        if (!conflict && !operation) throw new DomainRuleViolation('bom_change_clause_not_found', 'The clause is not present in the current plan')
        operations = operations.filter((item) => item['clauseId'] !== excludeClauseId)
        conflicts = conflicts.filter((item) => item['clauseId'] !== excludeClauseId)
        excludedClauses = [...excludedClauses, { clauseId: excludeClauseId, disposition: 'human_excluded', reason: input.reason }]
      } else {
        throw new DomainRuleViolation('bom_change_plan_update_invalid', 'Choose exactly one conflict resolution, operation review decision or clause exclusion')
      }
      plan.current = false
      plan.status = 'superseded'
      const repository = manager.getRepository(BomChangePlanEntity)
      await repository.save(plan)
      const nextRevision = await repository.count({
        where: scopedWhere<BomChangePlanEntity>(input.scope, { caseId: input.caseId })
      }) + 1
      const currentResolutions = await manager.getRepository(ComponentReferenceResolutionEntity).find({
        where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, { interpretationId: plan.interpretationId, current: true }),
        order: { clauseId: 'ASC', referenceRole: 'ASC', id: 'ASC' }
      })
      const referenceResolutionHash = hashJson(currentResolutions.map((item) => ({
        clauseId: item.clauseId,
        role: item.referenceRole,
        status: item.status,
        selectedNodeKey: item.selectedNodeKey,
        selectedMaterialNo: item.selectedMaterialNo,
        selectedPolicyId: item.selectedPolicyId,
        candidates: item.candidates,
        pbomContentHash: item.pbomContentHash,
        materialSnapshotHash: item.materialSnapshotHash,
        substitutionRulesHash: item.substitutionRulesHash
      })))
      const contentHash = hashJson({
        interpretationId: plan.interpretationId,
        selectedPbomRevisionId: plan.selectedPbomRevisionId,
        selectedPbomContentHash: plan.selectedPbomContentHash,
        superBomContentHash: plan.superBomContentHash,
        referenceResolutionHash,
        materialSnapshotHash: plan.materialSnapshotHash,
        substitutionRulesHash: plan.substitutionRulesHash,
        compilerVersion: plan.compilerVersion,
        operations,
        excludedClauses,
        conflicts
      })
      const nextPlan = await repository.save(repository.create({
        ...scopedColumns(input.scope),
        caseId: plan.caseId,
        revision: nextRevision,
        current: true,
        status: conflicts.length || !operations.length ? 'draft' : 'review_ready',
        interpretationId: plan.interpretationId,
        interpretationHash: plan.interpretationHash,
        pbomSelectionId: plan.pbomSelectionId,
        selectedPbomRevisionId: plan.selectedPbomRevisionId,
        selectedPbomContentHash: plan.selectedPbomContentHash,
        superBomContentHash: plan.superBomContentHash,
        referenceResolutionHash,
        materialSnapshotHash: plan.materialSnapshotHash,
        substitutionRulesHash: plan.substitutionRulesHash,
        compilerVersion: plan.compilerVersion,
        operations,
        excludedClauses,
        conflicts,
        operationCount: operations.length,
        conflictCount: conflicts.length,
        newMaterialCount: operations.filter((operation) => operation['requiresNewMaterial'] === true).length,
        contentHash
      }))
      aggregate.touch()
      const savedCase = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(savedCase, 'BomChangePlan', nextPlan.id, nextPlan.status, [nextPlan.id])
      await this.store.record(manager, {
        caseId: input.caseId,
        eventType: 'BomChangePlanUpdated',
        aggregateType: 'BomChangePlan',
        aggregateId: nextPlan.id,
        idempotencyKey: input.operationId,
        payload: { reason: input.reason, previousPlanId: plan.id, planRevision: nextPlan.revision },
        receipt,
        scope: input.scope
      })
      return receipt
    })
  }

  confirm(input: {
    caseId: string
    planId: string
    expectedPlanRevision: number
    expectedCaseRevision: number
    operationId: string
    reason: string
    scope: LifecycleScope
  }) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, input.operationId, input.scope)
      if (replay) return replay
      const caseEntity = await this.requireSupportedCase(manager, input.caseId, input.scope)
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(input.expectedCaseRevision)
      const plan = await this.requireCurrent(manager, input.caseId, input.scope, input.planId)
      if (plan.revision !== input.expectedPlanRevision) throw new RevisionConflict(input.expectedPlanRevision, plan.revision)
      if (plan.conflictCount > 0) throw new DomainRuleViolation('bom_change_plan_blocked', 'Resolve every plan conflict before confirmation')
      if (plan.operationCount === 0) throw new DomainRuleViolation('no_effective_change', 'A zero-operation plan must use the governed no-change terminal and must not create a Technical BOM')
      if (plan.status !== 'review_ready') throw new DomainRuleViolation('bom_change_plan_not_ready', 'The BOM change plan is not ready for confirmation')
      assertBomChangeOperationsReviewed(plan.operations)
      const interpretation = await manager.getRepository(TechnicalNoticeInterpretationEntity).findOne({
        where: scopedWhere<TechnicalNoticeInterpretationEntity>(input.scope, {
          id: plan.interpretationId,
          caseId: input.caseId,
          current: true,
          status: 'confirmed'
        })
      })
      if (!interpretation) throw new DomainRuleViolation('notice_interpretation_stale', 'The frozen technical-notice interpretation is no longer current')
      const interpretationItems = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
        where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(input.scope, { interpretationId: interpretation.id }),
        order: { kind: 'ASC', itemKey: 'ASC' }
      })
      if (interpretationSnapshotHash(interpretation, interpretationItems) !== plan.interpretationHash) {
        throw new DomainRuleViolation('notice_interpretation_stale', 'The technical-notice parsing snapshot changed after plan compilation')
      }
      if (interpretation.superBomContentHash !== plan.superBomContentHash) {
        throw new DomainRuleViolation('super_bom_context_stale', 'The frozen Super BOM context no longer matches the BOM change plan')
      }
      const selection = await manager.getRepository(PbomSelectionEntity).findOne({
        where: scopedWhere<PbomSelectionEntity>(input.scope, { id: plan.pbomSelectionId, caseId: input.caseId, current: true })
      })
      const root = selection ? await manager.getRepository(PbomRootEntity).findOne({
        where: scopedWhere<PbomRootEntity>(input.scope, { id: selection.rootId })
      }) : undefined
      if (!selection
        || !root
        || selection.rootId !== plan.selectedPbomRevisionId
        || selection.rootContentHash !== plan.selectedPbomContentHash
        || root.contentHash !== plan.selectedPbomContentHash) {
        throw new DomainRuleViolation('pbom_selection_stale', 'The frozen reference PBOM no longer matches the BOM change plan')
      }
      const resolutions = await manager.getRepository(ComponentReferenceResolutionEntity).find({
        where: scopedWhere<ComponentReferenceResolutionEntity>(input.scope, { interpretationId: interpretation.id, current: true }),
        order: { clauseId: 'ASC', referenceRole: 'ASC', id: 'ASC' }
      })
      const resolutionHash = currentReferenceResolutionHash(resolutions)
      if (plan.referenceResolutionHash && resolutionHash !== plan.referenceResolutionHash) {
        throw new DomainRuleViolation('reference_resolution_stale', 'Component or material reference resolutions changed after plan compilation')
      }
      if (resolutions.some((item) => item.pbomContentHash !== plan.selectedPbomContentHash)) {
        throw new DomainRuleViolation('reference_resolution_stale', 'A component reference resolution no longer matches the frozen PBOM')
      }
      plan.status = 'confirmed'
      plan.confirmedAt = new Date()
      plan.confirmedById = input.scope.userId
      plan.confirmationReason = input.reason
      await manager.getRepository(BomChangePlanEntity).save(plan)
      aggregate.touch()
      const savedCase = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(savedCase, 'BomChangePlan', plan.id, plan.status, [plan.id])
      receipt.nextAction = 'Materialize a Technical BOM draft deterministically from this confirmed plan.'
      await this.store.record(manager, {
        caseId: input.caseId,
        eventType: 'BomChangePlanConfirmed',
        aggregateType: 'BomChangePlan',
        aggregateId: plan.id,
        idempotencyKey: input.operationId,
        payload: { reason: input.reason, contentHash: plan.contentHash },
        receipt,
        scope: input.scope
      })
      return receipt
    })
  }

  private async requireSupportedCase(manager: EntityManager, caseId: string, scope: LifecycleScope) {
    const entity = await this.store.requireCase(manager, caseId, scope)
    if (entity.flowTemplateKey !== 'technical_notice_bom_change' || entity.flowTemplateVersion < 5) {
      throw new DomainRuleViolation('flow_node_not_available', 'BOM change plans require the current technical-notice review flow')
    }
    return entity
  }

  private async requireCurrent(manager: EntityManager, caseId: string, scope: LifecycleScope, planId?: string) {
    const plan = await manager.getRepository(BomChangePlanEntity).findOne({
      where: scopedWhere<BomChangePlanEntity>(scope, { caseId, current: true, ...(planId ? { id: planId } : {}) }),
      order: { revision: 'DESC' }
    })
    if (!plan) throw new DomainRuleViolation('bom_change_plan_not_found', 'Current BOM change plan was not found')
    return plan
  }
}

export function currentReferenceResolutionHash(resolutions: ComponentReferenceResolutionEntity[]) {
  return hashJson(resolutions.map((item) => ({
    clauseId: item.clauseId,
    role: item.referenceRole,
    status: item.status,
    selectedNodeKey: item.selectedNodeKey,
    selectedMaterialNo: item.selectedMaterialNo,
    selectedPolicyId: item.selectedPolicyId,
    candidates: item.candidates,
    pbomContentHash: item.pbomContentHash,
    materialSnapshotHash: item.materialSnapshotHash,
    substitutionRulesHash: item.substitutionRulesHash
  })))
}

export function compileClause(
  clause: TechnicalNoticeClausePayload,
  evidence: JsonObject[],
  nodes: PbomNodeEntity[],
  rootFeatures: PbomFeatureValueEntity[],
  interpretation: TechnicalNoticeInterpretationEntity
): { operation?: JsonObject; operations?: JsonObject[]; conflict?: JsonObject; conflicts?: JsonObject[]; excludedClause?: JsonObject } {
  const change = parseTechnicalNoticeChangeIntent(clause)
  const feature = change.featureKey
    ? interpretation.contractSnapshot.featureContracts.find((candidate) => candidate.featureKey === change.featureKey)
    : undefined
  if (change.operationType === 'update_root_attribute') {
    if (change.featureKey && !feature) return conflict('unmapped_feature', change, [], undefined, evidence)
    if (!feature || feature.ownerKind !== 'root') return conflict('feature_owner_mismatch', change, [], undefined, evidence)
    const proposed = operation(change, undefined, evidence, false, undefined, nodes, 'root')
    const current = rootFeatures.find((value) => value.featureKey === change.featureKey)?.normalizedValue
    if (change.oldValue !== undefined && !sameJsonValue(current, change.oldValue)) {
      return conflict('old_value_mismatch', change, [], proposed, evidence, current)
    }
    return { operation: proposed }
  }
  const sourceReference = change.sourceComponent
  const targetCandidates = sourceReference ? matchNodesByHints(nodes, sourceReference) : []
  if (change.operationType === 'add_component') {
    const installed = replacementMaterialNodes(nodes, change)
    if (installed.length) return alreadySatisfied(change, installed, evidence)
    const parentReference = change.destinationParent!
    const parentCandidates = matchNodesByHints(nodes, parentReference)
    const selectedParents = parentReference.applyToAllMatches ? parentCandidates : parentCandidates.slice(0, 1)
    if (!parentCandidates.length || (!parentReference.applyToAllMatches && parentCandidates.length !== 1)) {
      const proposed = parentCandidates.length
        ? operation(change, undefined, evidence, !change.replacementMaterial?.materialNumber, undefined, nodes, 'ambiguous')
        : undefined
      return conflict(parentCandidates.length ? 'destination_parent_ambiguous' : 'destination_parent_not_found', change, parentCandidates, proposed, evidence)
    }
    const additions = selectedParents.map((parent) => operation(
      change,
      undefined,
      evidence,
      !change.replacementMaterial?.materialNumber,
      parent.nodeKey,
      nodes,
      parentReference.applyToAllMatches ? 'scope_all' : 'hierarchy_exact'
    ))
    return additions.length === 1 ? { operation: additions[0] } : { operations: additions }
  }
  if (change.operationType === 'replace_component') {
    const installed = replacementMaterialNodes(nodes, change)
    if (installed.length) return alreadySatisfied(change, installed, evidence)
  }
  if (change.operationType === 'update_component_attribute' && change.featureKey && !feature) {
    return conflict('unmapped_feature', change, targetCandidates, undefined, evidence)
  }
  if (targetCandidates.length !== 1) {
    if (sourceReference?.applyToAllMatches && targetCandidates.length > 0) {
      if (change.operationType === 'update_component_attribute' && (!feature || feature.ownerKind === 'root')) {
        return conflict('feature_owner_mismatch', change, targetCandidates, undefined, evidence)
      }
      if (change.operationType === 'move_component') {
        return conflict('scope_move_not_supported', change, targetCandidates, undefined, evidence)
      }
      const mismatched = change.oldValue === undefined
        ? []
        : targetCandidates.filter((target) => !sameJsonValue(currentValueForClause(change, target), change.oldValue))
      if (mismatched.length) {
        return conflict(
          'old_value_mismatch',
          change,
          mismatched,
          undefined,
          evidence,
          mismatched.map((target) => ({ nodeKey: target.nodeKey, value: toNullableJsonValue(currentValueForClause(change, target)) }))
        )
      }
      const expanded = targetCandidates.map((target) => operation(
        change,
        target.nodeKey,
        evidence,
        change.operationType === 'replace_component' && !change.replacementMaterial?.materialNumber,
        undefined,
        nodes,
        'scope_all'
      ))
      return { operations: expanded }
    }
    const proposed = targetCandidates.length
      ? operation(change, undefined, evidence, change.operationType === 'replace_component' && !change.replacementMaterial?.materialNumber, undefined, nodes, 'ambiguous')
      : undefined
    return conflict(targetCandidates.length ? 'source_component_ambiguous' : 'source_component_not_found', change, targetCandidates, proposed, evidence)
  }
  if (change.operationType === 'update_component_attribute' && (!feature || feature.ownerKind === 'root')) {
    return conflict('feature_owner_mismatch', change, targetCandidates, undefined, evidence)
  }
  const requiresNewMaterial = change.operationType === 'replace_component' && !change.replacementMaterial?.materialNumber
  const target = targetCandidates[0]
  let parentNodeKey: string | undefined
  if (change.operationType === 'move_component') {
    const parentCandidates = matchNodesByHints(nodes, change.destinationParent!)
    if (parentCandidates.length !== 1) {
      const proposed = parentCandidates.length
        ? operation(change, target.nodeKey, evidence, requiresNewMaterial, undefined, nodes, 'destination_ambiguous')
        : undefined
      return conflict(parentCandidates.length ? 'destination_parent_ambiguous' : 'destination_parent_not_found', change, parentCandidates, proposed, evidence)
    }
    parentNodeKey = parentCandidates[0].nodeKey
  }
  const proposed = operation(change, target.nodeKey, evidence, requiresNewMaterial, parentNodeKey, nodes, 'hierarchy_exact')
  const current = currentValueForClause(change, target)
  if (change.oldValue !== undefined && !sameJsonValue(current, change.oldValue)) {
    return conflict('old_value_mismatch', change, [target], proposed, evidence, current)
  }
  return { operation: proposed }
}

/** Finds an explicitly identified replacement that is already present in the selected PBOM. */
function replacementMaterialNodes(nodes: PbomNodeEntity[], clause: TechnicalNoticeChangeIntent) {
  const materialNumber = clause.replacementMaterial?.materialNumber
  return materialNumber ? matchNodes(nodes, materialNumber) : []
}

/** Preserves an already-applied source clause in audit without creating a duplicate BOM mutation. */
function alreadySatisfied(
  clause: TechnicalNoticeChangeIntent,
  candidates: PbomNodeEntity[],
  evidence: JsonObject[]
): { excludedClause: JsonObject } {
  return {
    excludedClause: {
      clauseId: clause.clauseId!,
      disposition: 'already_satisfied',
      reason: 'The explicitly identified replacement material is already present in the selected PBOM revision.',
      matchedNodeKeys: candidates.map((candidate) => candidate.nodeKey),
      payload: toJsonObject(clause),
      evidence
    }
  }
}

function operation(
  clause: TechnicalNoticeChangeIntent,
  targetNodeKey: string | undefined,
  evidence: JsonObject[],
  requiresNewMaterial: boolean,
  parentNodeKey?: string,
  nodes: PbomNodeEntity[] = [],
  matchMode = 'exact'
): JsonObject {
  const targetPath = targetNodeKey ? nodePath(nodes, targetNodeKey) : parentNodeKey ? nodePath(nodes, parentNodeKey) : []
  const operationTarget = targetNodeKey ?? parentNodeKey ?? 'root'
  return {
    operationKey: `op:${clause.clauseId}:${operationTarget}`,
    clauseId: clause.clauseId!,
    sourceClauseId: clause.clauseId!,
    type: clause.operationType,
    ...(targetNodeKey ? { targetNodeKey } : {}),
    ...(parentNodeKey ? { parentNodeKey } : {}),
    ...(clause.featureKey ? { featureKey: clause.featureKey } : {}),
    ...(clause.oldValue !== undefined ? { oldValue: clause.oldValue } : {}),
    ...(clause.newValue !== undefined ? { newValue: clause.newValue } : {}),
    ...(clause.quantity !== undefined ? { quantity: clause.quantity } : {}),
    ...(clause.unit ? { unit: clause.unit } : {}),
    ...(clause.replacementMaterial ? { replacementMaterial: toJsonObject(clause.replacementMaterial) } : {}),
    ...(clause.sourceComponent ? { sourceComponent: toJsonObject(clause.sourceComponent) } : {}),
    ...(clause.destinationParent ? { destinationParent: toJsonObject(clause.destinationParent) } : {}),
    targetPath,
    matchMode,
    reviewStatus: 'auto_validated',
    requiresNewMaterial,
    evidence
  }
}

function conflict(
  code: string,
  clause: TechnicalNoticeChangeIntent,
  candidates: PbomNodeEntity[],
  proposedOperation: JsonObject | undefined,
  evidence: JsonObject[],
  actualValue?: unknown
): { conflict: JsonObject } {
  return {
    conflict: {
      conflictKey: `${code}:${clause.clauseId}`,
      code,
      clauseId: clause.clauseId!,
      candidateNodeKeys: candidates.map((candidate) => candidate.nodeKey),
      ...(clause.sourceComponent ? { sourceComponent: toJsonObject(clause.sourceComponent) } : {}),
      ...(clause.destinationParent ? { destinationParent: toJsonObject(clause.destinationParent) } : {}),
      ...(clause.replacementMaterial ? { replacementMaterial: toJsonObject(clause.replacementMaterial) } : {}),
      ...(proposedOperation ? { proposedOperation } : {}),
      ...(actualValue !== undefined ? { expectedOldValue: clause.oldValue ?? null, actualValue: toJsonValue(actualValue) } : {}),
      evidence
    }
  }
}

function currentValueForClause(clause: TechnicalNoticeChangeIntent, node: PbomNodeEntity): unknown {
  switch (clause.operationType) {
    case 'update_quantity': return node.quantity
    case 'update_component_attribute': return clause.featureKey ? node.attributes[clause.featureKey] : undefined
    case 'replace_component':
    case 'remove_component': return node.itemNumber
    case 'move_component': return node.parentNodeKey ?? null
    default: return undefined
  }
}

function sameJsonValue(left: unknown, right: unknown) {
  return stableJson(normalizeComparable(left)) === stableJson(normalizeComparable(right))
}

function normalizeComparable(value: unknown): unknown {
  if (typeof value === 'string') return value.trim().toUpperCase().replace(/\s+/g, '')
  if (typeof value === 'number') return Number(value)
  return value
}

/** Returns explainable PBOM candidates while preserving the original code in the operation payload. */
export function matchNodes(nodes: PbomNodeEntity[], materialNumber?: string, componentRole?: string, nodeType?: string) {
  if (!materialNumber && !componentRole && !nodeType) return []
  const materialKeys = materialNumber ? normalizeMaterialCandidates(materialNumber) : undefined
  return nodes.filter((node) => {
    const nodeMaterialKeys = normalizeMaterialCandidates(node.itemNumber)
    const materialMatches = !materialKeys || [...materialKeys].some((key) => nodeMaterialKeys.has(key))
    const role = stringAttribute(node.attributes, 'role') ?? stringAttribute(node.attributes, 'nodeRole')
    const type = stringAttribute(node.attributes, 'nodeType')
    return materialMatches
      && (!componentRole || normalizeText(role) === normalizeText(componentRole))
      && (!nodeType || normalizeText(type) === normalizeText(nodeType))
  })
}

/** Narrows a component target with direct-parent and governed ancestor context. */
export function matchNodesByHints(nodes: PbomNodeEntity[], hints: ComponentReferenceIntent) {
  const byKey = new Map(nodes.map((node) => [node.nodeKey, node]))
  return matchNodes(nodes, hints.materialNumber, hints.componentRole, hints.nodeType).filter((node) => {
    const parent = node.parentNodeKey ? byKey.get(node.parentNodeKey) : undefined
    if (hints.parentMaterialNumber && (!parent || !materialMatches(parent.itemNumber, hints.parentMaterialNumber))) return false
    if (hints.parentComponentRole) {
      const parentRole = parent ? stringAttribute(parent.attributes, 'role') ?? stringAttribute(parent.attributes, 'nodeRole') : undefined
      if (normalizeText(parentRole) !== normalizeText(hints.parentComponentRole)) return false
    }
    if (hints.ancestorMaterialNumbers?.length) {
      const ancestorMaterials = ancestorNodes(nodes, node.nodeKey).map((ancestor) => ancestor.itemNumber)
      if (!hints.ancestorMaterialNumbers.every((material) => ancestorMaterials.some((candidate) => materialMatches(candidate, material)))) return false
    }
    return true
  })
}

function ancestorNodes(nodes: PbomNodeEntity[], nodeKey: string) {
  const byKey = new Map(nodes.map((node) => [node.nodeKey, node]))
  const ancestors: PbomNodeEntity[] = []
  let current = byKey.get(nodeKey)
  const visited = new Set<string>()
  while (current?.parentNodeKey && !visited.has(current.parentNodeKey)) {
    visited.add(current.parentNodeKey)
    const parent = byKey.get(current.parentNodeKey)
    if (!parent) break
    ancestors.unshift(parent)
    current = parent
  }
  return ancestors
}

function nodePath(nodes: PbomNodeEntity[], nodeKey: string): JsonObject[] {
  const byKey = new Map(nodes.map((node) => [node.nodeKey, node]))
  const target = byKey.get(nodeKey)
  return [...ancestorNodes(nodes, nodeKey), ...(target ? [target] : [])].map((node) => ({
    nodeKey: node.nodeKey,
    materialNumber: node.itemNumber,
    name: node.name,
    level: node.level
  }))
}

function materialMatches(candidate: string, expected: string) {
  const candidateKeys = normalizeMaterialCandidates(candidate)
  return [...normalizeMaterialCandidates(expected)].some((key) => candidateKeys.has(key))
}

export function detectDuplicateOperationConflicts(operations: JsonObject[]) {
  const groups = new Map<string, JsonObject[]>()
  for (const operation of operations) {
    const signature = operationTargetSignature(operation)
    const group = groups.get(signature) ?? []
    group.push(operation)
    groups.set(signature, group)
  }
  return [...groups.entries()].filter(([, group]) => group.length > 1).map(([signature, group]) => ({
    conflictKey: `duplicate_target_operation:${hashJson({ signature, operationKeys: group.map((item) => item['operationKey']) }).slice(0, 20)}`,
    code: 'duplicate_target_operation',
    clauseId: String(group[0]['clauseId'] ?? ''),
    operationKeys: group.map((item) => String(item['operationKey'])),
    candidateNodeKeys: [...new Set(group.map((item) => String(item['targetNodeKey'] ?? item['parentNodeKey'] ?? '')).filter(Boolean))],
    proposedOperation: group[0],
    message: 'Multiple source clauses produce operations for the same PBOM target and property; resolve the duplicated intent before confirmation.'
  }))
}

export function assertBomChangeOperationsReviewed(operations: JsonObject[]) {
  const pendingReview = operations.filter((operation) => !['auto_validated', 'accepted'].includes(String(operation['reviewStatus'])))
  if (pendingReview.length) {
    throw new DomainRuleViolation('bom_change_plan_review_incomplete', `Review every effective BOM operation before confirmation; ${pendingReview.length} operation(s) remain pending`)
  }
}

/** Hashes the complete frozen interpretation, including raw clauses and evidence. */
export function interpretationSnapshotHash(
  interpretation: TechnicalNoticeInterpretationEntity,
  items: TechnicalNoticeInterpretationItemEntity[]
) {
  return hashJson({
    interpretationId: interpretation.id,
    revision: interpretation.revision,
    contractSnapshotHash: interpretation.contractSnapshotHash,
    superBomContentHash: interpretation.superBomContentHash,
    sourceDocumentIds: interpretation.sourceDocumentIds,
    items: items.map((item) => ({
      kind: item.kind,
      itemKey: item.itemKey,
      payload: item.payload,
      evidence: item.evidence,
      reviewStatus: item.reviewStatus,
      revision: item.revision
    }))
  })
}

function operationTargetSignature(operation: JsonObject) {
  const type = String(operation['type'] ?? '')
  const target = String(operation['targetNodeKey'] ?? operation['parentNodeKey'] ?? 'root')
  if (type === 'update_component_attribute' || type === 'update_root_attribute') return `${target}:attribute:${String(operation['featureKey'] ?? '')}`
  if (type === 'update_quantity') return `${target}:quantity`
  if (type === 'move_component') return `${target}:parent`
  if (type === 'remove_component' || type === 'replace_component') return `${target}:structural`
  if (type === 'add_component') {
    const replacement = operation['replacementMaterial'] && typeof operation['replacementMaterial'] === 'object' && !Array.isArray(operation['replacementMaterial'])
      ? operation['replacementMaterial'] as JsonObject
      : {}
    return `${target}:add:${String(replacement['materialNumber'] ?? replacement['materialName'] ?? '')}`
  }
  return `${target}:${type}`
}

function resolvedOperationKey(operation: JsonObject, targetNodeKey: string) {
  return `op:${String(operation['clauseId'] ?? 'resolved')}:${targetNodeKey}`
}

function stringArray(value: JsonValue | undefined) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function objectValue(value: unknown): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined
}

/** Generates normalization candidates without silently replacing the source value. */
export function normalizeMaterialCandidates(value: string): Set<string> {
  const canonical = value.trim().toUpperCase().replace(/\s+/g, '')
  const candidates = new Set([canonical])
  let current = canonical
  if (/-R$/.test(current)) {
    current = current.replace(/-R$/, '')
    candidates.add(current)
  }
  if (/\d[A-Z]$/.test(current)) {
    current = current.replace(/([0-9])[A-Z]$/, '$1')
    candidates.add(current)
  }
  return candidates
}

function stringAttribute(value: JsonObject, key: string) {
  return typeof value[key] === 'string' ? value[key] as string : undefined
}

function normalizeText(value?: string) {
  return value?.trim().toLowerCase().replace(/[\s_./-]+/g, '') ?? ''
}

function hashJson(value: unknown) {
  return createHash('sha256').update(stableJson(value)).digest('hex')
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`
}

function planDto(plan: BomChangePlanEntity) {
  return {
    id: plan.id,
    caseId: plan.caseId,
    revision: plan.revision,
    status: plan.status,
    interpretationId: plan.interpretationId,
    pbomSelectionId: plan.pbomSelectionId,
    selectedPbomRevisionId: plan.selectedPbomRevisionId,
    selectedPbomContentHash: plan.selectedPbomContentHash,
    superBomContentHash: plan.superBomContentHash,
    referenceResolutionHash: plan.referenceResolutionHash ?? null,
    materialSnapshotHash: plan.materialSnapshotHash ?? null,
    substitutionRulesHash: plan.substitutionRulesHash ?? null,
    compilerVersion: plan.compilerVersion,
    operationCount: plan.operationCount,
    pendingReviewCount: plan.operations.filter((operation) => !['auto_validated', 'accepted'].includes(String(operation['reviewStatus']))).length,
    autoValidatedOperationCount: plan.operations.filter((operation) => operation['reviewStatus'] === 'auto_validated').length,
    acceptedOperationCount: plan.operations.filter((operation) => operation['reviewStatus'] === 'accepted').length,
    conflictCount: plan.conflictCount,
    newMaterialCount: plan.newMaterialCount,
    excludedClauseCount: plan.excludedClauses.length,
    excludedClauses: plan.excludedClauses,
    conflicts: plan.conflicts,
    contentHash: plan.contentHash,
    confirmedAt: plan.confirmedAt?.toISOString(),
    technicalBomId: plan.technicalBomId ?? null
  }
}

function encodeCursor(offset: number) {
  return Buffer.from(String(offset), 'utf8').toString('base64url')
}

function decodeCursor(cursor?: string) {
  if (!cursor) return 0
  const value = Number(Buffer.from(cursor, 'base64url').toString('utf8'))
  if (!Number.isSafeInteger(value) || value < 0) throw new DomainRuleViolation('invalid_cursor', 'The BOM change-plan cursor is invalid')
  return value
}

function toJsonObject(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}

function toJsonValue(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

function toNullableJsonValue(value: unknown): JsonValue {
  return value === undefined ? null : toJsonValue(value)
}
