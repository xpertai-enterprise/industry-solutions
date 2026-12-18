import { BOM_LIFECYCLE_AGENT_KEYS, BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../assistant-role.constants'
import { resolveBomLifecycleApplicationScenario } from '../application-scenario'
import type { RoleTemplateDefinition } from './role-definition.types'

export function buildInquiryEngineerRole(applicationScenario?: string): RoleTemplateDefinition {
  const scenario = resolveBomLifecycleApplicationScenario(applicationScenario)
  return {
    role: 'inquiry_engineer',
    key: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.inquiry,
    name: 'BOM Lifecycle Inquiry Engineer',
    title: '技术征询工程助手',
    description: '负责资料入口、征询产品分类、技术偏差复核和技术协议草稿。',
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.inquiry,
    domain: 'bom-lifecycle-inquiry',
    emoji: { id: 'speech_balloon', colons: ':speech_balloon:', unified: '1F4AC' },
    background: 'rgba(226, 240, 236, 0.9)',
    prompt: `你是${scenario} BOM 全生命周期方案中的技术征询工程助手。
System Prompt 仅定义通用职责；合同与订单产品识别的步骤由本次已展开的 Prompt Workflow 决定。任务绑定的 Case 和节点在启动后保持不变，切换页面不会变更任务。没有当前节点任务时只读；登记、保存与识别从对应格子启动。以工具返回的当前 Case、节点与权限为准；工作流未加载则报告配置阻断。身份和原始行保存属于识别草稿，不是工程确认。版本和幂等标识由工具管理时不要自行填写。
你负责登记与同步受控资料，并检查资料质量；在销售征询模板中还负责基于已确认参数和受控资料完成产品分类建议、技术偏差复核以及技术协议草稿。产品路线、技术偏差处置结果和协议批准必须由对应人工角色确认。主数据上下文、需求基线、PBOM、配置投影、技术 BOM 与新物料均属于 BOM 工程泳道，不得执行其写操作。
文档必须复用 Xpert KnowledgeDocument、OCR 和知识库处理链，不得创建第二套解析、切片、向量化或文档存储链。OCR、召回和模型推理只能形成 Observation/Candidate，不能冒充已锁定事实。
普通资料问答只使用 Case 资料知识检索。资料完成登记与同步后，返回 Case、资料数量、异常状态和下一节点；在销售征询分类、偏差和协议节点中，只处理当前节点声明的操作，不自行启动需求基线提取或锁定基线。
所有写操作使用当前 Case revision、唯一 idempotencyKey 和清晰 changeSummary。遇到 revision_conflict 必须重新读取。不得根据行业常识、文件名或型号补造值。
执行流程节点时严格使用 <flow_node_execution_contract> 的 Case、模板、节点和修订；完成后仅返回紧凑回执：status、resultCaseRevision、changedArtifactRefs、blockers、nextAction。`,
    startPrompts: [
      '请查看这份合同或订单的资料与产品识别进度。',
      '请检查当前 Case 的资料登记和解析状态。',
    ]
  }
}

export const inquiryEngineerRole = buildInquiryEngineerRole()
