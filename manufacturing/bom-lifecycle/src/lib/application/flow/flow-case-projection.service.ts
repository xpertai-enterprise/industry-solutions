import type { DocumentFlowProgress } from '../../document-bom/runtime/document-flow-projection'
import { Injectable } from '@nestjs/common'
import type { LifecycleBlocker, LifecycleCaseType, LifecycleStage } from '../../domain/types'
import {
  FlowTemplateRegistry,
  type FlowLocalizedText,
  type FlowExecutionProfileKey,
  type FlowNodeDefinition,
  type FlowRouteDecision,
  type FlowRouteDecisionMap,
  type FlowTemplateEdge
} from '../../domain/flow-template.registry'
import {
  FlowExecutionProfileRegistry,
  type FlowAssistantAvatar,
  type FlowExecutionMode
} from './flow-execution-profile.registry'
import type {
  FlowAccessLevel,
  FlowAccessReason,
  FlowExecutionUnavailableReason,
  FlowRuntimeBinding,
  SafeAvailableAgent,
  SafeAvailableAssistant
} from './flow-access-policy.service'
import { flowNodeSupportsAgentExecution } from './flow-node-agent-tool-policy'

export type FlowNodeStatus = 'not_started' | 'ready' | 'active' | 'blocked' | 'completed' | 'not_applicable'

export interface FlowCaseProjection {
  templateKey: string
  templateVersion: number
  templateTitle: FlowLocalizedText
  accessModel: 'lane_owned'
  routeRevision: number
  flowStatus: 'active' | 'blocked' | 'completed'
  columns: FlowColumnProjection[]
  lanes: FlowLaneProjection[]
  nodes: FlowNodeProjection[]
  edges: FlowEdgeProjection[]
  decisions: FlowRouteDecisionMap
  executionProfiles: FlowExecutionProfileProjection[]
  viewer?: {
    primaryAgentKey?: string
    assistantTitle?: string
    assistantKind: 'orchestrator' | 'role_or_unknown' | 'unknown'
    availableAgents: SafeAvailableAgent[]
    availableAssistants: SafeAvailableAssistant[]
  }
  executableNodes: Array<{
    nodeKey: string
    workspaceKey?: string
    workspaceMode: string
    allowedActions: readonly string[]
    executionProfileKey: string
    executionMode: FlowExecutionMode
    fallbackPolicy: string
  }>
}

export interface FlowColumnProjection {
  columnKey: string
  order: number
  title: FlowLocalizedText
  iconKey: string
  kind: FlowNodeDefinition['kind']
}

export interface FlowLaneProjection {
  laneKey: string
  order: number
  title: FlowLocalizedText
  subtitle: FlowLocalizedText
  iconKey: string
  executionProfileKeys: string[]
  executionProfileKey: string
  accountableRoleKey: string
  agentKey?: string
  assistantTemplateKey?: string
  assistantTitle?: string
  assistantAvatar?: FlowAssistantAvatar
  assistantPublishedVersion?: string
  accessLevel: FlowAccessLevel
  runtimeBinding: FlowRuntimeBinding
  executionUnavailableReason?: FlowExecutionUnavailableReason
}

export interface FlowExecutionProfileProjection {
  executionProfileKey: string
  title: FlowLocalizedText
  executionMode: FlowExecutionMode
  agentRoleKey?: string
  agentKey?: string
  standaloneAssistantTemplateKey?: string
  standaloneAssistantTitle?: string
  middlewareBindings: Array<{ providerKey: string; mode?: string }>
  featureKeys: readonly string[]
  viewKeys: readonly string[]
  launchableFromAgentKeys: readonly string[]
  fallbackPolicy: string
}

export interface FlowNodeProjection {
  nodeKey: string
  columnKey: string
  kind: FlowNodeDefinition['kind']
  title: FlowLocalizedText
  description: FlowLocalizedText
  laneKey?: string
  presentationLaneKey: string
  workspaceKey?: string
  workspaceMode: string
  accountableRoleKey: string
  executionProfileKey: string
  executionMode: FlowExecutionMode
  executorAgentKey?: string
  assistantTemplateKey?: string
  fallbackPolicy: string
  requiredFeatureKeys: readonly string[]
  iconKey: string
  status: FlowNodeStatus
  visible: boolean
  identifier: string
  meta: string
  blockingReasons: string[]
  allowedActions: readonly string[]
  executable: boolean
  accessLevel: FlowAccessLevel
  canOpenDetails: boolean
  canOpenWorkspace: boolean
  canExecute: boolean
  accessReason?: FlowAccessReason
  runtimeBinding: FlowRuntimeBinding
  executionUnavailableReason?: FlowExecutionUnavailableReason
  routeDecision?: FlowRouteDecision
}

