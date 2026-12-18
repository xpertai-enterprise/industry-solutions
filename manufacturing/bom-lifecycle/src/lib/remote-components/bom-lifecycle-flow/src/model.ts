import type { JsonObject, JsonValue } from './bridge'
import { objectArray, objectValue, stringValue } from './bridge'
import type { SupportedLocale } from './i18n'

export type FlowStatus = 'not_started' | 'ready' | 'active' | 'blocked' | 'completed' | 'not_applicable'
export type AgentExecutionStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'interrupted' | 'unknown'
export type FlowAccessLevel = 'manage' | 'overview_only' | 'system_readonly'
export type FlowRuntimeBinding = 'current_primary' | 'external_assistant' | 'orchestrator_child' | 'system' | 'unavailable'
export type FlowExecutionUnavailableReason = 'assistant_binding_missing' | 'assistant_binding_ambiguous' | 'assistant_binding_incompatible' | 'assistant_unpublished'

export interface AgentExecutionSummary {
  id: string
  workflow: string
  nodeKey: string
  executionProfileKey: string
  agentKey: string
  executorAssistantTemplateKey: string
  executorAssistantTitle: string
  executorPublishedVersion: string
  dispatchMode: 'current_primary' | 'workbench_external' | 'chat_external' | ''
  runtimeBinding: FlowRuntimeBinding
  status: AgentExecutionStatus
  conversationId: string
  executionId: string
  threadId: string
  startedAt: string
  updatedAt: string
  completedAt: string
}

export interface FlowColumn { key: string; title: string; iconKey: string; kind: 'task' | 'router' | 'terminal' }
export interface AssistantAvatar {
  emoji: { id: string; colons: string; unified: string }
  background: string
}
export interface OperationsSlaSummary {
  state: string
  slaState: 'not_started' | 'on_track' | 'due_soon' | 'overdue' | 'stopped' | 'not_applicable'
  responseDueAt: string
  completionDueAt: string
  completionDueAtOverride: string
  historicalEstimate: boolean
}
export interface FlowLane {
  key: string
  title: string
  subtitle: string
  iconKey: string
  executionProfileKeys: string[]
  executionProfileKey: string
  accountableRoleKey: string
  agentKey: string
  assistantTemplateKey: string
  assistantTitle: string
  assistantAvatar?: AssistantAvatar
  accessLevel: FlowAccessLevel
  runtimeBinding: FlowRuntimeBinding
  assistantPublishedVersion: string
  executionUnavailableReason: FlowExecutionUnavailableReason | ''
  operationsSla?: OperationsSlaSummary
}
export interface FlowEdge {
  from: string
  to: string
  conditionKey: string
  routeState: 'unconditional' | 'candidate' | 'selected' | 'not_applicable'
}

export interface FlowExecutionProfile {
  key: string
  title: string
  agentKey: string
  assistantTemplateKey: string
  assistantTitle: string
  middlewareBindings: Array<{ providerKey: string; mode: string }>
  featureKeys: string[]
  viewKeys: string[]
}

export interface FlowViewer {
  primaryAgentKey: string
  assistantTitle: string
  assistantKind: 'orchestrator' | 'role_or_unknown' | 'unknown'
  availableAgents: Array<{ key: string; title: string; role: string }>
}

export interface FlowNode {
  id: string
  columnKey: string
  kind: 'task' | 'router' | 'terminal'
  lane: string
  presentationLane: string
  title: string
  description: string
  identifier: string
  meta: string
  status: FlowStatus
  workspaceKey: string
  workspaceMode: string
  accountableRoleKey: string
  executionProfileKey: string
  executionProfileTitle: string
  executionMode: 'agent_assisted' | 'human' | 'system'
  executorAgentKey: string
  assistantTemplateKey: string
  fallbackPolicy: string
  requiredFeatureKeys: string[]
  iconKey: string
  blockingReasons: string[]
  allowedActions: string[]
  executable: boolean
  accessLevel: FlowAccessLevel
  canOpenDetails: boolean
  canOpenWorkspace: boolean
  canExecute: boolean
  accessReason: 'assistant_lane_mismatch' | 'missing_feature' | 'system_node' | ''
  runtimeBinding: FlowRuntimeBinding
  executionUnavailableReason: FlowExecutionUnavailableReason | ''
  routeDecision?: {
    conditionKey: string
    factsHash: string
    reason: string
    decidedAt: string
  }
  agentExecutions: AgentExecutionSummary[]
  operationsSla?: OperationsSlaSummary
}

