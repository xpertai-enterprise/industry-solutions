import { XpertTypeEnum } from '@xpert-ai/contracts'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import {
  BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE,
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_MATERIAL_PRICE_FEATURE, BOM_MATERIAL_CATALOG_FEATURE,
  BOM_ONTOLOGY_SYNC_FEATURE,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_SUPER_BOM_FEATURE
} from '../../constants'
import { BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../assistant-role.constants'
import { resolveBomLifecycleApplicationScenario } from '../application-scenario'
import {
  BASE_DATA_ADMINISTRATOR_AVATAR,
  BASE_DATA_ADMINISTRATOR_DESCRIPTION,
  BASE_DATA_ADMINISTRATOR_TITLE,
  buildBaseDataAssistantDsl,
  buildBaseDataAssistantStartPrompts
} from '../dsl/base-data-assistant.builder'

export const BOM_BASE_DATA_ADMINISTRATOR_TEMPLATE_KEY = BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.baseDataAdministrator
const capabilities = [
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_ONTOLOGY_SYNC_FEATURE,
  BOM_SUPER_BOM_FEATURE,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_MATERIAL_PRICE_FEATURE, BOM_MATERIAL_CATALOG_FEATURE,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE
]

export function buildBaseDataAdministratorTemplate(applicationScenario?: string): XpertTemplateContribution {
  const scenario = resolveBomLifecycleApplicationScenario(applicationScenario)
  const startPrompts = buildBaseDataAssistantStartPrompts(scenario)
  return {
    key: BOM_BASE_DATA_ADMINISTRATOR_TEMPLATE_KEY,
    name: 'BOM Lifecycle Base Data Administrator',
    title: BASE_DATA_ADMINISTRATOR_TITLE,
    description: BASE_DATA_ADMINISTRATOR_DESCRIPTION,
    category: 'BOM 全生命周期',
    type: XpertTypeEnum.Agent,
    avatar: BASE_DATA_ADMINISTRATOR_AVATAR,
    targetApps: ['xpert', 'data-xpert'],
    targetAppMeta: {
      xpert: {
        types: ['assistant-template', 'business-assistant'],
        capabilities,
        requiredPlugins: [BOM_LIFECYCLE_PLUGIN_NAME],
      },
      'data-xpert': {
        types: ['business-assistant'], capabilities, requiredPlugins: [BOM_LIFECYCLE_PLUGIN_NAME],
        defaultConfig: { assistantKind: 'business-assistant', managedBy: 'data-xpert', businessDomain: 'bom-lifecycle-master-data', role: 'base_data_administrator' }
      }
    },
    dslContent: buildBaseDataAssistantDsl(capabilities, scenario, startPrompts),
    order: 60,
    default: false,
    startPrompts,
    releaseNotes: '基础数据维护要求进化管理权限；特征进化由 Provider 内部生成候选，不再依赖管理员助手连接。',
    xpertName: BASE_DATA_ADMINISTRATOR_TITLE
  }
}

export const baseDataAdministratorTemplate = buildBaseDataAdministratorTemplate()
