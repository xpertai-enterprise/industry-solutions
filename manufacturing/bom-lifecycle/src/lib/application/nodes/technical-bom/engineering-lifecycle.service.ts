import { Injectable } from '@nestjs/common'
import { DomainRuleViolation } from '../../../domain/errors'
import { configurationProjectionEffect } from '../../../domain/configuration-projection'
import { TechnicalBomAggregate } from '../../../domain/technical-bom.aggregate'
import type { JsonObject, MaterialRequestFact, OperationReceipt, TechnicalBomLineFact } from '../../../domain/types'
import {
  ConfigurationDifferenceEntity,
  ConfigurationProjectionEntity,
  MaterialCreationRequestEntity,
  PbomNodeEntity,
  PbomSelectionEntity,
  RequirementBaselineEntity,
  TechnicalBomLineEntity,
  TechnicalBomRevisionEntity
} from '../../../infrastructure/entities'
import type {
  CaseMutationCommand,
  CancelMaterialRequestCommand,
  CreateMaterialRequestCommand,
  CreateTechnicalBomCommand,
  ResolveMaterialRequestCommand,
  SimulateApproveAllMaterialRequestsCommand,
  SubmitMaterialRequestCommand,
  UpsertBomLineCommand
} from '../../core/commands'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../core/scope'

@Injectable()
export class EngineeringLifecycleService {
  constructor(private readonly store: LifecycleStore) {}

