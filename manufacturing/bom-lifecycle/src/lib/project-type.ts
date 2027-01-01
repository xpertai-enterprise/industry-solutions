import type {
  JsonSchemaObjectType,
  XpertProjectTypeDefinition,
  XpertProjectTypeRef
} from '@xpert-ai/contracts'
import { BOM_LIFECYCLE_PLUGIN_NAME } from './constants'

export const BOM_CASE_PROJECT_TYPE: XpertProjectTypeRef = {
  applicationKey: `${BOM_LIFECYCLE_PLUGIN_NAME}:bom-lifecycle`,
  projectTypeKey: 'case'
}

export const BOM_SOP_PROJECT_TYPE: XpertProjectTypeRef = {
  applicationKey: `${BOM_LIFECYCLE_PLUGIN_NAME}:bom-lifecycle`,
  projectTypeKey: 'sop_delivery'
}

export const BOM_CASE_PROJECT_PROVIDER = 'bom_lifecycle_case_project'

export const BOM_CASE_PROJECT_CONFIGURATION_SCHEMA: JsonSchemaObjectType = {
  type: 'object',
  title: { en_US: 'BOM Case Settings', zh_Hans: 'BOM Case 项目参数' },
  additionalProperties: false,
  properties: {
    taskExecutionMaxDurationSeconds: {
      type: 'integer',
      minimum: 60,
      maximum: 86400,
      default: 3600,
      title: { en_US: 'Max task execution duration (seconds)', zh_Hans: '单任务最长执行时长（秒）' },
      description: {
        en_US: 'Upper bound for a single Assistant task execution inside a BOM Case project.',
        zh_Hans: 'BOM Case 项目中单个助手任务执行的最大允许时长。'
      }
    },
    defaultMatchingPolicy: {
      type: 'string',
      enum: ['strict', 'balanced'],
      default: 'balanced',
      title: { en_US: 'Default matching policy', zh_Hans: '默认匹配策略' },
      description: {
        en_US: 'Use strict for exact required-feature alignment, or balanced to rank close PBOM candidates.',
        zh_Hans: 'strict 要求必需特征严格匹配；balanced 在保障门禁前提下综合评分排序相近 PBOM 候选。'
      }
    }
  }
}

export const BOM_SOP_PROJECT_CONFIGURATION_SCHEMA: JsonSchemaObjectType = {
  type: 'object',
  title: { en_US: 'BOM SOP Delivery Settings', zh_Hans: 'BOM 标准流程项目参数' },
  additionalProperties: false,
  properties: {
    taskExecutionMaxDurationSeconds: {
      type: 'integer',
      minimum: 60,
      maximum: 86400,
      default: 3600,
      title: { en_US: 'Max task execution duration (seconds)', zh_Hans: '单任务最长执行时长（秒）' },
      description: {
        en_US: 'Upper bound for a single Assistant task execution inside a SOP delivery project.',
        zh_Hans: '标准流程项目中单个助手任务执行的最大允许时长。'
      }
    },
    matchingStrategy: {
      type: 'string',
      enum: ['strict', 'balanced'],
      default: 'balanced',
      title: { en_US: 'Matching strategy', zh_Hans: 'PBOM 匹配策略' },
      description: {
        en_US: 'Controls candidate recall strictness during native SOP matching stages.',
        zh_Hans: '控制原生 SOP 匹配阶段的 PBOM 候选召回严格度。'
      }
    },
    notifyOnGateReady: {
      type: 'boolean',
      default: true,
      title: { en_US: 'Notify when human gate is ready', zh_Hans: '审批门禁就绪时发送提醒' },
      description: {
        en_US: 'Emit an in-app notification when a pipeline stage reaches a human approval gate.',
        zh_Hans: '流水线到达人工审批门禁时发送站内提醒。'
      }
    }
  }
}

export const BOM_PROJECT_TYPES: readonly XpertProjectTypeDefinition[] = [
  {
    key: 'case',
    title: { en_US: 'BOM Case', zh_Hans: 'BOM Case' },
    binding: { kind: 'entity', providerKey: BOM_CASE_PROJECT_PROVIDER },
    configuration: { schema: BOM_CASE_PROJECT_CONFIGURATION_SCHEMA }
  },
  {
    key: 'sop_delivery',
    title: { en_US: 'BOM SOP Delivery Project', zh_Hans: 'BOM 标准流程项目' },
    binding: { kind: 'project' },
    configuration: { schema: BOM_SOP_PROJECT_CONFIGURATION_SCHEMA }
  }
]
