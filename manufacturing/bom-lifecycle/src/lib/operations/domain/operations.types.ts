import type { JsonObject, LifecycleCaseType } from '../../domain/types'

export type CaseOperationalStatus = 'active' | 'paused' | 'cancelled' | 'completed' | 'archived'
export type CaseOperationalPriority = 'low' | 'normal' | 'high' | 'critical'
export type OperationsSlaState = 'not_started' | 'on_track' | 'due_soon' | 'overdue' | 'stopped' | 'not_applicable'
export type OperationsNodeState = 'not_started' | 'ready' | 'active' | 'blocked' | 'waiting_external' | 'external_verification_pending' | 'completed' | 'not_applicable'
export type OperationsLaneState = 'not_started' | 'ready' | 'active' | 'blocked' | 'waiting_external' | 'completed'
export type OperationsEventType =
  | 'projection_refreshed'
  | 'case_updated'
  | 'case_paused'
  | 'case_resumed'
  | 'case_cancelled'
  | 'case_archived'
  | 'lane_taken_over'
  | 'lane_returned'
  | 'deadline_overridden'
  | 'external_completion_recorded'
  | 'agent_execution_retry_requested'
  | 'router_branch_recalculated'

export interface CaseNodeSlaProjection {
  nodeKey: string
  laneKey?: string
  state: OperationsNodeState
  slaClass: 'standard' | 'extended' | 'none'
  slaState: OperationsSlaState
  readyAt?: string
  firstResponseAt?: string
  startedAt?: string
  blockedAt?: string
  waitingExternalAt?: string
  completedAt?: string
  responseDueAt?: string
  completionDueAt?: string
  completionDueAtOverride?: string
  externalWaitMinutes: number
  historicalEstimate: boolean
}

export interface CaseLaneSlaProjection {
  laneKey: string
  executionAssistantQueue: string
  coordinationQueue: string
  state: OperationsLaneState
  slaState: OperationsSlaState
  readyAt?: string
  firstResponseAt?: string
  completedAt?: string
  responseDueAt?: string
  completionDueAt?: string
  completionDueAtOverride?: string
  takeoverActive: boolean
  nodeCount: number
  completedNodeCount: number
  historicalEstimate: boolean
}

export interface CaseOperationsRow {
  caseId: string
  caseNo: string
  title: string
  caseType: LifecycleCaseType
  flowTemplateKey: string
  flowTemplateVersion: number
  customerCode?: string
  productFamily?: string
  operationalStatus: CaseOperationalStatus
  priority: CaseOperationalPriority
  tags: string[]
  operationsSummary?: string
  currentLaneKey?: string
  currentNodeKey?: string
  responsibleAssistantQueue?: string
  dueSoonCount: number
  overdueCount: number
  blockerCount: number
  externalWaitingCount: number
  promisedCompletionAt?: string
  ageMinutes: number
  createdAt: string
  completedAt?: string
  lastActivityAt: string
  revision: number
  historicalEstimate: boolean
  projectionStatus: 'applied' | 'failed'
  projectionError?: string
}

export interface CaseOperationsAlert {
  alertKey: string
  caseId?: string
  caseNo?: string
  severity: 'info' | 'warning' | 'critical'
  type: 'unassigned_queue' | 'due_soon' | 'overdue' | 'long_blocked' | 'long_external_wait' | 'agent_failures' | 'projection_failure' | 'calendar_horizon'
  title: string
  description: string
  occurredAt: string
}

export interface CaseOperationsDetail {
  row: CaseOperationsRow
  lanes: CaseLaneSlaProjection[]
  nodes: CaseNodeSlaProjection[]
  blockers: Array<{ code: string; message: string; stage: string }>
  agentExecutions: Array<{ id: string; nodeKey?: string; agentKey?: string; status: string; createdAt: string; completedAt?: string; errorMessage?: string }>
  events: Array<{ id: string; eventType: OperationsEventType; action: string; reason?: string; changeSummary: string; actorId?: string; assistantId?: string; createdAt: string; before: JsonObject; after: JsonObject; evidence: JsonObject }>
  projection: OperationsProjectionStatus
}

export interface OperationsProjectionStatus {
  lastProjectedAt?: string
  pendingEventCount: number
  failedEventCount: number
  caseCount: number
  coverageStartedAt?: string
  calendarKey: string
  slaPolicyKey: string
}