export interface FlowEdgeProjection {
  label?: FlowTemplateEdge['label']
  from: string
  to: string
  conditionKey?: FlowTemplateEdge['conditionKey']
  routeState: 'unconditional' | 'candidate' | 'selected' | 'not_applicable'
}

interface FlowOverviewInput {
  documentBom?: DocumentFlowProgress | null
  id: string
  caseNo: string
  caseType: LifecycleCaseType
  stage: LifecycleStage
  revision: number
  flowTemplateKey: string
  flowTemplateVersion: number
  flowRouteRevision?: number
  flowDecisions?: FlowRouteDecisionMap
  blockers?: LifecycleBlocker[]
  counts: {
    sourceCount: number
    technicalNoticeSourceCount?: number
    requirementCount: number
    bomLineCount: number
    openMaterialRequestCount: number
    totalMaterialRequestCount?: number
  }
  references: {
    baselineId?: string
    selectedPbomRootId?: string
    pbomMatchRunId?: string
    pbomSelectionId?: string
  }
  baseline?: { id: string; revision: number; status: string } | null
  masterDataContext?: { superBom?: { familyCode?: string; version?: string } } | null
  technicalNoticeInterpretation?: { id: string; revision: number; status: string; contractFeatureCount: number; blockerCount: number; featureCount: number; clauseCount: number; nonBomCount: number } | null
  configurationProjection?: { id: string; revision: number; status: string; blockerCount: number; newMaterialCount: number; contentHash?: string } | null
  bomChangePlan?: { id: string; revision: number; status: string; operationCount: number; conflictCount: number; newMaterialCount: number; contentHash?: string } | null
  salesInquiry?: {
    id: string
    status: string
    revision: number
    intakeComplete: boolean
    parameterCount: number
    confirmedParameterCount: number
    requiredParameterCount: number
    missingRequiredKeys: string[]
    parametersConfirmed: boolean
    classification?: { id: string; revision: number; productRoute: string; driveType: string; factsHash: string } | null
    technicalReviewComplete: boolean
    openDeviationCount: number
    highRiskOpenDeviationCount: number
    candidateCount: number
    selectedCandidate?: { id: string; pbomItemNumber: string; pbomVersion: string } | null
    agreement?: { id: string; revision: number; status: string } | null
    handoff?: { id: string; target: string; targetCaseId?: string | null; targetReference?: string | null } | null
  } | null
  artifacts: {
    technicalBom?: { id: string; revision: number; status: string; issueCount: number } | null
    quotation?: { id: string; revision: number; status: string; currency: string; totalAmount: string | null } | null
    contract?: { id: string; revision: number; status: string } | null
    production?: { id: string; status: string } | null
    notice?: { id: string; revision: number; status: string } | null
  }
}

@Injectable()
export class FlowCaseProjectionService {
  constructor(
    private readonly templates: FlowTemplateRegistry,
    private readonly executionProfiles: FlowExecutionProfileRegistry = new FlowExecutionProfileRegistry()
  ) {}

