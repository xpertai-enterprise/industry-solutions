import type { RoleTemplateDefinition } from '../roles'
import { FLOW_NODE_EXECUTION_CONTRACT_PROMPT, FLOW_NODE_EXECUTION_PARAMETERS, parametersYaml } from './flow-node-execution-contract'
import { indent, yamlScalar } from './dsl.helpers'

export function primaryRoleAgentNode(definition: RoleTemplateDefinition, x: number, y = 20) {
  return roleAgentNode(definition, { x, y, leaderKey: null, delegated: false })
}

export function delegatedRoleAgentNode(definition: RoleTemplateDefinition, x: number, y: number, leaderKey: string) {
  return roleAgentNode(definition, { x, y, leaderKey, delegated: true })
}

function roleAgentNode(
  definition: RoleTemplateDefinition,
  options: { x: number; y: number; leaderKey: string | null; delegated: boolean }
) {
  const prompt = options.delegated
    ? `${FLOW_NODE_EXECUTION_CONTRACT_PROMPT}\n${definition.prompt}`
    : `${FLOW_NODE_EXECUTION_CONTRACT_PROMPT}\n${definition.prompt}`
  const parameters = `\n${parametersYaml(FLOW_NODE_EXECUTION_PARAMETERS, 8)}`
  return `  - type: agent
    key: ${definition.agentKey}
    position: { x: ${options.x}, y: ${options.y} }
    entity:
      key: ${definition.agentKey}
      name: ${definition.key}
      title: ${definition.title}
      description: ${definition.description}
      avatar: ${yamlScalar({ emoji: definition.emoji, background: definition.background })}
      prompt: |
${indent(prompt, 8)}
      promptTemplates: null
      parameters:${parameters}
      outputVariables: null
      options: ${yamlScalar({ ...(options.delegated ? { disableMessageHistory: true } : {}), ...(['inquiry_engineer', 'bom_engineer'].includes(definition.role) ? { fileUnderstanding: { enabled: false } } : {}) })}
      copilotModel: null
      leaderKey: ${options.leaderKey ?? 'null'}
      collaboratorNames: []
      toolsetIds: []
      knowledgebaseIds: []`
}