export interface OperationsDashboardProjection {
  range: { from: string; to: string; comparisonFrom: string; comparisonTo: string }
  projection: OperationsProjectionStatus
  summary: Record<string, number>
  comparisonSummary: Record<string, number>
  summaryDelta: Record<string, number>
  caseTrend: Array<{ date: string; created: number; completed: number }>
  sla: Array<{ scope: 'node' | 'lane'; achieved: number; dueSoon: number; overdue: number; total: number; rate: number }>
  cycleTime: { totalMedianMinutes: number; totalP90Minutes: number; controllableMedianMinutes: number; controllableP90Minutes: number }
  backlogAge: Array<{ bucket: string; count: number }>
  laneRisk: Array<{ laneKey: string; active: number; dueSoon: number; overdue: number }>
  nodeHeatmap: Array<{ nodeKey: string; active: number; blocked: number; overdue: number; medianMinutes: number }>
  funnel: Array<{ nodeKey: string; reached: number; completed: number; conversionRate: number }>
  blockerReasons: Array<{ reason: string; count: number }>
  externalWaitRatio: number
  agentExecution: { succeeded: number; failed: number; interrupted: number; retried: number; successRate: number }
  highRiskCases: CaseOperationsRow[]
  placeholders: {
    processEfficiency: { metrics: string[]; gaps: string[] }
    businessOutcome: { metrics: string[]; gaps: string[] }
  }
}

export type OperationsMetricRangePreset =
  | 'today'
  | 'last_7_days'
  | 'last_30_days'
  | 'last_90_days'
  | 'this_month'
  | 'previous_month'
  | 'custom'

export type OperationsCommonMetricGroup =
  | 'case_status'
  | 'case_trend'
  | 'sla'
  | 'cycle_time'
  | 'backlog'
  | 'lane_risk'
  | 'node_bottleneck'
  | 'flow_funnel'
  | 'blockers'
  | 'external_wait'
  | 'agent_execution'
  | 'high_risk_cases'

export interface OperationsCommonMetricsQuery {
  rangePreset: OperationsMetricRangePreset
  from?: string
  to?: string
  asOf?: string
  metricGroups: OperationsCommonMetricGroup[]
  includeComparison: boolean
  topN: number
  caseType?: 'sales_inquiry' | 'bom'
  templateKey?: string
  customerCode?: string
  productFamily?: string
  priority?: CaseOperationalPriority
  queue?: string
}

export interface OperationsCommonMetricsProjection {
  rangePreset: OperationsMetricRangePreset
  range: OperationsDashboardProjection['range']
  appliedFilters: Omit<OperationsCommonMetricsQuery, 'metricGroups' | 'includeComparison' | 'topN' | 'from' | 'to' | 'asOf' | 'rangePreset'>
  metricGroups: OperationsCommonMetricGroup[]
  projection: OperationsProjectionStatus
  dataQuality: {
    calculationMode: 'exact' | 'mixed_historical_estimate'
    coverageStartedAt?: string
    note: string
  }
  current: OperationsCommonMetricValues
  comparison?: {
    range: OperationsDashboardProjection['range']
    values: OperationsCommonMetricValues
    deltas: Record<string, number>
  }
}

export interface OperationsCommonMetricValues {
  caseStatus?: Record<string, number>
  caseTrend?: OperationsDashboardProjection['caseTrend']
  sla?: OperationsDashboardProjection['sla']
  cycleTime?: OperationsDashboardProjection['cycleTime']
  backlogAge?: OperationsDashboardProjection['backlogAge']
  laneRisk?: OperationsDashboardProjection['laneRisk']
  nodeBottlenecks?: OperationsDashboardProjection['nodeHeatmap']
  flowFunnel?: OperationsDashboardProjection['funnel']
  blockerReasons?: OperationsDashboardProjection['blockerReasons']
  externalWaitRatio?: number
  agentExecution?: OperationsDashboardProjection['agentExecution']
  highRiskCases?: Array<Pick<CaseOperationsRow,
    'caseId' | 'caseNo' | 'title' | 'operationalStatus' | 'priority' | 'currentLaneKey' | 'currentNodeKey' |
    'responsibleAssistantQueue' | 'dueSoonCount' | 'overdueCount' | 'blockerCount' | 'externalWaitingCount' |
    'ageMinutes' | 'historicalEstimate'>>
}