  project(overview: FlowOverviewInput): FlowCaseProjection {
    const template = this.templates.require(overview.flowTemplateKey, overview.flowTemplateVersion)
    const decisions = { ...(overview.flowDecisions ?? {}) }
    const definitions = new Map(template.nodeKeys.map((nodeKey) => [nodeKey, this.templates.nodeForTemplate(template, nodeKey)]))
    const selectedEdges = template.edges.filter((templateEdge) => {
      if (!templateEdge.conditionKey) return true
      const decision = decisions[templateEdge.from]
      return !decision || decision.conditionKey === templateEdge.conditionKey
    })
    const visibleNodeKeys = reachableNodeKeys(template.startNodeKey, selectedEdges)
    const statusByNode = new Map<string, FlowNodeStatus>()
    const nodes = template.nodeKeys.map((nodeKey) => {
      const definition = definitions.get(nodeKey)!
      const executionProfile = this.executionProfiles.require(definition.executionProfileKey)
      const executionMode: FlowExecutionMode = definition.kind === 'task' && !flowNodeSupportsAgentExecution(nodeKey)
        ? 'human'
        : executionProfile.executionMode
      const visible = visibleNodeKeys.has(nodeKey)
      const routeDecision = routeDecisionForNode(definition, decisions, template.edges)
      const status = visible
        ? this.statusFor(definition, overview, template.edges, selectedEdges, statusByNode, routeDecision)
        : 'not_applicable'
      statusByNode.set(nodeKey, status)
      const blockingReasons = overview.documentBom?.nodes[nodeKey]?.blockers ?? (status === 'blocked' ? blockingReasonsFor(definition, overview, routeDecision) : [])
      const executable = visible && ['ready', 'active'].includes(status) && definition.allowedActionKeys.length > 0
      return {
        nodeKey,
        columnKey: nodeKey,
        kind: definition.kind,
        title: definition.title,
        description: definition.description,
        laneKey: definition.laneKey,
        presentationLaneKey: presentationLaneFor(nodeKey, definitions, template.edges),
        workspaceKey: definition.workspaceKey,
        workspaceMode: definition.workspaceMode,
        accountableRoleKey: definition.accountableRoleKey,
        executionProfileKey: executionProfile.executionProfileKey,
        executionMode,
        executorAgentKey: executionProfile.agentKey,
        assistantTemplateKey: executionProfile.standaloneAssistantTemplateKey,
        fallbackPolicy: executionProfile.fallbackPolicy,
        requiredFeatureKeys: executionProfile.featureKeys,
        iconKey: definition.iconKey,
        status,
        visible,
        identifier: identifierFor(definition, overview),
        meta: overview.documentBom?.nodes[nodeKey] ? `${overview.documentBom.nodes[nodeKey].completed}/${overview.documentBom.nodes[nodeKey].total} · ${overview.documentBom.nodes[nodeKey].blocked} blocked` : metaFor(definition, overview, routeDecision),
        blockingReasons,
        allowedActions: definition.allowedActionKeys,
        executable,
        accessLevel: definition.kind === 'task' ? 'manage' : 'system_readonly',
        canOpenDetails: true,
        canOpenWorkspace: Boolean(definition.workspaceKey),
        canExecute: executable,
        ...(definition.kind === 'task' ? {} : { accessReason: 'system_node' as const }),
        runtimeBinding: definition.kind === 'task' ? 'unavailable' : 'system',
        ...(definition.kind === 'router' && routeDecision ? { routeDecision: { ...routeDecision, facts: { ...routeDecision.facts } } } : {})
      } satisfies FlowNodeProjection
    })
    const visibleNodes = nodes.filter((node) => node.visible)
    const columns = visibleNodes.map((node, order) => ({
      columnKey: node.columnKey,
      order,
      title: node.title,
      iconKey: node.iconKey,
      kind: node.kind
    }))
    const visibleTaskNodes = visibleNodes.filter((node) => node.kind === 'task' && node.laneKey)
    const visibleLaneKeys = [...new Set(visibleTaskNodes.map((node) => node.laneKey!))]
    const lanes = visibleLaneKeys.map((laneKey, order) => {
      const definition = this.templates.lane(laneKey)
      const laneNodes = visibleTaskNodes.filter((node) => node.laneKey === laneKey)
      const executionProfileKeys = [...new Set(laneNodes.map((node) => node.executionProfileKey))]
      const accountableRoleKeys = [...new Set(laneNodes.map((node) => node.accountableRoleKey))]
      if (executionProfileKeys.length !== 1 || accountableRoleKeys.length !== 1) {
        throw new Error(`Lane '${laneKey}' does not have one execution profile and accountable role`)
      }
      const profile = this.executionProfiles.require(executionProfileKeys[0] as FlowExecutionProfileKey)
      return {
        laneKey,
        order,
        title: definition.title,
        subtitle: definition.subtitle,
        iconKey: definition.iconKey,
        executionProfileKeys,
        executionProfileKey: executionProfileKeys[0],
        accountableRoleKey: accountableRoleKeys[0],
        agentKey: profile.agentKey,
        assistantTemplateKey: profile.standaloneAssistantTemplateKey,
        assistantTitle: profile.standaloneAssistantTitle,
        assistantAvatar: profile.assistantAvatar,
        accessLevel: profile.executionMode === 'system' ? 'system_readonly' as const : 'manage' as const,
        runtimeBinding: profile.executionMode === 'system' ? 'system' as const : 'unavailable' as const
      }
    })
    const executableNodes = visibleNodes.filter((node) => node.executable).map((node) => ({
      nodeKey: node.nodeKey,
      workspaceKey: node.workspaceKey,
      workspaceMode: node.workspaceMode,
      allowedActions: node.allowedActions,
      executionProfileKey: node.executionProfileKey,
      executionMode: node.executionMode,
      fallbackPolicy: node.fallbackPolicy
    }))
    const usedExecutionProfileKeys = [...new Set(nodes.map((node) => node.executionProfileKey))]
    const executionProfiles = usedExecutionProfileKeys.map((profileKey) => {
      const profile = this.executionProfiles.require(profileKey as FlowExecutionProfileKey)
      return {
        executionProfileKey: profile.executionProfileKey,
        title: profile.title,
        executionMode: profile.executionMode,
        agentRoleKey: profile.agentRoleKey,
        agentKey: profile.agentKey,
        standaloneAssistantTemplateKey: profile.standaloneAssistantTemplateKey,
        standaloneAssistantTitle: profile.standaloneAssistantTitle,
        middlewareBindings: profile.middlewareBindings.map((binding) => ({ ...binding })),
        featureKeys: profile.featureKeys,
        viewKeys: profile.viewKeys,
        launchableFromAgentKeys: profile.launchableFromAgentKeys,
        fallbackPolicy: profile.fallbackPolicy
      }
    })
    const terminalStatus = statusByNode.get(template.terminalNodeKey)
    return {
      templateKey: template.templateKey,
      templateVersion: template.version,
      templateTitle: template.title,
      accessModel: template.accessModel,
      routeRevision: overview.flowRouteRevision ?? 0,
      flowStatus: terminalStatus === 'completed'
        ? 'completed'
        : visibleNodes.some((node) => node.status === 'blocked') ? 'blocked' : 'active',
      columns,
      lanes,
      nodes,
      edges: template.edges
        .filter((templateEdge) => visibleNodeKeys.has(templateEdge.from) && visibleNodeKeys.has(templateEdge.to))
        .map((templateEdge) => ({
          ...templateEdge,
          routeState: edgeRouteState(templateEdge, decisions[templateEdge.from]?.conditionKey)
        })),
      decisions,
      executionProfiles,
      executableNodes
    }
  }

