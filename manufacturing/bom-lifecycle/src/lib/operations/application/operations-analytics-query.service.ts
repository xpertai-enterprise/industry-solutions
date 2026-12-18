import { Injectable } from '@nestjs/common'
import type { LifecycleScope } from '../../domain/types'
import type {
  OperationsCommonMetricGroup,
  OperationsCommonMetricsProjection,
  OperationsCommonMetricsQuery,
  OperationsCommonMetricValues,
  OperationsDashboardProjection,
  OperationsMetricRangePreset
} from '../domain/operations.types'
import { CaseOperationsService } from './case-operations.service'

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1_000
const DAY_MS = 24 * 60 * 60 * 1_000
const MAX_RANGE_MS = 366 * DAY_MS

@Injectable()
export class OperationsAnalyticsQueryService {
  constructor(private readonly operations: CaseOperationsService) {}

  async query(scope: LifecycleScope, input: OperationsCommonMetricsQuery): Promise<OperationsCommonMetricsProjection> {
    const { from, to } = resolveMetricRange(input.rangePreset, input.asOf, input.from, input.to)
    const filters = compactFilters(input)
    const current = await this.operations.dashboard(scope, { ...filters, from, to, page: 1, pageSize: 10_000 })
    const currentValues = selectMetricValues(current, input.metricGroups, input.topN)
    const coverageStartedAt = current.projection.coverageStartedAt
    const mixedHistoricalEstimate = Boolean(coverageStartedAt && from < coverageStartedAt)
    const result: OperationsCommonMetricsProjection = {
      rangePreset: input.rangePreset,
      range: current.range,
      appliedFilters: filters,
      metricGroups: input.metricGroups,
      projection: current.projection,
      dataQuality: {
        calculationMode: mixedHistoricalEstimate ? 'mixed_historical_estimate' : 'exact',
        ...(coverageStartedAt ? { coverageStartedAt } : {}),
        note: mixedHistoricalEstimate
          ? '所选区间早于运营投影精确覆盖起点，部分周期与 SLA 为回溯估算。'
          : '所选区间位于运营投影覆盖范围内；仍以投影状态中的失败与待处理事件数判断完整性。'
      },
      current: currentValues
    }
    if (!input.includeComparison) return result

    const previous = await this.operations.dashboard(scope, {
      ...filters,
      from: current.range.comparisonFrom,
      to: current.range.comparisonTo,
      page: 1,
      pageSize: 10_000
    })
    const previousValues = selectMetricValues(previous, input.metricGroups, input.topN)
    result.comparison = {
      range: previous.range,
      values: previousValues,
      deltas: commonMetricDeltas(currentValues, previousValues)
    }
    return result
  }
}

export function resolveMetricRange(
  preset: OperationsMetricRangePreset,
  asOfInput?: string,
  fromInput?: string,
  toInput?: string
) {
  const asOf = asOfInput ? new Date(asOfInput) : new Date()
  if (!Number.isFinite(asOf.getTime())) throw new Error('operations_invalid_metric_range')

  let from: Date
  let to: Date = asOf
  switch (preset) {
    case 'today':
      from = startOfShanghaiDay(asOf)
      break
    case 'last_7_days':
      from = new Date(asOf.getTime() - 7 * DAY_MS)
      break
    case 'last_30_days':
      from = new Date(asOf.getTime() - 30 * DAY_MS)
      break
    case 'last_90_days':
      from = new Date(asOf.getTime() - 90 * DAY_MS)
      break
    case 'this_month':
      from = startOfShanghaiMonth(asOf)
      break
    case 'previous_month': {
      to = startOfShanghaiMonth(asOf)
      from = startOfShanghaiMonth(new Date(to.getTime() - 1))
      break
    }
    case 'custom':
      if (!fromInput || !toInput) throw new Error('operations_invalid_metric_range')
      from = new Date(fromInput)
      to = new Date(toInput)
      break
  }
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from >= to || to.getTime() - from.getTime() > MAX_RANGE_MS) {
    throw new Error('operations_invalid_metric_range')
  }
  return { from: from.toISOString(), to: to.toISOString() }
}

function startOfShanghaiDay(value: Date) {
  const local = new Date(value.getTime() + SHANGHAI_OFFSET_MS)
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - SHANGHAI_OFFSET_MS)
}

function startOfShanghaiMonth(value: Date) {
  const local = new Date(value.getTime() + SHANGHAI_OFFSET_MS)
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - SHANGHAI_OFFSET_MS)
}

function compactFilters(input: OperationsCommonMetricsQuery): OperationsCommonMetricsProjection['appliedFilters'] {
  return {
    ...(input.caseType ? { caseType: input.caseType } : {}),
    ...(input.templateKey ? { templateKey: input.templateKey } : {}),
    ...(input.customerCode ? { customerCode: input.customerCode } : {}),
    ...(input.productFamily ? { productFamily: input.productFamily } : {}),
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.queue ? { queue: input.queue } : {})
  }
}

