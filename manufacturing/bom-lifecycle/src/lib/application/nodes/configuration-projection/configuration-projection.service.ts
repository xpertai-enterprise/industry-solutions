import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, In, type EntityManager } from 'typeorm'
import { buildConfigurationProjection } from '../../../domain/configuration-projection'
import { buildTechnicalNoticeChangeProjection } from '../../../domain/technical-notice-change-projection'
import { DomainRuleViolation } from '../../../domain/errors'
import { parseSuperBomModel } from '../../../domain/super-bom-model'
import type { JsonObject, LifecycleScope } from '../../../domain/types'
import {
  CaseFeatureItemEntity,
  CaseFeatureSnapshotEntity,
  ConfigurationDifferenceEntity,
  ConfigurationProjectionEntity,
  PbomFeatureValueEntity,
  PbomNodeEntity,
  PbomRootEntity,
  PbomSelectionEntity,
  RequirementItemEntity,
  SuperBomVersionEntity
} from '../../../infrastructure/entities'
import type {
  ConfirmConfigurationProjectionCommand,
  GenerateConfigurationProjectionCommand,
  ReviewConfigurationDifferenceCommand
} from '../../core/commands'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../core/scope'

@Injectable()
export class ConfigurationProjectionService {
  constructor(
    private readonly store: LifecycleStore,
    @InjectDataSource() private readonly dataSource: DataSource
  ) {}

  async getCurrent(scope: LifecycleScope, caseId: string) {
    const manager = this.dataSource.manager
    const caseEntity = await this.store.requireCase(manager, caseId, scope)
    const selection = await manager.getRepository(PbomSelectionEntity).findOne({
      where: scopedWhere<PbomSelectionEntity>(scope, { caseId, current: true }),
      order: { revision: 'DESC' }
    })
    const root = selection ? await manager.getRepository(PbomRootEntity).findOne({
      where: scopedWhere<PbomRootEntity>(scope, { id: selection.rootId })
    }) : null
    const projection = await manager.getRepository(ConfigurationProjectionEntity).findOne({
      where: scopedWhere<ConfigurationProjectionEntity>(scope, { caseId, current: true }),
      order: { revision: 'DESC' }
    })
    const nodes = root ? await manager.getRepository(PbomNodeEntity).find({
      where: scopedWhere<PbomNodeEntity>(scope, { rootId: root.id }),
      order: { sortIndex: 'ASC', level: 'ASC' }
    }) : []
    const differences = projection ? await manager.getRepository(ConfigurationDifferenceEntity).find({
      where: scopedWhere<ConfigurationDifferenceEntity>(scope, { projectionId: projection.id }),
      order: { riskLevel: 'DESC', featureKey: 'ASC' }
    }) : []
    const requirementIds = [...new Set(differences.flatMap((item) => item.requirementIds))]
    const requirements = requirementIds.length ? await manager.getRepository(RequirementItemEntity).find({
      where: scopedWhere<RequirementItemEntity>(scope, { id: In(requirementIds), caseId })
    }) : []
    const requirementById = new Map(requirements.map((item) => [item.id, item]))

    return {
      case: { id: caseEntity.id, caseNo: caseEntity.caseNo, title: caseEntity.title, revision: caseEntity.revision, stage: caseEntity.stage, baselineId: caseEntity.baselineId, technicalBomId: caseEntity.technicalBomId },
      gate: {
        ready: Boolean(selection && root),
        reasons: [!selection ? 'pbom_selection_required' : null, !root ? 'pbom_root_missing' : null].filter(Boolean),
        canRecalculate: Boolean(selection && !caseEntity.technicalBomId)
      },
      selection: selection ? { id: selection.id, revision: selection.revision, rootId: selection.rootId, featureSnapshotHash: selection.featureSnapshotHash, rootContentHash: selection.rootContentHash } : null,
      root: root ? rootDto(root) : null,
      projection: projection ? projectionDto(projection) : null,
      nodes: nodes.map(nodeDto),
      differences: differences.map((item) => ({
        ...differenceDto(item),
        evidence: item.requirementIds.flatMap((id) => {
          const requirement = requirementById.get(id)
          return requirement ? requirement.evidence.map((evidence) => ({ requirementId: id, requirementKey: requirement.requirementKey, category: requirement.category, ...evidence })) : []
        })
      }))
    }
  }

