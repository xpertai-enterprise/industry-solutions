import { Injectable } from '@nestjs/common'
import type { EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../../domain/errors'
import { buildCaseFeatureProjection } from '../../../domain/case-feature-snapshot'
import type { JsonObject, LifecycleScope } from '../../../domain/types'
import {
  CaseFeatureItemEntity,
  CaseFeatureSnapshotEntity,
  LifecycleCaseEntity,
  RequirementBaselineEntity,
  RequirementItemEntity
} from '../../../infrastructure/entities'
import { CaseMasterDataContextService } from '../master-data-context/case-master-data-context.service'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { scopedColumns, scopedWhere } from '../../core/scope'

@Injectable()
export class CaseFeatureSnapshotService {
  constructor(
    private readonly store: LifecycleStore,
    private readonly masterDataContext: CaseMasterDataContextService
  ) {}

  getCurrent(input: { caseId: string; page?: number; pageSize?: number; scope: LifecycleScope }) {
    return this.store.transaction(async (manager) => {
      const snapshot = await manager.getRepository(CaseFeatureSnapshotEntity).findOne({
        where: scopedWhere<CaseFeatureSnapshotEntity>(input.scope, { caseId: input.caseId }),
        order: { revision: 'DESC' }
      })
      if (!snapshot) return undefined
      const page = Math.max(1, input.page ?? 1)
      const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 50))
      const [items, total] = await manager.getRepository(CaseFeatureItemEntity).findAndCount({
        where: scopedWhere<CaseFeatureItemEntity>(input.scope, { snapshotId: snapshot.id }),
        order: { scopeId: 'ASC', featureKey: 'ASC' },
        skip: (page - 1) * pageSize,
        take: pageSize
      })
      return { ...snapshotView(snapshot), items: items.map(itemView), total, page, pageSize }
    })
  }

  async buildLockedBaselineSnapshot(
    manager: EntityManager,
    input: {
      caseEntity: LifecycleCaseEntity
      baseline: RequirementBaselineEntity
      requirements: RequirementItemEntity[]
      scope: LifecycleScope
    }
  ) {
    const existing = await manager.getRepository(CaseFeatureSnapshotEntity).findOne({
      where: scopedWhere<CaseFeatureSnapshotEntity>(input.scope, { baselineId: input.baseline.id })
    })
    if (existing) return existing
    const context = await this.masterDataContext.requireCurrent(manager, input.caseEntity.id, input.scope)
    const superBom = context.snapshot['superBom']
    const model = superBom && typeof superBom === 'object' && !Array.isArray(superBom)
      ? superBom['model']
      : undefined
    if (!model || typeof model !== 'object' || Array.isArray(model)) {
      throw new DomainRuleViolation('case_master_data_snapshot_invalid', 'The frozen Case master data context does not contain a valid Super BOM model')
    }
    const projection = buildCaseFeatureProjection(
      model as JsonObject,
      input.requirements.map((item) => ({
        id: item.id,
        scopeId: item.scopeId,
        requirementKey: item.requirementKey,
        normalizedValue: item.normalizedValue,
        unit: item.unit,
        status: item.status,
        confidence: item.confidence,
        confidenceBand: item.confidenceBand,
        evidenceCount: item.evidence?.length ?? 0
      }))
    )
    const revision = await manager.getRepository(CaseFeatureSnapshotEntity).count({
      where: scopedWhere<CaseFeatureSnapshotEntity>(input.scope, { caseId: input.caseEntity.id })
    }) + 1
    const snapshotRepository = manager.getRepository(CaseFeatureSnapshotEntity)
    const snapshot = await snapshotRepository.save(snapshotRepository.create({
      ...scopedColumns(input.scope),
      caseId: input.caseEntity.id,
      baselineId: input.baseline.id,
      masterDataContextId: context.id,
      revision,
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
    const itemRepository = manager.getRepository(CaseFeatureItemEntity)
    await itemRepository.save(projection.items.map((item) => itemRepository.create({
      ...scopedColumns(input.scope),
      snapshotId: snapshot.id,
      caseId: input.caseEntity.id,
      baselineId: input.baseline.id,
      ...item
    })))
    return snapshot
  }
}

export function snapshotView(entity: CaseFeatureSnapshotEntity) {
  return {
    id: entity.id,
    caseId: entity.caseId,
    baselineId: entity.baselineId,
    masterDataContextId: entity.masterDataContextId,
    revision: entity.revision,
    status: entity.status,
    superBomVersionId: entity.superBomVersionId,
    superBomVersion: entity.superBomVersion,
    ontologyVersion: entity.ontologyVersion,
    contentHash: entity.contentHash,
    featureCount: entity.featureCount,
    confirmedCount: entity.confirmedCount,
    missingRequiredForMatchCount: entity.missingRequiredForMatchCount,
    validationIssues: entity.validationIssues,
    lockedAt: entity.lockedAt?.toISOString()
  }
}

function itemView(entity: CaseFeatureItemEntity) {
  return {
    id: entity.id,
    scopeId: entity.scopeId,
    featureKey: entity.featureKey,
    featureName: entity.featureName,
    normalizedValue: entity.normalizedValue,
    unit: entity.unit,
    status: entity.status,
    requiredForMatch: entity.requiredForMatch,
    matchPolicy: entity.matchPolicy,
    confidence: entity.confidence,
    confidenceBand: entity.confidenceBand,
    requirementIds: entity.requirementIds,
    evidenceCount: entity.evidenceCount
  }
}
