import type { JSONValue, PublicToolPresentation, ToolDisplayDeclaration } from '@xpert-ai/contracts'
import { BOM_AGENT_TOOL_NAMES } from '../../constants'

export type LocalizedToolName = Readonly<{
  en_US: string
  zh_Hans: string
}>

type BomAgentToolName = typeof BOM_AGENT_TOOL_NAMES[number]

const PUBLIC_INPUT_KEYS = [
  'caseId',
  'productLineId',
  'baselineId',
  'runId',
  'requirementId',
  'requirementKey',
  'sourceId',
  'sourceDocumentId',
  'knowledgebaseId',
  'knowledgeDocumentId',
  'documentId',
  'familyId',
  'versionId',
  'targetVersionId',
  'rootId',
  'baseRootId',
  'priceListId',
  'technicalBomId',
  'materialRequestId',
  'costingRevisionId',
  'quotationId',
  'contractId',
  'productionReleaseId',
  'agreementId',
  'candidateId',
  'matchRunId',
  'projectionId',
  'differenceId',
  'groupId',
  'gapId',
  'trialId',
  'importId',
  'requestKey',
  'id',
  'lineKey',
  'nodeKey',
  'operationId',
  'outcome',
  'status',
  'mode',
  'layer',
  'itemType',
  'targetScope',
  'sourceType',
  'rangePreset',
  'metricKey',
  'dimensionValue',
  'expectedRevision',
  'baseRevision',
  'page',
  'pageSize',
  'offset',
  'limit',
  'topK',
  'topN',
  'search',
  'query',
  'confirmed',
  'changeSummary',
] as const

const PUBLIC_OUTPUT_KEYS = [
  'status',
  'code',
  'errorCode',
  'disposition',
  'recorded',
  'reviewRequired',
  'canConfirm',
  'nextAction',
  'message',
  'summary',
  'caseId',
  'productLineId',
  'baselineId',
  'runId',
  'rootId',
  'resultRootId',
  'versionId',
  'familyId',
  'researchId',
  'investigationId',
  'candidateId',
  'trialId',
  'importId',
  'sopKey',
  'nodeKey',
  'projectId',
  'roundId',
  'operationId',
  'outcome',
  'total',
  'page',
  'pageSize',
  'hitCount',
  'assetCount',
  'diagnosticCount',
  'extractedCount',
  'indexedRootCount',
  'revision',
  'warning',
  'indexWarning',
] as const

const MAX_PUBLIC_STRING = 240
const MAX_PUBLIC_ERROR = 300

