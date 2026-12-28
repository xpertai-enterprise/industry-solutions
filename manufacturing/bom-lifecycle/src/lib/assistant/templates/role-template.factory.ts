import { rolePromptWorkflows } from '../prompt-workflows/registry'
import { XpertTypeEnum } from '@xpert-ai/contracts'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import type { RoleTemplateDefinition } from '../roles'
import { roleExecutionConfig } from '../roles/role-execution.catalog'
import { buildStandaloneAssistantDsl } from '../dsl/standalone-assistant.builder'

const LOOP_GUARD_PLUGIN_NAME = '@xpert-ai/plugin-loop-guard'

export function createStandaloneRoleTemplate(definition: RoleTemplateDefinition, order: number): XpertTemplateContribution {
  const hasEvidenceSpecialist = definition.role === 'bom_engineer'
  const requiredPlugins = hasEvidenceSpecialist ? [BOM_LIFECYCLE_PLUGIN_NAME, LOOP_GUARD_PLUGIN_NAME] : [BOM_LIFECYCLE_PLUGIN_NAME]
  return {
    key: definition.key,
    name: definition.name,
    title: definition.title,
    description: definition.description,
    category: 'BOM 全生命周期',
    type: XpertTypeEnum.Agent,
    avatar: { emoji: definition.emoji, background: definition.background },
    targetApps: ['xpert', 'data-xpert'],
    targetAppMeta: {
      xpert: {
        types: ['assistant-template', 'business-assistant'],
        capabilities: [...roleExecutionConfig(definition.role).features],
        requiredPlugins,
      },
      'data-xpert': {
        types: ['business-assistant'],
        capabilities: [...roleExecutionConfig(definition.role).features],
        requiredPlugins,
        defaultConfig: {
          assistantKind: 'business-assistant',
          managedBy: 'data-xpert',
          businessDomain: definition.domain,
          role: definition.role
        }
      }
    },
    ...(hasEvidenceSpecialist ? { dependencies: { plugins: requiredPlugins } } : {}),
    ...(rolePromptWorkflows(definition.role).length ? { promptWorkflows: rolePromptWorkflows(definition.role) } : {}),
    dslContent: buildStandaloneAssistantDsl(definition),
    order,
    default: false,
    startPrompts: definition.startPrompts,
    releaseNotes: '角色 Agent 直接连接最小职责 Middleware；Assistant 与 Agent 使用职责专属 avatar，流程节点由执行职责目录映射。',
    xpertName: definition.title
  }
}