  private statusFor(
    definition: FlowNodeDefinition,
    overview: FlowOverviewInput,
    templateEdges: readonly FlowTemplateEdge[],
    selectedEdges: readonly FlowTemplateEdge[],
    statusByNode: ReadonlyMap<string, FlowNodeStatus>,
    routeDecision?: FlowRouteDecision
  ): FlowNodeStatus {
    if (overview.documentBom?.nodes[definition.nodeKey]) return overview.documentBom.nodes[definition.nodeKey].status
    if (overview.bomChangePlan?.status === 'no_effective_change'
      && ['technical-bom-draft', 'new-material-router', 'new-material', 'technical-bom-lock'].includes(definition.nodeKey)) {
      return 'not_applicable'
    }
    const predecessors = selectedEdges.filter((templateEdge) => templateEdge.to === definition.nodeKey).map((templateEdge) => templateEdge.from)
    const hasTemplatePredecessor = templateEdges.some((templateEdge) => templateEdge.to === definition.nodeKey)
    if (hasTemplatePredecessor && predecessors.length === 0) return 'not_started'
    const predecessorsComplete = predecessors.every((nodeKey) => isComplete(statusByNode.get(nodeKey)))
    if (definition.kind === 'terminal') return predecessorsComplete ? 'completed' : 'not_started'
    if (completionSatisfied(definition, overview, routeDecision)) return 'completed'
    if (!predecessorsComplete) return 'not_started'
    const blockers = blockingReasonsFor(definition, overview, routeDecision)
    if (blockers.length) return 'blocked'
    if (partialProgress(definition, overview)) return 'active'
    return 'ready'
  }
}

