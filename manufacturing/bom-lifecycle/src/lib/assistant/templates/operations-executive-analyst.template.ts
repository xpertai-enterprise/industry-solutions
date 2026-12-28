import { XpertTypeEnum } from '@xpert-ai/contracts'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME, BOM_OPERATIONS_ANALYTICS_FEATURE } from '../../constants'
import { BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../assistant-role.constants'
import {
  buildOperationsAnalyticsAssistantDsl,
  OPERATIONS_ANALYTICS_AVATAR,
  OPERATIONS_ANALYTICS_DESCRIPTION,
  OPERATIONS_ANALYTICS_TITLE,
  OPERATIONS_ANALYTICS_START_PROMPTS
} from '../dsl/operations-assistant.builder'

export function buildOperationsExecutiveAnalystTemplate(applicationScenario?: string): XpertTemplateContribution {
  return {
    key: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.operationsExecutiveAnalyst,
    name: 'BOM Lifecycle Operations Executive Analyst', title: OPERATIONS_ANALYTICS_TITLE,
    description: OPERATIONS_ANALYTICS_DESCRIPTION, category: 'BOM 全生命周期',
    type: XpertTypeEnum.Agent, avatar: OPERATIONS_ANALYTICS_AVATAR, targetApps: ['xpert', 'data-xpert'],
    targetAppMeta: {
      xpert: { types: ['assistant-template', 'business-assistant'], capabilities: [BOM_OPERATIONS_ANALYTICS_FEATURE], requiredPlugins: [BOM_LIFECYCLE_PLUGIN_NAME] },
      'data-xpert': { types: ['business-assistant'], capabilities: [BOM_OPERATIONS_ANALYTICS_FEATURE], requiredPlugins: [BOM_LIFECYCLE_PLUGIN_NAME], defaultConfig: { assistantKind: 'business-assistant', managedBy: 'data-xpert', businessDomain: 'bom-lifecycle-operations-analytics', role: 'operations_executive_analyst' } }
    },
    dslContent: buildOperationsAnalyticsAssistantDsl(applicationScenario), order: 71, default: false,
    startPrompts: [...OPERATIONS_ANALYTICS_START_PROMPTS],
    releaseNotes: '支持通过对话查询常用运营指标、周期对比、风险解释与 Case 下钻；保持全程只读。', xpertName: OPERATIONS_ANALYTICS_TITLE
  }
}
export const operationsExecutiveAnalystTemplate = buildOperationsExecutiveAnalystTemplate()