export interface FlowProjection {
  templateKey: string
  templateVersion: number
  templateTitle: string
  routeRevision: number
  flowStatus: 'active' | 'blocked' | 'completed'
  columns: FlowColumn[]
  lanes: FlowLane[]
  nodes: FlowNode[]
  edges: FlowEdge[]
  executionProfiles: FlowExecutionProfile[]
  viewer: FlowViewer
  executableNodeKeys: string[]
  executableNodes: Array<{ nodeKey: string; executionProfileKey: string; executionMode: string; fallbackPolicy: string }>
}

export function buildFlowProjection(data: JsonObject | undefined, locale: SupportedLocale): FlowProjection {
  const overview = objectValue(data?.['overview']) ?? {}
  const projection = objectValue(overview['flow']) ?? {}
  const agentExecutions = buildAgentExecutions(data)
  const executionProfiles = objectArray(projection['executionProfiles']).map((item) => ({
    key: stringValue(item['executionProfileKey']),
    title: localized(item['title'], locale),
    agentKey: stringValue(item['agentKey']),
    assistantTemplateKey: stringValue(item['standaloneAssistantTemplateKey']),
    assistantTitle: stringValue(item['standaloneAssistantTitle']),
    middlewareBindings: objectArray(item['middlewareBindings']).map((binding) => ({
      providerKey: stringValue(binding['providerKey']), mode: stringValue(binding['mode'])
    })).filter((binding) => binding.providerKey),
    featureKeys: stringArray(item['featureKeys']),
    viewKeys: stringArray(item['viewKeys'])
  })).filter((profile) => profile.key)
  const executionProfileTitles = new Map(executionProfiles.map((profile) => [profile.key, profile.title]))
  const columns = objectArray(projection['columns']).map((item) => ({
    key: stringValue(item['columnKey']), title: localized(item['title'], locale), iconKey: stringValue(item['iconKey']),
    kind: normalizeNodeKind(stringValue(item['kind']))
  })).filter((item) => item.key)
  const lanes = objectArray(projection['lanes']).map((item) => ({
    key: stringValue(item['laneKey']), title: localized(item['title'], locale), subtitle: localized(item['subtitle'], locale), iconKey: stringValue(item['iconKey']),
    executionProfileKeys: stringArray(item['executionProfileKeys']),
    executionProfileKey: stringValue(item['executionProfileKey']),
    accountableRoleKey: stringValue(item['accountableRoleKey']),
    agentKey: stringValue(item['agentKey']),
    assistantTemplateKey: stringValue(item['assistantTemplateKey']),
    assistantTitle: stringValue(item['assistantTitle']),
    assistantAvatar: buildAssistantAvatar(item['assistantAvatar']),
    assistantPublishedVersion: stringValue(item['assistantPublishedVersion']),
    accessLevel: normalizeAccessLevel(stringValue(item['accessLevel'])),
    runtimeBinding: normalizeRuntimeBinding(stringValue(item['runtimeBinding'])),
    executionUnavailableReason: normalizeExecutionUnavailableReason(stringValue(item['executionUnavailableReason'])),
    operationsSla: buildOperationsSla(item['operationsSla'])
  })).filter((item) => item.key)
  const nodes = objectArray(projection['nodes']).filter((item) => item['visible'] !== false).map((item) => {
    const workspaceKey = stringValue(item['workspaceKey'])
    const nodeId = stringValue(item['nodeKey'])
    const executionProfileKey = stringValue(item['executionProfileKey'])
    return {
      id: nodeId,
      columnKey: stringValue(item['columnKey']) || nodeId,
      kind: normalizeNodeKind(stringValue(item['kind'])),
      lane: stringValue(item['laneKey']),
      presentationLane: stringValue(item['presentationLaneKey']) || stringValue(item['laneKey']),
      title: localized(item['title'], locale),
      description: localized(item['description'], locale),
      identifier: stringValue(item['identifier']),
      meta: stringValue(item['meta']),
      status: normalizeFlowStatus(stringValue(item['status'])),
      workspaceKey,
      workspaceMode: stringValue(item['workspaceMode']),
      accountableRoleKey: stringValue(item['accountableRoleKey']),
      executionProfileKey,
      executionProfileTitle: executionProfileTitles.get(executionProfileKey) ?? executionProfileKey,
      executionMode: normalizeExecutionMode(stringValue(item['executionMode'])),
      executorAgentKey: stringValue(item['executorAgentKey']),
      assistantTemplateKey: stringValue(item['assistantTemplateKey']),
      fallbackPolicy: stringValue(item['fallbackPolicy']),
      requiredFeatureKeys: stringArray(item['requiredFeatureKeys']),
      iconKey: stringValue(item['iconKey']),
      blockingReasons: stringArray(item['blockingReasons']),
      allowedActions: stringArray(item['allowedActions']),
      executable: item['executable'] === true,
      accessLevel: normalizeAccessLevel(stringValue(item['accessLevel'])),
      canOpenDetails: item['canOpenDetails'] === true,
      canOpenWorkspace: item['canOpenWorkspace'] === true,
      canExecute: item['canExecute'] === true,
      accessReason: normalizeAccessReason(stringValue(item['accessReason'])),
      runtimeBinding: normalizeRuntimeBinding(stringValue(item['runtimeBinding'])),
      executionUnavailableReason: normalizeExecutionUnavailableReason(stringValue(item['executionUnavailableReason'])),
      routeDecision: buildRouteDecision(item['routeDecision']),
      agentExecutions: recentExecutions(agentExecutions.filter((execution) => execution.nodeKey === nodeId), 10),
      operationsSla: buildOperationsSla(item['operationsSla'])
    } satisfies FlowNode
  })
  const edges = objectArray(projection['edges']).map((item) => ({
    from: stringValue(item['from']), to: stringValue(item['to']), conditionKey: stringValue(item['conditionKey']),
    routeState: normalizeRouteState(stringValue(item['routeState']))
  })).filter((item) => item.from && item.to)
  const executableNodes = objectArray(projection['executableNodes']).map((item) => ({
    nodeKey: stringValue(item['nodeKey']), executionProfileKey: stringValue(item['executionProfileKey']),
    executionMode: stringValue(item['executionMode']), fallbackPolicy: stringValue(item['fallbackPolicy'])
  })).filter((item) => item.nodeKey)
  const viewerValue = objectValue(projection['viewer']) ?? {}
  const viewer: FlowViewer = {
    primaryAgentKey: stringValue(viewerValue['primaryAgentKey']),
    assistantTitle: stringValue(viewerValue['assistantTitle']),
    assistantKind: normalizeAssistantKind(stringValue(viewerValue['assistantKind'])),
    availableAgents: objectArray(viewerValue['availableAgents']).map((agent) => ({
      key: stringValue(agent['key']), title: stringValue(agent['title']), role: stringValue(agent['role'])
    })).filter((agent) => agent.key)
  }
  return {
    templateKey: stringValue(projection['templateKey']),
    templateVersion: typeof projection['templateVersion'] === 'number' ? projection['templateVersion'] : 1,
    templateTitle: localized(projection['templateTitle'], locale),
    routeRevision: typeof projection['routeRevision'] === 'number' ? projection['routeRevision'] : 0,
    flowStatus: normalizeFlowState(stringValue(projection['flowStatus'])),
    columns,
    lanes,
    nodes,
    edges,
    executionProfiles,
    viewer,
    executableNodeKeys: executableNodes.map((item) => item.nodeKey),
    executableNodes
  }
}