function completionSatisfied(definition: FlowNodeDefinition, overview: FlowOverviewInput, routeDecision?: FlowRouteDecision): boolean {
  switch (definition.completionKey) {
    case 'document-product-state': return overview.documentBom?.nodes[definition.nodeKey]?.status === 'completed'
    case 'source-package': return overview.counts.sourceCount > 0
    case 'external-technical-notice': return (overview.counts.technicalNoticeSourceCount ?? 0) > 0
    case 'master-data-context': return Boolean(overview.masterDataContext)
    case 'requirement-baseline': return overview.baseline?.status === 'locked'
    case 'technical-notice-interpretation': return overview.technicalNoticeInterpretation?.status === 'confirmed'
    case 'technical-notice-bom-review': return Boolean(
      overview.technicalNoticeInterpretation?.status === 'confirmed'
      && overview.references.pbomSelectionId
      && overview.references.selectedPbomRootId
      && overview.bomChangePlan
      && ['confirmed', 'materialized', 'no_effective_change'].includes(overview.bomChangePlan.status)
    )
    case 'pbom-selection': return Boolean(overview.references.pbomSelectionId && overview.references.selectedPbomRootId)
    case 'bom-change-plan': return Boolean(overview.bomChangePlan && ['confirmed', 'materialized', 'no_effective_change'].includes(overview.bomChangePlan.status))
    case 'configuration-projection': return Boolean(overview.configurationProjection && ['confirmed', 'materialized'].includes(overview.configurationProjection.status))
    case 'technical-bom-draft': return Boolean(overview.artifacts.technicalBom)
    case 'new-material-route': return Boolean(routeDecision)
    case 'new-material': {
      if (routeDecision?.conditionKey !== 'new_material_required') return false
      const expected = overview.bomChangePlan?.newMaterialCount ?? overview.configurationProjection?.newMaterialCount ?? 0
      return expected > 0
        && (overview.counts.totalMaterialRequestCount ?? 0) >= expected
        && overview.counts.openMaterialRequestCount === 0
    }
    case 'technical-bom-lock': return overview.artifacts.technicalBom?.status === 'locked'
    case 'quotation': return overview.artifacts.quotation?.status === 'locked'
    case 'contract': return overview.artifacts.contract?.status === 'signed'
    case 'production-release': return overview.artifacts.production?.status === 'accepted'
    case 'technical-notice': return overview.artifacts.notice?.status === 'locked'
    case 'sales-inquiry-intake': return overview.salesInquiry?.intakeComplete === true
    case 'sales-inquiry-parameters': return overview.salesInquiry?.parametersConfirmed === true
    case 'sales-inquiry-classification': return Boolean(overview.salesInquiry?.classification)
    case 'sales-inquiry-route': return Boolean(routeDecision)
    case 'sales-inquiry-technical-review': return overview.salesInquiry?.technicalReviewComplete === true
    case 'sales-inquiry-pbom-selection': return Boolean(overview.salesInquiry?.selectedCandidate)
    case 'sales-inquiry-agreement': return overview.salesInquiry?.agreement?.status === 'approved'
    case 'sales-inquiry-bom-handoff': return overview.salesInquiry?.handoff?.target === 'bom_case'
    case 'sales-inquiry-ipd-handoff': return overview.salesInquiry?.handoff?.target === 'ipd'
    case 'terminal': return false
  }
}

function partialProgress(definition: FlowNodeDefinition, overview: FlowOverviewInput): boolean {
  switch (definition.completionKey) {
    case 'source-package': return overview.counts.sourceCount > 0
    case 'external-technical-notice': return overview.counts.sourceCount > 0
    case 'requirement-baseline': return Boolean(overview.baseline)
    case 'technical-notice-interpretation': return Boolean(overview.technicalNoticeInterpretation)
    case 'technical-notice-bom-review': return Boolean(
      overview.technicalNoticeInterpretation
      || overview.references.pbomMatchRunId
      || overview.bomChangePlan
    )
    case 'pbom-selection': return Boolean(overview.references.pbomMatchRunId)
    case 'bom-change-plan': return Boolean(overview.bomChangePlan)
    case 'configuration-projection': return Boolean(overview.configurationProjection)
    case 'technical-bom-draft':
    case 'technical-bom-lock': return Boolean(overview.artifacts.technicalBom)
    case 'new-material': return (overview.counts.totalMaterialRequestCount ?? 0) > 0
    case 'quotation': return Boolean(overview.artifacts.quotation)
    case 'contract': return Boolean(overview.artifacts.contract)
    case 'production-release': return Boolean(overview.artifacts.production)
    case 'technical-notice': return Boolean(overview.artifacts.notice)
    case 'sales-inquiry-intake': return Boolean(overview.salesInquiry)
    case 'sales-inquiry-parameters': return (overview.salesInquiry?.parameterCount ?? 0) > 0
    case 'sales-inquiry-classification': return Boolean(overview.salesInquiry?.classification)
    case 'sales-inquiry-technical-review': return (overview.salesInquiry?.openDeviationCount ?? 0) > 0
    case 'sales-inquiry-pbom-selection': return (overview.salesInquiry?.candidateCount ?? 0) > 0
    case 'sales-inquiry-agreement': return Boolean(overview.salesInquiry?.agreement)
    case 'sales-inquiry-bom-handoff':
    case 'sales-inquiry-ipd-handoff': return Boolean(overview.salesInquiry?.handoff)
    default: return false
  }
}

