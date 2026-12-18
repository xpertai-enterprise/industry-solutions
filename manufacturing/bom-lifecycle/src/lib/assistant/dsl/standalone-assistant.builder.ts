import { roleCommandProfile, rolePromptWorkflows } from '../prompt-workflows/registry'
import { documentEvidenceAgentNode, documentEvidenceMiddlewareNodes, documentEvidenceConnections, knowledgebaseToolsSpec } from './document-evidence-agent.builder'
import {
  BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME
} from '../../constants'
import type { RoleTemplateDefinition } from '../roles'
import { requirementEvidenceSpecialist } from '../roles/requirement-evidence-specialist.role'
import { roleExecutionConfig } from '../roles/role-execution.catalog'
import { primaryRoleAgentNode } from './agent-node.builder'
import { agentConnection, middlewareNode, workflowConnection, yamlScalar } from './dsl.helpers'
import {
  buildEvidenceConnections,
  buildEvidenceMiddlewareNodes,
  requirementEvidenceAgentNode,
  requirementEvidenceMiddlewareSpecs
} from './requirement-evidence-agent.builder'

const LOOP_GUARD_PLUGIN_NAME = '@xpert-ai/plugin-loop-guard'

export function buildStandaloneAssistantDsl(definition: RoleTemplateDefinition) {
  const config = roleExecutionConfig(definition.role)
  const hasEvidenceSpecialist = definition.role === 'bom_engineer'
  const evidenceSpecs = hasEvidenceSpecialist ? requirementEvidenceMiddlewareSpecs('Standalone_') : []
  const middlewareNodes = config.middlewares.map((spec, index) => middlewareNode(spec, 120 + index * 260)).join('\n')
  const middlewareConnections = config.middlewares.map((spec) => workflowConnection(definition.agentKey, spec.key)).join('\n')
  const requiredPlugins = hasEvidenceSpecialist
    ? [BOM_LIFECYCLE_PLUGIN_NAME, LOOP_GUARD_PLUGIN_NAME]
    : [BOM_LIFECYCLE_PLUGIN_NAME]
  const requiredCapabilityLines = config.features.map((feature) => `        - ${feature}`).join('\n')
  const requiredPluginLines = requiredPlugins.map((plugin) => `        - '${plugin}'`).join('\n')
  const agentPositions = hasEvidenceSpecialist
    ? `      ${definition.agentKey}:\n        position: { x: 320, y: 20 }\n      ${requirementEvidenceSpecialist.agentKey}:\n        position: { x: 820, y: 20 }`
    : `      ${definition.agentKey}:\n        position: { x: 420, y: 20 }`
  const workflowPositions = [...config.middlewares, ...evidenceSpecs]
    .map((spec, index) => `      ${spec.key}:\n        position: { x: ${120 + index * 260}, y: 360 }`)
    .join('\n')
  const evidenceAgent = hasEvidenceSpecialist ? `\n${requirementEvidenceAgentNode(definition.agentKey, 820, 20)}` : ''
  const evidenceNodes = hasEvidenceSpecialist ? `\n${buildEvidenceMiddlewareNodes(evidenceSpecs, 120 + config.middlewares.length * 260, 360)}` : ''
  const evidenceConnections = hasEvidenceSpecialist
    ? `\n${agentConnection(definition.agentKey, requirementEvidenceSpecialist.agentKey)}\n${buildEvidenceConnections(evidenceSpecs)}\n${workflowConnection(requirementEvidenceSpecialist.agentKey, knowledgebaseToolsSpec.key)}`
    : ''
  const runtimeKnowledgeBindings = hasEvidenceSpecialist
    ? `
      runtimeKnowledgeBindings:
        - agentKey: ${requirementEvidenceSpecialist.agentKey}
          access: case_governed_sources
          required: true
          resolvedBy: ${BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME}`
    : ''

  return `team:
  name: ${definition.key}
  type: agent
  title: ${definition.title}
  description: ${definition.description}
  avatar: ${yamlScalar({ emoji: definition.emoji, background: definition.background })}
  options:
    workspaceScope:
      mode: project-preferred
      projectType:
        applicationKey: '${BOM_LIFECYCLE_PLUGIN_NAME}:bom-lifecycle'
        projectTypeKey: case
    templateKey: ${definition.key}
    dataXpert:
      managedBy: data-xpert
      templateKey: ${definition.key}
      assistantKind: business-assistant
      businessDomain: ${definition.domain}
      requiredPlugin: '${BOM_LIFECYCLE_PLUGIN_NAME}'
      requiredPlugins:
${requiredPluginLines}
      requiredCapabilities:
${requiredCapabilityLines}${runtimeKnowledgeBindings}
    bootstrap:
      templateKey: ${definition.key}
      targetApp: data-xpert
      templateType: business-assistant
    agent:
${agentPositions}
    workflow:
${workflowPositions}
    position: { x: 24, y: 240 }
    scale: 0.8
${rolePromptWorkflows(definition.role).length ? `  commandProfile: ${JSON.stringify(roleCommandProfile(definition.role))}\n` : ''}  agentConfig:
    stateVariables: []
    recursionLimit: ${hasEvidenceSpecialist ? 300 : 1000}${hasEvidenceSpecialist ? `
    mute:
      - - ${requirementEvidenceSpecialist.agentKey}` : ''}
  memory: null
  summarize: null
  features:
    opener:
      enabled: true
      message: ''
      questions: ${yamlScalar(definition.startPrompts)}
  version: '${definition.role === 'sales_inquiry_coordinator' ? '6' : definition.role === 'inquiry_engineer' ? '27' : definition.role === 'bom_engineer' ? '44' : definition.role === 'fulfillment_coordinator' ? '10' : '9'}'
  agent:
    key: ${definition.agentKey}
  copilotModel:
    referencedId: null
    modelType: llm
    model: qwen3.6-plus
    options: { context_size: 256000, temperature: 0.2, maxRetries: 4, max_tokens: 8192 }
  knowledgebases: []
  toolsets: []
  tags: []
nodes:
${primaryRoleAgentNode(definition, hasEvidenceSpecialist ? 320 : 420)}${evidenceAgent}${hasEvidenceSpecialist ? `\n${documentEvidenceAgentNode(definition.agentKey)}` : ''}
${middlewareNodes}${evidenceNodes}${hasEvidenceSpecialist ? `\n${documentEvidenceMiddlewareNodes()}` : ''}
connections:
${middlewareConnections}${evidenceConnections}${hasEvidenceSpecialist ? `\n${documentEvidenceConnections(definition.agentKey)}` : ''}
`
}
