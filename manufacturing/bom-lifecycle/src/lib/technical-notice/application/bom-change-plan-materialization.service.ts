import { Injectable } from '@nestjs/common'
import type { EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import type { JsonObject, LifecycleScope, OperationReceipt } from '../../domain/types'
import {
  MaterialCreationRequestEntity,
  PbomNodeEntity,
  PbomRootEntity,
  PbomSelectionEntity,
  TechnicalBomLineEntity,
  TechnicalBomRevisionEntity
} from '../../infrastructure/entities'
import { LifecycleStore } from '../../application/core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import {
  BomChangePlanEntity,
  ComponentReferenceResolutionEntity,
  TechnicalNoticeInterpretationEntity,
  TechnicalNoticeInterpretationItemEntity
} from '../infrastructure/technical-notice.entities'
import { currentReferenceResolutionHash, detectDuplicateOperationConflicts, interpretationSnapshotHash } from './bom-change-plan.service'

export interface MaterializeBomChangePlanCommand {
  caseId: string
  planId: string
  expectedPlanRevision: number
  expectedCaseRevision: number
  operationId: string
  changeSummary: string
  scope: LifecycleScope
}

/** Deterministically applies a confirmed BOM change plan to its frozen PBOM revision. */
@Injectable()
export class BomChangePlanMaterializationService {
  constructor(private readonly store: LifecycleStore) {}

  materialize(command: MaterializeBomChangePlanCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.operationId, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'create_technical_bom_from_plan')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedCaseRevision)
      if (caseEntity.flowTemplateKey !== 'technical_notice_bom_change' || caseEntity.flowTemplateVersion < 5) {
        throw new DomainRuleViolation('flow_node_not_available', 'BOM change-plan materialization requires the current technical-notice review flow')
      }
      if (caseEntity.technicalBomId) throw new DomainRuleViolation('technical_bom_already_exists', 'This Case already has a current Technical BOM')
      const plan = await manager.getRepository(BomChangePlanEntity).findOne({
        where: scopedWhere<BomChangePlanEntity>(command.scope, { id: command.planId, caseId: command.caseId, current: true })
      })
      if (!plan || plan.revision !== command.expectedPlanRevision) {
        throw new DomainRuleViolation('bom_change_plan_stale', 'The requested BOM change-plan revision is not current')
      }
      if (plan.status !== 'confirmed' || plan.conflictCount > 0 || plan.operationCount === 0) {
        throw new DomainRuleViolation('bom_change_plan_not_confirmed', 'A non-empty, conflict-free confirmed BOM change plan is required')
      }
      const interpretation = await manager.getRepository(TechnicalNoticeInterpretationEntity).findOne({
        where: scopedWhere<TechnicalNoticeInterpretationEntity>(command.scope, { id: plan.interpretationId, caseId: command.caseId })
      })
      if (!interpretation) {
        throw new DomainRuleViolation('notice_interpretation_stale', 'The plan no longer matches its frozen technical-notice interpretation')
      }
      const interpretationItems = await manager.getRepository(TechnicalNoticeInterpretationItemEntity).find({
        where: scopedWhere<TechnicalNoticeInterpretationItemEntity>(command.scope, { interpretationId: interpretation.id }),
        order: { kind: 'ASC', itemKey: 'ASC' }
      })
      if (interpretationSnapshotHash(interpretation, interpretationItems) !== plan.interpretationHash) {
        throw new DomainRuleViolation('notice_interpretation_stale', 'The plan no longer matches its frozen technical-notice parsing snapshot')
      }
      if (interpretation.superBomContentHash !== plan.superBomContentHash) {
        throw new DomainRuleViolation('super_bom_context_stale', 'The plan no longer matches its frozen Super BOM context')
      }
      const referenceResolutions = await manager.getRepository(ComponentReferenceResolutionEntity).find({
        where: scopedWhere<ComponentReferenceResolutionEntity>(command.scope, { interpretationId: interpretation.id, current: true }),
        order: { clauseId: 'ASC', referenceRole: 'ASC', id: 'ASC' }
      })
      if (plan.referenceResolutionHash && currentReferenceResolutionHash(referenceResolutions) !== plan.referenceResolutionHash) {
        throw new DomainRuleViolation('reference_resolution_stale', 'Component or material reference resolutions changed after plan confirmation')
      }
      if (referenceResolutions.some((item) => item.pbomContentHash !== plan.selectedPbomContentHash)) {
        throw new DomainRuleViolation('reference_resolution_stale', 'A component or material resolution no longer matches the frozen PBOM')
      }
      const selection = await manager.getRepository(PbomSelectionEntity).findOne({
        where: scopedWhere<PbomSelectionEntity>(command.scope, { id: plan.pbomSelectionId, caseId: command.caseId, current: true })
      })
      if (!selection || selection.rootId !== plan.selectedPbomRevisionId || selection.rootContentHash !== plan.selectedPbomContentHash) {
        throw new DomainRuleViolation('pbom_selection_stale', 'The plan no longer matches its immutable selected PBOM revision')
      }
      const root = await manager.getRepository(PbomRootEntity).findOne({
        where: scopedWhere<PbomRootEntity>(command.scope, { id: selection.rootId })
      })
      if (!root || root.contentHash !== plan.selectedPbomContentHash) {
        throw new DomainRuleViolation('pbom_selection_stale', 'The frozen PBOM root content changed after plan confirmation')
      }
      const nodes = await manager.getRepository(PbomNodeEntity).find({
        where: scopedWhere<PbomNodeEntity>(command.scope, { rootId: selection.rootId }),
        order: { sortIndex: 'ASC', level: 'ASC', nodeKey: 'ASC' }
      })
      if (plan.operations.some((operation) => !['auto_validated', 'accepted'].includes(String(operation['reviewStatus'])))) {
        throw new DomainRuleViolation('bom_change_plan_review_incomplete', 'Technical BOM materialization requires every effective plan operation to be auto-validated or explicitly accepted')
      }
      if (detectDuplicateOperationConflicts(plan.operations).length) {
        throw new DomainRuleViolation('bom_change_plan_duplicate_operations', 'Confirmed plan contains duplicate operations for the same PBOM target and property')
      }
      const operations = plan.operations.map(parseOperation)
      validatePlanTargets(operations, nodes)
      const revision = await manager.getRepository(TechnicalBomRevisionEntity).count({
        where: scopedWhere<TechnicalBomRevisionEntity>(command.scope, { caseId: command.caseId })
      }) + 1
      const bomRepository = manager.getRepository(TechnicalBomRevisionEntity)
      const bom = await bomRepository.save(bomRepository.create({
        ...scopedColumns(command.scope),
        caseId: command.caseId,
        baselineId: caseEntity.baselineId ?? interpretation.id,
        bomChangePlanId: plan.id,
        technicalNoticeInterpretationId: interpretation.id,
        pbomSelectionId: selection.id,
        pbomRootId: selection.rootId,
        revision,
        status: 'draft',
        changeSummary: command.changeSummary,
        validationIssues: []
      }))
      const lineRepository = manager.getRepository(TechnicalBomLineEntity)
      const rootNode = nodes.find((node) => !node.parentNodeKey) ?? nodes[0]
      const createdIds: string[] = []
      for (const node of nodes) {
        const relevant = operations.filter((operation) => operation.targetNodeKey === node.nodeKey)
        const remove = relevant.find((operation) => operation.type === 'remove_component')
        const replace = relevant.find((operation) => operation.type === 'replace_component')
        const quantity = relevant.find((operation) => operation.type === 'update_quantity')
        const move = relevant.find((operation) => operation.type === 'move_component')
        const componentAttributes = Object.fromEntries(relevant
          .filter((operation) => operation.type === 'update_component_attribute' && operation.featureKey)
          .map((operation) => [operation.featureKey!, {
            value: operation.newValue ?? null,
            operationKey: operation.operationKey,
            clauseId: operation.clauseId
          }]))
        const rootAttributes = node.id === rootNode?.id
          ? Object.fromEntries(operations
              .filter((operation) => operation.type === 'update_root_attribute' && operation.featureKey)
              .map((operation) => [operation.featureKey!, {
                value: operation.newValue ?? null,
                operationKey: operation.operationKey,
                clauseId: operation.clauseId
              }]))
          : {}
        const replacement = replace?.replacement
        const materialNo = replacement?.materialNumber ?? (replace ? undefined : node.itemNumber)
        const materialName = replacement?.materialName ?? node.name
        const line = await lineRepository.save(lineRepository.create({
          ...scopedColumns(command.scope),
          caseId: command.caseId,
          technicalBomId: bom.id,
          lineKey: node.nodeKey,
          parentLineKey: move?.parentNodeKey ?? node.parentNodeKey,
          level: move?.parentNodeKey ? projectedLevel(nodes, move.parentNodeKey) : node.level,
          componentRole: attributeString(node.attributes, 'role') ?? attributeString(node.attributes, 'nodeRole'),
          materialNo,
          materialName,
          materialReferenceStatus: replace && !materialNo ? 'placeholder' : 'formal',
          quantity: numericValue(quantity?.newValue) ?? quantity?.quantity ?? node.quantity,
          unit: quantity?.unit ?? node.unit,
          status: remove ? 'excluded' : 'active',
          featureSnapshot: {
            sourceMode: 'bom_change_plan',
            bomChangePlanId: plan.id,
            pbomNodeId: node.id,
            operations: relevant.map(operationAudit),
            ...(Object.keys(componentAttributes).length ? { appliedAttributes: componentAttributes } : {}),
            ...(Object.keys(rootAttributes).length ? { technicalAttributes: rootAttributes } : {})
          }
        }))
        createdIds.push(line.id)
        if (replace && !materialNo) {
          const request = await createMaterialRequest(manager, command.scope, command.caseId, bom.id, line.lineKey, materialName, replace)
          createdIds.push(request.id)
        }
      }
      for (const operation of operations.filter((item) => item.type === 'add_component')) {
        const replacement = operation.replacement
        const materialNo = replacement?.materialNumber
        const lineKey = `plan:${operation.operationKey}`
        const materialName = replacement?.materialName ?? operation.componentRole ?? 'New component'
        const line = await lineRepository.save(lineRepository.create({
          ...scopedColumns(command.scope),
          caseId: command.caseId,
          technicalBomId: bom.id,
          lineKey,
          parentLineKey: operation.parentNodeKey,
          level: projectedLevel(nodes, operation.parentNodeKey),
          componentRole: operation.componentRole,
          materialNo,
          materialName,
          materialReferenceStatus: materialNo ? 'formal' : 'placeholder',
          quantity: operation.quantity ?? 1,
          unit: operation.unit ?? 'EA',
          status: 'active',
          featureSnapshot: { sourceMode: 'bom_change_plan', bomChangePlanId: plan.id, operation: operationAudit(operation) }
        }))
        createdIds.push(line.id)
        if (!materialNo) {
          const request = await createMaterialRequest(manager, command.scope, command.caseId, bom.id, lineKey, materialName, operation)
          createdIds.push(request.id)
        }
      }
      plan.status = 'materialized'
      plan.technicalBomId = bom.id
      await manager.getRepository(BomChangePlanEntity).save(plan)
      aggregate.bind('technicalBomId', bom.id, { technicalBomRevision: bom.revision })
      aggregate.transition('bom_engineering')
      const savedCase = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(savedCase, 'TechnicalBom', bom.id, bom.status, [bom.id, ...createdIds])
      await this.store.record(manager, {
        caseId: command.caseId,
        eventType: 'TechnicalBomCreatedFromChangePlan',
        aggregateType: 'TechnicalBom',
        aggregateId: bom.id,
        idempotencyKey: command.operationId,
        payload: { bomChangePlanId: plan.id, planContentHash: plan.contentHash, operationCount: plan.operationCount },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }
}

