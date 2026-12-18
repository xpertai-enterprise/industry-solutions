import type { JsonObject, LifecycleCaseType } from '../types'

export type FlowNodeKind = 'task' | 'router' | 'terminal'
export type FlowSlaClass = 'standard' | 'extended' | 'none'
export type FlowWorkspaceMode = 'edit' | 'review' | 'lock' | 'read_only' | 'route'
export type FlowCompletionKey =
  | 'document-product-state'
  | 'source-package'
  | 'external-technical-notice'
  | 'master-data-context'
  | 'requirement-baseline'
  | 'technical-notice-interpretation'
  | 'technical-notice-bom-review'
  | 'pbom-selection'
  | 'bom-change-plan'
  | 'configuration-projection'
  | 'technical-bom-draft'
  | 'new-material-route'
  | 'new-material'
  | 'technical-bom-lock'
  | 'quotation'
  | 'contract'
  | 'production-release'
  | 'technical-notice'
  | 'sales-inquiry-intake'
  | 'sales-inquiry-parameters'
  | 'sales-inquiry-classification'
  | 'sales-inquiry-route'
  | 'sales-inquiry-technical-review'
  | 'sales-inquiry-pbom-selection'
  | 'sales-inquiry-agreement'
  | 'sales-inquiry-bom-handoff'
  | 'sales-inquiry-ipd-handoff'
  | 'terminal'

export type FlowRouteConditionKey =
  | 'reuse_approved' | 'change_approved'
  | 'new_material_required'
  | 'new_material_not_required'
  | 'standard_product'
  | 'derivative_product'
  | 'new_product_ipd'
export type FlowRouterEvaluatorKey = 'document-product-state' | 'new-material-count' | 'product-classification'
export type FlowTemplateAccessModel = 'lane_owned'
export type FlowExecutionProfileKey =
  | 'inquiry_engineering'
  | 'bom_engineering'
  | 'commercial_engineering'
  | 'fulfillment_coordination'
  | 'sales_inquiry_coordination'
  | 'flow_system'

export interface FlowLocalizedText {
  en_US: string
  zh_Hans: string
}

export interface FlowRouteDecision {
  routerNodeKey: string
  conditionKey: FlowRouteConditionKey
  facts: JsonObject
  factsHash: string
  reason: string
  decidedAt: string
}

export type FlowRouteDecisionMap = Record<string, FlowRouteDecision>

export interface FlowNodeDefinition {
  nodeKey: string
  kind: FlowNodeKind
  title: FlowLocalizedText
  description: FlowLocalizedText
  /**
   * Business task ownership lane. Router and terminal nodes may be unowned
   * logical graph nodes in lane-owned templates.
   */
  laneKey?: string
  workspaceKey?: string
  workspaceMode: FlowWorkspaceMode
  accountableRoleKey: string
  executionProfileKey: FlowExecutionProfileKey
  iconKey: string
  allowedActionKeys: readonly string[]
  completionKey: FlowCompletionKey
  routerEvaluatorKey?: FlowRouterEvaluatorKey
  /** Versioned operations policy category. Logical nodes never consume SLA. */
  slaClass: FlowSlaClass
  /** Whether operations managers may submit governed external-completion evidence for business verification. */
  externalCompletionAllowed: boolean
}

export interface FlowLaneDefinition {
  laneKey: string
  title: FlowLocalizedText
  subtitle: FlowLocalizedText
  iconKey: string
}

export interface FlowTemplateEdge {
  label?: FlowLocalizedText
  from: string
  to: string
  conditionKey?: FlowRouteConditionKey
}

export interface FlowTemplateLaneBinding {
  laneKey: string
  accountableRoleKey: string
  executionProfileKey: FlowExecutionProfileKey
  nodeKeys: readonly string[]
}

export interface FlowTemplateDefinition {
  templateKey: string
  version: number
  caseType: LifecycleCaseType
  title: FlowLocalizedText
  description: FlowLocalizedText
  startNodeKey: string
  terminalNodeKey: string
  accessModel: 'lane_owned'
  laneBindings: readonly FlowTemplateLaneBinding[]
  nodeKeys: readonly string[]
  edges: readonly FlowTemplateEdge[]
}