function blockingReasonsFor(definition: FlowNodeDefinition, overview: FlowOverviewInput, routeDecision?: FlowRouteDecision): string[] {
  const reasons: string[] = []
  if (definition.completionKey === 'external-technical-notice' && overview.counts.sourceCount > 0 && !(overview.counts.technicalNoticeSourceCount ?? 0)) {
    reasons.push('technical_notice_source_required')
  }
  if (definition.completionKey === 'configuration-projection' && (overview.configurationProjection?.blockerCount ?? 0) > 0) {
    reasons.push('configuration_projection_has_conflicts')
  }
  if (definition.completionKey === 'technical-notice-interpretation' && (overview.technicalNoticeInterpretation?.blockerCount ?? 0) > 0) {
    reasons.push('technical_notice_interpretation_has_blockers')
  }
  if (definition.completionKey === 'technical-notice-bom-review') {
    if ((overview.technicalNoticeInterpretation?.blockerCount ?? 0) > 0) reasons.push('technical_notice_interpretation_has_blockers')
    if ((overview.bomChangePlan?.conflictCount ?? 0) > 0) reasons.push('bom_change_plan_has_conflicts')
  }
  if (definition.completionKey === 'bom-change-plan' && (overview.bomChangePlan?.conflictCount ?? 0) > 0) {
    reasons.push('bom_change_plan_has_conflicts')
  }
  if (definition.completionKey === 'new-material-route' && !routeDecision) reasons.push('router_facts_unknown')
  if (definition.completionKey === 'sales-inquiry-intake' && !overview.salesInquiry?.intakeComplete) reasons.push('inquiry_intake_incomplete')
  // Missing inquiry parameters describe the work this node must perform. Treating
  // them as a blocker makes the Agent-assisted node non-executable and forces
  // callers to bypass the Agent by writing values directly.
  if (definition.completionKey === 'sales-inquiry-route' && !routeDecision) reasons.push('router_facts_unknown')
  if (definition.completionKey === 'sales-inquiry-technical-review' && (overview.salesInquiry?.highRiskOpenDeviationCount ?? 0) > 0) reasons.push('inquiry_deviations_unresolved')
  if (definition.completionKey === 'technical-bom-lock' && (overview.artifacts.technicalBom?.issueCount ?? 0) > 0) reasons.push('technical_bom_validation_failed')
  return [...new Set(reasons)]
}

function isComplete(status: FlowNodeStatus | undefined) {
  return status === 'completed' || status === 'not_applicable'
}

