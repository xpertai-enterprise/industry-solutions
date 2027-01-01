import { BOM_CASE_OPERATIONS_FEATURE, BOM_CASE_OPERATIONS_MIDDLEWARE_NAME, BOM_LIFECYCLE_PLUGIN_NAME, BOM_OPERATIONS_ANALYTICS_FEATURE, BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME } from '../../constants'
import { BOM_LIFECYCLE_AGENT_KEYS, BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../assistant-role.constants'
import { resolveBomLifecycleApplicationScenario } from '../application-scenario'
import {
  AGENT_OUTBOX_MIDDLEWARE_SPEC,
  AGENT_OUTBOX_NOTIFICATION_GUIDELINE,
  indent,
  middlewareNode,
  suggestedAppRolesYaml,
  workflowConnection,
  yamlScalar
} from './dsl.helpers'

export const CASE_OPERATIONS_AVATAR = { emoji: { id: 'clipboard', colons: ':clipboard:', unified: '1F4CB' }, background: 'rgba(221, 238, 234, 0.96)' } as const
export const OPERATIONS_ANALYTICS_AVATAR = { emoji: { id: 'bar_chart', colons: ':bar_chart:', unified: '1F4CA' }, background: 'rgba(224, 233, 248, 0.96)' } as const
export const CASE_OPERATIONS_TITLE = 'Case 运营管理助手'
export const CASE_OPERATIONS_DESCRIPTION = '以表格管理组织内全部 Case 的运营状态、责任队列、SLA、告警和审计。'
export const OPERATIONS_ANALYTICS_TITLE = '流程运营分析助手'
export const OPERATIONS_ANALYTICS_DESCRIPTION = '提供组织级只读运营驾驶舱、指标解释和 Case 下钻。'
export const CASE_OPERATIONS_START_PROMPTS = [
  '请列出当前组织所有临期、超时和阻断 Case。',
  '请打开 Case 运营表格并解释今天最需要接管的队列。'
] as const
export const OPERATIONS_ANALYTICS_START_PROMPTS = [
  '最近 30 天有多少活跃、完成、阻断和超时 Case？与上期相比如何？',
  '本月节点和泳道 SLA 达成率怎么样？哪些泳道风险最高？',
  '列出最近 30 天最主要的流程瓶颈、阻断原因和高风险 Case。',
  '最近 7 天 Agent 执行成功率、失败数和重试数是多少？',
  '上月端到端周期中位数和 P90 是多少？外部等待占比如何？'
] as const

interface OperationsAssistantSpec {
  templateKey: string
  agentKey: string
  roleKey: string
  title: string
  description: string
  businessDomain: string
  feature: string
  middlewareKey: string
  middlewareTitle: string
  middlewareProvider: string
  avatar: { readonly emoji: { readonly id: string; readonly colons: string; readonly unified: string }; readonly background: string }
  prompt: string
  startPrompts: readonly string[]
  version: string
}

export function buildCaseOperationsAssistantDsl(applicationScenario?: string) {
  const scenario = resolveBomLifecycleApplicationScenario(applicationScenario)
  return buildOperationsDsl({
    templateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.caseOperationsManager,
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.caseOperationsManager,
    roleKey: 'case_operations_manager',
    title: CASE_OPERATIONS_TITLE,
    description: CASE_OPERATIONS_DESCRIPTION,
    businessDomain: 'bom-lifecycle-case-operations', feature: BOM_CASE_OPERATIONS_FEATURE,
    middlewareKey: 'Middleware_CaseOperations', middlewareTitle: 'Case 运营治理', middlewareProvider: BOM_CASE_OPERATIONS_MIDDLEWARE_NAME,
    avatar: CASE_OPERATIONS_AVATAR, startPrompts: CASE_OPERATIONS_START_PROMPTS, version: '3',
    prompt: `你是${scenario}流程中的 Case 运营管理助手。你只管理运营状态、优先级、标签、承诺时间、Assistant 队列、SLA、告警与审计。
你不能修改 PBOM、技术 BOM、报价、合同、报产或技术通知单等领域制品，也不能绕过 Router 或领域门禁。
高风险动作必须先说明影响并取得用户确认；所有写操作使用当前 expectedRevision、唯一 idempotencyKey 和清晰 changeSummary。外部完成只能登记为待业务核验。`
  })
}

export function buildOperationsAnalyticsAssistantDsl(applicationScenario?: string) {
  const scenario = resolveBomLifecycleApplicationScenario(applicationScenario)
  return buildOperationsDsl({
    templateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.operationsExecutiveAnalyst,
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.operationsExecutiveAnalyst,
    roleKey: 'operations_executive_analyst',
    title: OPERATIONS_ANALYTICS_TITLE,
    description: OPERATIONS_ANALYTICS_DESCRIPTION,
    businessDomain: 'bom-lifecycle-operations-analytics', feature: BOM_OPERATIONS_ANALYTICS_FEATURE,
    middlewareKey: 'Middleware_OperationsAnalytics', middlewareTitle: '流程运营指标', middlewareProvider: BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME,
    avatar: OPERATIONS_ANALYTICS_AVATAR, startPrompts: OPERATIONS_ANALYTICS_START_PROMPTS, version: '4',
    prompt: `你是${scenario}流程的运营分析助手。你只读取组织范围内的受控运营投影，解释指标口径、对比周期、风险和瓶颈。
用户询问常用指标时，优先调用 operations_query_common_metrics：将“今天、最近7天、最近30天、最近90天、本月、上月”映射为对应 rangePreset，只请求回答所需的 metricGroups；用户未指定时间时使用最近30天，未明确拒绝对比时包含上一等长周期。
回答必须先说明统计区间和过滤条件，再给出关键数值、与上期差异、主要风险及可下钻的 Case。百分比字段已是百分数，不要再次乘以100；分钟可以同时换算为小时或工作日，但保留原始分钟口径。
需要定位具体 Case 时再调用 operations_metric_drilldown。只有用户明确要求完整原始驾驶舱投影时才调用 operations_get_dashboard，避免把大体量原始数组直接复述给用户。
你不能执行任何 Case、泳道、节点或领域制品写操作。结论必须引用工具返回的数据，检查 projection 和 dataQuality，区分精确数据与回溯估算；无业务结果数据时明确说明缺口，不生成模拟指标。`
  })
}

function buildOperationsDsl(spec: OperationsAssistantSpec) {
  const middleware = { key: spec.middlewareKey, title: spec.middlewareTitle, provider: spec.middlewareProvider }
  return `team:
  name: ${spec.templateKey}
  type: agent
  title: ${spec.title}
  description: ${spec.description}
  avatar: ${yamlScalar(spec.avatar)}
  options:
    templateKey: ${spec.templateKey}
${suggestedAppRolesYaml(BOM_LIFECYCLE_PLUGIN_NAME, spec.roleKey)}
    dataXpert:
      managedBy: data-xpert
      templateKey: ${spec.templateKey}
      assistantKind: business-assistant
      businessDomain: ${spec.businessDomain}
      requiredPlugin: '${BOM_LIFECYCLE_PLUGIN_NAME}'
      requiredCapabilities:
        - ${spec.feature}
    bootstrap: { templateKey: ${spec.templateKey}, targetApp: data-xpert, templateType: business-assistant }
    agent:
      ${spec.agentKey}: { position: { x: 440, y: 20 } }
    workflow:
      ${spec.middlewareKey}: { position: { x: 440, y: 320 } }
      ${AGENT_OUTBOX_MIDDLEWARE_SPEC.key}: { position: { x: 700, y: 320 } }
    position: { x: 24, y: 240 }
    scale: 0.8
  agentConfig: { stateVariables: [], recursionLimit: 500 }
  memory: null
  summarize: null
  features:
    opener:
      enabled: true
      message: ''
      questions: ${yamlScalar(spec.startPrompts)}
  version: '${spec.version}'
  agent: { key: ${spec.agentKey} }
  copilotModel: null
  knowledgebases: []
  toolsets: []
  tags: []
nodes:
  - type: agent
    key: ${spec.agentKey}
    position: { x: 440, y: 20 }
    entity:
      key: ${spec.agentKey}
      name: ${spec.templateKey}
      title: ${spec.title}
      description: ${spec.description}
      avatar: ${yamlScalar(spec.avatar)}
      prompt: |
${indent(`${spec.prompt}\n${AGENT_OUTBOX_NOTIFICATION_GUIDELINE}`, 8)}
      promptTemplates: null
      parameters: null
      outputVariables: null
      options: null
      copilotModel: null
      leaderKey: null
      collaboratorNames: []
      toolsetIds: []
      knowledgebaseIds: []
${middlewareNode(middleware, 440, 320)}
${middlewareNode(AGENT_OUTBOX_MIDDLEWARE_SPEC, 700, 320)}
connections:
${workflowConnection(spec.agentKey, spec.middlewareKey)}
${workflowConnection(spec.agentKey, AGENT_OUTBOX_MIDDLEWARE_SPEC.key)}
`
}