function buildOperationsSla(value: JsonValue | undefined): OperationsSlaSummary | undefined {
  const item = objectValue(value)
  if (!item) return undefined
  const slaState = stringValue(item['slaState'])
  return {
    state: stringValue(item['state']),
    slaState: ['not_started', 'on_track', 'due_soon', 'overdue', 'stopped', 'not_applicable'].includes(slaState)
      ? slaState as OperationsSlaSummary['slaState']
      : 'not_started',
    responseDueAt: stringValue(item['responseDueAt']),
    completionDueAt: stringValue(item['completionDueAt']),
    completionDueAtOverride: stringValue(item['completionDueAtOverride']),
    historicalEstimate: item['historicalEstimate'] === true
  }
}

function normalizeAccessLevel(value: string): FlowAccessLevel {
  if (value === 'manage' || value === 'system_readonly') return value
  return 'overview_only'
}

function normalizeRuntimeBinding(value: string): FlowRuntimeBinding {
  if (value === 'current_primary' || value === 'external_assistant' || value === 'orchestrator_child' || value === 'system') return value
  return 'unavailable'
}

function normalizeRouteState(value: string): FlowEdge['routeState'] {
  if (value === 'candidate' || value === 'selected' || value === 'not_applicable') return value
  return 'unconditional'
}

