import { XpertTypeEnum } from '@xpert-ai/contracts'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import { BOM_CASE_OPERATIONS_FEATURE, BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../assistant-role.constants'
import {
  buildCaseOperationsAssistantDsl,
  CASE_OPERATIONS_AVATAR,
  CASE_OPERATIONS_DESCRIPTION,
  CASE_OPERATIONS_TITLE,
  CASE_OPERATIONS_START_PROMPTS
} from '../dsl/operations-assistant.builder'

export function buildCaseOperationsManagerTemplate(applicationScenario?: string): XpertTemplateContribution {
  return {
    key: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.caseOperationsManager,
    name: 'BOM Lifecycle Case Operations Manager', title: CASE_OPERATIONS_TITLE,
    description: CASE_OPERATIONS_DESCRIPTION, category: 'BOM 全生命周期',
    type: XpertTypeEnum.Agent, avatar: CASE_OPERATIONS_AVATAR, targetApps: ['xpert', 'data-xpert'],
    targetAppMeta: {
      xpert: { types: ['assistant-template', 'business-assistant'], capabilities: [BOM_CASE_OPERATIONS_FEATURE], requiredPlugins: [BOM_LIFECYCLE_PLUGIN_NAME] },
      'data-xpert': { types: ['business-assistant'], capabilities: [BOM_CASE_OPERATIONS_FEATURE], requiredPlugins: [BOM_LIFECYCLE_PLUGIN_NAME], defaultConfig: { assistantKind: 'business-assistant', managedBy: 'data-xpert', businessDomain: 'bom-lifecycle-case-operations', role: 'case_operations_manager' } }
    },
    dslContent: buildCaseOperationsAssistantDsl(applicationScenario), order: 70, default: false,
    startPrompts: [...CASE_OPERATIONS_START_PROMPTS],
    releaseNotes: '独立运营权限，不连接领域写 Middleware。', xpertName: CASE_OPERATIONS_TITLE
  }
}
export const caseOperationsManagerTemplate = buildCaseOperationsManagerTemplate()
