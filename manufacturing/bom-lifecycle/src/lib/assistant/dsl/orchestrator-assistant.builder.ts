import {
  BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
  BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME
} from '../../constants'
import type { OrchestratorTemplateDefinition } from '../roles'
import { ORCHESTRATOR_FEATURES } from '../roles/role-execution.catalog'
import {
  AGENT_OUTBOX_MIDDLEWARE_SPEC,
  AGENT_OUTBOX_NOTIFICATION_GUIDELINE,
  indent,
  middlewareNode,
  suggestedAppRolesYaml,
  workflowConnection,
  yamlScalar,
  type MiddlewareNodeSpec
} from './dsl.helpers'

const LOOP_GUARD_PLUGIN_NAME = '@xpert-ai/plugin-loop-guard'

/**
 * The reusable Orchestrator contains no business role Agents. Organization
 * administrators bind the five published role Assistants as external Xperts.
 */
export function buildOrchestratorAssistantDsl(orchestrator: OrchestratorTemplateDefinition) {
  const middlewares: MiddlewareNodeSpec[] = [
    { key: 'Middleware_Orchestrator_CaseCoordination', title: '流程只读查询', provider: BOM_CASE_COORDINATION_MIDDLEWARE_NAME, options: { mode: 'orchestrator_read' } },
    { key: 'Middleware_Orchestrator_CaseKnowledgeRetrieval', title: 'Case 资料只读检索', provider: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME },
    { key: 'Middleware_Orchestrator_BusinessViews', title: '业务工作台只读发现', provider: BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME },
    { key: 'Middleware_Orchestrator_LoopGuard', title: 'Orchestrator 循环熔断', provider: 'LoopGuardMiddleware', options: { warnThreshold: 3, hardLimit: 5, windowSize: 16, onLoop: 'end' } },
    AGENT_OUTBOX_MIDDLEWARE_SPEC
  ]
  const requiredCapabilityLines = ORCHESTRATOR_FEATURES.map((feature) => `        - ${feature}`).join('\n')
  const workflowPositions = middlewares
    .map((spec, index) => `      ${spec.key}:\n        position: { x: ${80 + index * 260}, y: 360 }`)
    .join('\n')
  const middlewareNodes = middlewares.map((spec, index) => middlewareNode(spec, 80 + index * 260, 360)).join('\n')
  const middlewareConnections = middlewares.map((spec) => workflowConnection(orchestrator.agentKey, spec.key)).join('\n')

  return `team:
  name: ${orchestrator.key}
  type: agent
  title: ${orchestrator.title}
  description: ${orchestrator.description}
  avatar: ${yamlScalar({ emoji: orchestrator.emoji, background: orchestrator.background })}
  options:
    workspaceScope:
      mode: project-preferred
      projectType:
        applicationKey: '${BOM_LIFECYCLE_PLUGIN_NAME}:bom-lifecycle'
        projectTypeKey: case
    templateKey: ${orchestrator.key}
${suggestedAppRolesYaml(BOM_LIFECYCLE_PLUGIN_NAME, orchestrator.role)}
    dataXpert:
      managedBy: data-xpert
      templateKey: ${orchestrator.key}
      assistantKind: business-assistant
      businessDomain: ${orchestrator.domain}
      requiredPlugin: '${BOM_LIFECYCLE_PLUGIN_NAME}'
      requiredPlugins:
        - '${BOM_LIFECYCLE_PLUGIN_NAME}'
        - '${LOOP_GUARD_PLUGIN_NAME}'
      requiredCapabilities:
${requiredCapabilityLines}
    bootstrap:
      templateKey: ${orchestrator.key}
      targetApp: data-xpert
      templateType: business-assistant
    agent:
      ${orchestrator.agentKey}:
        position: { x: 470, y: 20 }
    workflow:
${workflowPositions}
    position: { x: 24, y: 240 }
    scale: 0.8
  agentConfig:
    stateVariables: []
    recursionLimit: 300
  memory: null
  summarize: null
  features:
    opener:
      enabled: true
      message: ''
      questions: ${yamlScalar(orchestrator.startPrompts)}
  version: '51'
  agent:
    key: ${orchestrator.agentKey}
  copilotModel: null
  knowledgebases: []
  toolsets: []
  tags: []
nodes:
  - type: agent
    key: ${orchestrator.agentKey}
    position: { x: 470, y: 20 }
    entity:
      key: ${orchestrator.agentKey}
      name: ${orchestrator.key}
      title: ${orchestrator.title}
      description: ${orchestrator.description}
      avatar: ${yamlScalar({ emoji: orchestrator.emoji, background: orchestrator.background })}
      prompt: |
${indent(`${orchestrator.prompt}\n${AGENT_OUTBOX_NOTIFICATION_GUIDELINE}`, 8)}
      promptTemplates: null
      parameters: null
      outputVariables: null
      options: null
      copilotModel: null
      leaderKey: null
      collaboratorNames: []
      toolsetIds: []
      knowledgebaseIds: []
${middlewareNodes}
connections:
${middlewareConnections}
`
}
