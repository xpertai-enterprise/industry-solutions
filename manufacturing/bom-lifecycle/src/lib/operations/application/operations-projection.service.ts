import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, In } from 'typeorm'
import { LifecycleQueryService } from '../../application/core/lifecycle-query.service'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import type { FlowNodeStatus } from '../../application/flow/flow-case-projection.service'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import type { LifecycleScope } from '../../domain/types'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity, OutboxEventEntity } from '../../infrastructure/entities'
import type { OperationsNodeState, OperationsProjectionStatus } from '../domain/operations.types'
import { OperationsSlaCalculatorService } from '../domain/sla-calculator.service'
import { OperationsWorkCalendarService } from '../domain/work-calendar'
import {
  CaseLaneOperationsEntity,
  CaseNodeOperationsEntity,
  CaseOperationsEventEntity,
  CaseOperationsStateEntity,
  OperationsProjectionCheckpointEntity
} from '../infrastructure/operations.entities'

const PROJECTION_EPOCH = new Date('2026-08-27T00:00:00+08:00')

@Injectable()
export class OperationsProjectionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OperationsProjectionService.name)
  private timer?: ReturnType<typeof setInterval>

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly lifecycleQuery: LifecycleQueryService,
    private readonly templates: FlowTemplateRegistry,
    private readonly calendar: OperationsWorkCalendarService,
    private readonly sla: OperationsSlaCalculatorService
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.refreshChangedOrganizations(), 30_000)
    this.timer.unref?.()
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer)
  }

  async refresh(scope: LifecycleScope): Promise<OperationsProjectionStatus> {
    requireOrganizationScope(scope)
    const manager = this.dataSource.manager
    const cases = await manager.getRepository(LifecycleCaseEntity).find({
      where: scopedWhere<LifecycleCaseEntity>(scope, {}),
      order: { createdAt: 'ASC', id: 'ASC' }
    })
    const failedCases = new Map<string, string>()
    for (const caseEntity of cases) {
      try {
        await this.projectCase(caseEntity, scope)
      } catch (error) {
        const message = projectionErrorMessage(error)
        failedCases.set(caseEntity.id, message)
        await this.projectCaseFailure(caseEntity, scope, message)
      }
    }
    await this.checkpointOutbox(scope, failedCases)
    if (failedCases.size) {
      this.logger.warn(`Operations projection degraded for ${failedCases.size} Case(s); unaffected Cases remain available.`)
    }
    return this.status(scope)
  }

  async status(scope: LifecycleScope): Promise<OperationsProjectionStatus> {
    requireOrganizationScope(scope)
    const manager = this.dataSource.manager
    const [caseCount, states, checkpoints, outboxCount] = await Promise.all([
      manager.getRepository(LifecycleCaseEntity).count({ where: scopedWhere<LifecycleCaseEntity>(scope, {}) }),
      manager.getRepository(CaseOperationsStateEntity).find({ where: scopedWhere<CaseOperationsStateEntity>(scope, {}) }),
      manager.getRepository(OperationsProjectionCheckpointEntity).find({ where: scopedWhere<OperationsProjectionCheckpointEntity>(scope, {}) }),
      manager.getRepository(OutboxEventEntity).count({ where: scopedWhere<OutboxEventEntity>(scope, {}) })
    ])
    const applied = checkpoints.filter((item) => item.status === 'applied').length
    const lastProjectedAt = states.map((item) => item.lastProjectedAt?.getTime() ?? 0).sort((a, b) => b - a)[0]
    const coverageStartedAt = states.map((item) => item.projectionStartedAt?.getTime() ?? 0).filter(Boolean).sort((a, b) => a - b)[0]
    return {
      ...(lastProjectedAt ? { lastProjectedAt: new Date(lastProjectedAt).toISOString() } : {}),
      pendingEventCount: Math.max(0, outboxCount - applied),
      failedEventCount: checkpoints.filter((item) => item.status === 'failed').length,
      caseCount,
      ...(coverageStartedAt ? { coverageStartedAt: new Date(coverageStartedAt).toISOString() } : {}),
      calendarKey: this.calendar.calendarKey,
      slaPolicyKey: this.calendar.slaPolicyKey
    }
  }

  private async projectCase(caseEntity: LifecycleCaseEntity, scope: LifecycleScope) {
    const overview = await this.lifecycleQuery.getCaseOverview(caseEntity.id, scope)
    if (!overview) return
    const now = new Date()
    const historicalEstimate = caseEntity.createdAt < PROJECTION_EPOCH
    const stateRepository = this.dataSource.getRepository(CaseOperationsStateEntity)
    let caseState = await stateRepository.findOne({ where: scopedWhere<CaseOperationsStateEntity>(scope, { caseId: caseEntity.id }) })
    if (!caseState) {
      caseState = stateRepository.create({
        ...scopedColumns(scope), caseId: caseEntity.id, operationalStatus: overview.flow.flowStatus === 'completed' ? 'completed' : 'active',
        priority: 'normal', tags: [], calendarKey: this.calendar.calendarKey, slaPolicyKey: this.calendar.slaPolicyKey,
        revision: 1, projectionStartedAt: now, historicalEstimate
      })
    } else if (overview.flow.flowStatus === 'completed' && !['cancelled', 'archived'].includes(caseState.operationalStatus)) {
      caseState.operationalStatus = 'completed'
      caseState.completedAt ??= caseEntity.updatedAt
    }
    caseState.lastActivityAt = caseEntity.updatedAt
    caseState.lastProjectedAt = now
    caseState.projectionStatus = 'applied'
    caseState.projectionError = undefined
    await stateRepository.save(caseState)

    const executionRepository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const executions = await executionRepository.find({
      where: scopedWhere<LifecycleAgentExecutionEntity>(scope, { caseId: caseEntity.id }),
      order: { createdAt: 'ASC', id: 'ASC' }
    })
    const executionByNode = new Map<string, LifecycleAgentExecutionEntity>()
    for (const execution of executions) if (execution.nodeKey && !executionByNode.has(execution.nodeKey)) executionByNode.set(execution.nodeKey, execution)

    const nodeRepository = this.dataSource.getRepository(CaseNodeOperationsEntity)
    const previousNodes = await nodeRepository.find({ where: scopedWhere<CaseNodeOperationsEntity>(scope, { caseId: caseEntity.id }) })
    const previousByKey = new Map(previousNodes.map((item) => [item.nodeKey, item]))
    for (const node of overview.flow.nodes) {
      const definition = this.templates.node(node.nodeKey)
      const previous = previousByKey.get(node.nodeKey)
      const projectedState = nodeState(node.status)
      const preservedExternal = previous && ['waiting_external', 'external_verification_pending'].includes(previous.state) && projectedState !== 'completed'
      const next = previous ?? nodeRepository.create({
        ...scopedColumns(scope), caseId: caseEntity.id, nodeKey: node.nodeKey, laneKey: node.laneKey,
        slaClass: definition.slaClass, state: projectedState, externalWaitMinutes: 0, revision: 1, historicalEstimate
      })
      const priorState = next.state
      next.laneKey = node.laneKey
      next.slaClass = definition.slaClass
      next.state = preservedExternal ? next.state : projectedState
      if (node.visible && ['ready', 'active', 'blocked', 'completed'].includes(node.status)) next.readyAt ??= historicalEstimate ? caseEntity.createdAt : now
      const execution = executionByNode.get(node.nodeKey)
      if (execution) {
        next.firstResponseAt ??= execution.createdAt
        next.startedAt ??= execution.createdAt
      } else if (historicalEstimate && ['active', 'blocked', 'completed'].includes(node.status)) {
        next.firstResponseAt ??= caseEntity.updatedAt
        next.startedAt ??= caseEntity.updatedAt
      }
      if (node.status === 'blocked') next.blockedAt ??= now
      if (node.status === 'completed') next.completedAt ??= historicalEstimate ? caseEntity.updatedAt : now
      if (node.kind === 'router') next.flowFactsHash = node.routeDecision?.factsHash
      const deadlines = this.sla.deadlines(next.readyAt, definition.slaClass)
      next.responseDueAt ??= deadlines.responseDueAt
      next.completionDueAt ??= deadlines.completionDueAt
      if (previous && priorState !== next.state) next.revision += 1
      await nodeRepository.save(next)
    }

    const laneRepository = this.dataSource.getRepository(CaseLaneOperationsEntity)
    const nodes = await nodeRepository.find({ where: scopedWhere<CaseNodeOperationsEntity>(scope, { caseId: caseEntity.id }) })
    for (const lane of overview.flow.lanes) {
      const laneNodes = nodes.filter((node) => node.laneKey === lane.laneKey && node.state !== 'not_applicable')
      const previous = await laneRepository.findOne({ where: scopedWhere<CaseLaneOperationsEntity>(scope, { caseId: caseEntity.id, laneKey: lane.laneKey }) })
      const queue = lane.assistantTemplateKey ?? lane.agentKey ?? lane.executionProfileKey
      const next = previous ?? laneRepository.create({
        ...scopedColumns(scope), caseId: caseEntity.id, laneKey: lane.laneKey, executionAssistantQueue: queue,
        coordinationQueue: queue, state: 'not_started', takeoverActive: false, revision: 1, historicalEstimate
      })
      const priorState = next.state
      const priorCompletionDueAt = next.completionDueAt
      next.executionAssistantQueue = queue
      if (!next.takeoverActive) next.coordinationQueue = queue
      next.state = laneState(laneNodes.map((node) => node.state))
      next.readyAt ??= minDate(laneNodes.map((node) => node.readyAt))
      next.firstResponseAt ??= minDate(laneNodes.map((node) => node.firstResponseAt))
      if (next.state === 'completed') next.completedAt ??= maxDate(laneNodes.map((node) => node.completedAt)) ?? now
      if (next.readyAt) {
        next.responseDueAt ??= this.calendar.addWorkingMinutes(next.readyAt, 4 * 60)
        const completionMinutes = laneNodes.reduce((sum, node) => sum + (this.calendar.budget(node.slaClass)?.completionMinutes ?? 0), 0)
        next.completionDueAt = this.calendar.addWorkingMinutes(next.readyAt, completionMinutes)
      }
      if (previous && priorState !== next.state) next.revision += 1
      await laneRepository.save(next)
      if (previous && priorCompletionDueAt && next.completionDueAt && priorCompletionDueAt.getTime() !== next.completionDueAt.getTime() && overview.flow.routeRevision > 0) {
        const eventRepository = this.dataSource.getRepository(CaseOperationsEventEntity)
        const idempotencyKey = `router-branch:${caseEntity.id}:${lane.laneKey}:${overview.flow.routeRevision}`
        if (!await eventRepository.findOne({ where: scopedWhere<CaseOperationsEventEntity>(scope, { idempotencyKey }) })) {
          await eventRepository.save(eventRepository.create({
            ...scopedColumns(scope), caseId: caseEntity.id, laneKey: lane.laneKey, eventType: 'router_branch_recalculated',
            action: 'refresh_operations_projection', idempotencyKey, changeSummary: 'Router 命中分支变化，重新计算泳道 SLA 截止时间。',
            beforeSnapshot: { completionDueAt: priorCompletionDueAt.toISOString(), routeRevision: overview.flow.routeRevision - 1 },
            afterSnapshot: { completionDueAt: next.completionDueAt.toISOString(), routeRevision: overview.flow.routeRevision }, evidence: {}
          }))
        }
      }
    }
  }

  private async projectCaseFailure(caseEntity: LifecycleCaseEntity, scope: LifecycleScope, errorMessage: string) {
    const repository = this.dataSource.getRepository(CaseOperationsStateEntity)
    const now = new Date()
    let state = await repository.findOne({ where: scopedWhere<CaseOperationsStateEntity>(scope, { caseId: caseEntity.id }) })
    if (!state) {
      state = repository.create({
        ...scopedColumns(scope),
        caseId: caseEntity.id,
        operationalStatus: caseEntity.stage === 'closed' ? 'completed' : 'active',
        priority: 'normal',
        tags: [],
        calendarKey: this.calendar.calendarKey,
        slaPolicyKey: this.calendar.slaPolicyKey,
        revision: 1,
        projectionStartedAt: now,
        historicalEstimate: true,
        projectionStatus: 'failed'
      })
      if (caseEntity.stage === 'closed') state.completedAt = caseEntity.updatedAt
    }
    state.lastActivityAt = caseEntity.updatedAt
    state.lastProjectedAt = now
    state.historicalEstimate = true
    state.projectionStatus = 'failed'
    state.projectionError = errorMessage
    await repository.save(state)
  }

  private async checkpointOutbox(scope: LifecycleScope, failedCases: ReadonlyMap<string, string>) {
    const manager = this.dataSource.manager
    const events = await manager.getRepository(OutboxEventEntity).find({ where: scopedWhere<OutboxEventEntity>(scope, {}), order: { createdAt: 'ASC' } })
    if (!events.length) return
    const existing = await manager.getRepository(OperationsProjectionCheckpointEntity).find({
      where: scopedWhere<OperationsProjectionCheckpointEntity>(scope, { sourceEventId: In(events.map((event) => event.id)) })
    })
    const existingById = new Map(existing.map((item) => [item.sourceEventId, item]))
    const repository = manager.getRepository(OperationsProjectionCheckpointEntity)
    for (const event of events) {
      const failure = failedCases.get(event.caseId)
      const checkpoint = existingById.get(event.id) ?? repository.create({
        ...scopedColumns(scope), sourceEventId: event.id, caseId: event.caseId, attemptCount: 0
      })
      const nextStatus = failure ? 'failed' : 'applied'
      if (checkpoint.status === nextStatus && (nextStatus === 'applied' || checkpoint.errorMessage === failure)) continue
      checkpoint.status = nextStatus
      checkpoint.attemptCount += 1
      checkpoint.projectedAt = new Date()
      checkpoint.errorMessage = failure
      await repository.save(checkpoint)
    }
  }

  private async refreshChangedOrganizations() {
    try {
      const events = await this.dataSource.getRepository(OutboxEventEntity).find({ order: { createdAt: 'DESC' }, take: 500 })
      const scopes = new Map<string, LifecycleScope>()
      for (const event of events) {
        if (!event.organizationId) continue
        const key = `${event.tenantId ?? ''}:${event.organizationId}`
        scopes.set(key, { tenantId: event.tenantId, organizationId: event.organizationId })
      }
      for (const scope of scopes.values()) await this.refresh(scope)
    } catch (error) {
      this.logger.warn(`Operations incremental projection failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

export function requireOrganizationScope(scope: LifecycleScope) {
  if (!scope.organizationId) throw new Error('operations_scope_required')
}

function nodeState(status: FlowNodeStatus): OperationsNodeState {
  return status === 'active' ? 'active' : status === 'blocked' ? 'blocked' : status === 'completed' ? 'completed' : status === 'ready' ? 'ready' : status === 'not_applicable' ? 'not_applicable' : 'not_started'
}

function laneState(states: OperationsNodeState[]): CaseLaneOperationsEntity['state'] {
  if (!states.length || states.every((state) => state === 'not_started')) return 'not_started'
  if (states.every((state) => ['completed', 'not_applicable'].includes(state))) return 'completed'
  if (states.some((state) => state === 'waiting_external' || state === 'external_verification_pending')) return 'waiting_external'
  if (states.some((state) => state === 'blocked')) return 'blocked'
  if (states.some((state) => state === 'active')) return 'active'
  return 'ready'
}

function minDate(values: Array<Date | undefined>) {
  const times = values.flatMap((value) => value ? [value.getTime()] : [])
  return times.length ? new Date(Math.min(...times)) : undefined
}

function maxDate(values: Array<Date | undefined>) {
  const times = values.flatMap((value) => value ? [value.getTime()] : [])
  return times.length ? new Date(Math.max(...times)) : undefined
}

function projectionErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  return message.length > 2_000 ? `${message.slice(0, 1_997)}...` : message
}