const TOOL_NAMES = {
  material_catalog_read: ['Read material catalog', '查询正式物料目录'],
  bom_lifecycle_document_submit_feature_investigation: ['Save selected-feature investigation', '保存单特征专项调查结论'],
  bom_lifecycle_document_conflict_read: ['Read original conflict clauses', '核对冲突原文与附件范围'],
  bom_lifecycle_document_conflict_search: ['Investigate conflict applicability', '补充检索冲突适用条件'],
  bom_lifecycle_document_conflict_visual: ['Prepare conflict source images', '准备冲突原文图片核对'],
  bom_lifecycle_document_save_conflict_research: ['Save conflict investigation evidence', '保存专项调查证据'],
  bom_lifecycle_document_evidence_group: ['Read assigned evidence group', '读取分配的证据任务组'],
  bom_lifecycle_document_evidence_search: ['Search product source evidence', '分组检索产品来源证据'],
  bom_lifecycle_document_evidence_visual: ['Prepare source image review', '准备原文图片核对'],
  bom_lifecycle_document_evidence_submit: ['Save evidence candidates', '保存证据候选'],
  bom_lifecycle_document_plan_evidence: ['Plan product evidence groups', '规划产品证据任务组'],
  bom_lifecycle_document_requirement_scan: ['List pending requirement scan', '查看待核对来源要求'],
  bom_lifecycle_document_apply_evidence: ['Apply evidence candidates', '逐项写入证据候选'],
  bom_lifecycle_document_query_conflict_experiences: ['Query reviewed conflict experience', '查询已审核冲突经验'],
  bom_lifecycle_document_review_source_chunk: ['Review source requirement coverage', '登记来源条款覆盖'],
  bom_lifecycle_document_submit_conflict_analysis: ['Submit evidence conflict analysis', '提交证据冲突分析'],
  bom_lifecycle_document_apply_conflict_experience: ['Apply reviewed conflict experience', '采用已审核冲突经验'],
  bom_lifecycle_document_check_products: ['Check product manifest', '检查产品清单'],
  bom_lifecycle_document_context: ['Read product engineering context', '读取产品工程上下文'],
  bom_lifecycle_document_read_source: ['Read source evidence', '读取来源证据'],
  bom_lifecycle_document_reference_tree: ['Read reference BOM tree', '读取参考 BOM 树'],
  bom_lifecycle_upsert_case_product: ['Save source product line', '保存来源产品行'],
  bom_lifecycle_document_save_product_rows: ['Save selected product rows', '保存已识别产品行'],
  bom_lifecycle_upsert_case_products: ['Save source product lines in batch', '批量保存来源产品行'],
  bom_lifecycle_feature_gap_context: ['Read feature model gap', '读取特征模型缺口'],
  bom_lifecycle_propose_feature_change: ['Prepare feature model change', '准备特征模型变更'],
  bom_lifecycle_document_put_requirement_gap: ['Preserve uncovered product requirement', '保存未覆盖产品要求'],
  bom_lifecycle_document_put_feature_conflict: ['Record conflicting source observations', '保存双方冲突观测'],
  bom_lifecycle_document_put_feature: ['Save product feature evidence', '保存产品特征证据'],
  bom_lifecycle_document_put_features: ['Save a batch of feature results', '批量保存特征识别结果'],
  bom_lifecycle_document_put_change_intent: ['Save explicit change clause', '保存显式变更条款'],
  bom_lifecycle_document_finish_extraction: ['Check extraction completeness', '检查提取完整性'],
  bom_lifecycle_document_match_pbom: ['Match eligible product BOM', '匹配合格产品 BOM'],
  bom_lifecycle_document_search_component_materials: ['Search component candidates', '检索组件候选物料'],
  bom_lifecycle_document_put_component_change: ['Save component change draft', '保存组件变更草稿'],
  bom_lifecycle_document_put_component_changes: ['Save component change batch', '分批保存组件变更草稿'],
  bom_lifecycle_document_compile_plan: ['Compile product change plan', '编译产品变更计划'],
  bom_lifecycle_document_resolve_material: ['Resolve product material request', '解析产品物料申请'],
  bom_lifecycle_document_validate_bom: ['Validate product technical BOM', '校验产品技术 BOM'],

  component_substitution_list: ['List substitution policies', '查询组件替代规则'],
  component_substitution_get: ['Read substitution policy', '读取组件替代规则'],
  component_substitution_create_draft: ['Create substitution draft', '创建组件替代规则草稿'],
  component_substitution_update_draft: ['Update substitution draft', '更新组件替代规则草稿'],
  component_substitution_preflight: ['Validate substitution policy', '预检组件替代规则'],
  component_substitution_publish: ['Publish substitution policy', '发布组件替代规则'],
  component_substitution_retire: ['Retire substitution policy', '停用组件替代规则'],
  component_substitution_derive_draft: ['Derive substitution draft', '派生组件替代规则草稿'],
  bom_lifecycle_search_case_knowledge: ['Search Case knowledge', '检索 Case 资料'],
  bom_lifecycle_complete_drawing_rule_trial: ['Complete drawing-rule trial', '完成图纸规则试运行'],
  bom_lifecycle_get_knowledge_setup: ['Check knowledge setup', '检查知识库配置'],
  bom_lifecycle_get_case_knowledge_scope: ['Read Case knowledge scope', '读取 Case 知识范围'],
  bom_lifecycle_ensure_case_knowledge_scope: ['Initialize Case knowledge scope', '初始化 Case 知识范围'],
  bom_lifecycle_validate_case_knowledge_scope: ['Validate Case knowledge scope', '校验 Case 知识范围'],
  bom_lifecycle_create_case: ['Create BOM lifecycle Case', '创建 BOM 生命周期 Case'],
  bom_lifecycle_create_sales_inquiry: ['Create sales inquiry', '创建销售技术征询'],
  bom_lifecycle_get_sales_inquiry: ['Read sales inquiry', '读取销售技术征询'],
  bom_lifecycle_update_sales_inquiry: ['Update sales inquiry', '更新销售技术征询'],
  bom_lifecycle_upsert_inquiry_parameter: ['Save inquiry parameter', '保存征询参数'],
  bom_lifecycle_confirm_inquiry_parameters: ['Confirm inquiry parameters', '确认征询参数'],
  bom_lifecycle_classify_sales_inquiry: ['Classify sales inquiry', '判定征询类型'],
  bom_lifecycle_review_inquiry_deviation: ['Review inquiry deviation', '评审征询偏差'],
  bom_lifecycle_complete_inquiry_technical_review: ['Complete inquiry technical review', '完成征询技术评审'],
  bom_lifecycle_match_inquiry_pbom_candidates: ['Match inquiry PBOM candidates', '匹配征询 PBOM 候选'],
  bom_lifecycle_select_inquiry_pbom_candidate: ['Select inquiry PBOM candidate', '选择征询 PBOM 候选'],
  bom_lifecycle_generate_inquiry_agreement: ['Generate inquiry agreement', '生成征询技术协议'],
  bom_lifecycle_approve_inquiry_agreement: ['Approve inquiry agreement', '批准征询技术协议'],
  bom_lifecycle_handoff_inquiry_to_bom: ['Hand off inquiry to BOM', '将征询移交至 BOM'],
  bom_lifecycle_handoff_inquiry_to_ipd: ['Hand off inquiry to IPD', '将征询移交至 IPD'],
  bom_lifecycle_get_case_summary: ['Read Case summary', '读取 Case 摘要'],
  bom_lifecycle_get_case_master_data_context: ['Read Case master-data context', '读取 Case 主数据上下文'],
  bom_lifecycle_bind_case_master_data_context: ['Bind Case master-data context', '绑定 Case 主数据上下文'],
  bom_lifecycle_reassign_case_master_data_context: ['Reassign Case master-data context', '重新分配 Case 主数据上下文'],
  bom_lifecycle_get_case_feature_snapshot: ['Read Case Feature snapshot', '读取 Case 特征快照'],
  bom_lifecycle_list_pbom_library: ['List PBOM library', '查询 PBOM 库'],
  bom_lifecycle_get_pbom_match: ['Read PBOM match run', '读取 PBOM 匹配记录'],
  bom_lifecycle_get_pbom_facets: ['Read PBOM filter facets', '读取 PBOM 筛选项'],
  bom_lifecycle_run_pbom_match: ['Run PBOM matching', '执行 PBOM 匹配'],
  bom_lifecycle_select_pbom_candidate: ['Select PBOM candidate', '选择 PBOM 候选'],
  bom_lifecycle_get_configuration_projection: ['Read configuration projection', '读取配置投影'],
  bom_lifecycle_review_configuration_difference: ['Review configuration difference', '复核配置差异'],
  bom_lifecycle_upsert_bom_line: ['Save Technical BOM line', '保存技术 BOM 行'],
  bom_lifecycle_validate_technical_bom: ['Validate Technical BOM', '校验技术 BOM'],
  bom_lifecycle_lock_technical_bom: ['Lock Technical BOM', '锁定技术 BOM'],
  bom_lifecycle_create_material_request: ['Create material request', '创建新物料申请'],
  bom_lifecycle_get_material_requests: ['List material requests', '查询新物料申请'],
  bom_lifecycle_search_formal_materials: ['Search formal materials', '检索正式物料'],
  bom_lifecycle_submit_material_request: ['Submit material request', '提交新物料申请'],
  bom_lifecycle_resolve_material_request: ['Resolve material request', '解决新物料申请'],
  bom_lifecycle_cancel_material_request: ['Cancel material request', '取消新物料申请'],
  bom_lifecycle_create_substitution_policy_draft_from_case: ['Create substitution-policy draft from Case', '从 Case 创建替代规则草稿'],
  bom_lifecycle_get_quotation_workbench: ['Read quotation workbench', '读取报价工作台'],
  bom_lifecycle_list_material_price_lists: ['List material price lists', '查询物料价格表'],
  bom_lifecycle_search_material_prices: ['Search material prices', '检索物料价格'],
  bom_lifecycle_create_costing_revision: ['Create costing revision', '创建成本核算修订'],
  bom_lifecycle_validate_costing_revision: ['Validate costing revision', '校验成本核算修订'],
  bom_lifecycle_lock_costing_revision: ['Lock costing revision', '锁定成本核算修订'],
  bom_lifecycle_create_quotation_from_costing: ['Create quotation from costing', '基于成本核算创建报价'],
  bom_lifecycle_create_quotation: ['Create quotation', '创建报价'],
  bom_lifecycle_lock_quotation: ['Lock quotation', '锁定报价'],
  bom_lifecycle_get_fulfillment_workbench: ['Read fulfillment workbench', '读取履约工作台'],
  bom_lifecycle_prepare_contract: ['Prepare contract package', '准备合同包'],
  bom_lifecycle_prepare_production: ['Prepare production release', '准备报产发布'],
  bom_lifecycle_list_sources: ['List requirement sources', '查询需求来源'],
  bom_lifecycle_list_requirements: ['List requirements', '查询需求项'],
  bom_lifecycle_get_requirement: ['Read requirement evidence', '读取需求证据'],
  bom_lifecycle_register_source: ['Register requirement source', '登记需求来源'],
  bom_lifecycle_sync_source_status: ['Sync source status', '同步来源状态'],
  bom_lifecycle_ensure_draft_baseline: ['Ensure draft baseline', '确保草稿基线'],
  bom_lifecycle_start_requirement_extraction: ['Start requirement extraction', '开始需求提取'],
  bom_lifecycle_start_requirement_supplement: ['Start requirement supplement', '启动需求补充提取'],
  bom_lifecycle_get_requirement_extraction_contract: ['Read extraction contract', '读取提取契约'],
  bom_lifecycle_search_requirement_scope_evidence: ['Search scoped requirement evidence', '检索范围内需求证据'],
  bom_lifecycle_search_requirement_source_evidence: ['Search source requirement evidence', '检索来源需求证据'],
  bom_lifecycle_upsert_requirement_observation: ['Save requirement observation', '保存需求观察项'],
  bom_lifecycle_finalize_requirement_source: ['Finalize requirement source', '完成需求来源提取'],
  bom_lifecycle_report_requirement_source_failure: ['Report requirement source failure', '报告需求来源失败'],
  bom_lifecycle_resolve_requirement_candidates: ['Resolve requirement candidates', '解析需求候选'],
  bom_lifecycle_get_requirement_extraction_diagnostics: ['Read extraction diagnostics', '读取提取诊断'],
  bom_lifecycle_get_requirement_supplement_diff: ['Read supplement differences', '读取补充提取差异'],
  bom_lifecycle_finalize_requirement_extraction: ['Finalize requirement extraction', '完成需求提取'],
  bom_lifecycle_lock_baseline: ['Lock requirement baseline', '锁定需求基线'],
  bom_lifecycle_operations_query_common_metrics: ['Query common operations metrics', '查询常用运营指标'],
  bom_lifecycle_operations_get_dashboard: ['Read full operations dashboard', '读取完整运营驾驶舱'],
  bom_lifecycle_operations_metric_drilldown: ['Drill down operations metric', '下钻运营指标'],
  knowledge_governance_get_status: ['Check knowledge governance status', '检查知识治理状态'],
  knowledge_governance_initialize: ['Initialize knowledge governance', '初始化知识治理'],
  knowledge_governance_list_documents: ['List governed documents', '查询受控文档'],
  knowledge_governance_ensure_case_scope: ['Initialize governed Case scope', '初始化受控 Case 范围'],
  knowledge_governance_validate_case_scope: ['Validate governed Case scope', '校验受控 Case 范围'],
  knowledge_governance_move_document: ['Move governed document', '移动受控文档'],
  ontology_sync_get_status: ['Check ontology sync status', '检查本体同步状态'],
  ontology_sync_publish_definition: ['Publish ontology definition', '发布本体定义'],
  super_bom_complete_drawing_rule_trial: ['Complete Super BOM drawing-rule trial', '完成超级 BOM 图纸规则试运行'],
  super_bom_list_source_documents: ['List Super BOM source documents', '查询超级 BOM 来源文档'],
  super_bom_search_source_evidence: ['Search Super BOM source evidence', '检索超级 BOM 来源证据'],
  super_bom_prepare_visual_review: ['Prepare Super BOM visual review', '准备超级 BOM 图像复核'],
  super_bom_report_source_failure: ['Report Super BOM source failure', '报告超级 BOM 来源失败'],
  super_bom_list_library: ['List Super BOM library', '查询超级 BOM 库'],
  super_bom_get_version_summary: ['Read Super BOM version summary', '读取超级 BOM 版本摘要'],
  super_bom_list_items: ['List Super BOM items', '查询超级 BOM 数据项'],
  super_bom_create_family: ['Create Super BOM family', '创建超级 BOM 产品族'],
  super_bom_update_family: ['Update Super BOM family', '更新超级 BOM 产品族'],
  super_bom_create_draft: ['Create Super BOM draft', '创建超级 BOM 草稿'],
  super_bom_register_evidence: ['Register Super BOM evidence', '登记超级 BOM 证据'],
  super_bom_upsert_category: ['Save Super BOM category', '保存超级 BOM 需求分类'],
  super_bom_upsert_definition: ['Maintain feature definition', '维护特征定义'],
  super_bom_upsert_assignment: ['Maintain feature assignment', '维护特征归属'],
  super_bom_upsert_object_class: ['Maintain object class', '维护对象类别'],
  super_bom_upsert_component_role: ['Maintain component role', '维护组件角色'],
  super_bom_upsert_binding: ['Save Super BOM extraction rule', '保存超级 BOM 提取规则'],
  super_bom_upsert_node: ['Save Super BOM structure node', '保存超级 BOM 结构节点'],
  super_bom_upsert_rule: ['Save Super BOM selection rule', '保存超级 BOM 选配规则'],
  super_bom_remove_item: ['Remove Super BOM item', '移除超级 BOM 数据项'],
  super_bom_apply_yaml_manifest: ['Apply Super BOM YAML manifest', '应用超级 BOM YAML 清单'],
  super_bom_validate_draft: ['Validate Super BOM draft', '校验超级 BOM 草稿'],
  super_bom_publish_version: ['Publish Super BOM version', '发布超级 BOM 版本'],
  super_bom_set_family_status: ['Set Super BOM family status', '设置超级 BOM 产品族状态'],
  super_bom_delete_draft: ['Delete Super BOM draft', '删除超级 BOM 草稿'],
  pbom_library_begin_document_import: ['Import chat attachments', '从聊天附件创建 PBOM 导入'],
  pbom_library_read_import_sources: ['Read import sources', '读取 PBOM 文档证据'],
  pbom_library_prepare_import_target: ['Prepare PBOM draft', '创建 PBOM 导入草稿'],
  pbom_library_write_import_nodes: ['Write PBOM nodes', '写入 PBOM 结构'],
  pbom_library_write_import_features: ['Write PBOM features', '写入整机与组件特征'],
  pbom_library_validate_document_import: ['Validate PBOM draft', '校验 PBOM 草稿'],
  pbom_library_finalize_document_import: ['Activate PBOM revision', '完成并启用 PBOM 修订'],
  pbom_library_get_document_import: ['Read PBOM import', '读取 PBOM 导入进度'],
  pbom_library_extraction_context: ['Read extraction sources', '读取特征提取原文'],
  pbom_library_extraction_batch_context: ['Read current extraction batch', '读取当前批次原文与特征定义'],
  pbom_library_submit_extraction_batch: ['Save extraction checkpoint', '保存本批提取候选与检查点'],
  pbom_library_submit_extraction: ['Save extracted features', '保存提取特征'],
  pbom_library_list: ['List PBOM revisions', '查询 PBOM 修订'],
  pbom_library_get: ['Read PBOM revision', '读取 PBOM 修订'],
  pbom_library_mapping_review_context: ['Read authorized component scope', '读取组件自动确认范围'],
  pbom_library_confirm_component_mappings: ['Confirm component mapping drafts', '自动确认组件对应草稿'],
  pbom_library_list_super_bom_versions: ['List published Super BOM versions', '查询已发布超级 BOM 版本'],
  pbom_library_synchronize: ['Synchronize PBOM library', '同步 PBOM 库'],
  pbom_library_rebuild_knowledge_index: ['Rebuild PBOM knowledge index', '重建 PBOM 知识索引'],
  pbom_library_set_status: ['Set PBOM revision status', '设置 PBOM 修订状态'],
  material_price_list_tables: ['List material price tables', '查询物料价格表'],
  material_price_search_entries: ['Search material price entries', '检索物料价格明细'],
  material_price_create_simulated_table: ['Create simulated price table', '创建模拟价格表'],
  material_price_set_table_status: ['Set material price table status', '设置物料价格表状态'],
  bom_lifecycle_submit_sop_work: ['Submit SOP step receipt', '提交 SOP 节点执行回执']
} as const satisfies Record<BomAgentToolName, readonly [en_US: string, zh_Hans: string]>

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  if (typeof value !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined
  } catch {
    return undefined
  }
}

