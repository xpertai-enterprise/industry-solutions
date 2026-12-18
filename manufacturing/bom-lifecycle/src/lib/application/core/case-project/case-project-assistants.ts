import type { ProjectEnsureInput } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_AGENT_KEYS } from '../../../assistant/assistant-role.constants'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../../constants'
import { DomainRuleViolation } from '../../../domain/errors'
import { FLOW_TEMPLATES } from '../../../domain/flow/templates'
import { FLOW_EXECUTION_PROFILES } from '../../flow/flow-execution-profile.registry'

/** Portable workflow roles only; the host resolves and validates the published direct connections. */
export function caseProjectAssistants(
  flowTemplateKey: string, flowTemplateVersion: number, requesterAgentKey?: string
): Pick<ProjectEnsureInput, 'requesterAgentKey' | 'externalAssistantExpectations'> {
  if (requesterAgentKey !== BOM_LIFECYCLE_AGENT_KEYS.orchestrator) return {}
  const template = FLOW_TEMPLATES.find(item => item.templateKey === flowTemplateKey && item.version === flowTemplateVersion)
  if (!template) throw new DomainRuleViolation('flow_template_not_found', '未找到 Case 保存的流程版本，无法同步项目助手。')
  const profiles = new Set(template.laneBindings.map(binding => binding.executionProfileKey))
  return {
    requesterAgentKey,
    externalAssistantExpectations: FLOW_EXECUTION_PROFILES.flatMap(profile =>
      profiles.has(profile.executionProfileKey) && profile.agentKey && profile.standaloneAssistantTemplateKey
        ? [{ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, templateKey: profile.standaloneAssistantTemplateKey, agentKey: profile.agentKey }]
        : [])
  }
}
