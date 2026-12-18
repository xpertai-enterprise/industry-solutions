import { Injectable } from '@nestjs/common'
import { RetryFlowNodeService } from '../../application/flow/retry-flow-node.service'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, In } from 'typeorm'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import type {
  CaseOperationsAlert,
  CaseOperationsDetail,
  CaseOperationsRow,
  CaseOperationalPriority,
  OperationsDashboardProjection,
  OperationsNodeState
} from '../domain/operations.types'
import { OperationsSlaCalculatorService } from '../domain/sla-calculator.service'
import { OperationsWorkCalendarService } from '../domain/work-calendar'
import {
  CaseLaneOperationsEntity,
  CaseNodeOperationsEntity,
  CaseOperationsEventEntity,
  CaseOperationsStateEntity,
  OperationsProjectionCheckpointEntity
} from '../infrastructure/operations.entities'
import { OperationsProjectionService, requireOrganizationScope } from './operations-projection.service'

export interface OperationsListInput {
  page: number
  pageSize: number
  search?: string
  caseType?: string
  templateKey?: string
  operationalStatus?: string
  priority?: string
  laneKey?: string
  queue?: string
  sla?: string
  blocked?: boolean
  from?: string
  to?: string
  sortBy?: string
  sortDirection?: 'asc' | 'desc'
  customerCode?: string
  productFamily?: string
}

export interface OperationsMutationInput {
  caseId: string
  expectedRevision: number
  idempotencyKey: string
  changeSummary: string
  reason?: string
  scope: LifecycleScope
}