function normalizeAccessReason(value: string): FlowNode['accessReason'] {
  if (value === 'assistant_lane_mismatch' || value === 'missing_feature' || value === 'system_node') return value
  return ''
}

function normalizeExecutionUnavailableReason(value: string): FlowExecutionUnavailableReason | '' {
  if (
    value === 'assistant_binding_missing'
    || value === 'assistant_binding_ambiguous'
    || value === 'assistant_binding_incompatible'
    || value === 'assistant_unpublished'
  ) return value
  return ''
}

function normalizeDispatchMode(value: string): AgentExecutionSummary['dispatchMode'] {
  if (value === 'current_primary' || value === 'workbench_external' || value === 'chat_external') return value
  return ''
}

function normalizeAssistantKind(value: string): FlowViewer['assistantKind'] {
  if (value === 'orchestrator' || value === 'role_or_unknown') return value
  return 'unknown'
}

export function buildFlowNodes(data: JsonObject | undefined, locale: SupportedLocale = 'en-US'): FlowNode[] {
  return buildFlowProjection(data, locale).nodes
}

export function buildAgentExecutions(data: JsonObject | undefined): AgentExecutionSummary[] {
  const overview = objectValue(data?.['overview']) ?? {}
  return objectArray(overview['agentExecutions']).map((value) => ({
    id: stringValue(value['id']), workflow: stringValue(value['workflow']),
    nodeKey: stringValue(value['nodeKey']) || legacyNodeKey(stringValue(value['workflow'])),
    executionProfileKey: stringValue(value['executionProfileKey']), agentKey: stringValue(value['agentKey']),
    executorAssistantTemplateKey: stringValue(value['executorAssistantTemplateKey']),
    executorAssistantTitle: stringValue(value['executorAssistantTitle']),
    executorPublishedVersion: stringValue(value['executorPublishedVersion']),
    dispatchMode: normalizeDispatchMode(stringValue(value['dispatchMode'])),
    runtimeBinding: normalizeRuntimeBinding(stringValue(value['runtimeBinding'])),
    status: normalizeAgentExecutionStatus(stringValue(value['status'])), conversationId: stringValue(value['conversationId']),
    executionId: stringValue(value['executionId']), threadId: stringValue(value['threadId']), startedAt: stringValue(value['startedAt']),
    updatedAt: stringValue(value['updatedAt']), completedAt: stringValue(value['completedAt'])
  })).filter((execution) => execution.id || execution.workflow)
}

