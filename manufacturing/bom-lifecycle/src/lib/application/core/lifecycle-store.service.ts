import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import type { EntityManager } from 'typeorm'
import { DataSource } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import { FlowTemplateRegistry, type FlowRouteDecision } from '../../domain/flow-template.registry'
import { LifecycleCaseAggregate } from '../../domain/lifecycle-case.aggregate'
import type { JsonObject, LifecycleScope, OperationReceipt } from '../../domain/types'
import { LifecycleCaseEntity, OutboxEventEntity } from '../../infrastructure/entities'
import { lifecycleScopeKey, scopedColumns, scopedWhere } from './scope'
import { FlowRuntimeService, type FlowRouteDecisionChange } from '../flow/flow-runtime.service'
import { appendCasePipelineRefresh } from '../../integration/project-pipeline/bom-pipeline-refresh'

@Injectable()
export class LifecycleStore {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly templates: FlowTemplateRegistry,
    private readonly flowRuntime: FlowRuntimeService
  ) {}

  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(work)
  }

  async requireCase(manager: EntityManager, caseId: string, scope: LifecycleScope) {
    const entity = await manager.getRepository(LifecycleCaseEntity).findOne({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId })
    })
    if (!entity) throw new DomainRuleViolation('case_not_found', `Lifecycle case '${caseId}' was not found`)
    return entity
  }

  assertActionAvailable(entity: LifecycleCaseEntity, actionKey: string) {
    return this.templates.assertActionAvailable(entity.flowTemplateKey, entity.flowTemplateVersion, actionKey)
  }

  hasTerminalSuccessor(entity: LifecycleCaseEntity, nodeKey: string): boolean {
    const template = this.templates.require(entity.flowTemplateKey, entity.flowTemplateVersion)
    const successors = template.edges.filter((edge) => edge.from === nodeKey)
    return successors.length === 1 && !successors[0].conditionKey && successors[0].to === template.terminalNodeKey
  }

  aggregate(entity: LifecycleCaseEntity) {
    return LifecycleCaseAggregate.restore({
      id: entity.id,
      stage: entity.stage,
      revision: entity.revision,
      baselineId: entity.baselineId,
      selectedPbomRootId: entity.selectedPbomRootId,
      pbomMatchRunId: entity.pbomMatchRunId,
      pbomSelectionId: entity.pbomSelectionId,
      technicalBomId: entity.technicalBomId,
      quotationId: entity.quotationId,
      contractId: entity.contractId,
      productionReleaseId: entity.productionReleaseId,
      technicalNoticeId: entity.technicalNoticeId,
      blockers: entity.blockers ?? [],
      versionBundle: entity.versionBundle ?? {}
    })
  }

  async saveAggregate(manager: EntityManager, entity: LifecycleCaseEntity, aggregate: LifecycleCaseAggregate) {
    const snapshot = aggregate.snapshot
    Object.assign(entity, snapshot, {
      // TypeORM intentionally skips undefined properties during save. Persist
      // released aggregate references as SQL NULL so a reparse cannot retain a
      // stale baseline or PBOM pointer in the database.
      baselineId: snapshot.baselineId ?? null,
      selectedPbomRootId: snapshot.selectedPbomRootId ?? null,
      pbomMatchRunId: snapshot.pbomMatchRunId ?? null,
      pbomSelectionId: snapshot.pbomSelectionId ?? null
    })
    return manager.getRepository(LifecycleCaseEntity).save(entity)
  }

  async replay(manager: EntityManager, idempotencyKey: string, scope: LifecycleScope): Promise<OperationReceipt | undefined> {
    const event = await manager.getRepository(OutboxEventEntity).findOne({
      where: scopedWhere<OutboxEventEntity>(scope, { idempotencyKey, scopeKey: lifecycleScopeKey(scope) })
    })
    const receipt = event?.payload?.['receipt']
    return isOperationReceipt(receipt) ? receipt : undefined
  }

  async record(
    manager: EntityManager,
    input: {
      caseId: string
      eventType: string
      aggregateType: string
      aggregateId: string
      idempotencyKey: string
      payload?: JsonObject
      receipt: OperationReceipt
      scope: LifecycleScope
    }
  ) {
    const routeChanges = await this.flowRuntime.reconcile(manager, input.caseId, input.scope)
    for (const change of routeChanges) {
      const routeEvent = manager.getRepository(OutboxEventEntity).create({
        ...scopedColumns(input.scope),
        caseId: input.caseId,
        eventType: change.invalidated ? 'FlowRouteDecisionInvalidated' : 'FlowRouteDecisionChanged',
        aggregateType: 'LifecycleCaseFlow',
        aggregateId: input.caseId,
        idempotencyKey: `${input.idempotencyKey.slice(0, 96)}:flow:${change.routeRevision}`,
        scopeKey: lifecycleScopeKey(input.scope),
        payload: { routeChange: routeChangeToJson(change), receipt: operationReceiptToJson(input.receipt) },
        status: 'pending',
        attemptCount: 0
      })
      await manager.getRepository(OutboxEventEntity).save(routeEvent)
    }
    const entity = manager.getRepository(OutboxEventEntity).create({
      ...scopedColumns(input.scope),
      caseId: input.caseId,
      eventType: input.eventType,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      idempotencyKey: input.idempotencyKey,
      scopeKey: lifecycleScopeKey(input.scope),
      payload: {
        ...(input.payload ?? {}),
        ...(routeChanges.length ? { flowRouteRevision: routeChanges[routeChanges.length - 1].routeRevision } : {}),
        receipt: operationReceiptToJson(input.receipt)
      },
      status: 'pending',
      attemptCount: 0
    })
    await manager.getRepository(OutboxEventEntity).save(entity)
    await appendCasePipelineRefresh(manager, input.scope, await this.requireCase(manager, input.caseId, input.scope))
  }

  receipt(entity: LifecycleCaseEntity, aggregateType: string, aggregateId: string, status: string, changedIds?: string[]): OperationReceipt {
    return {
      aggregateType,
      aggregateId,
      caseId: entity.id,
      revision: entity.revision,
      status,
      stage: entity.stage,
      changedIds
    }
  }

}