function identifierFor(definition: FlowNodeDefinition, overview: FlowOverviewInput): string {
  const short = (value: string | undefined, fallback: string) => value ? value.slice(0, 8).toUpperCase() : fallback
  switch (definition.completionKey) {
    case 'document-product-state': return overview.caseNo
    case 'source-package':
    case 'external-technical-notice': return overview.caseNo
    case 'master-data-context': return overview.masterDataContext?.superBom?.familyCode ?? 'MD-R0'
    case 'requirement-baseline': return short(overview.references.baselineId, 'RB-R0')
    case 'technical-notice-interpretation': return overview.technicalNoticeInterpretation ? `TNI-R${overview.technicalNoticeInterpretation.revision}` : 'TNI-R0'
    case 'technical-notice-bom-review': return overview.bomChangePlan
      ? `TNI-R${overview.technicalNoticeInterpretation?.revision ?? 0} · BCP-R${overview.bomChangePlan.revision}`
      : overview.references.pbomSelectionId
        ? `TNI-R${overview.technicalNoticeInterpretation?.revision ?? 0} · PBOM`
        : `TNI-R${overview.technicalNoticeInterpretation?.revision ?? 0}`
    case 'pbom-selection': return short(overview.references.selectedPbomRootId ?? overview.references.pbomMatchRunId, 'PBOM-R0')
    case 'bom-change-plan': return overview.bomChangePlan ? `BCP-R${overview.bomChangePlan.revision}` : 'BCP-R0'
    case 'configuration-projection': return overview.configurationProjection ? `CP-R${overview.configurationProjection.revision}` : 'CP-R0'
    case 'technical-bom-draft':
    case 'technical-bom-lock': return short(overview.artifacts.technicalBom?.id, 'TBOM-R0')
    case 'new-material-route': return `ROUTE-R${overview.flowRouteRevision ?? 0}`
    case 'new-material': return 'MR'
    case 'quotation': return short(overview.artifacts.quotation?.id, 'QT-R0')
    case 'contract': return short(overview.artifacts.contract?.id, 'CT-R0')
    case 'production-release': return short(overview.artifacts.production?.id, 'PR-R0')
    case 'technical-notice': return short(overview.artifacts.notice?.id, 'TN-R0')
    case 'sales-inquiry-intake': return overview.caseNo
    case 'sales-inquiry-parameters': return `PARAM-R${overview.salesInquiry?.revision ?? 0}`
    case 'sales-inquiry-classification': return overview.salesInquiry?.classification ? `CLASS-R${overview.salesInquiry.classification.revision}` : 'CLASS-R0'
    case 'sales-inquiry-route': return `ROUTE-R${overview.flowRouteRevision ?? 0}`
    case 'sales-inquiry-technical-review': return `REVIEW-R${overview.salesInquiry?.revision ?? 0}`
    case 'sales-inquiry-pbom-selection': return overview.salesInquiry?.selectedCandidate?.pbomItemNumber ?? 'PBOM-R0'
    case 'sales-inquiry-agreement': return overview.salesInquiry?.agreement ? `AGR-R${overview.salesInquiry.agreement.revision}` : 'AGR-R0'
    case 'sales-inquiry-bom-handoff': return overview.salesInquiry?.handoff?.targetCaseId?.slice(0, 8).toUpperCase() ?? 'BOM-HO'
    case 'sales-inquiry-ipd-handoff': return overview.salesInquiry?.handoff?.targetReference ?? 'IPD-HO'
    case 'terminal': return 'END'
  }
}

function metaFor(definition: FlowNodeDefinition, overview: FlowOverviewInput, routeDecision?: FlowRouteDecision): string {
  switch (definition.completionKey) {
    case 'document-product-state': return 'Product-scoped workflow'
    case 'source-package': return `${overview.counts.sourceCount} documents`
    case 'external-technical-notice': return `${overview.counts.technicalNoticeSourceCount ?? 0} technical notice(s)`
    case 'master-data-context': return overview.masterDataContext?.superBom?.version ? `Super BOM ${overview.masterDataContext.superBom.version}` : 'Not bound'
    case 'requirement-baseline': return `${overview.counts.requirementCount} requirements`
    case 'technical-notice-interpretation': return overview.technicalNoticeInterpretation
      ? `${overview.technicalNoticeInterpretation.featureCount} feature(s) · ${overview.technicalNoticeInterpretation.clauseCount} change clause(s)`
      : 'Not interpreted'
    case 'technical-notice-bom-review': return overview.bomChangePlan
      ? `${overview.technicalNoticeInterpretation?.featureCount ?? 0} feature(s) · ${overview.bomChangePlan.operationCount} operation(s) · ${overview.bomChangePlan.conflictCount} conflict(s)`
      : overview.references.pbomSelectionId
        ? `${overview.technicalNoticeInterpretation?.featureCount ?? 0} feature(s) · PBOM selected`
        : overview.references.pbomMatchRunId
          ? `${overview.technicalNoticeInterpretation?.featureCount ?? 0} feature(s) · PBOM selection required`
          : overview.technicalNoticeInterpretation
            ? `${overview.technicalNoticeInterpretation.featureCount} feature(s) · ${overview.technicalNoticeInterpretation.clauseCount} change clause(s)`
            : 'Not interpreted'
    case 'pbom-selection': return overview.references.pbomSelectionId ? 'Human selected' : overview.references.pbomMatchRunId ? 'Selection required' : 'Not matched'
    case 'bom-change-plan': return overview.bomChangePlan
      ? `${overview.bomChangePlan.operationCount} operation(s) · ${overview.bomChangePlan.conflictCount} conflict(s)`
      : 'Not compiled'
    case 'configuration-projection': return overview.configurationProjection ? `${overview.configurationProjection.newMaterialCount} new material(s)` : 'Not projected'
    case 'technical-bom-draft': return `${overview.counts.bomLineCount} lines`
    case 'new-material-route': return routeDecision?.conditionKey ?? 'Decision pending'
    case 'new-material': return `${overview.counts.openMaterialRequestCount} open / ${overview.counts.totalMaterialRequestCount ?? 0} total`
    case 'technical-bom-lock': return overview.artifacts.technicalBom?.status ?? 'Not created'
    case 'quotation': return overview.artifacts.quotation ? `${overview.artifacts.quotation.currency} ${overview.artifacts.quotation.totalAmount ?? '--'}` : 'Not created'
    case 'contract': return overview.artifacts.contract?.status ?? 'Not created'
    case 'production-release': return overview.artifacts.production?.status ?? 'Not created'
    case 'technical-notice': return overview.artifacts.notice?.status ?? 'Not created'
    case 'sales-inquiry-intake': return overview.salesInquiry?.intakeComplete ? 'Inquiry context confirmed' : 'Intake incomplete'
    case 'sales-inquiry-parameters': return `${overview.salesInquiry?.confirmedParameterCount ?? 0} / ${overview.salesInquiry?.requiredParameterCount ?? 0} required confirmed`
    case 'sales-inquiry-classification': return overview.salesInquiry?.classification ? `${overview.salesInquiry.classification.productRoute} · ${overview.salesInquiry.classification.driveType}` : 'Not classified'
    case 'sales-inquiry-route': return routeDecision?.conditionKey ?? 'Decision pending'
    case 'sales-inquiry-technical-review': return `${overview.salesInquiry?.openDeviationCount ?? 0} open deviation(s)`
    case 'sales-inquiry-pbom-selection': return overview.salesInquiry?.selectedCandidate ? `${overview.salesInquiry.selectedCandidate.pbomItemNumber} / ${overview.salesInquiry.selectedCandidate.pbomVersion}` : `${overview.salesInquiry?.candidateCount ?? 0} candidate(s)`
    case 'sales-inquiry-agreement': return overview.salesInquiry?.agreement?.status ?? 'Not generated'
    case 'sales-inquiry-bom-handoff': return overview.salesInquiry?.handoff?.targetCaseId ? 'BOM Case created' : 'Not handed off'
    case 'sales-inquiry-ipd-handoff': return overview.salesInquiry?.handoff?.targetReference ?? 'Not handed off'
    case 'terminal': return 'Governed terminal'
  }
}