interface PlanOperation {
  operationKey: string
  clauseId: string
  type: 'add_component' | 'remove_component' | 'replace_component' | 'update_quantity' | 'update_component_attribute' | 'update_root_attribute' | 'move_component'
  targetNodeKey?: string
  parentNodeKey?: string
  featureKey?: string
  newValue?: unknown
  quantity?: number
  unit?: string
  replacement?: { materialNumber?: string; materialName?: string }
  componentRole?: string
  evidence?: unknown[]
  reviewStatus: 'auto_validated' | 'accepted'
}

function parseOperation(value: JsonObject): PlanOperation {
  const type = value['type']
  const operationKey = value['operationKey']
  const clauseId = value['clauseId']
  const allowed = new Set(['add_component', 'remove_component', 'replace_component', 'update_quantity', 'update_component_attribute', 'update_root_attribute', 'move_component'])
  if (typeof operationKey !== 'string' || typeof clauseId !== 'string' || typeof type !== 'string' || !allowed.has(type) || !['auto_validated', 'accepted'].includes(String(value['reviewStatus']))) {
    throw new DomainRuleViolation('bom_change_operation_invalid', 'Confirmed plan contains an invalid operation contract')
  }
  const replacementValue = value['replacementMaterial']
  const replacement = replacementValue && typeof replacementValue === 'object' && !Array.isArray(replacementValue)
    ? {
        ...(typeof replacementValue['materialNumber'] === 'string' ? { materialNumber: replacementValue['materialNumber'] } : {}),
        ...(typeof replacementValue['materialName'] === 'string' ? { materialName: replacementValue['materialName'] } : {})
      }
    : undefined
  const componentRole = replacementValue && typeof replacementValue === 'object' && !Array.isArray(replacementValue)
    && typeof replacementValue['componentRole'] === 'string'
    ? replacementValue['componentRole']
    : undefined
  return {
    operationKey,
    clauseId,
    type: type as PlanOperation['type'],
    ...(typeof value['targetNodeKey'] === 'string' ? { targetNodeKey: value['targetNodeKey'] } : {}),
    ...(typeof value['parentNodeKey'] === 'string' ? { parentNodeKey: value['parentNodeKey'] } : {}),
    ...(typeof value['featureKey'] === 'string' ? { featureKey: value['featureKey'] } : {}),
    ...(value['newValue'] !== undefined ? { newValue: value['newValue'] } : {}),
    ...(typeof value['quantity'] === 'number' ? { quantity: value['quantity'] } : {}),
    ...(typeof value['unit'] === 'string' ? { unit: value['unit'] } : {}),
    ...(replacement ? { replacement } : {}),
    ...(componentRole ? { componentRole } : {}),
    ...(Array.isArray(value['evidence']) ? { evidence: value['evidence'] } : {}),
    reviewStatus: value['reviewStatus'] as PlanOperation['reviewStatus']
  }
}