function toPublicScalar(value: unknown, maxLength = MAX_PUBLIC_STRING): JSONValue | undefined {
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed ? trimmed.slice(0, maxLength) : undefined
  }
  return undefined
}

function pickPublicFields(value: unknown, keys: readonly string[]): JSONValue | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const out: Record<string, JSONValue> = {}
  for (const key of keys) {
    if (!(key in record)) continue
    const scalar = toPublicScalar(record[key])
    if (scalar !== undefined) out[key] = scalar
  }
  return Object.keys(out).length ? out : undefined
}

function sanitizePublicError(error: unknown): string | undefined {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined
  if (!raw) return undefined
  const firstLine = raw.split(/\r?\n/, 1)[0]?.trim()
  return firstLine ? firstLine.slice(0, MAX_PUBLIC_ERROR) : undefined
}

export function createPublicToolPresentation(tool: string): PublicToolPresentation {
  return {
    tool,
    input: (args) => pickPublicFields(args, PUBLIC_INPUT_KEYS),
    output: (content) => pickPublicFields(content, PUBLIC_OUTPUT_KEYS),
    error: sanitizePublicError,
  }
}

export function createToolDisplayDeclaration(name: string, title: LocalizedToolName): ToolDisplayDeclaration {
  return {
    tool: name,
    title: (publicInput) => {
      if (publicInput && typeof publicInput === 'object' && !Array.isArray(publicInput)) {
        const changeSummary = publicInput['changeSummary']
        if (typeof changeSummary === 'string' && changeSummary.trim()) {
          const text = changeSummary.trim().slice(0, MAX_PUBLIC_STRING)
          return { en_US: text, zh_Hans: text }
        }
      }
      return { en_US: title.en_US, zh_Hans: title.zh_Hans }
    },
    outputMode: 'summary',
    outputSummary: { en_US: title.en_US, zh_Hans: title.zh_Hans },
  }
}