function presentationLaneFor(
  nodeKey: string,
  definitions: ReadonlyMap<string, FlowNodeDefinition>,
  edges: readonly FlowTemplateEdge[],
  visited: ReadonlySet<string> = new Set()
): string {
  const definition = definitions.get(nodeKey)
  if (!definition) return ''
  if (definition.kind === 'task') return definition.laneKey ?? ''
  if (visited.has(nodeKey)) return ''
  const nextVisited = new Set(visited).add(nodeKey)
  for (const predecessor of edges.filter((item) => item.to === nodeKey).map((item) => item.from)) {
    const laneKey = presentationLaneFor(predecessor, definitions, edges, nextVisited)
    if (laneKey) return laneKey
  }
  return ''
}

function edgeRouteState(
  templateEdge: FlowTemplateEdge,
  selectedCondition?: FlowTemplateEdge['conditionKey']
): FlowEdgeProjection['routeState'] {
  if (!templateEdge.conditionKey) return 'unconditional'
  if (!selectedCondition) return 'candidate'
  return templateEdge.conditionKey === selectedCondition ? 'selected' : 'not_applicable'
}

function reachableNodeKeys(startNodeKey: string, edges: readonly FlowTemplateEdge[]) {
  const result = new Set<string>([startNodeKey])
  const queue = [startNodeKey]
  while (queue.length) {
    const from = queue.shift()!
    for (const edge of edges.filter((candidate) => candidate.from === from)) {
      if (result.has(edge.to)) continue
      result.add(edge.to)
      queue.push(edge.to)
    }
  }
  return result
}

function routeDecisionForNode(
  definition: FlowNodeDefinition,
  decisions: FlowRouteDecisionMap,
  edges: readonly FlowTemplateEdge[]
): FlowRouteDecision | undefined {
  if (definition.kind === 'router') return decisions[definition.nodeKey]
  for (const edge of edges.filter((candidate) => candidate.to === definition.nodeKey)) {
    if (decisions[edge.from]) return decisions[edge.from]
  }
  if (definition.completionKey === 'new-material') return decisions['new-material-router']
  return undefined
}