  generate(command: GenerateConfigurationProjectionCommand) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'generate_configuration_projection')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      if (!caseEntity.baselineId) throw new DomainRuleViolation('configuration_projection_not_allowed', 'Configuration projection requires the locked Requirement Baseline')
      if (caseEntity.technicalBomId) throw new DomainRuleViolation('configuration_projection_frozen', 'Configuration projection cannot be recalculated after Technical BOM creation')
      const context = await this.requireInputs(manager, command.scope, command.caseId)
      const draft = caseEntity.flowTemplateKey === 'technical_notice_bom_change'
        ? buildTechnicalNoticeChangeProjection({
          requirements: context.requirements.map((item) => ({
            id: item.id,
            scopeId: item.scopeId,
            requirementKey: item.requirementKey,
            normalizedValue: item.normalizedValue,
            unit: item.unit,
            status: item.status,
            confidence: item.confidence,
            evidence: item.evidence
          })),
          pbomNodes: context.pbomNodes.map((item) => ({
            nodeKey: item.nodeKey,
            parentNodeKey: item.parentNodeKey,
            itemNumber: item.itemNumber,
            name: item.name,
            quantity: item.quantity,
            unit: item.unit,
            attributes: item.attributes
          }))
        })
        : buildConfigurationProjection({
        caseFeatures: context.caseFeatures.filter((item) => item.status === 'confirmed').map((item) => ({
          featureKey: item.featureKey,
          featureName: item.featureName,
          normalizedValue: item.normalizedValue,
          confidence: item.confidence ?? 0,
          requiredForMatch: item.requiredForMatch,
          requirementIds: item.requirementIds,
          evidenceCount: item.evidenceCount
        })),
        pbomFeatures: context.pbomFeatures.map((item) => ({ featureKey: item.featureKey, featureName: item.featureName, normalizedValue: item.normalizedValue })),
        pbomNodes: context.pbomNodes.map((item) => ({ nodeKey: item.nodeKey, parentNodeKey: item.parentNodeKey, itemNumber: item.itemNumber, name: item.name, attributes: item.attributes })),
        superBomModel: parseSuperBomModel(context.superBomVersion.model)
        })
      if (caseEntity.flowTemplateKey === 'technical_notice_bom_change' && draft.differenceCount === 0) {
        throw new DomainRuleViolation('no_effective_change', 'The technical notice contains no effective change against the selected PBOM')
      }
      const repository = manager.getRepository(ConfigurationProjectionEntity)
      const previous = await repository.find({ where: scopedWhere<ConfigurationProjectionEntity>(command.scope, { caseId: command.caseId, current: true }) })
      for (const item of previous) {
        item.current = false
        item.status = 'superseded'
      }
      if (previous.length) await repository.save(previous)
      const revision = await repository.count({ where: scopedWhere<ConfigurationProjectionEntity>(command.scope, { caseId: command.caseId }) }) + 1
      const projection = await repository.save(repository.create({
        ...scopedColumns(command.scope),
        caseId: command.caseId,
        baselineId: context.snapshot.baselineId,
        featureSnapshotId: context.snapshot.id,
        featureSnapshotHash: context.snapshot.contentHash,
        pbomSelectionId: context.selection.id,
        pbomRootId: context.root.id,
        pbomContentHash: context.root.contentHash,
        revision,
        current: true,
        status: 'draft',
        algorithmVersion: draft.algorithmVersion,
        contentHash: draft.contentHash,
        totalNodeCount: draft.totalNodeCount,
        unchangedNodeCount: draft.unchangedNodeCount,
        differenceCount: draft.differenceCount,
        pendingCount: draft.differenceCount,
        blockerCount: draft.blockerCount,
        newMaterialCount: draft.newMaterialCount
      }))
      const differenceRepository = manager.getRepository(ConfigurationDifferenceEntity)
      const differences = await differenceRepository.save(draft.differences.map((item) => differenceRepository.create({
        ...scopedColumns(command.scope),
        projectionId: projection.id,
        caseId: command.caseId,
        ...item,
        decision: 'pending'
      })))
      aggregate.touch()
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'ConfigurationProjection', projection.id, projection.status, [projection.id, ...differences.map((item) => item.id)])
      await this.store.record(manager, { caseId: saved.id, eventType: 'ConfigurationProjectionGenerated', aggregateType: 'ConfigurationProjection', aggregateId: projection.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  review(command: ReviewConfigurationDifferenceCommand) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'review_configuration_difference')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const projection = await this.requireCurrentProjection(manager, command.scope, command.caseId, command.projectionId)
      if (!['draft', 'reviewing'].includes(projection.status)) throw new DomainRuleViolation('configuration_projection_not_reviewable', 'Only the current draft Configuration Projection can be reviewed')
      const repository = manager.getRepository(ConfigurationDifferenceEntity)
      const difference = await repository.findOne({ where: scopedWhere<ConfigurationDifferenceEntity>(command.scope, { id: command.differenceId, projectionId: projection.id, caseId: command.caseId }) })
      if (!difference) throw new DomainRuleViolation('configuration_difference_not_found', 'Configuration difference was not found')
      difference.decision = command.decision
      difference.resolution = command.resolution ?? difference.resolution
      difference.decisionComment = command.comment
      difference.decidedByType = command.decisionSource ?? 'human'
      difference.decidedById = command.scope.userId
      difference.decidedAt = new Date()
      await repository.save(difference)
      await this.refreshSummary(manager, command.scope, projection)
      projection.status = 'reviewing'
      await manager.getRepository(ConfigurationProjectionEntity).save(projection)
      aggregate.touch()
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'ConfigurationDifference', difference.id, difference.decision, [difference.id, projection.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'ConfigurationDifferenceReviewed', aggregateType: 'ConfigurationDifference', aggregateId: difference.id, idempotencyKey: command.idempotencyKey, payload: { decisionSource: difference.decidedByType }, receipt, scope: command.scope })
      return receipt
    })
  }

  confirm(command: ConfirmConfigurationProjectionCommand) {
    return this.store.transaction(async (manager) => {
      const replay = await this.store.replay(manager, command.idempotencyKey, command.scope)
      if (replay) return replay
      const caseEntity = await this.store.requireCase(manager, command.caseId, command.scope)
      this.store.assertActionAvailable(caseEntity, 'confirm_configuration_projection')
      const aggregate = this.store.aggregate(caseEntity)
      aggregate.assertRevision(command.expectedRevision)
      const projection = await this.requireCurrentProjection(manager, command.scope, command.caseId, command.projectionId)
      await this.refreshSummary(manager, command.scope, projection)
      if (projection.pendingCount > 0 || projection.blockerCount > 0) throw new DomainRuleViolation('configuration_projection_blocked', 'Resolve all pending and conflicting Configuration Differences before confirmation')
      projection.status = 'confirmed'
      projection.confirmedAt = new Date()
      projection.confirmedById = command.scope.userId
      await manager.getRepository(ConfigurationProjectionEntity).save(projection)
      aggregate.touch()
      const saved = await this.store.saveAggregate(manager, caseEntity, aggregate)
      const receipt = this.store.receipt(saved, 'ConfigurationProjection', projection.id, projection.status, [projection.id])
      await this.store.record(manager, { caseId: saved.id, eventType: 'ConfigurationProjectionConfirmed', aggregateType: 'ConfigurationProjection', aggregateId: projection.id, idempotencyKey: command.idempotencyKey, receipt, scope: command.scope })
      return receipt
    })
  }

  private async requireInputs(manager: EntityManager, scope: LifecycleScope, caseId: string) {
    const selection = await manager.getRepository(PbomSelectionEntity).findOne({ where: scopedWhere<PbomSelectionEntity>(scope, { caseId, current: true }), order: { revision: 'DESC' } })
    if (!selection) throw new DomainRuleViolation('pbom_selection_required', 'Select a standard PBOM before generating the Configuration Projection')
    const root = await manager.getRepository(PbomRootEntity).findOne({ where: scopedWhere<PbomRootEntity>(scope, { id: selection.rootId }) })
    if (!root || root.contentHash !== selection.rootContentHash) throw new DomainRuleViolation('pbom_selection_stale', 'The selected PBOM revision is stale')
    const snapshot = await manager.getRepository(CaseFeatureSnapshotEntity).findOne({ where: scopedWhere<CaseFeatureSnapshotEntity>(scope, { caseId, baselineId: selection.baselineId }), order: { revision: 'DESC' } })
    if (!snapshot || snapshot.contentHash !== selection.featureSnapshotHash) throw new DomainRuleViolation('case_feature_snapshot_stale', 'The selected PBOM does not match the current Case Feature snapshot')
    const [caseFeatures, pbomFeatures, pbomNodes, superBomVersion, requirements] = await Promise.all([
      manager.getRepository(CaseFeatureItemEntity).find({ where: scopedWhere<CaseFeatureItemEntity>(scope, { snapshotId: snapshot.id }), order: { featureKey: 'ASC' } }),
      manager.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId: root.id }) }),
      manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(scope, { rootId: root.id }), order: { sortIndex: 'ASC' } }),
      manager.getRepository(SuperBomVersionEntity).findOne({ where: scopedWhere<SuperBomVersionEntity>(scope, { id: root.superBomVersionId }) }),
      manager.getRepository(RequirementItemEntity).find({ where: scopedWhere<RequirementItemEntity>(scope, { caseId, baselineId: selection.baselineId, status: 'confirmed' }), order: { scopeId: 'ASC', requirementKey: 'ASC' } })
    ])
    if (!superBomVersion) throw new DomainRuleViolation('super_bom_version_missing', 'The selected PBOM Super BOM version no longer exists')
    return { selection, root, snapshot, caseFeatures, pbomFeatures, pbomNodes, superBomVersion, requirements }
  }

  private async requireCurrentProjection(manager: EntityManager, scope: LifecycleScope, caseId: string, projectionId: string) {
    const projection = await manager.getRepository(ConfigurationProjectionEntity).findOne({ where: scopedWhere<ConfigurationProjectionEntity>(scope, { id: projectionId, caseId, current: true }) })
    if (!projection) throw new DomainRuleViolation('configuration_projection_not_found', 'Current Configuration Projection was not found')
    return projection
  }

  private async refreshSummary(manager: EntityManager, scope: LifecycleScope, projection: ConfigurationProjectionEntity) {
    const differences = await manager.getRepository(ConfigurationDifferenceEntity).find({ where: scopedWhere<ConfigurationDifferenceEntity>(scope, { projectionId: projection.id }) })
    projection.pendingCount = differences.filter((item) => item.decision === 'pending').length
    projection.blockerCount = differences.filter((item) => item.decision === 'conflict' || (item.decision === 'pending' && item.differenceType === 'conflict')).length
    projection.newMaterialCount = differences.filter((item) => item.requiresNewMaterial && !['ignored', 'conflict'].includes(item.decision)).length
    return manager.getRepository(ConfigurationProjectionEntity).save(projection)
  }
}