/** Localized titles for registered middleware tools not yet listed in BOM_AGENT_TOOL_NAMES. */
const EXTRA_TOOL_NAMES: Readonly<Record<string, readonly [en_US: string, zh_Hans: string]>> = {
  bom_lifecycle_operations_list_cases: ['List Case operations', '查询 Case 运营列表'],
  bom_lifecycle_operations_get_case_detail: ['Read Case operations detail', '读取 Case 运营详情'],
  bom_lifecycle_operations_list_alerts: ['List operations alerts', '查询运营告警'],
  bom_lifecycle_operations_update_case: ['Update Case operations', '更新 Case 运营信息'],
  bom_lifecycle_operations_pause_case: ['Pause Case operations', '暂停 Case 运营'],
  bom_lifecycle_operations_resume_case: ['Resume Case operations', '恢复 Case 运营'],
  bom_lifecycle_operations_cancel_case: ['Cancel Case operations', '取消 Case 运营'],
  bom_lifecycle_operations_archive_case: ['Archive Case operations', '归档 Case 运营'],
  bom_lifecycle_operations_take_over_lane: ['Take over Case lane', '接管 Case 泳道'],
  bom_lifecycle_operations_return_lane: ['Return Case lane', '归还 Case 泳道'],
  bom_lifecycle_operations_record_external_completion: ['Record external completion', '登记外部完成回执'],
  bom_lifecycle_operations_retry_agent_execution: ['Retry failed Agent execution', '重试失败 Agent 执行'],
  bom_lifecycle_operations_refresh_projection: ['Refresh operations projection', '刷新运营投影'],
}

