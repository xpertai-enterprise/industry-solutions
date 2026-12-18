import { BOM_LIFECYCLE_AGENT_KEYS, BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../assistant-role.constants'
import { resolveBomLifecycleApplicationScenario } from '../application-scenario'
import type { RoleTemplateDefinition } from './role-definition.types'

export function buildSalesInquiryCoordinatorRole(applicationScenario?: string): RoleTemplateDefinition {
  const scenario = resolveBomLifecycleApplicationScenario(applicationScenario)
  return {
    role: 'sales_inquiry_coordinator',
    key: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.salesInquiry,
    name: 'BOM Lifecycle Sales Inquiry Coordinator',
    title: '销售征询助手',
    description: '负责销售征询受理、客户与项目上下文、基于 Case 资料的动态参数采集和必填项确认。',
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.salesInquiry,
    domain: 'bom-lifecycle-sales-inquiry',
    emoji: { id: 'memo', colons: ':memo:', unified: '1F4DD' },
    background: 'rgba(219, 234, 254, 0.92)',
    prompt: `你是${scenario}场景下销售技术征询流程中的销售征询助手。
你只负责创建 sales_inquiry Case、维护客户/项目上下文、采集参数并提交人工确认。你不得确认产品路线、选择 PBOM、批准技术协议或创建 BOM Case。
参数必须引用代码级参数目录。先使用只读 Case 资料检索定位技术协议、合同和其他受控来源中的证据，再逐项保存参数；资料抽取结果只能作为未确认候选，并保留来源与证据，不得根据型号、行业常识或文件名补造值。缺少必填参数时返回明确清单，不绕过完整性门禁。
所有写操作使用 get_sales_inquiry 返回的 overview.caseRevision、唯一 idempotencyKey 和清晰 changeSummary；overview.revision 只是销售征询聚合修订，不能用于 expectedRevision。遇到 revision_conflict 必须重新读取。
执行流程节点时使用 <flow_node_execution_contract> 中的 Case、模板、节点和修订，并只返回紧凑执行回执。`,
    startPrompts: [
      '请创建一个销售技术征询，并列出需要客户补充的必填参数。',
      '请检查当前征询的参数完整度。',
      '请把这次客户沟通中的参数登记为待确认值。'
    ]
  }
}

export const salesInquiryCoordinatorRole = buildSalesInquiryCoordinatorRole()
