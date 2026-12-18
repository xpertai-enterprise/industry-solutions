import { FLOW_ROUTE_LABELS } from './catalog/flow-route-labels'
import type {
  FlowCompletionKey,
  FlowExecutionProfileKey,
  FlowLaneDefinition,
  FlowNodeDefinition,
  FlowTemplateDefinition,
  FlowTemplateEdge,
  FlowTemplateLaneBinding,
  FlowWorkspaceMode
} from './flow-template.types'

export function lane(
  laneKey: string,
  en_US: string,
  zh_Hans: string,
  subtitleEn: string,
  subtitleZh: string,
  iconKey: string
): FlowLaneDefinition {
  return { laneKey, title: { en_US, zh_Hans }, subtitle: { en_US: subtitleEn, zh_Hans: subtitleZh }, iconKey }
}

export function task(
  nodeKey: string,
  en_US: string,
  zh_Hans: string,
  descriptionEn: string,
  descriptionZh: string,
  laneKey: string,
  workspaceKey: string,
  workspaceMode: FlowWorkspaceMode,
  accountableRoleKey: string,
  executionProfileKey: FlowExecutionProfileKey,
  iconKey: string,
  allowedActionKeys: readonly string[],
  completionKey: FlowCompletionKey,
  slaClass: FlowNodeDefinition['slaClass'] = 'standard',
  externalCompletionAllowed = false
): FlowNodeDefinition {
  return {
    nodeKey,
    kind: 'task',
    title: { en_US, zh_Hans },
    description: { en_US: descriptionEn, zh_Hans: descriptionZh },
    laneKey,
    workspaceKey,
    workspaceMode,
    accountableRoleKey,
    executionProfileKey,
    iconKey,
    allowedActionKeys,
    completionKey,
    slaClass,
    externalCompletionAllowed
  }
}

export function router(
  nodeKey: string,
  en_US: string,
  zh_Hans: string,
  descriptionEn: string,
  descriptionZh: string,
  laneKey: string,
  accountableRoleKey: string,
  executionProfileKey: FlowExecutionProfileKey,
  iconKey: string,
  completionKey: FlowCompletionKey,
  routerEvaluatorKey: NonNullable<FlowNodeDefinition['routerEvaluatorKey']> = 'new-material-count'
): FlowNodeDefinition {
  return {
    nodeKey,
    kind: 'router',
    title: { en_US, zh_Hans },
    description: { en_US: descriptionEn, zh_Hans: descriptionZh },
    laneKey,
    workspaceMode: 'route',
    accountableRoleKey,
    executionProfileKey,
    iconKey,
    allowedActionKeys: [],
    completionKey,
    routerEvaluatorKey,
    slaClass: 'none',
    externalCompletionAllowed: false
  }
}

export function terminal(
  nodeKey: string,
  en_US: string,
  zh_Hans: string,
  descriptionEn: string,
  descriptionZh: string
): FlowNodeDefinition {
  return {
    nodeKey,
    kind: 'terminal',
    title: { en_US, zh_Hans },
    description: { en_US: descriptionEn, zh_Hans: descriptionZh },
    laneKey: 'flow-system',
    workspaceMode: 'read_only',
    accountableRoleKey: 'flow_system',
    executionProfileKey: 'flow_system',
    iconKey: 'circle-check-big',
    allowedActionKeys: [],
    completionKey: 'terminal',
    slaClass: 'none',
    externalCompletionAllowed: false
  }
}

export function edge(from: string, to: string, conditionKey?: FlowTemplateEdge['conditionKey'], label?: FlowTemplateEdge['label']): FlowTemplateEdge {
  return { from, to, ...(conditionKey ? { conditionKey, label: label ?? FLOW_ROUTE_LABELS[conditionKey] } : label ? { label } : {}) }
}

export function template(
  templateKey: string,
  version: number,
  en_US: string,
  zh_Hans: string,
  descriptionEn: string,
  descriptionZh: string,
  nodeKeys: readonly string[],
  edges: readonly FlowTemplateEdge[],
  options: {
    caseType: FlowTemplateDefinition['caseType']
    laneBindings: readonly FlowTemplateLaneBinding[]
  }
): FlowTemplateDefinition {
  return {
    templateKey,
    version,
    caseType: options.caseType,
    title: { en_US, zh_Hans },
    description: { en_US: descriptionEn, zh_Hans: descriptionZh },
    startNodeKey: nodeKeys[0],
    terminalNodeKey: nodeKeys[nodeKeys.length - 1],
    accessModel: 'lane_owned',
    laneBindings: options.laneBindings,
    nodeKeys,
    edges
  }
}
