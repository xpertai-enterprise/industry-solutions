import { XpertTypeEnum } from '@xpert-ai/contracts'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { buildOrchestratorAssistantDsl } from '../dsl/orchestrator-assistant.builder'
import { buildOrchestratorRole } from '../roles'
import { ORCHESTRATOR_FEATURES } from '../roles/role-execution.catalog'

const LOOP_GUARD_PLUGIN_NAME = '@xpert-ai/plugin-loop-guard'
const requiredPlugins = [BOM_LIFECYCLE_PLUGIN_NAME, LOOP_GUARD_PLUGIN_NAME]
export function buildOrchestratorTemplate(applicationScenario?: string): XpertTemplateContribution {
  const orchestratorRole = buildOrchestratorRole(applicationScenario)
  return {
    key: orchestratorRole.key,
    name: orchestratorRole.name,
    title: orchestratorRole.title,
    description: orchestratorRole.description,
    category: 'BOM 全生命周期',
    type: XpertTypeEnum.Agent,
    avatar: { emoji: orchestratorRole.emoji, background: orchestratorRole.background },
    targetApps: ['xpert', 'data-xpert'],
    targetAppMeta: {
      xpert: {
        types: ['assistant-template', 'business-assistant'],
        capabilities: ORCHESTRATOR_FEATURES,
        requiredPlugins,
      },
      'data-xpert': {
        types: ['business-assistant'],
        capabilities: ORCHESTRATOR_FEATURES,
        requiredPlugins,
        defaultConfig: {
          assistantKind: 'business-assistant', managedBy: 'data-xpert',
          businessDomain: orchestratorRole.domain, role: orchestratorRole.role
        }
      }
    },
    dependencies: { plugins: requiredPlugins },
    dslContent: buildOrchestratorAssistantDsl(orchestratorRole),
    order: 50,
    default: true,
    startPrompts: orchestratorRole.startPrompts,
    releaseNotes: 'Orchestrator 只保留流程读取、资料检索、工作台发现、委派与汇总；五个业务角色通过 required=true 的组织级 external Xpert 连接绑定并始终加载。',
    xpertName: orchestratorRole.title
  }
}

export const orchestratorTemplate = buildOrchestratorTemplate()