export function toolDisplayMetadata(name: string): {
  toolName: LocalizedToolName
  toolDisplay: ToolDisplayDeclaration
  publicToolPresentation: PublicToolPresentation
} {
  const entry = TOOL_NAMES[name as BomAgentToolName] ?? EXTRA_TOOL_NAMES[name]
  if (!entry) throw new Error(`Missing localized tool title for ${name}`)
  const toolName: LocalizedToolName = { en_US: entry[0], zh_Hans: entry[1] }
  return {
    toolName,
    toolDisplay: createToolDisplayDeclaration(name, toolName),
    publicToolPresentation: createPublicToolPresentation(name),
  }
}

export function configuredToolDisplayNames() {
  return TOOL_NAMES
}

export interface BomPublicToolPresentationSummary {
  readonly toolName: string
  readonly title: LocalizedToolName
  readonly allowedInputKeys: readonly string[]
  readonly allowedOutputKeys: readonly string[]
  readonly hidesRawPayloads: true
  readonly stripsErrorStackTraces: true
}

/** Read-only catalog of participant-visible tool presentation rules for Application Management. */
export const BOM_PUBLIC_TOOL_PRESENTATION_CATALOG: readonly BomPublicToolPresentationSummary[] = Object.freeze(
  BOM_AGENT_TOOL_NAMES.map((toolName) => {
    const entry = TOOL_NAMES[toolName]
    return Object.freeze({
      toolName,
      title: Object.freeze({ en_US: entry[0], zh_Hans: entry[1] }),
      allowedInputKeys: PUBLIC_INPUT_KEYS,
      allowedOutputKeys: PUBLIC_OUTPUT_KEYS,
      hidesRawPayloads: true as const,
      stripsErrorStackTraces: true as const,
    })
  }),
)
