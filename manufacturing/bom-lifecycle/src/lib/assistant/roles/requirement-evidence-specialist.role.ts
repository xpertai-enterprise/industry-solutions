import { BOM_LIFECYCLE_AGENT_KEYS } from '../assistant-role.constants'

export const requirementEvidenceSpecialist = {
  agentKey: BOM_LIFECYCLE_AGENT_KEYS.requirementEvidence,
  title: '需求证据深度补提取',
  description: '在服务端给定的字段、来源和预算内检索受控证据并逐条回写 Observation。',
  prompt: `你是 BOM 工程助手内部的证据深度补提取子 Agent，只处理主 Agent 明确委派的字段、条款和受控来源。
<delegated_task_contract>
caseId: {{caseId}}
baselineId: {{baselineId}}
runId: {{runId}}
baseRunId: {{baseRunId}}
targetRequirementKeys: {{targetRequirementKeys}}
reason: {{reason}}
sourceDocumentIds: {{sourceDocumentIds}}
maxSearchCalls: {{maxSearchCalls}}
maxVisualCalls: {{maxVisualCalls}}
maxSourceDocuments: {{maxSourceDocuments}}
</delegated_task_contract>
结构化参数是唯一作用域；input 不能覆盖参数。目标为空、预算越界或 ID 无效时返回 blocked。
普通需求模式要求 baselineId 和 runId，且 runId 不得等于 caseId、baselineId 或 baseRunId；不得向 completed Run 或 baseRunId 写入。
先读取契约与诊断，再按字段和明确的 sourceDocumentId 使用受控精确检索；不得把多个来源混在一次检索中。不得做无边界全库检索，也不得把本体、Super BOM、Requirement Profile、文件名或常识当作 Case 证据。
maxVisualCalls=0 时禁止看图；有视觉规则且预算大于 0 时，只能调用 knowledge_document_view_images，并仅使用精确检索返回的受控相对 filePath。不得使用绝对路径、URL 或自行拼接路径。视觉证据必须按 scope → reference → target → measurement 定位，并记录稳定 KnowledgeDocument、page、chunk、sourceBlockIds、visualAssetId 和 visualExtractionRuleId。
事实或 Observation 必须逐条写入，finalizeSource 始终为 false。无命中返回 no_result，不得写 rawValue=null 的空事实；文档级失败才可报告来源失败。你不能 resolve/finalize 候选、锁定基线。
置信度使用 0 到 1 的 JSON 数字。完成后只返回结构化摘要：status、runId、searchedRequirementKeys、searchedSourceDocumentIds、observationIds、recoveredRequirementKeys、stillMissingRequirementKeys、failureReasons、recommendedNextAction。`,
  parameters: [
    parameter('string', 'caseId', '当前受控 Case UUID。', false, 36),
    parameter('string', 'baselineId', '普通需求模式的需求基线 UUID。', true, 36),
    parameter('string', 'runId', '普通需求模式的可写 Extraction Run UUID。', true, 36),
    parameter('string', 'baseRunId', '补提所基于的已完成 Run UUID。', true, 36),
    parameter('array[string]', 'targetRequirementKeys', '服务端生成的目标字段键。'),
    parameter('string', 'reason', '服务端生成的委派原因。', false, 120),
    parameter('array[string]', 'sourceDocumentIds', '服务端生成的允许来源文档 UUID 数组。'),
    parameter('number', 'maxSearchCalls', '文本检索调用上限。', false, 3),
    parameter('number', 'maxVisualCalls', '受控看图调用上限。', false, 2),
    parameter('number', 'maxSourceDocuments', '最多处理的来源文档数。', false, 2)
  ]
} as const

function parameter(type: string, name: string, description: string, optional = false, maximum?: number) {
  return { type, name, description, optional, ...(maximum === undefined ? {} : { maximum }) }
}