function routeChangeToJson(change: FlowRouteDecisionChange): JsonObject {
  const result: JsonObject = {
    routerNodeKey: change.routerNodeKey,
    routeRevision: change.routeRevision
  }
  if (change.invalidated) result['invalidated'] = true
  if (change.decision) result['decision'] = routeDecisionToJson(change.decision)
  return result
}

function routeDecisionToJson(decision: FlowRouteDecision): JsonObject {
  return {
    routerNodeKey: decision.routerNodeKey,
    conditionKey: decision.conditionKey,
    facts: decision.facts,
    factsHash: decision.factsHash,
    reason: decision.reason,
    decidedAt: decision.decidedAt
  }
}

function isOperationReceipt(value: unknown): value is OperationReceipt {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return typeof record['aggregateId'] === 'string' && typeof record['caseId'] === 'string' && typeof record['revision'] === 'number'
}

function operationReceiptToJson(receipt: OperationReceipt): JsonObject {
  const value: JsonObject = {
    aggregateType: receipt.aggregateType,
    aggregateId: receipt.aggregateId,
    caseId: receipt.caseId,
    revision: receipt.revision,
    status: receipt.status,
    stage: receipt.stage
  }
  if (receipt.changedIds) value['changedIds'] = receipt.changedIds
  if (receipt.workspaceProjectId) value['workspaceProjectId'] = receipt.workspaceProjectId
  if (receipt.nextAction) value['nextAction'] = receipt.nextAction
  if (receipt.blockers) {
    value['blockers'] = receipt.blockers.map((blocker) => {
      const item: JsonObject = { code: blocker.code, stage: blocker.stage, message: blocker.message }
      if (blocker.targetId) item['targetId'] = blocker.targetId
      return item
    })
  }
  return value
}