export function buildLaneAgentExecutions(data: JsonObject | undefined): Record<string, AgentExecutionSummary[]> {
  const overview = objectValue(data?.['overview']) ?? {}
  const projection = objectValue(overview['flow']) ?? {}
  const laneByNode = new Map(objectArray(projection['nodes']).map((node) => [stringValue(node['nodeKey']), stringValue(node['laneKey'])]))
  const grouped = buildAgentExecutions(data).reduce<Record<string, AgentExecutionSummary[]>>((result, execution) => {
    const lane = laneByNode.get(execution.nodeKey)
    if (!lane) return result
    ;(result[lane] ??= []).push(execution)
    return result
  }, {})
  for (const [laneKey, executions] of Object.entries(grouped)) grouped[laneKey] = recentExecutions(executions, 10)
  return grouped
}

function legacyNodeKey(workflow: string) {
  if (workflow === 'requirement_extraction') return 'requirement-baseline'
  return ''
}

function normalizeExecutionMode(value: string): FlowNode['executionMode'] {
  if (value === 'human' || value === 'system') return value
  return 'agent_assisted'
}

function localized(value: JsonValue | undefined, locale: SupportedLocale) {
  if (typeof value === 'string') return value
  const record = objectValue(value)
  if (!record) return ''
  return locale === 'zh-Hans'
    ? stringValue(record['zh_Hans']) || stringValue(record['en_US'])
    : stringValue(record['en_US']) || stringValue(record['zh_Hans'])
}

function stringArray(value: JsonValue | undefined) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function buildAssistantAvatar(value: JsonValue | undefined): AssistantAvatar | undefined {
  const avatar = objectValue(value)
  const emoji = objectValue(avatar?.['emoji'])
  const unified = stringValue(emoji?.['unified'])
  if (!unified) return undefined
  return {
    emoji: {
      id: stringValue(emoji?.['id']),
      colons: stringValue(emoji?.['colons']),
      unified
    },
    background: stringValue(avatar?.['background'])
  }
}

function buildRouteDecision(value: JsonValue | undefined): FlowNode['routeDecision'] {
  const decision = objectValue(value)
  const conditionKey = stringValue(decision?.['conditionKey'])
  if (!conditionKey) return undefined
  return {
    conditionKey,
    factsHash: stringValue(decision?.['factsHash']),
    reason: stringValue(decision?.['reason']),
    decidedAt: stringValue(decision?.['decidedAt'])
  }
}

function normalizeFlowStatus(value: string): FlowStatus {
  if (['not_started', 'ready', 'active', 'blocked', 'completed', 'not_applicable'].includes(value)) return value as FlowStatus
  return 'not_started'
}

function normalizeNodeKind(value: string): FlowNode['kind'] {
  if (value === 'router' || value === 'terminal') return value
  return 'task'
}

function normalizeFlowState(value: string): FlowProjection['flowStatus'] {
  if (value === 'blocked' || value === 'completed') return value
  return 'active'
}

function normalizeAgentExecutionStatus(value: string): AgentExecutionStatus {
  if (['queued', 'running', 'succeeded', 'failed', 'interrupted'].includes(value)) return value as AgentExecutionStatus
  return 'unknown'
}

function executionTimestamp(execution: AgentExecutionSummary) {
  const value = execution.completedAt || execution.updatedAt || execution.startedAt
  const timestamp = value ? new Date(value).getTime() : 0
  return Number.isNaN(timestamp) ? 0 : timestamp
}

function recentExecutions(executions: AgentExecutionSummary[], limit: number) {
  return [...executions]
    .sort((left, right) => executionTimestamp(right) - executionTimestamp(left))
    .slice(0, limit)
    .sort((left, right) => executionTimestamp(left) - executionTimestamp(right))
}
