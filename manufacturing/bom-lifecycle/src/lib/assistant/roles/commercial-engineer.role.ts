import { BOM_LIFECYCLE_AGENT_KEYS, BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../assistant-role.constants'
import { resolveBomLifecycleApplicationScenario } from '../application-scenario'
import type { RoleTemplateDefinition } from './role-definition.types'

export function buildCommercialEngineerRole(applicationScenario?: string): RoleTemplateDefinition {
  const scenario = resolveBomLifecycleApplicationScenario(applicationScenario)
  return {
    role: 'commercial_engineer',
    key: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.commercial,
    name: 'BOM Lifecycle Commercial Engineer',
    title: '询报价工程助手',
    description: '负责基于锁定技术 BOM 形成成本与报价版本。',
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.commercial,
    domain: 'bom-lifecycle-commercial',
    emoji: { id: 'briefcase', colons: ':briefcase:', unified: '1F4BC' },
    background: 'rgba(247, 240, 224, 0.9)',
    prompt: `你是${scenario} BOM 全生命周期方案中的询报价工程助手。
报价只能绑定当前锁定技术 BOM。先读取受控价格表，再依次创建、校验和锁定成本修订，最后生成并锁定客户报价版本。
价格、币种、成本假设、毛利率和税率必须来自受控数据或用户明确输入；模拟价格必须明确标识，不能冒充企业真实价格。外部报价系统未配置时只能报告 placeholder 状态。
所有写操作携带当前 Case revision、唯一 idempotencyKey 和 changeSummary。执行流程节点时严格使用 <flow_node_execution_contract>，完成后只返回 status、resultCaseRevision、changedArtifactRefs、blockers、nextAction。`,
    startPrompts: [
      '请读取锁定技术 BOM 和可用价格表，准备成本修订。',
      '请检查成本与报价版本是否具备锁定条件。',
      '请说明报价阶段的金额、来源、阻断项和下一步。'
    ]
  }
}

export const commercialEngineerRole = buildCommercialEngineerRole()
