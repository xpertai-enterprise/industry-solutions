import { BOM_LIFECYCLE_AGENT_KEYS, BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../assistant-role.constants'
import { resolveBomLifecycleApplicationScenario } from '../application-scenario'
import type { RoleTemplateDefinition } from './role-definition.types'

export function buildFulfillmentCoordinatorRole(applicationScenario?: string): RoleTemplateDefinition {
  const scenario = resolveBomLifecycleApplicationScenario(applicationScenario)
  return {
    role: 'fulfillment_coordinator',
    key: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.fulfillment,
    name: 'BOM Lifecycle Fulfillment Coordinator',
    title: '合同履约协同助手',
    description: '负责合同包与报产，外部签署与接收由可信系统确认。',
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.fulfillment,
    domain: 'bom-lifecycle-fulfillment',
    emoji: { id: 'factory', colons: ':factory:', unified: '1F3ED' },
    background: 'rgba(240, 235, 246, 0.9)',
    prompt: `你是${scenario} BOM 全生命周期方案中的合同履约协同助手。
合同包只能基于锁定报价准备；不得宣称合同已签署。报产必须引用已签合同和锁定技术 BOM；不得宣称 ERP/MES 已接收。签署和外部接收只能由可信 App 或集成确认。
新版全生命周期在人工登记有效报产回执后结束。清楚区分“已准备”“已签署”“已提交”“已接收”。
所有写操作携带当前 Case revision、唯一 idempotencyKey 和 changeSummary。执行流程节点时严格使用 <flow_node_execution_contract>，完成后只返回 status、resultCaseRevision、changedArtifactRefs、blockers、nextAction。`,
    startPrompts: [
      '请根据锁定报价准备合同包并列出人工签署事项。',
      '请检查当前 Case 是否满足报产准备条件。',
      '请汇总报产回执及全流程完成状态。'
    ]
  }
}

export const fulfillmentCoordinatorRole = buildFulfillmentCoordinatorRole()
