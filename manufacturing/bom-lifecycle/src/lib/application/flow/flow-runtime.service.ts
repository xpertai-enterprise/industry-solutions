import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { EntityManager } from 'typeorm'
import type { JsonObject, LifecycleScope } from '../../domain/types'
import { FlowTemplateRegistry, type FlowRouteDecision, type FlowRouteDecisionMap } from '../../domain/flow-template.registry'
import { ConfigurationProjectionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import { BomChangePlanEntity } from '../../technical-notice/infrastructure/technical-notice.entities'
import { scopedWhere } from '../core/scope'

export interface FlowRouteDecisionChange {
  routerNodeKey: string
  routeRevision: number
  decision?: FlowRouteDecision
  invalidated?: boolean
}

@Injectable()
export class FlowRuntimeService {
  constructor(private readonly templates: FlowTemplateRegistry) {}

  async reconcile(manager: EntityManager, caseId: string, scope: LifecycleScope): Promise<FlowRouteDecisionChange[]> {
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!caseEntity) return []
    const template = this.templates.require(caseEntity.flowTemplateKey, caseEntity.flowTemplateVersion)
    if (!template.nodeKeys.includes('new-material-router')) return []
    const plan = caseEntity.flowTemplateKey === 'technical_notice_bom_change' && caseEntity.flowTemplateVersion >= 4
      ? await manager.getRepository(BomChangePlanEntity).findOne({
          where: scopedWhere<BomChangePlanEntity>(scope, { caseId, current: true }),
          order: { revision: 'DESC' }
        })
      : undefined
    const projection = plan ? undefined : await manager.getRepository(ConfigurationProjectionEntity).findOne({
      where: scopedWhere<ConfigurationProjectionEntity>(scope, { caseId, current: true }),
      order: { revision: 'DESC' }
    })
    const decisions: FlowRouteDecisionMap = { ...(caseEntity.flowDecisions ?? {}) }
    const previous = decisions['new-material-router']
    const source = plan ?? projection
    const known = source && ['confirmed', 'materialized'].includes(source.status)
    if (!known) {
      if (!previous) return []
      delete decisions['new-material-router']
      caseEntity.flowDecisions = decisions
      caseEntity.flowRouteRevision = (caseEntity.flowRouteRevision ?? 0) + 1
      await manager.getRepository(LifecycleCaseEntity).save(caseEntity)
      return [{ routerNodeKey: 'new-material-router', routeRevision: caseEntity.flowRouteRevision, invalidated: true }]
    }
    const facts: JsonObject = plan
      ? {
          changePlanId: plan.id,
          changePlanRevision: plan.revision,
          changePlanStatus: plan.status,
          changePlanContentHash: plan.contentHash,
          newMaterialCount: plan.newMaterialCount
        }
      : {
          projectionId: projection!.id,
          projectionRevision: projection!.revision,
          projectionStatus: projection!.status,
          projectionContentHash: projection!.contentHash,
          newMaterialCount: projection!.newMaterialCount
        }
    const factsHash = hashFacts(facts)
    if (previous?.factsHash === factsHash) return []
    const newMaterialCount = source!.newMaterialCount
    const conditionKey = newMaterialCount > 0 ? 'new_material_required' : 'new_material_not_required'
    const decision: FlowRouteDecision = {
      routerNodeKey: 'new-material-router',
      conditionKey,
      facts,
      factsHash,
      reason: newMaterialCount > 0
        ? `Confirmed ${plan ? 'BOM change plan' : 'projection'} contains ${newMaterialCount} new material requirement(s)`
        : `Confirmed ${plan ? 'BOM change plan' : 'projection'} contains no new material requirement`,
      decidedAt: new Date().toISOString()
    }
    decisions['new-material-router'] = decision
    caseEntity.flowDecisions = decisions
    caseEntity.flowRouteRevision = (caseEntity.flowRouteRevision ?? 0) + 1
    await manager.getRepository(LifecycleCaseEntity).save(caseEntity)
    return [{ routerNodeKey: 'new-material-router', routeRevision: caseEntity.flowRouteRevision, decision }]
  }
}

function hashFacts(facts: JsonObject): string {
  return createHash('sha256').update(stableStringify(facts)).digest('hex')
}

function stableStringify(value: JsonObject): string {
  return JSON.stringify(Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))))
}