function rootDto(entity: PbomRootEntity) {
  return { id: entity.id, itemNumber: entity.itemNumber, name: entity.name, description: entity.description, version: entity.version, revision: entity.revision, nodeCount: entity.nodeCount, contentHash: entity.contentHash, superBomVersionId: entity.superBomVersionId, superBomVersion: entity.superBomVersion }
}

function projectionDto(entity: ConfigurationProjectionEntity) {
  return { id: entity.id, revision: entity.revision, status: entity.status, algorithmVersion: entity.algorithmVersion, contentHash: entity.contentHash, totalNodeCount: entity.totalNodeCount, unchangedNodeCount: entity.unchangedNodeCount, differenceCount: entity.differenceCount, pendingCount: entity.pendingCount, blockerCount: entity.blockerCount, newMaterialCount: entity.newMaterialCount, technicalBomId: entity.technicalBomId, confirmedAt: entity.confirmedAt?.toISOString(), updatedAt: entity.updatedAt?.toISOString() }
}

function nodeDto(entity: PbomNodeEntity) {
  return { id: entity.id, nodeKey: entity.nodeKey, parentNodeKey: entity.parentNodeKey, level: entity.level, sortIndex: entity.sortIndex, itemNumber: entity.itemNumber, name: entity.name, description: entity.description, quantity: entity.quantity, unit: entity.unit, version: entity.version, material: entity.material, dimension: entity.dimension, remark: entity.remark, attributes: entity.attributes }
}

function differenceDto(entity: ConfigurationDifferenceEntity) {
  return { id: entity.id, projectionId: entity.projectionId, featureKey: entity.featureKey, featureName: entity.featureName, differenceType: entity.differenceType, pbomValue: entity.pbomValue ?? null, targetValue: entity.targetValue, decision: entity.decision, resolution: entity.resolution, confidence: entity.confidence, riskLevel: entity.riskLevel, requiresNewMaterial: entity.requiresNewMaterial, affectedNodeKeys: entity.affectedNodeKeys, requirementIds: entity.requirementIds, evidenceCount: entity.evidenceCount, ruleCode: entity.ruleCode, ruleName: entity.ruleName, ruleExplanation: entity.ruleExplanation, decidedByType: entity.decidedByType, decidedById: entity.decidedById, decisionComment: entity.decisionComment, decidedAt: entity.decidedAt?.toISOString() }
}
