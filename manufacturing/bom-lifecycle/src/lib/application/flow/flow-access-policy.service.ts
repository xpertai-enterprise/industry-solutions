import { Injectable } from '@nestjs/common'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../../assistant/assistant-role.constants'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import type { FlowAssistantAvatar } from './flow-execution-profile.registry'
import type { FlowCaseProjection, FlowLaneProjection, FlowNodeProjection } from './flow-case-projection.service'

export type FlowAccessLevel = 'manage' | 'overview_only' | 'system_readonly'
export type FlowRuntimeBinding = 'current_primary' | 'external_assistant' | 'orchestrator_child' | 'system' | 'unavailable'
export type FlowAccessReason = 'assistant_lane_mismatch' | 'missing_feature' | 'system_node'
export type FlowExecutionUnavailableReason =
  | 'assistant_binding_missing'
  | 'assistant_binding_ambiguous'
  | 'assistant_binding_incompatible'
  | 'assistant_unpublished'

export interface SafeAvailableAgent {
  key: string
  title?: string
  role?: string
}

export interface SafeAvailableAssistant {
  title: string
  name: string
  avatar?: FlowAssistantAvatar
  templateSource: {
    templateId: string
    templateKey: string
    pluginName?: string
    source?: string
  } | null
  primaryAgentKey?: string
  publishedVersion?: string
  status: 'available' | 'incompatible' | 'unpublished' | 'cross_organization'
}

export interface FlowViewerContext {
  activeAgentKey?: string | null
  assistantTitle?: string | null
  availableFeatureKeys?: readonly string[]
  availableAgents?: readonly SafeAvailableAgent[]
  availableAssistants?: readonly SafeAvailableAssistant[]
  readOnly?: boolean
}

@Injectable()
export class FlowAccessPolicyService {
  apply(projection: FlowCaseProjection, viewer: FlowViewerContext): FlowCaseProjection {
    const activeAgentKey = viewer.activeAgentKey?.trim() || undefined
    const availableFeatures = new Set(viewer.availableFeatureKeys ?? [])
    const availableAgentKeys = new Set((viewer.availableAgents ?? []).map((agent) => agent.key))
    const orchestrator = activeAgentKey === BOM_LIFECYCLE_AGENT_KEYS.orchestrator
    const nodes = projection.nodes.map((node) => this.projectNode(
      node,
      activeAgentKey,
      orchestrator,
      availableFeatures,
      availableAgentKeys,
      viewer.availableAssistants ?? [],
      viewer.readOnly === true
    ))
    const lanes = projection.lanes.map((lane) => this.projectLane(
      lane,
      nodes,
      activeAgentKey,
      orchestrator,
      availableAgentKeys,
      viewer.assistantTitle,
      viewer.availableAgents ?? [],
      viewer.availableAssistants ?? []
    ))
    const manageableNodeKeys = new Set(nodes.filter((node) => node.accessLevel === 'manage').map((node) => node.nodeKey))
    return {
      ...projection,
      viewer: {
        primaryAgentKey: activeAgentKey,
        assistantTitle: viewer.assistantTitle?.trim() || undefined,
        assistantKind: orchestrator ? 'orchestrator' : activeAgentKey ? 'role_or_unknown' : 'unknown',
        availableAgents: (viewer.availableAgents ?? []).map((agent) => ({ ...agent })),
        availableAssistants: (viewer.availableAssistants ?? []).map((assistant) => ({ ...assistant }))
      },
      lanes,
      nodes,
      executableNodes: viewer.readOnly ? [] : projection.executableNodes.filter((node) => manageableNodeKeys.has(node.nodeKey))
    }
  }

  canManageNode(projection: FlowCaseProjection, nodeKey: string, viewer: FlowViewerContext): boolean {
    const scoped = this.apply(projection, viewer)
    return scoped.nodes.some((node) => node.nodeKey === nodeKey && node.accessLevel === 'manage')
  }

  private projectNode(
    node: FlowNodeProjection,
    activeAgentKey: string | undefined,
    orchestrator: boolean,
    availableFeatures: ReadonlySet<string>,
    availableAgentKeys: ReadonlySet<string>,
    availableAssistants: readonly SafeAvailableAssistant[],
    readOnly = false
  ): FlowNodeProjection {
    if (node.executionMode === 'system') {
      return {
        ...node,
        accessLevel: 'system_readonly',
        canOpenDetails: true,
        canOpenWorkspace: false,
        canExecute: false,
        accessReason: 'system_node',
        allowedActions: [],
        executable: false,
        runtimeBinding: 'system'
      }
    }
    const binding = runtimeBindingFor({
      orchestrator,
      activeAgentKey,
      agentKey: node.executorAgentKey,
      assistantTemplateKey: node.assistantTemplateKey,
      availableAgentKeys,
      availableAssistants
    })
    if (readOnly) {
      return {
        ...node,
        workspaceMode: 'read_only',
        allowedActions: [],
        requiredFeatureKeys: [],
        executable: false,
        accessLevel: 'overview_only',
        canOpenDetails: true,
        canOpenWorkspace: Boolean(node.workspaceKey),
        canExecute: false,
        accessReason: 'assistant_lane_mismatch',
        runtimeBinding: binding.runtimeBinding,
        executionUnavailableReason: binding.reason
      }
    }
    const agentMatches = orchestrator || Boolean(activeAgentKey && node.executorAgentKey === activeAgentKey)
    const missingFeature = node.requiredFeatureKeys.some((featureKey) => !availableFeatures.has(featureKey))
    const accessLevel: FlowAccessLevel = agentMatches && !missingFeature ? 'manage' : 'overview_only'
    if (accessLevel === 'manage') {
      return {
        ...node,
        accessLevel,
        canOpenDetails: true,
        canOpenWorkspace: Boolean(node.workspaceKey),
        canExecute: node.executable && binding.runtimeBinding !== 'unavailable',
        runtimeBinding: binding.runtimeBinding,
        executionUnavailableReason: binding.reason
      }
    }
    return {
      ...node,
      description: { en_US: '', zh_Hans: '' },
      workspaceKey: undefined,
      workspaceMode: 'read_only',
      blockingReasons: [],
      allowedActions: [],
      requiredFeatureKeys: [],
      executable: false,
      accessLevel,
      canOpenDetails: false,
      canOpenWorkspace: false,
      canExecute: false,
      accessReason: missingFeature && agentMatches ? 'missing_feature' : 'assistant_lane_mismatch',
      runtimeBinding: binding.runtimeBinding,
      executionUnavailableReason: binding.reason
    }
  }