function selectMetricValues(
  dashboard: OperationsDashboardProjection,
  groups: OperationsCommonMetricGroup[],
  topN: number
): OperationsCommonMetricValues {
  const selected = new Set(groups)
  return {
    ...(selected.has('case_status') ? { caseStatus: dashboard.summary } : {}),
    ...(selected.has('case_trend') ? { caseTrend: dashboard.caseTrend } : {}),
    ...(selected.has('sla') ? { sla: dashboard.sla } : {}),
    ...(selected.has('cycle_time') ? { cycleTime: dashboard.cycleTime } : {}),
    ...(selected.has('backlog') ? { backlogAge: dashboard.backlogAge } : {}),
    ...(selected.has('lane_risk') ? { laneRisk: [...dashboard.laneRisk].sort(riskScore).slice(0, topN) } : {}),
    ...(selected.has('node_bottleneck') ? { nodeBottlenecks: [...dashboard.nodeHeatmap].sort(bottleneckScore).slice(0, topN) } : {}),
    ...(selected.has('flow_funnel') ? { flowFunnel: dashboard.funnel.slice(0, 50) } : {}),
    ...(selected.has('blockers') ? { blockerReasons: dashboard.blockerReasons.slice(0, topN) } : {}),
    ...(selected.has('external_wait') ? { externalWaitRatio: dashboard.externalWaitRatio } : {}),
    ...(selected.has('agent_execution') ? { agentExecution: dashboard.agentExecution } : {}),
    ...(selected.has('high_risk_cases') ? {
      highRiskCases: dashboard.highRiskCases.slice(0, topN).map((row) => ({
        caseId: row.caseId,
        caseNo: row.caseNo,
        title: row.title,
        operationalStatus: row.operationalStatus,
        priority: row.priority,
        ...(row.currentLaneKey ? { currentLaneKey: row.currentLaneKey } : {}),
        ...(row.currentNodeKey ? { currentNodeKey: row.currentNodeKey } : {}),
        ...(row.responsibleAssistantQueue ? { responsibleAssistantQueue: row.responsibleAssistantQueue } : {}),
        dueSoonCount: row.dueSoonCount,
        overdueCount: row.overdueCount,
        blockerCount: row.blockerCount,
        externalWaitingCount: row.externalWaitingCount,
        ageMinutes: row.ageMinutes,
        historicalEstimate: row.historicalEstimate
      }))
    } : {})
  }
}

function riskScore(left: OperationsDashboardProjection['laneRisk'][number], right: OperationsDashboardProjection['laneRisk'][number]) {
  return (right.overdue * 100 + right.dueSoon * 10 + right.active) - (left.overdue * 100 + left.dueSoon * 10 + left.active)
}

function bottleneckScore(left: OperationsDashboardProjection['nodeHeatmap'][number], right: OperationsDashboardProjection['nodeHeatmap'][number]) {
  return (right.overdue * 1_000 + right.blocked * 100 + right.active * 10 + right.medianMinutes) -
    (left.overdue * 1_000 + left.blocked * 100 + left.active * 10 + left.medianMinutes)
}

function commonMetricDeltas(current: OperationsCommonMetricValues, previous: OperationsCommonMetricValues) {
  return compactNumbers({
    activeCases: delta(current.caseStatus?.['active'], previous.caseStatus?.['active']),
    completedCases: delta(current.caseStatus?.['completed'], previous.caseStatus?.['completed']),
    blockedCases: delta(current.caseStatus?.['blocked'], previous.caseStatus?.['blocked']),
    overdueItems: delta(current.caseStatus?.['overdue'], previous.caseStatus?.['overdue']),
    nodeSlaRatePoints: delta(slaRate(current, 'node'), slaRate(previous, 'node')),
    laneSlaRatePoints: delta(slaRate(current, 'lane'), slaRate(previous, 'lane')),
    totalCycleMedianMinutes: delta(current.cycleTime?.totalMedianMinutes, previous.cycleTime?.totalMedianMinutes),
    externalWaitRatioPoints: delta(current.externalWaitRatio, previous.externalWaitRatio),
    agentSuccessRatePoints: delta(current.agentExecution?.successRate, previous.agentExecution?.successRate)
  })
}

function slaRate(values: OperationsCommonMetricValues, scope: 'node' | 'lane') {
  return values.sla?.find((item) => item.scope === scope)?.rate
}

function delta(current?: number, previous?: number) {
  return current === undefined || previous === undefined ? undefined : Math.round((current - previous) * 100) / 100
}

function compactNumbers(values: Record<string, number | undefined>) {
  return Object.fromEntries(Object.entries(values).filter((entry): entry is [string, number] => entry[1] !== undefined))
}
