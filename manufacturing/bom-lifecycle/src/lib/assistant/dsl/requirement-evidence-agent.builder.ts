import {
  BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
  BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
} from '../../constants'
import { requirementEvidenceSpecialist } from '../roles/requirement-evidence-specialist.role'
import { indent, middlewareNode, workflowConnection, type MiddlewareNodeSpec } from './dsl.helpers'
import { parametersYaml } from './flow-node-execution-contract'

export function requirementEvidenceAgentNode(leaderKey: string, x: number, y: number) {
  return `  - type: agent
    key: ${requirementEvidenceSpecialist.agentKey}
    position: { x: ${x}, y: ${y} }
    entity:
      key: ${requirementEvidenceSpecialist.agentKey}
      name: requirement-evidence-specialist
      title: ${requirementEvidenceSpecialist.title}
      description: ${requirementEvidenceSpecialist.description}
      avatar: null
      prompt: |
${indent(requirementEvidenceSpecialist.prompt, 8)}
      promptTemplates: null
      parameters:
${parametersYaml(requirementEvidenceSpecialist.parameters, 8)}
      outputVariables: null
      options: { disableMessageHistory: true, fileUnderstanding: { enabled: false } }
      copilotModel: null
      leaderKey: ${leaderKey}
      collaboratorNames: []
      toolsetIds: []
      knowledgebaseIds: []`
}

export function requirementEvidenceMiddlewareSpecs(prefix = ''): MiddlewareNodeSpec[] {
  return [
    {
      key: `Middleware_${prefix}RequirementEvidenceRetrieval`,
      title: '需求证据深度检索',
      provider: BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
      options: { mode: 'deep_retrieval' }
    },
    {
      key: `Middleware_${prefix}CaseKnowledgeRetrieval`,
      title: 'Case 原始资料精确检索',
      provider: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME
    },
    {
      key: `Middleware_${prefix}RequirementEvidenceLoopGuard`,
      title: '证据子 Agent 循环熔断',
      provider: 'LoopGuardMiddleware',
      options: { warnThreshold: 2, hardLimit: 3, windowSize: 12, onLoop: 'end' }
    }
  ]
}

export function buildEvidenceMiddlewareNodes(specs: readonly MiddlewareNodeSpec[], startX: number, y: number) {
  return specs.map((spec, index) => middlewareNode(spec, startX + index * 250, y)).join('\n')
}

export function buildEvidenceConnections(specs: readonly MiddlewareNodeSpec[]) {
  return specs.map((spec) => workflowConnection(requirementEvidenceSpecialist.agentKey, spec.key)).join('\n')
}