  createTechnicalBom(command: CreateTechnicalBomCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'create_technical_bom')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      if (caseEntity.baselineId !== command.baselineId) throw new DomainRuleViolation('technical_bom_not_allowed', 'Technical BOM requires the current locked requirement baseline')
      const baseline = await manager.getRepository(RequirementBaselineEntity).findOne({ where: scopedWhere<RequirementBaselineEntity>(command.scope, { id: command.baselineId, caseId: command.caseId }) })
      if (!baseline || baseline.status !== 'locked') throw new DomainRuleViolation('baseline_not_locked', 'Requirement baseline must be locked')
      if (!caseEntity.pbomSelectionId || !caseEntity.selectedPbomRootId) {
        throw new DomainRuleViolation('pbom_selection_required', 'Select an eligible standard PBOM before creating the Technical BOM')
      }
      const selection = await manager.getRepository(PbomSelectionEntity).findOne({
        where: scopedWhere<PbomSelectionEntity>(command.scope, {
          id: caseEntity.pbomSelectionId,
          caseId: command.caseId,
          baselineId: command.baselineId,
          rootId: caseEntity.selectedPbomRootId,
          current: true
        })
      })
      if (!selection) throw new DomainRuleViolation('pbom_selection_stale', 'The selected PBOM does not belong to the current locked Requirement Baseline')
      const projection = await manager.getRepository(ConfigurationProjectionEntity).findOne({
        where: scopedWhere<ConfigurationProjectionEntity>(command.scope, {
          id: command.configurationProjectionId,
          caseId: command.caseId,
          baselineId: command.baselineId,
          pbomSelectionId: selection.id,
          pbomRootId: selection.rootId,
          current: true
        })
      })
      if (!projection || projection.status !== 'confirmed') {
        throw new DomainRuleViolation('configuration_projection_not_confirmed', 'Confirm the current Configuration Projection before creating the Technical BOM')
      }
      const count = await manager.getRepository(TechnicalBomRevisionEntity).count({ where: scopedWhere<TechnicalBomRevisionEntity>(command.scope, { caseId: command.caseId }) })
      const bom = await manager.getRepository(TechnicalBomRevisionEntity).save(manager.getRepository(TechnicalBomRevisionEntity).create({
        ...scopedColumns(command.scope), caseId: command.caseId, baselineId: command.baselineId,
        configurationProjectionId: projection.id, pbomSelectionId: selection.id, pbomRootId: selection.rootId, revision: count + 1,
        status: 'draft', changeSummary: command.changeSummary, validationIssues: []
      }))
      const nodes = await manager.getRepository(PbomNodeEntity).find({
        where: scopedWhere<PbomNodeEntity>(command.scope, { rootId: selection.rootId }),
        order: { sortIndex: 'ASC', level: 'ASC' }
      })
      const differences = await manager.getRepository(ConfigurationDifferenceEntity).find({
        where: scopedWhere<ConfigurationDifferenceEntity>(command.scope, { projectionId: projection.id })
      })
      const decisionsByNode = new Map<string, ConfigurationDifferenceEntity[]>()
      for (const difference of differences.filter((item) =>
        ['accepted', 'modified'].includes(item.decision)
        && configurationProjectionEffect(item) === 'material_structure'
      )) {
        for (const nodeKey of difference.affectedNodeKeys) decisionsByNode.set(nodeKey, [...(decisionsByNode.get(nodeKey) ?? []), difference])
      }
      const lineRepository = manager.getRepository(TechnicalBomLineEntity)
      const materialRequestRepository = manager.getRepository(MaterialCreationRequestEntity)
      const createdLineIds: string[] = []
      const rootNode = nodes.find((node) => !node.parentNodeKey) ?? nodes[0]
      const rootAttributes = Object.fromEntries(differences.filter((item) =>
        ['accepted', 'modified'].includes(item.decision)
        && configurationProjectionEffect(item) === 'root_attribute'
      ).map((item) => [item.featureKey, {
        value: item.targetValue ?? null,
        differenceId: item.id,
        requirementIds: item.requirementIds,
        confidence: item.confidence
      }]))
      for (const node of nodes) {
        const nodeDifferences = decisionsByNode.get(node.nodeKey) ?? []
        const remove = nodeDifferences.find((item) => item.differenceType === 'remove')
        const replace = nodeDifferences.find((item) => item.differenceType === 'replace')
        const updates = nodeDifferences.filter((item) => item.differenceType === 'update')
        const quantityOrUnitUpdate = updates.find((item) =>
          resolutionNumber(item.resolution, 'quantity') !== undefined
          || resolutionString(item.resolution, 'unit') !== undefined
        )
        const structuralChange = replace ?? quantityOrUnitUpdate
        const replacementMaterialNo = replace ? resolutionString(replace.resolution, 'materialNo') : undefined
        const replacementMaterialName = replace ? resolutionString(replace.resolution, 'materialName') : undefined
        const projectedQuantity = structuralChange ? resolutionNumber(structuralChange.resolution, 'quantity') : undefined
        const projectedUnit = structuralChange ? resolutionString(structuralChange.resolution, 'unit') : undefined
        const appliedAttributes = technicalBomAppliedAttributes([...(replace ? [replace] : []), ...updates])
        const line = await lineRepository.save(lineRepository.create({
          ...scopedColumns(command.scope), caseId: command.caseId, technicalBomId: bom.id,
          lineKey: node.nodeKey, parentLineKey: node.parentNodeKey, level: node.level,
          componentRole: attributeString(node.attributes, 'role') ?? attributeString(node.attributes, 'nodeRole'),
          materialNo: replace ? replacementMaterialNo : node.itemNumber,
          materialName: replace ? (replacementMaterialName ?? `${node.name}（待按配置差异选型）`) : node.name,
          materialReferenceStatus: replace && !replacementMaterialNo ? 'placeholder' : 'formal',
          quantity: projectedQuantity ?? node.quantity, unit: projectedUnit ?? node.unit,
          // A replacement is still an effective Technical BOM line. The immutable
          // PBOM origin and replacement decision stay in featureSnapshot.
          status: remove ? 'excluded' : 'active',
          featureSnapshot: {
            configurationProjectionId: projection.id,
            pbomNodeId: node.id,
            pbomRootId: selection.rootId,
            differences: nodeDifferences.map((item) => ({ differenceId: item.id, featureKey: item.featureKey, differenceType: item.differenceType, decision: item.decision, targetValue: item.targetValue })),
            ...(Object.keys(appliedAttributes).length ? { appliedAttributes } : {}),
            ...(node.id === rootNode?.id ? { technicalAttributes: rootAttributes } : {})
          }
        }))
        createdLineIds.push(line.id)
        if (replace && !replacementMaterialNo) {
          await materialRequestRepository.save(materialRequestRepository.create({
            ...scopedColumns(command.scope), caseId: command.caseId, technicalBomId: bom.id,
            placeholderKey: line.lineKey, proposedName: line.materialName ?? replace.featureName,
            characteristics: { featureKey: replace.featureKey, targetValue: replace.targetValue, configurationDifferenceId: replace.id }, status: 'draft'
          }))
        }
      }
      for (const difference of differences.filter((item) =>
        ['accepted', 'modified'].includes(item.decision)
        && item.differenceType === 'add'
        && configurationProjectionEffect(item) === 'material_structure'
      )) {
        const materialNo = resolutionString(difference.resolution, 'materialNo')
        const materialName = resolutionString(difference.resolution, 'materialName') ?? difference.featureName
        const quantity = resolutionNumber(difference.resolution, 'quantity') ?? 1
        const unit = resolutionString(difference.resolution, 'unit') ?? 'EA'
        const lineKey = `projection:${difference.featureKey}`
        const line = await lineRepository.save(lineRepository.create({
          ...scopedColumns(command.scope), caseId: command.caseId, technicalBomId: bom.id,
          lineKey, parentLineKey: difference.affectedNodeKeys[0], level: projectedLevel(nodes, difference.affectedNodeKeys[0]),
          componentRole: difference.featureKey, materialNo, materialName,
          materialReferenceStatus: materialNo ? 'formal' : 'placeholder', quantity, unit, status: 'active',
          featureSnapshot: { configurationProjectionId: projection.id, configurationDifferenceId: difference.id, targetValue: difference.targetValue, sourceMode: difference.resolution['sourceMode'] ?? 'configuration_projection' }
        }))
        createdLineIds.push(line.id)
        if (!materialNo) {
          await materialRequestRepository.save(materialRequestRepository.create({
            ...scopedColumns(command.scope), caseId: command.caseId, technicalBomId: bom.id,
            placeholderKey: lineKey, proposedName: materialName,
            characteristics: { featureKey: difference.featureKey, targetValue: difference.targetValue, configurationDifferenceId: difference.id }, status: 'draft'
          }))
        }
      }
      projection.status = 'materialized'
      projection.technicalBomId = bom.id
      await manager.getRepository(ConfigurationProjectionEntity).save(projection)
      aggregate.bind('technicalBomId', bom.id, { technicalBomRevision: bom.revision })
      aggregate.transition('bom_engineering')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'TechnicalBom', bom.id, bom.status, [bom.id, ...createdLineIds])
      await this.store.record(manager, { caseId: saved.id, eventType: 'TechnicalBomCreated', aggregateType: 'TechnicalBom', aggregateId: bom.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  upsertBomLine(command: UpsertBomLineCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'upsert_bom_line')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const bom = await this.requireEditableBom(manager, command, caseEntity.technicalBomId)
      const repository = manager.getRepository(TechnicalBomLineEntity)
      const existing = await repository.findOne({ where: scopedWhere<TechnicalBomLineEntity>(command.scope, { technicalBomId: command.technicalBomId, lineKey: command.lineKey }) })
      const line = await repository.save(repository.create({
        ...(existing ?? scopedColumns(command.scope)), id: existing?.id, caseId: command.caseId, technicalBomId: command.technicalBomId,
        lineKey: command.lineKey, parentLineKey: command.parentLineKey, level: command.level, componentRole: command.componentRole,
        materialNo: command.materialNo, materialName: command.materialName, materialReferenceStatus: command.materialReferenceStatus,
        quantity: command.quantity, unit: command.unit, status: command.status, featureSnapshot: command.featureSnapshot
      }))
      bom.validationIssues = []
      bom.changeSummary = command.changeSummary
      await manager.getRepository(TechnicalBomRevisionEntity).save(bom)
      aggregate.transition('bom_engineering')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'TechnicalBomLine', line.id, line.status, [line.id])
      await this.store.record(manager, { caseId: saved.id, eventType: existing ? 'TechnicalBomLineUpdated' : 'TechnicalBomLineAdded', aggregateType: 'TechnicalBomLine', aggregateId: line.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  createMaterialRequest(command: CreateMaterialRequestCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'create_material_request')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      await this.requireEditableBom(manager, command, caseEntity.technicalBomId)
      const duplicate = await manager.getRepository(MaterialCreationRequestEntity).findOne({
        where: scopedWhere<MaterialCreationRequestEntity>(command.scope, { caseId: command.caseId, placeholderKey: command.placeholderKey })
      })
      if (duplicate) throw new DomainRuleViolation('material_request_exists', `Material request '${command.placeholderKey}' already exists`)
      const request = await manager.getRepository(MaterialCreationRequestEntity).save(manager.getRepository(MaterialCreationRequestEntity).create({
        ...scopedColumns(command.scope), caseId: command.caseId, technicalBomId: command.technicalBomId,
        placeholderKey: command.placeholderKey, proposedName: command.proposedName, characteristics: command.characteristics, status: 'draft'
      }))
      aggregate.transition('bom_engineering')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'MaterialCreationRequest', request.id, request.status, [request.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'MaterialCreationRequested', aggregateType: 'MaterialCreationRequest', aggregateId: request.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  validateTechnicalBom(command: CaseMutationCommand & { technicalBomId: string }): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'validate_technical_bom')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const bom = await this.requireEditableBom(manager, command, caseEntity.technicalBomId)
      await this.reconcileLegacyAttributeProjections(manager, command)
      const { lines, requests } = await this.validationFacts(manager, command)
      const bomAggregate = TechnicalBomAggregate.restore(bom)
      const issues = bomAggregate.validate(lines, requests, command.changeSummary)
      Object.assign(bom, bomAggregate.snapshot)
      await manager.getRepository(TechnicalBomRevisionEntity).save(bom)
      aggregate.transition('bom_engineering')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'TechnicalBom', bom.id, bom.status, [bom.id])
      receipt.blockers = issues.filter((issue) => issue.severity === 'error').map((issue) => ({ code: issue.code, stage: 'bom_engineering', message: issue.message, targetId: issue.target }))
      await this.store.record(manager, { caseId: saved.id, eventType: 'TechnicalBomValidated', aggregateType: 'TechnicalBom', aggregateId: bom.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  lockTechnicalBom(command: CaseMutationCommand & { technicalBomId: string }): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'lock_technical_bom')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const bom = await this.requireEditableBom(manager, command, caseEntity.technicalBomId)
      const { lines, requests } = await this.validationFacts(manager, command)
      const bomAggregate = TechnicalBomAggregate.restore(bom)
      bomAggregate.lock(lines, requests, command.scope.userId, command.changeSummary)
      Object.assign(bom, bomAggregate.snapshot)
      await manager.getRepository(TechnicalBomRevisionEntity).save(bom)
      aggregate.transition('pricing')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'TechnicalBom', bom.id, bom.status, [bom.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'TechnicalBomLocked', aggregateType: 'TechnicalBom', aggregateId: bom.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  submitMaterialRequest(command: SubmitMaterialRequestCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'submit_material_request')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const request = await this.requireMaterialRequest(manager, command, ['draft', 'rejected'])
      request.status = 'submitted'
      request.externalRequestId = command.externalRequestId?.trim() || request.externalRequestId || `MR-${request.id.slice(0, 8).toUpperCase()}`
      await manager.getRepository(MaterialCreationRequestEntity).save(request)
      aggregate.transition(caseEntity.stage)
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'MaterialCreationRequest', request.id, request.status, [request.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'MaterialRequestSubmitted', aggregateType: 'MaterialCreationRequest', aggregateId: request.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  /** Assigns or reuses a governed material and atomically replaces the TBOM placeholder. */
  resolveMaterialRequest(command: ResolveMaterialRequestCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'resolve_material_request')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const request = await this.requireMaterialRequest(manager, command, ['draft', 'submitted', 'approved', 'rejected'])
      await this.requireEditableBom(manager, { ...command, technicalBomId: request.technicalBomId }, caseEntity.technicalBomId)
      const lineRepository = manager.getRepository(TechnicalBomLineEntity)
      const line = await lineRepository.findOne({ where: scopedWhere<TechnicalBomLineEntity>(command.scope, {
        technicalBomId: request.technicalBomId, caseId: command.caseId, lineKey: request.placeholderKey
      }) })
      if (!line || line.materialReferenceStatus !== 'placeholder') throw new DomainRuleViolation('material_placeholder_not_found', 'The Technical BOM placeholder for this request was not found')
      request.status = 'coded'
      request.materialNo = command.materialNo.trim()
      request.characteristics = { ...request.characteristics, resolutionMode: command.resolutionMode }
      line.materialNo = command.materialNo.trim()
      line.materialName = command.materialName?.trim() || line.materialName || request.proposedName
      line.materialReferenceStatus = 'formal'
      line.status = 'active'
      line.featureSnapshot = { ...(line.featureSnapshot ?? {}), materialRequestId: request.id, resolutionMode: command.resolutionMode }
      await manager.getRepository(MaterialCreationRequestEntity).save(request)
      await lineRepository.save(line)
      const bom = await this.requireEditableBom(manager, { ...command, technicalBomId: request.technicalBomId }, caseEntity.technicalBomId)
      bom.validationIssues = []
      await manager.getRepository(TechnicalBomRevisionEntity).save(bom)
      aggregate.transition(caseEntity.stage)
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'MaterialCreationRequest', request.id, request.status, [request.id, line.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'MaterialCodeAssigned', aggregateType: 'MaterialCreationRequest', aggregateId: request.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  cancelMaterialRequest(command: CancelMaterialRequestCommand): Promise<OperationReceipt> {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'cancel_material_request')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const request = await this.requireMaterialRequest(manager, command, ['draft', 'submitted', 'approved', 'rejected'])
      request.status = 'cancelled'
      request.characteristics = { ...request.characteristics, cancellationReason: command.reason }
      await manager.getRepository(MaterialCreationRequestEntity).save(request)
      const line = await manager.getRepository(TechnicalBomLineEntity).findOne({ where: scopedWhere<TechnicalBomLineEntity>(command.scope, {
        technicalBomId: request.technicalBomId, caseId: command.caseId, lineKey: request.placeholderKey
      }) })
      if (line?.materialReferenceStatus === 'placeholder') {
        line.status = 'deleted'
        await manager.getRepository(TechnicalBomLineEntity).save(line)
      }
      const bom = await this.requireEditableBom(manager, { ...command, technicalBomId: request.technicalBomId }, caseEntity.technicalBomId)
      bom.validationIssues = []
      await manager.getRepository(TechnicalBomRevisionEntity).save(bom)
      aggregate.transition(caseEntity.stage)
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const changedIds = line ? [request.id, line.id] : [request.id]
      const receipt = this.store.receipt(saved, 'MaterialCreationRequest', request.id, request.status, changedIds)
      await this.store.record(manager, { caseId: saved.id, eventType: 'MaterialRequestCancelled', aggregateType: 'MaterialCreationRequest', aggregateId: request.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  /**
   * Development-only shortcut that simulates the complete material-master
   * workflow without pretending that an external PLM/SAP approval occurred.
   * One transaction submits, approves, codes, writes back and revalidates all
   * actionable requests so a partial simulation can never leak into the Case.
   */
  simulateApproveAllMaterialRequests(command: SimulateApproveAllMaterialRequestsCommand): Promise<OperationReceipt> {
    if (command.developmentOverride !== true || process.env['NODE_ENV'] === 'production') {
      throw new DomainRuleViolation('material_approval_simulation_disabled', 'Material approval simulation is available only through an explicit development override')
    }
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'simulate_approve_all_material_requests')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const bom = await manager.getRepository(TechnicalBomRevisionEntity).findOne({
        where: scopedWhere<TechnicalBomRevisionEntity>(command.scope, {
          id: command.technicalBomId,
          caseId: command.caseId
        })
      })
      if (!bom || caseEntity.technicalBomId !== bom.id) {
        throw new DomainRuleViolation('technical_bom_not_current', 'Material approval simulation requires the current Technical BOM')
      }
      const requestRepository = manager.getRepository(MaterialCreationRequestEntity)
      const lineRepository = manager.getRepository(TechnicalBomLineEntity)
      const requests = await requestRepository.find({ where: scopedWhere<MaterialCreationRequestEntity>(command.scope, {
        caseId: command.caseId, technicalBomId: command.technicalBomId
      }), order: { createdAt: 'ASC' } })
      const actionable = requests.filter((request) => ['draft', 'submitted', 'approved', 'rejected'].includes(request.status))

      // A locked TBOM may be revisited after the Case has already advanced. In
      // that state an empty approval queue is an idempotent success: there is
      // nothing to mutate or revalidate, and cancelled/coded history must stay
      // immutable. Active requests, however, still may never bypass the lock.
      if (!actionable.length && bom.status === 'locked') {
        const receipt = this.store.receipt(caseEntity, 'MaterialApprovalSimulation', bom.id, bom.status, [bom.id])
        receipt.nextAction = 'continue_downstream'
        await this.store.record(manager, {
          caseId: caseEntity.id,
          eventType: 'MaterialApprovalSimulationCompleted',
          aggregateType: 'TechnicalBom',
          aggregateId: bom.id,
          idempotencyKey: command.idempotencyKey,
          payload: { simulated: true, approvedRequestCount: 0, requestIds: [], noOp: true, reason: 'technical_bom_already_locked' },
          receipt,
          scope: command.scope
        })
        return receipt
      }
      if (!['draft', 'reviewing', 'validated'].includes(bom.status)) {
        throw new DomainRuleViolation('technical_bom_not_editable', 'Active material requests can be simulated only for the current unlocked Technical BOM')
      }
      const now = new Date()
      const changedIds: string[] = []

      for (const request of actionable) {
        const line = await lineRepository.findOne({ where: scopedWhere<TechnicalBomLineEntity>(command.scope, {
          caseId: command.caseId, technicalBomId: command.technicalBomId, lineKey: request.placeholderKey
        }) })
        if (!line || line.status !== 'active') {
          throw new DomainRuleViolation('material_placeholder_not_found', `Active Technical BOM placeholder '${request.placeholderKey}' was not found`)
        }
        if (line.materialReferenceStatus !== 'placeholder' && !line.materialNo?.trim()) {
          throw new DomainRuleViolation('material_placeholder_invalid', `Technical BOM line '${request.placeholderKey}' cannot receive a simulated material code`)
        }

        const materialNo = line.materialNo?.trim() || simulatedMaterialNo(request.id)
        request.status = 'coded'
        request.materialNo = materialNo
        request.externalRequestId = request.externalRequestId?.trim() || `SIM-MR-${request.id.replace(/-/g, '').slice(0, 10).toUpperCase()}`
        request.externalSystem = 'development-simulator'
        request.externalStatus = 'coded'
        request.submittedAt ??= now
        request.lastSyncedAt = now
        request.resolvedAt = now
        request.characteristics = { ...request.characteristics, resolutionMode: 'simulated_new_code' }
        request.externalSnapshot = {
          mode: 'development_simulation',
          simulated: true,
          completedAt: now.toISOString(),
          steps: ['submitted', 'master_data_reviewed', 'approved', 'coded', 'tbom_written_back']
        }

        line.materialNo = materialNo
        line.materialName = line.materialName?.trim() || request.proposedName
        line.materialReferenceStatus = 'formal'
        line.featureSnapshot = {
          ...(line.featureSnapshot ?? {}),
          materialRequestId: request.id,
          resolutionMode: 'simulated_new_code',
          simulatedApproval: true,
          simulatedAt: now.toISOString()
        }
        await requestRepository.save(request)
        await lineRepository.save(line)
        changedIds.push(request.id, line.id)
      }

      const { lines, requests: requestFacts } = await this.validationFacts(manager, command)
      const bomAggregate = TechnicalBomAggregate.restore(bom)
      const issues = bomAggregate.validate(lines, requestFacts, command.changeSummary)
      Object.assign(bom, bomAggregate.snapshot)
      await manager.getRepository(TechnicalBomRevisionEntity).save(bom)
      aggregate.transition('bom_engineering')
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'MaterialApprovalSimulation', bom.id, bom.status, [bom.id, ...changedIds])
      receipt.blockers = issues.filter((issue) => issue.severity === 'error').map((issue) => ({
        code: issue.code, stage: 'bom_engineering', message: issue.message, targetId: issue.target
      }))
      receipt.nextAction = receipt.blockers.length ? 'resolve_remaining_technical_bom_blockers' : 'lock_technical_bom'
      await this.store.record(manager, {
        caseId: saved.id,
        eventType: 'MaterialApprovalSimulationCompleted',
        aggregateType: 'TechnicalBom',
        aggregateId: bom.id,
        idempotencyKey: command.idempotencyKey,
        payload: { simulated: true, approvedRequestCount: actionable.length, requestIds: actionable.map((request) => request.id) },
        receipt,
        scope: command.scope
      })
      return receipt
    })
  }

  private async requireEditableBom(manager: import('typeorm').EntityManager, command: CaseMutationCommand & { technicalBomId: string }, currentBomId?: string) {
    const bom = await manager.getRepository(TechnicalBomRevisionEntity).findOne({ where: scopedWhere<TechnicalBomRevisionEntity>(command.scope, { id: command.technicalBomId, caseId: command.caseId }) })
    if (!bom || currentBomId !== bom.id || !['draft', 'reviewing', 'validated'].includes(bom.status)) throw new DomainRuleViolation('technical_bom_not_editable', 'Only the current unlocked Technical BOM can be edited')
    return bom
  }

  private async validationFacts(manager: import('typeorm').EntityManager, command: CaseMutationCommand & { technicalBomId: string }) {
    const lines = await manager.getRepository(TechnicalBomLineEntity).find({ where: scopedWhere<TechnicalBomLineEntity>(command.scope, { caseId: command.caseId, technicalBomId: command.technicalBomId }) })
    const requests = await manager.getRepository(MaterialCreationRequestEntity).find({ where: scopedWhere<MaterialCreationRequestEntity>(command.scope, { caseId: command.caseId, technicalBomId: command.technicalBomId }) })
    return { lines: lines.map(toBomLineFact), requests: requests.map(toMaterialRequestFact) }
  }

  private async requireMaterialRequest(
    manager: import('typeorm').EntityManager,
    command: CaseMutationCommand & { materialRequestId: string },
    statuses: MaterialCreationRequestEntity['status'][]
  ) {
    const request = await manager.getRepository(MaterialCreationRequestEntity).findOne({ where: scopedWhere<MaterialCreationRequestEntity>(command.scope, { id: command.materialRequestId, caseId: command.caseId }) })
    if (!request || !statuses.includes(request.status)) throw new DomainRuleViolation('material_request_not_actionable', 'Material request cannot perform this action')
    return request
  }

  private async reconcileLegacyAttributeProjections(
    manager: import('typeorm').EntityManager,
    command: CaseMutationCommand & { technicalBomId: string }
  ) {
    const bom = await this.requireEditableBom(manager, command, command.technicalBomId)
    const differences = await manager.getRepository(ConfigurationDifferenceEntity).find({ where: scopedWhere<ConfigurationDifferenceEntity>(command.scope, { projectionId: bom.configurationProjectionId }) })
    const attributeDifferences = differences.filter((item) => ['accepted', 'modified'].includes(item.decision) && configurationProjectionEffect(item) === 'root_attribute')
    if (!attributeDifferences.length) return
    const lines = await manager.getRepository(TechnicalBomLineEntity).find({ where: scopedWhere<TechnicalBomLineEntity>(command.scope, { caseId: command.caseId, technicalBomId: bom.id }) })
    const rootLine = lines.find((line) => !line.parentLineKey && line.status === 'active')
    if (!rootLine) return
    const technicalAttributes = Object.fromEntries(attributeDifferences.map((item) => [item.featureKey, {
      value: item.targetValue ?? null, differenceId: item.id, requirementIds: item.requirementIds, confidence: item.confidence
    }]))
    rootLine.featureSnapshot = { ...(rootLine.featureSnapshot ?? {}), technicalAttributes }
    await manager.getRepository(TechnicalBomLineEntity).save(rootLine)
    const legacyKeys = new Set(attributeDifferences.map((item) => `projection:${item.featureKey}`))
    const legacyLines = lines.filter((line) => legacyKeys.has(line.lineKey) && line.materialReferenceStatus === 'placeholder' && line.status === 'active')
    for (const line of legacyLines) line.status = 'deleted'
    if (legacyLines.length) await manager.getRepository(TechnicalBomLineEntity).save(legacyLines)
    const requests = await manager.getRepository(MaterialCreationRequestEntity).find({ where: scopedWhere<MaterialCreationRequestEntity>(command.scope, { caseId: command.caseId, technicalBomId: bom.id }) })
    const legacyRequests = requests.filter((request) => legacyKeys.has(request.placeholderKey) && !['coded', 'cancelled'].includes(request.status))
    for (const request of legacyRequests) {
      request.status = 'cancelled'
      request.characteristics = { ...request.characteristics, cancellationReason: 'Migrated to root technical attribute' }
    }
    if (legacyRequests.length) await manager.getRepository(MaterialCreationRequestEntity).save(legacyRequests)
  }
}

function toBomLineFact(line: TechnicalBomLineEntity): TechnicalBomLineFact {
  return { id: line.id, lineKey: line.lineKey, parentLineKey: line.parentLineKey, level: line.level, componentRole: line.componentRole, materialNo: line.materialNo, materialName: line.materialName, materialReferenceStatus: line.materialReferenceStatus, quantity: line.quantity, unit: line.unit, status: line.status }
}

function toMaterialRequestFact(item: MaterialCreationRequestEntity): MaterialRequestFact {
  return { id: item.id, placeholderKey: item.placeholderKey, status: item.status }
}

function resolutionString(value: import('../../../domain/types').JsonObject, key: string) {
  const candidate = value[key]
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined
}

function resolutionNumber(value: import('../../../domain/types').JsonObject, key: string) {
  const candidate = value[key]
  if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate
  if (typeof candidate === 'string' && candidate.trim()) {
    const parsed = Number(candidate)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function attributeString(value: import('../../../domain/types').JsonObject, key: string) {
  const candidate = value[key]
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined
}

function projectedLevel(nodes: PbomNodeEntity[], parentNodeKey: string | undefined) {
  if (!parentNodeKey) return 1
  return (nodes.find((item) => item.nodeKey === parentNodeKey)?.level ?? 0) + 1
}

export function technicalBomAppliedAttributes(differences: ReadonlyArray<{ resolution: JsonObject }>): JsonObject {
  return Object.fromEntries(differences.flatMap((item) => {
    const attributeKey = resolutionString(item.resolution, 'attributeKey')
    const attributeValue = item.resolution['attributeValue']
    return attributeKey && attributeValue !== undefined ? [[attributeKey, attributeValue]] : []
  }))
}

function simulatedMaterialNo(requestId: string) {
  return `DEV-${requestId.replace(/-/g, '').slice(0, 12).toUpperCase()}`
}