function validatePlanTargets(operations: PlanOperation[], nodes: PbomNodeEntity[]) {
  const nodeKeys = new Set(nodes.map((node) => node.nodeKey))
  for (const operation of operations) {
    if (!['add_component', 'update_root_attribute'].includes(operation.type) && (!operation.targetNodeKey || !nodeKeys.has(operation.targetNodeKey))) {
      throw new DomainRuleViolation('bom_change_target_invalid', `Operation '${operation.operationKey}' has no unique PBOM target`)
    }
    if ((operation.type === 'add_component' || operation.type === 'move_component') && (!operation.parentNodeKey || !nodeKeys.has(operation.parentNodeKey))) {
      throw new DomainRuleViolation('bom_change_parent_invalid', `Operation '${operation.operationKey}' has no valid parent node`)
    }
  }
}

async function createMaterialRequest(
  manager: EntityManager,
  scope: LifecycleScope,
  caseId: string,
  technicalBomId: string,
  placeholderKey: string,
  materialName: string,
  operation: PlanOperation
) {
  const repository = manager.getRepository(MaterialCreationRequestEntity)
  return repository.save(repository.create({
    ...scopedColumns(scope),
    caseId,
    technicalBomId,
    placeholderKey,
    proposedName: materialName,
    characteristics: {
      bomChangePlanOperationKey: operation.operationKey,
      clauseId: operation.clauseId,
      ...(operation.featureKey ? { featureKey: operation.featureKey } : {})
    },
    status: 'draft'
  }))
}

function operationAudit(operation: PlanOperation): JsonObject {
  return {
    operationKey: operation.operationKey,
    clauseId: operation.clauseId,
    type: operation.type,
    ...(operation.featureKey ? { featureKey: operation.featureKey } : {}),
    evidenceCount: operation.evidence?.length ?? 0
  }
}

function attributeString(value: JsonObject, key: string) {
  const candidate = value[key]
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined
}

function numericValue(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return undefined
}

function projectedLevel(nodes: PbomNodeEntity[], parentNodeKey: string | undefined) {
  if (!parentNodeKey) return 1
  return (nodes.find((node) => node.nodeKey === parentNodeKey)?.level ?? 0) + 1
}