@Injectable()
export class CaseOperationsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly projection: OperationsProjectionService,
    private readonly calendar: OperationsWorkCalendarService,
    private readonly sla: OperationsSlaCalculatorService,
    private readonly templates: FlowTemplateRegistry,
    private readonly retries: RetryFlowNodeService
  ) {}

  async list(scope: LifecycleScope, input: OperationsListInput) {
    requireOrganizationScope(scope)
    await this.ensureProjected(scope)
    const [cases, states, lanes, nodes] = await Promise.all([
      this.dataSource.getRepository(LifecycleCaseEntity).find({ where: scopedWhere<LifecycleCaseEntity>(scope, {}) }),
      this.dataSource.getRepository(CaseOperationsStateEntity).find({ where: scopedWhere<CaseOperationsStateEntity>(scope, {}) }),
      this.dataSource.getRepository(CaseLaneOperationsEntity).find({ where: scopedWhere<CaseLaneOperationsEntity>(scope, {}) }),
      this.dataSource.getRepository(CaseNodeOperationsEntity).find({ where: scopedWhere<CaseNodeOperationsEntity>(scope, {}) })
    ])
    const stateByCase = new Map(states.map((item) => [item.caseId, item]))
    const rows = cases.flatMap((caseEntity) => {
      const state = stateByCase.get(caseEntity.id)
      if (!state) return []
      return [this.row(caseEntity, state, lanes.filter((lane) => lane.caseId === caseEntity.id), nodes.filter((node) => node.caseId === caseEntity.id))]
    })
    const search = input.search?.trim().toLowerCase()
    const filtered = rows.filter((row) => {
      if (search && ![row.caseNo, row.title, row.customerCode, row.productFamily].filter(Boolean).some((value) => value!.toLowerCase().includes(search))) return false
      if (input.caseType && row.caseType !== input.caseType) return false
      if (input.templateKey && row.flowTemplateKey !== input.templateKey) return false
      if (input.operationalStatus && row.operationalStatus !== input.operationalStatus) return false
      if (input.priority && row.priority !== input.priority) return false
      if (input.laneKey && row.currentLaneKey !== input.laneKey) return false
      if (input.queue && row.responsibleAssistantQueue !== input.queue) return false
      if (input.customerCode && row.customerCode !== input.customerCode) return false
      if (input.productFamily && row.productFamily !== input.productFamily) return false
      if (input.sla === 'due_soon' && row.dueSoonCount === 0) return false
      if (input.sla === 'overdue' && row.overdueCount === 0) return false
      if (input.blocked === true && row.blockerCount === 0) return false
      if (input.from && row.lastActivityAt < new Date(input.from).toISOString()) return false
      if (input.to && row.lastActivityAt > new Date(input.to).toISOString()) return false
      return true
    })
    const sortBy = input.sortBy ?? 'lastActivityAt'
    const direction = input.sortDirection === 'asc' ? 1 : -1
    filtered.sort((left, right) => compare((left as unknown as Record<string, unknown>)[sortBy], (right as unknown as Record<string, unknown>)[sortBy]) * direction || left.caseNo.localeCompare(right.caseNo))
    const page = Math.max(1, input.page)
    const pageSize = Math.min(200, Math.max(1, input.pageSize))
    return { items: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length, page, pageSize, projection: await this.projection.status(scope) }
  }

  async detail(scope: LifecycleScope, caseId: string): Promise<CaseOperationsDetail> {
    requireOrganizationScope(scope)
    await this.ensureProjected(scope)
    const manager = this.dataSource.manager
    const [caseEntity, state, lanes, nodes, executions, events] = await Promise.all([
      manager.getRepository(LifecycleCaseEntity).findOne({ where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId }) }),
      manager.getRepository(CaseOperationsStateEntity).findOne({ where: scopedWhere<CaseOperationsStateEntity>(scope, { caseId }) }),
      manager.getRepository(CaseLaneOperationsEntity).find({ where: scopedWhere<CaseLaneOperationsEntity>(scope, { caseId }), order: { createdAt: 'ASC' } }),
      manager.getRepository(CaseNodeOperationsEntity).find({ where: scopedWhere<CaseNodeOperationsEntity>(scope, { caseId }), order: { createdAt: 'ASC' } }),
      manager.getRepository(LifecycleAgentExecutionEntity).find({ where: scopedWhere<LifecycleAgentExecutionEntity>(scope, { caseId }), order: { createdAt: 'DESC' } }),
      manager.getRepository(CaseOperationsEventEntity).find({ where: scopedWhere<CaseOperationsEventEntity>(scope, { caseId }), order: { createdAt: 'DESC' }, take: 500 })
    ])
    if (!caseEntity || !state) throw new Error('operations_case_not_found')
    return {
      row: this.row(caseEntity, state, lanes, nodes),
      lanes: lanes.map((lane) => ({
        laneKey: lane.laneKey, executionAssistantQueue: lane.executionAssistantQueue, coordinationQueue: lane.coordinationQueue,
        state: lane.state, slaState: this.sla.state({ readyAt: lane.readyAt, dueAt: lane.completionDueAtOverride ?? lane.completionDueAt, completedAt: lane.completedAt, operationalStatus: state.operationalStatus }),
        ...dates(lane, ['readyAt', 'firstResponseAt', 'completedAt', 'responseDueAt', 'completionDueAt', 'completionDueAtOverride']),
        takeoverActive: lane.takeoverActive, nodeCount: nodes.filter((node) => node.laneKey === lane.laneKey && node.state !== 'not_applicable').length,
        completedNodeCount: nodes.filter((node) => node.laneKey === lane.laneKey && node.state === 'completed').length,
        historicalEstimate: lane.historicalEstimate
      })),
      nodes: nodes.map((node) => ({
        nodeKey: node.nodeKey, ...(node.laneKey ? { laneKey: node.laneKey } : {}), state: node.state, slaClass: node.slaClass,
        slaState: this.sla.state({ readyAt: node.readyAt, dueAt: node.completionDueAtOverride ?? node.completionDueAt, completedAt: node.completedAt, operationalStatus: state.operationalStatus, waitingExternal: node.state === 'waiting_external' }),
        ...dates(node, ['readyAt', 'firstResponseAt', 'startedAt', 'blockedAt', 'waitingExternalAt', 'completedAt', 'responseDueAt', 'completionDueAt', 'completionDueAtOverride']),
        externalWaitMinutes: node.externalWaitMinutes, historicalEstimate: node.historicalEstimate
      })),
      blockers: caseEntity.blockers.map((blocker) => ({ code: blocker.code, message: blocker.message, stage: blocker.stage })),
      agentExecutions: executions.map((item) => ({
        id: item.id, ...(item.nodeKey ? { nodeKey: item.nodeKey } : {}), ...(item.agentKey ? { agentKey: item.agentKey } : {}), status: item.status,
        createdAt: item.createdAt.toISOString(), ...(item.completedAt ? { completedAt: item.completedAt.toISOString() } : {}), ...(item.errorMessage ? { errorMessage: item.errorMessage } : {})
      })),
      events: events.map((event) => ({
        id: event.id, eventType: event.eventType, action: event.action, ...(event.reason ? { reason: event.reason } : {}),
        changeSummary: event.changeSummary, ...(event.actorId ? { actorId: event.actorId } : {}), ...(event.assistantId ? { assistantId: event.assistantId } : {}),
        createdAt: event.createdAt.toISOString(), before: event.beforeSnapshot, after: event.afterSnapshot, evidence: event.evidence
      })),
      projection: await this.projection.status(scope)
    }
  }

  async alerts(scope: LifecycleScope): Promise<CaseOperationsAlert[]> {
    const result = await this.list(scope, { page: 1, pageSize: 10_000 })
    const executions = await this.dataSource.getRepository(LifecycleAgentExecutionEntity).find({
      where: scopedWhere<LifecycleAgentExecutionEntity>(scope, {}),
      order: { createdAt: 'DESC', id: 'DESC' }
    })
    const alerts = result.items.flatMap((row) => {
      const items: CaseOperationsAlert[] = []
      const common = { caseId: row.caseId, caseNo: row.caseNo, occurredAt: row.lastActivityAt }
      if (!row.responsibleAssistantQueue && ['active', 'paused'].includes(row.operationalStatus)) items.push({ ...common, alertKey: `${row.caseId}:unassigned`, severity: 'critical', type: 'unassigned_queue', title: '缺少责任队列', description: '当前可执行节点没有责任 Assistant 队列。' })
      if (row.dueSoonCount) items.push({ ...common, alertKey: `${row.caseId}:due-soon`, severity: 'warning', type: 'due_soon', title: 'SLA 临期', description: `${row.dueSoonCount} 个节点或泳道即将到期。` })
      if (row.overdueCount) items.push({ ...common, alertKey: `${row.caseId}:overdue`, severity: 'critical', type: 'overdue', title: 'SLA 超时', description: `${row.overdueCount} 个节点或泳道已经超时。` })
      if (row.blockerCount) items.push({ ...common, alertKey: `${row.caseId}:blocked`, severity: 'warning', type: 'long_blocked', title: '流程阻断', description: `${row.blockerCount} 个阻断项需要处置。` })
      if (row.externalWaitingCount) items.push({ ...common, alertKey: `${row.caseId}:external`, severity: 'warning', type: 'long_external_wait', title: '外部等待', description: `${row.externalWaitingCount} 个节点等待外部结果。` })
      if (row.projectionStatus === 'failed') items.push({
        ...common,
        alertKey: `${row.caseId}:projection-failure`,
        severity: 'critical',
        type: 'projection_failure',
        title: 'Case 运营投影降级',
        description: row.projectionError ?? '该 Case 的流程明细暂时无法投影；基础运营行仍可管理。'
      })
      return items
    })
    const rowByCase = new Map(result.items.map((row) => [row.caseId, row]))
    const executionsByCase = new Map<string, LifecycleAgentExecutionEntity[]>()
    for (const execution of executions) executionsByCase.set(execution.caseId, [...(executionsByCase.get(execution.caseId) ?? []), execution])
    for (const [caseId, caseExecutions] of executionsByCase) {
      const consecutiveFailures = caseExecutions.findIndex((execution) => execution.status !== 'failed')
      const failureCount = consecutiveFailures === -1 ? caseExecutions.length : consecutiveFailures
      if (failureCount < 3) continue
      const row = rowByCase.get(caseId)
      alerts.push({
        alertKey: `${caseId}:agent-failures`, caseId, ...(row ? { caseNo: row.caseNo } : {}), severity: 'critical', type: 'agent_failures',
        title: 'Agent 连续失败', description: `最近 ${failureCount} 次 Agent 执行连续失败，请检查执行环境或转人工处理。`, occurredAt: caseExecutions[0]?.createdAt.toISOString() ?? new Date().toISOString()
      })
    }
    if (result.projection.failedEventCount) alerts.push({ alertKey: 'projection-failure', severity: 'critical', type: 'projection_failure', title: '运营投影处理失败', description: `${result.projection.failedEventCount} 个事件投影失败，需要重试。`, occurredAt: new Date().toISOString() })
    if (this.calendar.isCoverageExpiring()) alerts.push({ alertKey: 'calendar-horizon', severity: 'warning', type: 'calendar_horizon', title: '工作日历覆盖不足', description: `工作日历 ${this.calendar.calendarKey} 仅覆盖到 ${this.calendar.coverageThrough}。`, occurredAt: new Date().toISOString() })
    return alerts.sort((left, right) => severity(right.severity) - severity(left.severity) || right.occurredAt.localeCompare(left.occurredAt))
  }

  async update(input: OperationsMutationInput & { priority?: CaseOperationalPriority; tags?: string[]; operationsSummary?: string; promisedCompletionAt?: string; responsibleAssistantQueue?: string }) {
    return this.mutate(input, 'case_updated', 'update_case_operations', (state) => {
      if (input.priority) state.priority = input.priority
      if (input.tags) state.tags = [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))].slice(0, 30)
      if (input.operationsSummary !== undefined) state.operationsSummary = input.operationsSummary.trim() || undefined
      if (input.promisedCompletionAt !== undefined) state.promisedCompletionAt = input.promisedCompletionAt ? new Date(input.promisedCompletionAt) : undefined
      if (input.responsibleAssistantQueue !== undefined) state.responsibleAssistantQueue = input.responsibleAssistantQueue.trim() || undefined
    })
  }

  async pause(input: OperationsMutationInput) { return this.mutate(input, 'case_paused', 'pause_case_operations', (state) => { if (state.operationalStatus !== 'active') throw new Error('operations_invalid_transition'); state.operationalStatus = 'paused'; state.pausedAt = new Date() }) }
  async resume(input: OperationsMutationInput) {
    return this.mutate(input, 'case_resumed', 'resume_case_operations', async (state, manager) => {
      if (state.operationalStatus !== 'paused' || !state.pausedAt) throw new Error('operations_invalid_transition')
      const resumedAt = new Date()
      const pausedWorkingMinutes = this.calendar.workingMinutesBetween(state.pausedAt, resumedAt)
      if (pausedWorkingMinutes > 0) {
        const nodes = await manager.getRepository(CaseNodeOperationsEntity).find({ where: scopedWhere<CaseNodeOperationsEntity>(input.scope, { caseId: input.caseId }) })
        const lanes = await manager.getRepository(CaseLaneOperationsEntity).find({ where: scopedWhere<CaseLaneOperationsEntity>(input.scope, { caseId: input.caseId }) })
        for (const node of nodes.filter((item) => !item.completedAt)) {
          node.responseDueAt = shiftDueAt(this.calendar, node.responseDueAt, pausedWorkingMinutes)
          node.completionDueAt = shiftDueAt(this.calendar, node.completionDueAt, pausedWorkingMinutes)
          node.completionDueAtOverride = shiftDueAt(this.calendar, node.completionDueAtOverride, pausedWorkingMinutes)
          node.revision += 1
        }
        for (const lane of lanes.filter((item) => !item.completedAt)) {
          lane.responseDueAt = shiftDueAt(this.calendar, lane.responseDueAt, pausedWorkingMinutes)
          lane.completionDueAt = shiftDueAt(this.calendar, lane.completionDueAt, pausedWorkingMinutes)
          lane.completionDueAtOverride = shiftDueAt(this.calendar, lane.completionDueAtOverride, pausedWorkingMinutes)
          lane.revision += 1
        }
        await manager.save(nodes)
        await manager.save(lanes)
      }
      state.operationalStatus = 'active'
      state.pausedAt = undefined
    })
  }
  async cancel(input: OperationsMutationInput) { return this.mutate(input, 'case_cancelled', 'cancel_case_operations', (state) => { if (['completed', 'cancelled', 'archived'].includes(state.operationalStatus)) throw new Error('operations_invalid_transition'); state.operationalStatus = 'cancelled'; state.cancelledAt = new Date() }) }
  async archive(input: OperationsMutationInput) { return this.mutate(input, 'case_archived', 'archive_case_operations', (state) => { if (!['completed', 'cancelled'].includes(state.operationalStatus)) throw new Error('operations_invalid_transition'); state.operationalStatus = 'archived'; state.archivedAt = new Date() }) }

  async takeOverLane(input: OperationsMutationInput & { laneKey: string; assistantQueue: string }) {
    return this.mutate(input, 'lane_taken_over', 'take_over_case_lane', async (state, manager) => {
      const lane = await manager.getRepository(CaseLaneOperationsEntity).findOne({ where: scopedWhere<CaseLaneOperationsEntity>(input.scope, { caseId: input.caseId, laneKey: input.laneKey }) })
      if (!lane) throw new Error('operations_invalid_transition')
      lane.takeoverActive = true; lane.takeoverAssistantQueue = input.assistantQueue; lane.coordinationQueue = input.assistantQueue; lane.takeoverReason = input.reason; lane.revision += 1
      await manager.save(lane)
      state.responsibleAssistantQueue = input.assistantQueue
    }, { laneKey: input.laneKey })
  }

  async returnLane(input: OperationsMutationInput & { laneKey: string }) {
    return this.mutate(input, 'lane_returned', 'return_case_lane', async (_state, manager) => {
      const lane = await manager.getRepository(CaseLaneOperationsEntity).findOne({ where: scopedWhere<CaseLaneOperationsEntity>(input.scope, { caseId: input.caseId, laneKey: input.laneKey }) })
      if (!lane?.takeoverActive) throw new Error('operations_invalid_transition')
      lane.takeoverActive = false; lane.takeoverAssistantQueue = undefined; lane.coordinationQueue = lane.executionAssistantQueue; lane.takeoverReason = undefined; lane.revision += 1
      await manager.save(lane)
    }, { laneKey: input.laneKey })
  }

  async recordExternalCompletion(input: OperationsMutationInput & { nodeKey: string; evidence: Record<string, unknown> }) {
    return this.mutate(input, 'external_completion_recorded', 'record_external_completion', async (_state, manager) => {
      const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOne({ where: scopedWhere<LifecycleCaseEntity>(input.scope, { id: input.caseId }) })
      if (!caseEntity) throw new Error('operations_case_not_found')
      const template = this.templates.require(caseEntity.flowTemplateKey, caseEntity.flowTemplateVersion)
      if (!template.nodeKeys.includes(input.nodeKey) || !this.templates.nodeForTemplate(template, input.nodeKey).externalCompletionAllowed) {
        throw new Error('operations_external_completion_not_allowed')
      }
      const node = await manager.getRepository(CaseNodeOperationsEntity).findOne({ where: scopedWhere<CaseNodeOperationsEntity>(input.scope, { caseId: input.caseId, nodeKey: input.nodeKey }) })
      if (!node || ['completed', 'not_applicable'].includes(node.state)) throw new Error('operations_external_completion_not_allowed')
      node.state = 'external_verification_pending'; node.waitingExternalAt ??= new Date(); node.revision += 1
      await manager.save(node)
    }, { nodeKey: input.nodeKey, evidence: toJsonObject(input.evidence) })
  }

  async retryAgentExecution(input: OperationsMutationInput & { executionId: string }) {
    return this.retries.retry(input)
  }

  async bulkUpdate(scope: LifecycleScope, input: { items: Array<{ caseId: string; expectedRevision: number }>; priority?: CaseOperationalPriority; tags?: string[]; responsibleAssistantQueue?: string; idempotencyKey: string; changeSummary: string }) {
    if (input.items.length > 100) throw new Error('operations_action_not_available')
    const results = []
    for (const item of input.items) results.push(await this.update({ ...item, scope, idempotencyKey: `${input.idempotencyKey}:${item.caseId}`, changeSummary: input.changeSummary, priority: input.priority, tags: input.tags, responsibleAssistantQueue: input.responsibleAssistantQueue }))
    return results
  }

  async dashboard(scope: LifecycleScope, input: OperationsListInput & { from: string; to: string }): Promise<OperationsDashboardProjection> {
    const from = new Date(input.from); const to = new Date(input.to); const duration = to.getTime() - from.getTime()
    const comparisonFrom = new Date(from.getTime() - duration)
    const comparisonTo = new Date(from)
    const [current, comparison] = await Promise.all([
      this.list(scope, { ...input, page: 1, pageSize: 10_000 }),
      this.list(scope, { ...input, from: comparisonFrom.toISOString(), to: comparisonTo.toISOString(), page: 1, pageSize: 10_000 })
    ])
    const rows = current.items
    const details = await Promise.all(rows.map((row) => this.detail(scope, row.caseId)))
    const completed = rows.filter((row) => row.operationalStatus === 'completed')
    const nodeSlas = details.flatMap((detail) => detail.nodes).filter((node) => node.slaClass !== 'none')
    const laneSlas = details.flatMap((detail) => detail.lanes)
    const cycleValues = completed.map((row) => row.ageMinutes).sort((a, b) => a - b)
    const controllableCycleValues = completed.map((row) => {
      const detail = details.find((candidate) => candidate.row.caseId === row.caseId)
      return Math.max(0, row.ageMinutes - (detail?.nodes.reduce((sum, node) => sum + node.externalWaitMinutes, 0) ?? 0))
    })
    const activeStates = new Set(['ready', 'active', 'blocked', 'waiting_external', 'external_verification_pending'])
    const executions = details.flatMap((detail) => detail.agentExecutions)
    const summary = dashboardSummary(rows)
    const comparisonSummary = dashboardSummary(comparison.items)
    return {
      range: { from: from.toISOString(), to: to.toISOString(), comparisonFrom: comparisonFrom.toISOString(), comparisonTo: comparisonTo.toISOString() },
      projection: current.projection,
      summary,
      comparisonSummary,
      summaryDelta: Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, value - comparisonSummary[key as keyof typeof comparisonSummary]])),
      caseTrend: dailyTrend(rows, from, to),
      sla: [slaSummary('node', nodeSlas.map((item) => item.slaState)), slaSummary('lane', laneSlas.map((item) => item.slaState))],
      cycleTime: { totalMedianMinutes: percentile(cycleValues, .5), totalP90Minutes: percentile(cycleValues, .9), controllableMedianMinutes: percentile(controllableCycleValues, .5), controllableP90Minutes: percentile(controllableCycleValues, .9) },
      backlogAge: ageBuckets(rows.filter((row) => row.operationalStatus === 'active')),
      laneRisk: [...new Set(details.flatMap((detail) => detail.lanes.map((lane) => lane.laneKey)))].map((laneKey) => {
        const lanes = details.flatMap((detail) => detail.lanes).filter((lane) => lane.laneKey === laneKey)
        return { laneKey, active: lanes.filter((lane) => activeStates.has(lane.state)).length, dueSoon: lanes.filter((lane) => lane.slaState === 'due_soon').length, overdue: lanes.filter((lane) => lane.slaState === 'overdue').length }
      }),
      nodeHeatmap: [...new Set(nodeSlas.map((node) => node.nodeKey))].map((nodeKey) => {
        const nodes = nodeSlas.filter((node) => node.nodeKey === nodeKey)
        return { nodeKey, active: nodes.filter((node) => activeStates.has(node.state)).length, blocked: nodes.filter((node) => node.state === 'blocked').length, overdue: nodes.filter((node) => node.slaState === 'overdue').length, medianMinutes: percentile(nodes.map((node) => durationMinutes(node.readyAt, node.completedAt)), .5) }
      }),
      funnel: funnel(details),
      blockerReasons: blockerReasons(details),
      externalWaitRatio: ratio(nodeSlas.reduce((sum, node) => sum + node.externalWaitMinutes, 0), nodeSlas.reduce((sum, node) => sum + Math.max(0, durationMinutes(node.readyAt, node.completedAt)), 0)),
      agentExecution: { succeeded: executions.filter((item) => item.status === 'succeeded').length, failed: executions.filter((item) => item.status === 'failed').length, interrupted: executions.filter((item) => item.status === 'interrupted').length, retried: details.reduce((sum, detail) => sum + detail.events.filter((event) => event.eventType === 'agent_execution_retry_requested').length, 0), successRate: ratio(executions.filter((item) => item.status === 'succeeded').length, executions.filter((item) => ['succeeded', 'failed'].includes(item.status)).length) },
      highRiskCases: [...rows].sort((left, right) => right.overdueCount - left.overdueCount || right.blockerCount - left.blockerCount || right.ageMinutes - left.ageMinutes).slice(0, 20),
      placeholders: {
        processEfficiency: { metrics: ['节点等待与处理时间拆分', '返工率与路径偏离', '队列利用率与产能预测'], gaps: ['需要稳定的人工操作事件语义', '需要责任队列产能日历'] },
        businessOutcome: { metrics: ['报价转合同率', '订单准交率', '变更成本与毛利影响'], gaps: ['需要 CRM/ERP/MES 业务结果回执', '需要财务口径和订单主键映射'] }
      }
    }
  }

  toCsv(rows: CaseOperationsRow[]) {
    const header = ['Case编号', '标题', 'Case类型', '流程模板', '版本', '客户', '产品族', '运营状态', '优先级', '标签', '当前泳道', '当前节点', '责任队列', '临期', '超时', '阻断', '外部等待', '承诺完成时间', 'Case年龄(分钟)', '最近活动']
    return [header, ...rows.map((row) => [row.caseNo, row.title, row.caseType, row.flowTemplateKey, row.flowTemplateVersion, row.customerCode, row.productFamily, row.operationalStatus, row.priority, row.tags.join('|'), row.currentLaneKey, row.currentNodeKey, row.responsibleAssistantQueue, row.dueSoonCount, row.overdueCount, row.blockerCount, row.externalWaitingCount, row.promisedCompletionAt, row.ageMinutes, row.lastActivityAt])]
      .map((line) => line.map(csvCell).join(',')).join('\r\n')
  }

  private async mutate(
    input: OperationsMutationInput,
    eventType: CaseOperationsEventEntity['eventType'],
    action: string,
    change: (state: CaseOperationsStateEntity, manager: DataSource['manager']) => void | Promise<void>,
    context: { laneKey?: string; nodeKey?: string; evidence?: Record<string, unknown> } = {}
  ) {
    requireOrganizationScope(input.scope)
    return this.dataSource.transaction(async (manager) => {
      const eventRepository = manager.getRepository(CaseOperationsEventEntity)
      const existing = await eventRepository.findOne({ where: scopedWhere<CaseOperationsEventEntity>(input.scope, { idempotencyKey: input.idempotencyKey }) })
      if (existing) return manager.getRepository(CaseOperationsStateEntity).findOneOrFail({ where: scopedWhere<CaseOperationsStateEntity>(input.scope, { caseId: input.caseId }) })
      const repository = manager.getRepository(CaseOperationsStateEntity)
      const state = await repository.findOne({ where: scopedWhere<CaseOperationsStateEntity>(input.scope, { caseId: input.caseId }) })
      if (!state) throw new Error('operations_case_not_found')
      if (state.revision !== input.expectedRevision) throw new Error('operations_stale_revision')
      const before = stateSnapshot(state)
      await change(state, manager)
      state.revision += 1
      const saved = await repository.save(state)
      await eventRepository.save(eventRepository.create({
        ...scopedColumns(input.scope), caseId: input.caseId, eventType, action, idempotencyKey: input.idempotencyKey,
        ...(context.laneKey ? { laneKey: context.laneKey } : {}), ...(context.nodeKey ? { nodeKey: context.nodeKey } : {}),
        changeSummary: input.changeSummary, reason: input.reason, actorId: input.scope.userId, assistantId: input.scope.xpertId,
        beforeSnapshot: before, afterSnapshot: stateSnapshot(saved), evidence: toJsonObject(context.evidence ?? {})
      }))
      return saved
    })
  }

  private row(caseEntity: LifecycleCaseEntity, state: CaseOperationsStateEntity, lanes: CaseLaneOperationsEntity[], nodes: CaseNodeOperationsEntity[]): CaseOperationsRow {
    const activeNode = nodes.find((node) => ['active', 'ready', 'blocked', 'waiting_external', 'external_verification_pending'].includes(node.state))
    const activeLane = lanes.find((lane) => lane.laneKey === activeNode?.laneKey) ?? lanes.find((lane) => ['active', 'ready', 'blocked', 'waiting_external'].includes(lane.state))
    const nodeSlaStates = nodes.map((node) => this.sla.state({ readyAt: node.readyAt, dueAt: node.completionDueAtOverride ?? node.completionDueAt, completedAt: node.completedAt, operationalStatus: state.operationalStatus, waitingExternal: node.state === 'waiting_external' }))
    const laneSlaStates = lanes.map((lane) => this.sla.state({ readyAt: lane.readyAt, dueAt: lane.completionDueAtOverride ?? lane.completionDueAt, completedAt: lane.completedAt, operationalStatus: state.operationalStatus }))
    const lastActivity = state.lastActivityAt ?? caseEntity.updatedAt
    return {
      caseId: caseEntity.id, caseNo: caseEntity.caseNo, title: caseEntity.title, caseType: caseEntity.caseType,
      flowTemplateKey: caseEntity.flowTemplateKey, flowTemplateVersion: caseEntity.flowTemplateVersion,
      ...(caseEntity.customerCode ? { customerCode: caseEntity.customerCode } : {}), ...(caseEntity.productFamily ? { productFamily: caseEntity.productFamily } : {}),
      operationalStatus: state.operationalStatus, priority: state.priority, tags: state.tags,
      ...(state.operationsSummary ? { operationsSummary: state.operationsSummary } : {}),
      ...(activeLane ? { currentLaneKey: activeLane.laneKey } : {}), ...(activeNode ? { currentNodeKey: activeNode.nodeKey } : {}),
      ...(activeLane?.coordinationQueue || state.responsibleAssistantQueue ? { responsibleAssistantQueue: activeLane?.coordinationQueue ?? state.responsibleAssistantQueue } : {}),
      dueSoonCount: [...nodeSlaStates, ...laneSlaStates].filter((value) => value === 'due_soon').length,
      overdueCount: [...nodeSlaStates, ...laneSlaStates].filter((value) => value === 'overdue').length,
      blockerCount: caseEntity.blockers.length + nodes.filter((node) => node.state === 'blocked').length,
      externalWaitingCount: nodes.filter((node) => node.state === 'waiting_external' || node.state === 'external_verification_pending').length,
      ...(state.promisedCompletionAt ? { promisedCompletionAt: state.promisedCompletionAt.toISOString() } : {}),
      ageMinutes: Math.max(0, Math.round(((state.completedAt ?? new Date()).getTime() - caseEntity.createdAt.getTime()) / 60_000)), createdAt: caseEntity.createdAt.toISOString(),
      ...(state.completedAt ? { completedAt: state.completedAt.toISOString() } : {}),
      lastActivityAt: lastActivity.toISOString(), revision: state.revision, historicalEstimate: state.historicalEstimate,
      projectionStatus: state.projectionStatus, ...(state.projectionError ? { projectionError: state.projectionError } : {})
    }
  }

  private async ensureProjected(scope: LifecycleScope) {
    const [caseCount, projectedCount] = await Promise.all([
      this.dataSource.getRepository(LifecycleCaseEntity).count({ where: scopedWhere<LifecycleCaseEntity>(scope, {}) }),
      this.dataSource.getRepository(CaseOperationsStateEntity).count({ where: scopedWhere<CaseOperationsStateEntity>(scope, {}) })
    ])
    if (projectedCount < caseCount) await this.projection.refresh(scope)
  }
}