  private projectLane(
    lane: FlowLaneProjection,
    nodes: readonly FlowNodeProjection[],
    activeAgentKey: string | undefined,
    orchestrator: boolean,
    availableAgentKeys: ReadonlySet<string>,
    currentAssistantTitle: string | null | undefined,
    availableAgents: readonly SafeAvailableAgent[],
    availableAssistants: readonly SafeAvailableAssistant[]
  ): FlowLaneProjection {
    const laneNodes = nodes.filter((node) => node.visible && node.laneKey === lane.laneKey)
    const system = laneNodes.length > 0 && laneNodes.every((node) => node.executionMode === 'system')
    const manageable = laneNodes.some((node) => node.accessLevel === 'manage')
    const binding = system
      ? { runtimeBinding: 'system' as const }
      : runtimeBindingFor({
          orchestrator,
          activeAgentKey,
          agentKey: lane.agentKey,
          assistantTemplateKey: lane.assistantTemplateKey,
          availableAgentKeys,
          availableAssistants
        })
    const runtimeAgentTitle = availableAgents.find((agent) => agent.key === lane.agentKey)?.title?.trim()
    const externalAssistant = binding.runtimeBinding === 'external_assistant'
      ? compatibleExternalAssistants(availableAssistants, lane.assistantTemplateKey, lane.agentKey)[0]
      : undefined
    const assistantTitle = lane.agentKey === activeAgentKey && currentAssistantTitle?.trim()
      ? currentAssistantTitle.trim()
      : externalAssistant?.title || runtimeAgentTitle || lane.assistantTitle
    return {
      ...lane,
      assistantTitle,
      assistantAvatar: externalAssistant?.avatar ?? lane.assistantAvatar,
      assistantPublishedVersion: externalAssistant?.publishedVersion,
      accessLevel: system ? 'system_readonly' : manageable ? 'manage' : 'overview_only',
      runtimeBinding: binding.runtimeBinding,
      executionUnavailableReason: binding.reason
    }
  }
}

function runtimeBindingFor(input: {
  orchestrator: boolean
  activeAgentKey?: string
  agentKey?: string
  assistantTemplateKey?: string
  availableAgentKeys: ReadonlySet<string>
  availableAssistants: readonly SafeAvailableAssistant[]
}): { runtimeBinding: FlowRuntimeBinding; reason?: FlowExecutionUnavailableReason } {
  if (input.agentKey === input.activeAgentKey) return { runtimeBinding: 'current_primary' }
  if (!input.orchestrator) return { runtimeBinding: 'unavailable', reason: 'assistant_binding_missing' }
  const compatible = compatibleExternalAssistants(
    input.availableAssistants,
    input.assistantTemplateKey,
    input.agentKey
  )
  if (compatible.length > 1) return { runtimeBinding: 'unavailable', reason: 'assistant_binding_ambiguous' }
  const candidate = compatible[0]
  if (candidate?.status === 'available') return { runtimeBinding: 'external_assistant' }
  if (candidate?.status === 'unpublished') return { runtimeBinding: 'unavailable', reason: 'assistant_unpublished' }
  if (candidate) return { runtimeBinding: 'unavailable', reason: 'assistant_binding_incompatible' }
  if (input.agentKey && input.availableAgentKeys.has(input.agentKey)) return { runtimeBinding: 'orchestrator_child' }
  const nearMatch = input.availableAssistants.some((assistant) =>
    assistant.templateSource?.templateKey === input.assistantTemplateKey
    || assistant.primaryAgentKey === input.agentKey
  )
  return {
    runtimeBinding: 'unavailable',
    reason: nearMatch ? 'assistant_binding_incompatible' : 'assistant_binding_missing'
  }
}

function compatibleExternalAssistants(
  assistants: readonly SafeAvailableAssistant[],
  assistantTemplateKey?: string,
  agentKey?: string
) {
  return assistants.filter((assistant) =>
    assistant.templateSource?.pluginName === BOM_LIFECYCLE_PLUGIN_NAME
    && assistant.templateSource.templateKey === assistantTemplateKey
    && assistant.primaryAgentKey === agentKey
  )
}
