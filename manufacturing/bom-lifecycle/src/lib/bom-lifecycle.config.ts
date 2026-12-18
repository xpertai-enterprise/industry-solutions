import { DEFAULT_AGENT_OUTPUT_INSTRUCTIONS } from './assistant/execution-output-policy'
import type { JsonSchemaObjectType } from '@xpert-ai/contracts'
import type { IPluginConfigResolver } from '@xpert-ai/plugin-sdk'
import { z } from 'zod'
import {
  BOM_LIFECYCLE_APPLICATION_SCENARIO_MAX_LENGTH,
  DEFAULT_BOM_LIFECYCLE_APPLICATION_SCENARIO
} from './assistant/application-scenario'
import { BOM_LIFECYCLE_PLUGIN_NAME } from './constants'
import type { LifecycleScope } from './domain/types'

const text = (en_US: string, zh_Hans: string) => ({ en_US, zh_Hans })

export const bomLifecycleConfigSchema = z.object({
  // Kept so existing encrypted tenant plugin configs still parse. Configure the model in Application Management.
  featureEvaluationModel: z.object({ copilotId: z.string().uuid(), model: z.string().trim().min(1).max(200) }).strict().optional(),
  agentOutputInstructions: z.string().trim().min(1).max(4000).default(DEFAULT_AGENT_OUTPUT_INSTRUCTIONS),
  applicationScenario: z.string()
    .trim()
    .min(1)
    .max(BOM_LIFECYCLE_APPLICATION_SCENARIO_MAX_LENGTH)
    .refine((value) => !/[\r\n]/.test(value), '应用场景名称必须是单行文本')
    .default(DEFAULT_BOM_LIFECYCLE_APPLICATION_SCENARIO),
  ontologySystemEnabled: z.boolean().default(false),
  dataXpertApiBaseUrl: z.string().trim().url().optional(),
  dataXpertTimeoutMs: z.number().int().min(1000).max(120000).default(15000),
  pbomSyncApiBaseUrl: z.string().trim().url().optional(),
  pbomSyncTimeoutMs: z.number().int().min(1000).max(120000).default(30000),
  materialMasterApiBaseUrl: z.string().trim().url().optional(),
  materialMasterTimeoutMs: z.number().int().min(1000).max(120000).default(30000),
  quotationSystemApiBaseUrl: z.string().trim().url().optional(),
  quotationSystemTimeoutMs: z.number().int().min(1000).max(120000).default(30000)
}).strict()

export const bomLifecycleConfigFormSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    agentOutputInstructions: {
      type: 'string', minLength: 1, maxLength: 4000, default: DEFAULT_AGENT_OUTPUT_INSTRUCTIONS,
      title: text('Agent output instructions', 'Agent 执行结果输出规则'),
      description: text('Shared by all primary and delegated agents. Takes effect on the next model call after the output middleware is installed.', '所有主 Agent 和子 Agent 共用。默认仅输出简短执行回执；已连接输出中间件的 Agent 在下次模型调用生效。')
    },
    applicationScenario: {
      type: 'string',
      minLength: 1,
      maxLength: BOM_LIFECYCLE_APPLICATION_SCENARIO_MAX_LENGTH,
      pattern: '^[^\\r\\n]+$',
      default: DEFAULT_BOM_LIFECYCLE_APPLICATION_SCENARIO,
      title: text('Application scenario', '应用场景'),
      description: text(
        'Shared business scenario name used by all BOM lifecycle Assistant prompts.',
        '所有 BOM 全生命周期 Assistant 提示词共用的业务场景名称，例如“汽车零部件”或“人形机器人电驱”。'
      )
    },
    ontologySystemEnabled: {
      type: 'boolean',
      default: false,
      title: text('Ontology system (Data-Xpert) integration', '本体系统（Data-Xpert）集成'),
      description: text(
        'Master switch for all ontology (Data-Xpert) features. When off, ontology middleware tools, the ontology sync view, outbound Data-Xpert calls and ontology data frozen into new Cases are hidden. When on, configure the Data-Xpert API base URL below.',
        '本体系统（Data-Xpert）总开关。关闭时屏蔽本体同步中间件工具、本体同步视图与 Data-Xpert 出站调用，新绑定 Case 也不再冻结本体数据；开启后需配置下方 Data-Xpert API 基础地址。'
      )
    },
    dataXpertApiBaseUrl: {
      'x-ui': { visibleWhen: [{ name: 'ontologySystemEnabled', value: true }] },
      type: 'string',
      format: 'uri',
      title: text('Data-Xpert API base URL', 'Data-Xpert API 基础地址')
    },
    dataXpertTimeoutMs: {
      'x-ui': { visibleWhen: [{ name: 'ontologySystemEnabled', value: true }] },
      type: 'integer',
      minimum: 1000,
      maximum: 120000,
      default: 15000,
      title: text('Data-Xpert request timeout (ms)', 'Data-Xpert 请求超时（毫秒）')
    },
    pbomSyncApiBaseUrl: {
      'x-ui': { visibleWhen: [{ name: 'ontologySystemEnabled', value: true }] },
      type: 'string',
      format: 'uri',
      title: text('PBOM sync API base URL', 'PBOM 同步 API 基础地址')
    },
    pbomSyncTimeoutMs: {
      'x-ui': { visibleWhen: [{ name: 'ontologySystemEnabled', value: true }] },
      type: 'integer',
      minimum: 1000,
      maximum: 120000,
      default: 30000,
      title: text('PBOM sync request timeout (ms)', 'PBOM 同步请求超时（毫秒）')
    },
    materialMasterApiBaseUrl: {
      'x-ui': { visibleWhen: [{ name: 'ontologySystemEnabled', value: true }] },
      type: 'string',
      format: 'uri',
      title: text('Material master API base URL', '物料主数据 API 基础地址')
    },
    materialMasterTimeoutMs: {
      'x-ui': { visibleWhen: [{ name: 'ontologySystemEnabled', value: true }] },
      type: 'integer',
      minimum: 1000,
      maximum: 120000,
      default: 30000,
      title: text('Material master request timeout (ms)', '物料主数据请求超时（毫秒）')
    },
    quotationSystemApiBaseUrl: {
      'x-ui': { visibleWhen: [{ name: 'ontologySystemEnabled', value: true }] },
      type: 'string',
      format: 'uri',
      title: text('Quotation system API base URL', '报价系统 API 基础地址')
    },
    quotationSystemTimeoutMs: {
      'x-ui': { visibleWhen: [{ name: 'ontologySystemEnabled', value: true }] },
      type: 'integer',
      minimum: 1000,
      maximum: 120000,
      default: 30000,
      title: text('Quotation system request timeout (ms)', '报价系统请求超时（毫秒）')
    }
  }
} satisfies JsonSchemaObjectType

export type BomLifecyclePluginConfig = z.infer<typeof bomLifecycleConfigSchema>
export type BomLifecyclePluginConfigInput = z.input<typeof bomLifecycleConfigSchema>

export function resolveBomLifecycleConfig(value?: Partial<BomLifecyclePluginConfig>): BomLifecyclePluginConfig {
  return bomLifecycleConfigSchema.parse({
    ...(value?.featureEvaluationModel ? { featureEvaluationModel: value.featureEvaluationModel } : {}),
    agentOutputInstructions: value?.agentOutputInstructions ?? DEFAULT_AGENT_OUTPUT_INSTRUCTIONS,
    applicationScenario: value?.applicationScenario || DEFAULT_BOM_LIFECYCLE_APPLICATION_SCENARIO,
    ontologySystemEnabled: value?.ontologySystemEnabled ?? false,
    dataXpertApiBaseUrl: value?.dataXpertApiBaseUrl || undefined,
    dataXpertTimeoutMs: value?.dataXpertTimeoutMs ?? 15000,
    pbomSyncApiBaseUrl: value?.pbomSyncApiBaseUrl || undefined,
    pbomSyncTimeoutMs: value?.pbomSyncTimeoutMs ?? 30000,
    materialMasterApiBaseUrl: value?.materialMasterApiBaseUrl || undefined,
    materialMasterTimeoutMs: value?.materialMasterTimeoutMs ?? 30000,
    quotationSystemApiBaseUrl: value?.quotationSystemApiBaseUrl || undefined,
    quotationSystemTimeoutMs: value?.quotationSystemTimeoutMs ?? 30000
  })
}

export function resolveOntologySystemEnabled(
  resolver: IPluginConfigResolver | undefined,
  scope?: Pick<LifecycleScope, 'organizationId'>
): boolean {
  const value = resolver?.resolve<BomLifecyclePluginConfig>(BOM_LIFECYCLE_PLUGIN_NAME, {
    organizationId: scope?.organizationId,
    defaults: {}
  })
  return resolveBomLifecycleConfig(value).ontologySystemEnabled
}