function stateSnapshot(state: CaseOperationsStateEntity) {
  return toJsonObject({ operationalStatus: state.operationalStatus, priority: state.priority, tags: state.tags, operationsSummary: state.operationsSummary ?? null, promisedCompletionAt: state.promisedCompletionAt?.toISOString() ?? null, responsibleAssistantQueue: state.responsibleAssistantQueue ?? null, revision: state.revision })
}
function toJsonObject(value: Record<string, unknown>) { return JSON.parse(JSON.stringify(value)) as import('../../domain/types').JsonObject }
function dates<T extends object>(value: T, keys: Array<keyof T>) { return Object.fromEntries(keys.flatMap((key) => value[key] instanceof Date ? [[key, (value[key] as Date).toISOString()]] : [])) }
function compare(left: unknown, right: unknown) { return typeof left === 'number' && typeof right === 'number' ? left - right : String(left ?? '').localeCompare(String(right ?? '')) }
function severity(value: CaseOperationsAlert['severity']) { return value === 'critical' ? 3 : value === 'warning' ? 2 : 1 }
function shiftDueAt(calendar: OperationsWorkCalendarService, value: Date | undefined, minutes: number) { return value ? calendar.addWorkingMinutes(value, minutes) : undefined }
function csvCell(value: unknown) { const text = value === undefined || value === null ? '' : String(value); const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text; return `"${safe.replace(/"/g, '""')}"` }
function percentile(values: number[], quantile: number) { if (!values.length) return 0; const sorted = [...values].sort((a, b) => a - b); return Math.round(sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * quantile) - 1))]) }
function ratio(numerator: number, denominator: number) { return denominator ? Math.round((numerator / denominator) * 10_000) / 100 : 0 }
function durationMinutes(start?: string, end?: string) { return start ? Math.max(0, Math.round(((end ? new Date(end) : new Date()).getTime() - new Date(start).getTime()) / 60_000)) : 0 }
function ageBuckets(rows: CaseOperationsRow[]) { const buckets = [{ bucket: '0–1天', min: 0, max: 1440 }, { bucket: '1–3天', min: 1440, max: 4320 }, { bucket: '3–7天', min: 4320, max: 10080 }, { bucket: '7天以上', min: 10080, max: Number.POSITIVE_INFINITY }]; return buckets.map((bucket) => ({ bucket: bucket.bucket, count: rows.filter((row) => row.ageMinutes >= bucket.min && row.ageMinutes < bucket.max).length })) }
function slaSummary(scope: 'node' | 'lane', values: string[]) { const achieved = values.filter((value) => ['on_track', 'stopped'].includes(value)).length; const dueSoon = values.filter((value) => value === 'due_soon').length; const overdue = values.filter((value) => value === 'overdue').length; const total = achieved + dueSoon + overdue; return { scope, achieved, dueSoon, overdue, total, rate: ratio(achieved, total) } }
function dailyTrend(rows: CaseOperationsRow[], from: Date, to: Date) { const result = []; const cursor = new Date(from); cursor.setUTCHours(0, 0, 0, 0); while (cursor <= to && result.length < 366) { const date = cursor.toISOString().slice(0, 10); result.push({ date, created: rows.filter((row) => row.createdAt.startsWith(date)).length, completed: rows.filter((row) => row.completedAt?.startsWith(date)).length }); cursor.setUTCDate(cursor.getUTCDate() + 1) } return result }
function dashboardSummary(rows: CaseOperationsRow[]) { return { active: rows.filter((row) => row.operationalStatus === 'active').length, paused: rows.filter((row) => row.operationalStatus === 'paused').length, blocked: rows.filter((row) => row.blockerCount > 0).length, externalWaiting: rows.filter((row) => row.externalWaitingCount > 0).length, completed: rows.filter((row) => row.operationalStatus === 'completed').length, dueSoon: rows.reduce((sum, row) => sum + row.dueSoonCount, 0), overdue: rows.reduce((sum, row) => sum + row.overdueCount, 0) } }
function funnel(details: CaseOperationsDetail[]) { const keys = [...new Set(details.flatMap((detail) => detail.nodes.map((node) => node.nodeKey)))]; return keys.map((nodeKey) => { const nodes = details.flatMap((detail) => detail.nodes).filter((node) => node.nodeKey === nodeKey); const reached = nodes.filter((node) => node.state !== 'not_started' && node.state !== 'not_applicable').length; const completed = nodes.filter((node) => node.state === 'completed').length; return { nodeKey, reached, completed, conversionRate: ratio(completed, reached) } }) }
function blockerReasons(details: CaseOperationsDetail[]) { const counts = new Map<string, number>(); for (const blocker of details.flatMap((detail) => detail.blockers)) counts.set(blocker.code, (counts.get(blocker.code) ?? 0) + 1); return [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count) }
