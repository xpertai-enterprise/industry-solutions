import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(componentRoot, '../../../../../../../xpert-pro')
const caseId = '7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21'

const layers = [
  ['source', 'BOM 原始资料库 · 3ad87d56', 18, 382],
  ['requirement', 'BOM 需求基线库 · 3ad87d56', 9, 61],
  ['domain', 'BOM 领域知识库 · 3ad87d56', 246, 1830],
  ['experience', 'BOM 经验知识库 · 3ad87d56', 24, 117]
].map(([key, name, documentNum, chunkNum]) => ({ key, name, documentNum, chunkNum, provisioned: true, connected: true, knowledgebaseId: crypto.randomUUID() }))

const caseItem = {
  id: caseId,
  caseNo: 'CASE-001',
  title: '示例汽车驱动电机合同附件',
  customerCode: 'CUST-001',
  status: 'active',
  caseRevision: 7,
  scopeRevision: 2,
  layerFolders: Object.fromEntries(layers.map((layer) => [layer.key, { knowledgebaseId: layer.knowledgebaseId, folderId: crypto.randomUUID(), folderPath: 'customers/CUST-001/cases/CASE-001' }])),
  validationIssues: [],
  updatedAt: '2026-08-11T09:18:00.000Z'
}

const documents = [
  ['01 示例汽车电动机合同 CASE-001.pdf', '03-合同', 'finish', 100],
  ['02 Automotive Traction Motor Data Sheet.pdf', '05-供应商资料', 'finish', 100],
  ['03 Automotive Motor General Specification.pdf', '02-技术协议', 'finish', 100],
  ['04 315kW 汽车驱动电机技术数据.docx', '05-供应商资料', 'finish', 100],
  ['05 315kW 汽车驱动电机外形图.pdf', '04-图纸', 'failed', 73]
].map(([name, folder, status, progress], index) => ({
  id: crypto.randomUUID(), name, status, progress, version: 1,
  folderPath: `customers/CUST-001/cases/CASE-001/${folder}`,
  knowledgebaseId: layers[0].knowledgebaseId,
  chunkNum: status === 'finish' ? 32 + index * 9 : 0,
  updatedAt: `2026-08-${String(23 - index).padStart(2, '0')}T09:18:00.000Z`
}))

const assistants = [
  { key: 'orchestrator', templateKey: 'bom-lifecycle-orchestrator', primaryAgentKey: 'Agent_LifecycleOrchestrator', title: { zh_Hans: 'BOM 全流程协同助手', en_US: 'BOM Lifecycle Orchestrator' } },
  { key: 'sales_inquiry_coordinator', templateKey: 'bom-lifecycle-sales-inquiry-coordinator', primaryAgentKey: 'Agent_SalesInquiryCoordinator', title: { zh_Hans: '销售征询助手', en_US: 'Sales Inquiry Coordinator' }, kind: 'role' },
  { key: 'inquiry_engineer', templateKey: 'bom-lifecycle-inquiry-engineer', primaryAgentKey: 'Agent_InquiryEngineer', title: { zh_Hans: '技术征询工程助手', en_US: 'Inquiry Engineer' }, kind: 'role' },
  { key: 'bom_engineer', templateKey: 'bom-lifecycle-bom-engineer', primaryAgentKey: 'Agent_BomEngineer', title: { zh_Hans: 'BOM 工程助手', en_US: 'BOM Engineer' }, kind: 'role' },
  { key: 'commercial_engineer', templateKey: 'bom-lifecycle-commercial-engineer', primaryAgentKey: 'Agent_CommercialEngineer', title: { zh_Hans: '询报价工程助手', en_US: 'Commercial Engineer' }, kind: 'role' },
  { key: 'fulfillment_coordinator', templateKey: 'bom-lifecycle-fulfillment-coordinator', primaryAgentKey: 'Agent_FulfillmentCoordinator', title: { zh_Hans: '合同履约协同助手', en_US: 'Fulfillment Coordinator' }, kind: 'role' },
  { key: 'base_data_administrator', templateKey: 'bom-lifecycle-base-data-administrator', primaryAgentKey: 'Agent_BaseDataAdministrator', title: { zh_Hans: '基础数据管理员', en_US: 'Base Data Administrator' }, kind: 'standalone' },
  { key: 'case_operations_manager', templateKey: 'bom-lifecycle-case-operations-manager', primaryAgentKey: 'Agent_CaseOperationsManager', title: { zh_Hans: 'Case 运营主管', en_US: 'Case Operations Manager' }, kind: 'standalone' },
  { key: 'operations_executive_analyst', templateKey: 'bom-lifecycle-operations-executive-analyst', primaryAgentKey: 'Agent_OperationsExecutiveAnalyst', title: { zh_Hans: '运营分析专员', en_US: 'Operations Executive Analyst' }, kind: 'standalone' }
]

const platformGovernance = {
  schemaVersion: 1,
  appSetup: {
    appName: 'bom-lifecycle',
    pluginName: '@xpert-ai/plugin-bom-lifecycle',
    displayName: { zh_Hans: 'BOM 全生命周期', en_US: 'BOM Lifecycle' },
    scope: 'organization',
    assistantSuiteVersion: '3',
    coordinator: assistants[0],
    roles: assistants.slice(1),
    pluginDependencies: [
      {
        name: '@xpert-ai/plugin-loop-guard',
        purpose: {
          zh_Hans: '保护多轮工具调用与子助手委派，避免陷入无效循环。',
          en_US: 'Guards multi-turn tool calls and delegations against runaway loops.'
        },
        required: true
      }
    ],
    systemIntegrations: [
      {
        key: 'baiduOcr',
        kind: 'integration',
        provider: 'baidu-ocr',
        optional: true,
        label: { zh_Hans: 'Baidu OCR 文档识别', en_US: 'Baidu OCR Integration' },
        description: {
          zh_Hans: '扫描件与复杂图纸的增强 OCR 解析；未配置时自动使用平台默认解析。',
          en_US: 'Enhanced OCR for scanned drawings; falls back to platform default parsing.'
        }
      }
    ],
    organizationSetup: [
      { key: 'approve_bom_change', kind: 'approvers', label: { zh_Hans: 'BOM 变更审批人', en_US: 'BOM Change Approvers' }, projectRoles: ['owner', 'manager'] },
      { key: 'approve_technical_bom', kind: 'approvers', label: { zh_Hans: '技术 BOM 基线审批人', en_US: 'Technical BOM Approvers' }, projectRoles: ['owner', 'manager'] },
      { key: 'approve_quotation_and_release', kind: 'approvers', label: { zh_Hans: '报价与报产放行审批人', en_US: 'Quotation & Release Approvers' }, projectRoles: ['owner', 'manager'] },
      { key: 'approve_inquiry_agreement', kind: 'approvers', label: { zh_Hans: '技术协议审批人', en_US: 'Inquiry Agreement Approvers' }, projectRoles: ['owner', 'manager'] },
      { key: 'approve_notice_change', kind: 'approvers', label: { zh_Hans: '技术通知单变更审批人', en_US: 'Technical Notice Approvers' }, projectRoles: ['owner', 'manager'] },
      { key: 'rule_publishers', kind: 'members', label: { zh_Hans: '应用规则发布人（可选）', en_US: 'Rule Publishers (Optional)' }, optional: true }
    ],
    modelBindingPolicy: {
      copilotModel: null,
      primaryRequired: true,
      summary: {
        zh_Hans: '9 套助手模板均已移除写死模型（copilotModel: null），安装与执行时自动跟随组织主模型或由管理员在应用配置中选择。',
        en_US: 'All 9 templates clear hardcoded models (copilotModel: null) and resolve dynamically from organization primary model selection.'
      }
    }
  },
  roles: [
    {
      key: 'orchestrator',
      title: { zh_Hans: 'BOM 全流程协同助手', en_US: 'BOM Lifecycle Orchestrator' },
      description: { zh_Hans: '读取流程投影、委派 5 个业务角色助手并汇总回执；严格只读隔离，不直接写入任何领域产物。', en_US: 'Coordinates five business roles with strict read-only isolation.' },
      kind: 'coordinator',
      readOnly: true,
      requiredFeatures: ['bom_lifecycle.workflow', 'bom_lifecycle.workbench', 'bom_lifecycle.case_knowledge_retrieval'],
      managedTools: [
        {
          provider: 'bom_lifecycle_case_coordination_middleware',
          tools: [
            'bom_lifecycle_get_knowledge_setup',
            'bom_lifecycle_get_case_knowledge_scope',
            'bom_lifecycle_get_case_summary',
            'bom_lifecycle_get_case_master_data_context',
            'bom_lifecycle_get_case_feature_snapshot'
          ]
        },
        {
          provider: 'bom_lifecycle_case_knowledge_retrieval_middleware',
          tools: ['bom_lifecycle_search_case_knowledge']
        }
      ],
      views: [
        { viewKey: 'bom_lifecycle_flow_provider__bom_lifecycle_flow', pages: [{ pageKey: 'overview', projection: 'readonly', actions: ['read', 'inspect'] }] },
        { viewKey: 'bom_lifecycle_document_center_provider__bom_lifecycle_document_center', pages: [{ pageKey: 'documents', projection: 'readonly', actions: ['read', 'search'] }] }
      ],
      landing: { viewKey: 'bom_lifecycle_flow_provider__bom_lifecycle_flow', pageKey: 'overview' }
    },
    {
      key: 'sales_inquiry_coordinator',
      title: { zh_Hans: '销售征询助手', en_US: 'Sales Inquiry Coordinator' },
      description: { zh_Hans: '受理销售技术征询、采集客户上下文与参数，并提交必填项确认。', en_US: 'Intakes sales inquiries and captures required parameters.' },
      kind: 'business_role',
      requiredFeatures: ['bom_lifecycle.sales_inquiry', 'bom_lifecycle.case_knowledge_retrieval'],
      managedTools: [
        { provider: 'bom_lifecycle_sales_inquiry_middleware', tools: ['bom_lifecycle_create_sales_inquiry', 'bom_lifecycle_get_sales_inquiry', 'bom_lifecycle_update_sales_inquiry', 'bom_lifecycle_upsert_inquiry_parameter', 'bom_lifecycle_confirm_inquiry_parameters'] }
      ],
      views: [{ viewKey: 'bom_lifecycle_flow_provider__bom_lifecycle_flow', pages: [{ pageKey: 'sales_inquiry', actions: ['read', 'create', 'confirm'] }] }],
      landing: { viewKey: 'bom_lifecycle_flow_provider__bom_lifecycle_flow', pageKey: 'sales_inquiry' }
    },
    {
      key: 'inquiry_engineer',
      title: { zh_Hans: '技术征询工程助手', en_US: 'Inquiry Engineer' },
      description: { zh_Hans: '负责资料登记、产品分类、技术偏差复核、技术协议草稿与需求基线准备。', en_US: 'Handles source intake, classification, deviation review and agreements.' },
      kind: 'business_role',
      requiredFeatures: ['bom_lifecycle.case_documents', 'bom_lifecycle.requirement_baseline', 'bom_lifecycle.sales_inquiry'],
      managedTools: [
        { provider: 'bom_lifecycle_case_coordination_middleware', tools: ['bom_lifecycle_create_case', 'bom_lifecycle_ensure_case_knowledge_scope', 'bom_lifecycle_validate_case_knowledge_scope'] },
        { provider: 'bom_lifecycle_requirement_baseline_middleware', tools: ['bom_lifecycle_register_source', 'bom_lifecycle_sync_source_status', 'bom_lifecycle_ensure_draft_baseline', 'bom_lifecycle_lock_baseline'] }
      ],
      views: [{ viewKey: 'bom_lifecycle_document_center_provider__bom_lifecycle_document_center', pages: [{ pageKey: 'intake', actions: ['read', 'upload', 'register'], filePurposes: ['source_document'] }] }],
      landing: { viewKey: 'bom_lifecycle_document_center_provider__bom_lifecycle_document_center', pageKey: 'intake' }
    },
    {
      key: 'bom_engineer',
      title: { zh_Hans: 'BOM 工程助手', en_US: 'BOM Engineer' },
      description: { zh_Hans: '执行特征与 PBOM 匹配、配置投影差异复核、新物料申请及技术 BOM 校验锁定。', en_US: 'Matches PBOMs, manages material requests and locks technical BOMs.' },
      kind: 'business_role',
      requiredFeatures: ['bom_lifecycle.pbom_configuration', 'bom_lifecycle.engineering'],
      managedTools: [
        { provider: 'bom_lifecycle_pbom_configuration_middleware', tools: ['bom_lifecycle_list_pbom_library', 'bom_lifecycle_run_pbom_match', 'bom_lifecycle_select_pbom_candidate', 'bom_lifecycle_review_configuration_difference'] },
        { provider: 'bom_lifecycle_engineering_middleware', tools: ['bom_lifecycle_upsert_bom_line', 'bom_lifecycle_validate_technical_bom', 'bom_lifecycle_lock_technical_bom', 'bom_lifecycle_create_material_request'] }
      ],
      views: [{ viewKey: 'bom_lifecycle_flow_provider__bom_lifecycle_flow', pages: [{ pageKey: 'bom_engineering', actions: ['read', 'match', 'validate', 'lock'] }] }],
      landing: { viewKey: 'bom_lifecycle_flow_provider__bom_lifecycle_flow', pageKey: 'bom_engineering' }
    },
    {
      key: 'commercial_engineer',
      title: { zh_Hans: '询报价工程助手', en_US: 'Commercial Engineer' },
      description: { zh_Hans: '基于锁定技术 BOM 与价格表编制成本核算修订与客户报价单。', en_US: 'Builds costing revisions and customer quotations.' },
      kind: 'business_role',
      requiredFeatures: ['bom_lifecycle.commercial'],
      managedTools: [
        { provider: 'bom_lifecycle_commercial_middleware', tools: ['bom_lifecycle_get_quotation_workbench', 'bom_lifecycle_search_material_prices', 'bom_lifecycle_create_costing_revision', 'bom_lifecycle_create_quotation', 'bom_lifecycle_lock_quotation'] }
      ],
      views: [{ viewKey: 'bom_lifecycle_quotation_workbench_provider__bom_lifecycle_quotation_workbench', pages: [{ pageKey: 'workbench', actions: ['read', 'cost', 'quote', 'export'] }] }],
      landing: { viewKey: 'bom_lifecycle_quotation_workbench_provider__bom_lifecycle_quotation_workbench', pageKey: 'workbench' }
    },
    {
      key: 'fulfillment_coordinator',
      title: { zh_Hans: '合同履约协同助手', en_US: 'Fulfillment Coordinator' },
      description: { zh_Hans: '准备合同包与报产移交单，严禁宣称未核实的外部签署或 ERP/MES 接收。', en_US: 'Prepares contract packages and production handoffs.' },
      kind: 'business_role',
      requiredFeatures: ['bom_lifecycle.fulfillment'],
      managedTools: [
        { provider: 'bom_lifecycle_fulfillment_middleware', tools: ['bom_lifecycle_get_fulfillment_workbench', 'bom_lifecycle_prepare_contract', 'bom_lifecycle_prepare_production'] }
      ],
      views: [
        { viewKey: 'bom_lifecycle_contract_workbench_provider__bom_lifecycle_contract_workbench', pages: [{ pageKey: 'contracts', actions: ['read', 'prepare', 'export'] }] },
        { viewKey: 'bom_lifecycle_production_workbench_provider__bom_lifecycle_production_workbench', pages: [{ pageKey: 'releases', actions: ['read', 'prepare'] }] }
      ],
      landing: { viewKey: 'bom_lifecycle_contract_workbench_provider__bom_lifecycle_contract_workbench', pageKey: 'contracts' }
    },
    {
      key: 'base_data_administrator',
      title: { zh_Hans: '基础数据管理员', en_US: 'Base Data Administrator' },
      description: { zh_Hans: '独立维护四层知识库、超级 BOM、标准 PBOM、物料目录、价格表、替代规则与组织规则版本。', en_US: 'Governs knowledge, Super BOMs, PBOMs, catalogs, prices and policies.' },
      kind: 'standalone',
      requiredFeatures: ['bom_lifecycle.view.knowledge_governance', 'bom_lifecycle.view.super_bom', 'bom_lifecycle.view.pbom_library', 'bom_lifecycle.material_catalog.manage', 'bom_lifecycle.view.material_price', 'bom_lifecycle.component_substitution_policy.manage'],
      managedTools: [
        { provider: 'bom_lifecycle_knowledge_governance_middleware', tools: ['knowledge_governance_get_status', 'knowledge_governance_initialize', 'knowledge_governance_move_document'] },
        { provider: 'bom_lifecycle_super_bom_middleware', tools: ['super_bom_create_family', 'super_bom_upsert_definition', 'super_bom_publish_version'] },
        { provider: 'bom_lifecycle_pbom_library_middleware', tools: ['pbom_library_begin_document_import', 'pbom_library_finalize_document_import', 'pbom_library_synchronize'] }
      ],
      views: [
        { viewKey: 'bom_lifecycle_knowledge_governance_provider__bom_lifecycle_knowledge_governance', pages: [{ pageKey: 'governance', actions: ['read', 'initialize', 'upload', 'publish'], filePurposes: ['governed_source'] }] },
        { viewKey: 'bom_lifecycle_super_bom_provider__bom_lifecycle_super_bom', pages: [{ pageKey: 'library', actions: ['read', 'edit', 'publish'] }] }
      ],
      landing: { viewKey: 'bom_lifecycle_knowledge_governance_provider__bom_lifecycle_knowledge_governance', pageKey: 'governance' }
    },
    {
      key: 'case_operations_manager',
      title: { zh_Hans: 'Case 运营主管', en_US: 'Case Operations Manager' },
      description: { zh_Hans: '管理组织级 Case 队列、SLA 告警与运营审计，不修改工程领域产物。', en_US: 'Manages operational queues, SLAs and alerts without mutating domain artifacts.' },
      kind: 'standalone',
      requiredFeatures: ['bom_lifecycle.case_operations'],
      managedTools: [
        { provider: 'bom_lifecycle_case_operations_middleware', tools: ['bom_lifecycle_case_operations_list', 'bom_lifecycle_case_operations_acknowledge_alert'] }
      ],
      views: [{ viewKey: 'bom_lifecycle_case_operations_provider__bom_lifecycle_case_operations', pages: [{ pageKey: 'queues', actions: ['read', 'assign', 'acknowledge'] }] }],
      landing: { viewKey: 'bom_lifecycle_case_operations_provider__bom_lifecycle_case_operations', pageKey: 'queues' }
    },
    {
      key: 'operations_executive_analyst',
      title: { zh_Hans: '运营分析专员', en_US: 'Operations Executive Analyst' },
      description: { zh_Hans: '只读查询运营指标、趋势对比与 Case 下钻分析。', en_US: 'Read-only metrics, comparisons and drilldowns.' },
      kind: 'standalone',
      readOnly: true,
      requiredFeatures: ['bom_lifecycle.operations_analytics'],
      managedTools: [
        { provider: 'bom_lifecycle_operations_analytics_middleware', tools: ['bom_lifecycle_operations_query_common_metrics', 'bom_lifecycle_operations_get_dashboard', 'bom_lifecycle_operations_metric_drilldown'] }
      ],
      views: [{ viewKey: 'bom_lifecycle_operations_dashboard_provider__bom_lifecycle_operations_dashboard', pages: [{ pageKey: 'dashboard', projection: 'readonly', actions: ['read', 'drilldown'] }] }],
      landing: { viewKey: 'bom_lifecycle_operations_dashboard_provider__bom_lifecycle_operations_dashboard', pageKey: 'dashboard' }
    }
  ],
  sops: [
    {
      sopKey: 'bom_sop.contract_to_bom@1',
      definitionKey: 'bom_sop.contract_to_bom',
      version: '1.0.0',
      templateRef: 'bom_sop.contract_to_bom@1.0.0',
      title: { zh_Hans: '合同转技术 BOM', en_US: 'Contract to Technical BOM' },
      description: { zh_Hans: '从合同资料识别产品，执行特征与 PBOM 匹配，按路由决定复用或人工变更审批，并锁定技术 BOM。', en_US: 'Identify products from contract files, match PBOM candidates, approve changes when required, and lock the technical BOM.' },
      executionAuthority: 'platform',
      stages: [
        { key: 'intake', label: { zh_Hans: '资料与产品识别', en_US: 'Source & Product Identification' }, order: 0 },
        { key: 'matching', label: { zh_Hans: '特征与 PBOM 匹配', en_US: 'Feature & PBOM Matching' }, order: 1 },
        { key: 'change_approval', label: { zh_Hans: '变更审批', en_US: 'Change Approval' }, order: 2 },
        { key: 'bom_lock', label: { zh_Hans: '技术 BOM 锁定', en_US: 'Technical BOM Lock' }, order: 3 }
      ],
      assistantSlots: [
        { slot: 'inquiry_slot', roleKey: 'inquiry_engineer', label: { zh_Hans: '技术征询工程助手', en_US: 'Inquiry Engineer' } },
        { slot: 'bom_slot', roleKey: 'bom_engineer', label: { zh_Hans: 'BOM 工程助手', en_US: 'BOM Engineer' } }
      ],
      humanGates: ['approve_bom_change'],
      routers: [{ key: 'change_or_reuse_router', label: { zh_Hans: '判定直接复用或变更审批', en_US: 'Reuse vs. Change' }, outcomes: ['reuse_approved', 'change_approved'] }],
      nodes: [
        { key: 'intake_sources', label: { zh_Hans: '登记合同资料并识别产品', en_US: 'Register contract files' }, kind: 'work', stageKey: 'intake', executorSlot: 'inquiry_slot', executorRole: 'inquiry_engineer', executorKind: 'assistant' },
        { key: 'extract_and_match', label: { zh_Hans: '提取特征并匹配 PBOM 候选', en_US: 'Extract & match PBOM' }, kind: 'work', stageKey: 'matching', executorSlot: 'bom_slot', executorRole: 'bom_engineer', executorKind: 'assistant' },
        { key: 'change_or_reuse_router', label: { zh_Hans: '判定直接复用或变更审批', en_US: 'Reuse vs. change router' }, kind: 'router', stageKey: 'matching', outcomes: ['reuse_approved', 'change_approved'] },
        { key: 'approve_bom_change', label: { zh_Hans: '审批 BOM 组件变更', en_US: 'Approve BOM change' }, kind: 'human_gate', stageKey: 'change_approval', outcomes: ['approved', 'rejected'] },
        { key: 'record_bom_change_approved', label: { zh_Hans: '记录变更批准回执', en_US: 'Record approved receipt' }, kind: 'work', stageKey: 'change_approval', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_bom_change' },
        { key: 'record_bom_change_rejected', label: { zh_Hans: '记录变更退回回执', en_US: 'Record rejected receipt' }, kind: 'work', stageKey: 'change_approval', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_bom_change' },
        { key: 'change_rework', label: { zh_Hans: '待修订变更方案后重新提交', en_US: 'Awaiting rework' }, kind: 'terminal', stageKey: 'change_approval', disposition: 'await_new_subject' },
        { key: 'lock_technical_bom', label: { zh_Hans: '校验并锁定技术 BOM', en_US: 'Validate & lock BOM' }, kind: 'work', stageKey: 'bom_lock', executorSlot: 'bom_slot', executorRole: 'bom_engineer', executorKind: 'assistant' },
        { key: 'bom_locked', label: { zh_Hans: '技术 BOM 已锁定', en_US: 'Technical BOM locked' }, kind: 'terminal', stageKey: 'bom_lock', disposition: 'complete' }
      ],
      edges: [
        { from: 'intake_sources', to: 'extract_and_match' },
        { from: 'extract_and_match', to: 'change_or_reuse_router' },
        { from: 'change_or_reuse_router', to: 'lock_technical_bom', outcome: 'reuse_approved' },
        { from: 'change_or_reuse_router', to: 'approve_bom_change', outcome: 'change_approved' },
        { from: 'approve_bom_change', to: 'record_bom_change_approved', outcome: 'approved' },
        { from: 'approve_bom_change', to: 'record_bom_change_rejected', outcome: 'rejected' },
        { from: 'record_bom_change_approved', to: 'lock_technical_bom' },
        { from: 'record_bom_change_rejected', to: 'change_rework' },
        { from: 'lock_technical_bom', to: 'bom_locked' }
      ],
      entrypoints: [
        { assistant: 'primary', label: { zh_Hans: '全流程协同助手', en_US: 'Orchestrator' } },
        { assistant: 'inquiry_engineer', label: { zh_Hans: '技术征询工程助手', en_US: 'Inquiry Engineer' } },
        { assistant: 'bom_engineer', label: { zh_Hans: 'BOM 工程助手', en_US: 'BOM Engineer' } }
      ]
    },
    {
      sopKey: 'bom_sop.full_lifecycle@1',
      definitionKey: 'bom_sop.full_lifecycle',
      version: '1.0.0',
      templateRef: 'bom_sop.full_lifecycle@1.0.0',
      title: { zh_Hans: 'BOM 全生命周期端到端交付', en_US: 'BOM Full Lifecycle Delivery' },
      description: { zh_Hans: '贯通技术征询、BOM 工程、新物料分支、商务报价与合同报产，包含两道人工审批门禁及受控回执。', en_US: 'End-to-end delivery across inquiry, BOM, quotation and fulfillment with two human approval gates.' },
      executionAuthority: 'platform',
      stages: [
        { key: 'technical_inquiry', label: { zh_Hans: '技术征询', en_US: 'Technical Inquiry' }, order: 0 },
        { key: 'bom_engineering', label: { zh_Hans: 'BOM 工程', en_US: 'BOM Engineering' }, order: 1 },
        { key: 'commercial_quotation', label: { zh_Hans: '商务报价', en_US: 'Commercial Quotation' }, order: 2 },
        { key: 'contract_fulfillment', label: { zh_Hans: '合同与报产', en_US: 'Contract & Production' }, order: 3 }
      ],
      assistantSlots: [
        { slot: 'inquiry_slot', roleKey: 'inquiry_engineer', label: { zh_Hans: '技术征询工程助手', en_US: 'Inquiry Engineer' } },
        { slot: 'bom_slot', roleKey: 'bom_engineer', label: { zh_Hans: 'BOM 工程助手', en_US: 'BOM Engineer' } },
        { slot: 'commercial_slot', roleKey: 'commercial_engineer', label: { zh_Hans: '询报价工程助手', en_US: 'Commercial Engineer' } },
        { slot: 'fulfillment_slot', roleKey: 'fulfillment_coordinator', label: { zh_Hans: '合同履约协同助手', en_US: 'Fulfillment Coordinator' } }
      ],
      humanGates: ['approve_technical_bom', 'approve_quotation_and_release'],
      routers: [{ key: 'new_material_router', label: { zh_Hans: '判定是否需要新物料申请', en_US: 'New material router' }, outcomes: ['new_material_required', 'new_material_not_required'] }],
      nodes: [
        { key: 'prepare_inquiry_baseline', label: { zh_Hans: '准备资料包与需求基线', en_US: 'Prepare baseline' }, kind: 'work', stageKey: 'technical_inquiry', executorSlot: 'inquiry_slot', executorRole: 'inquiry_engineer', executorKind: 'assistant' },
        { key: 'engineer_bom_draft', label: { zh_Hans: '匹配 PBOM 并编制技术 BOM 草稿', en_US: 'Draft technical BOM' }, kind: 'work', stageKey: 'bom_engineering', executorSlot: 'bom_slot', executorRole: 'bom_engineer', executorKind: 'assistant' },
        { key: 'new_material_router', label: { zh_Hans: '判定是否需要新物料申请', en_US: 'New material check' }, kind: 'router', stageKey: 'bom_engineering', outcomes: ['new_material_required', 'new_material_not_required'] },
        { key: 'prepare_new_material_request', label: { zh_Hans: '准备新物料申请包', en_US: 'New material request' }, kind: 'work', stageKey: 'bom_engineering', executorSlot: 'bom_slot', executorRole: 'bom_engineer', executorKind: 'assistant' },
        { key: 'approve_technical_bom', label: { zh_Hans: '审批技术 BOM 基线', en_US: 'Approve technical BOM' }, kind: 'human_gate', stageKey: 'bom_engineering', outcomes: ['approved', 'rejected'] },
        { key: 'record_technical_bom_approved', label: { zh_Hans: '记录技术 BOM 批准回执', en_US: 'Record BOM receipt' }, kind: 'work', stageKey: 'bom_engineering', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_technical_bom' },
        { key: 'record_technical_bom_rejected', label: { zh_Hans: '记录技术 BOM 退回回执', en_US: 'Record BOM rejection' }, kind: 'work', stageKey: 'bom_engineering', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_technical_bom' },
        { key: 'bom_rework', label: { zh_Hans: '待修订技术 BOM', en_US: 'BOM rework' }, kind: 'terminal', stageKey: 'bom_engineering', disposition: 'await_new_subject' },
        { key: 'prepare_quotation_package', label: { zh_Hans: '编制成本与客户报价包', en_US: 'Prepare quotation' }, kind: 'work', stageKey: 'commercial_quotation', executorSlot: 'commercial_slot', executorRole: 'commercial_engineer', executorKind: 'assistant' },
        { key: 'approve_quotation_and_release', label: { zh_Hans: '审批商务报价与放行', en_US: 'Approve quotation & release' }, kind: 'human_gate', stageKey: 'commercial_quotation', outcomes: ['approved', 'rejected'] },
        { key: 'record_quotation_release_approved', label: { zh_Hans: '记录报价放行批准回执', en_US: 'Record release receipt' }, kind: 'work', stageKey: 'commercial_quotation', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_quotation_and_release' },
        { key: 'record_quotation_release_rejected', label: { zh_Hans: '记录报价退回回执', en_US: 'Record release rejection' }, kind: 'work', stageKey: 'commercial_quotation', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_quotation_and_release' },
        { key: 'commercial_rework', label: { zh_Hans: '待修订报价方案', en_US: 'Commercial rework' }, kind: 'terminal', stageKey: 'commercial_quotation', disposition: 'await_new_subject' },
        { key: 'prepare_contract_and_production', label: { zh_Hans: '准备合同包与报产移交', en_US: 'Prepare contract & production' }, kind: 'work', stageKey: 'contract_fulfillment', executorSlot: 'fulfillment_slot', executorRole: 'fulfillment_coordinator', executorKind: 'assistant' },
        { key: 'lifecycle_completed', label: { zh_Hans: '全生命周期交付完成', en_US: 'Lifecycle completed' }, kind: 'terminal', stageKey: 'contract_fulfillment', disposition: 'complete' }
      ],
      edges: [
        { from: 'prepare_inquiry_baseline', to: 'engineer_bom_draft' },
        { from: 'engineer_bom_draft', to: 'new_material_router' },
        { from: 'new_material_router', to: 'prepare_new_material_request', outcome: 'new_material_required' },
        { from: 'new_material_router', to: 'approve_technical_bom', outcome: 'new_material_not_required' },
        { from: 'prepare_new_material_request', to: 'approve_technical_bom' },
        { from: 'approve_technical_bom', to: 'record_technical_bom_approved', outcome: 'approved' },
        { from: 'approve_technical_bom', to: 'record_technical_bom_rejected', outcome: 'rejected' },
        { from: 'record_technical_bom_approved', to: 'prepare_quotation_package' },
        { from: 'record_technical_bom_rejected', to: 'bom_rework' },
        { from: 'prepare_quotation_package', to: 'approve_quotation_and_release' },
        { from: 'approve_quotation_and_release', to: 'record_quotation_release_approved', outcome: 'approved' },
        { from: 'approve_quotation_and_release', to: 'record_quotation_release_rejected', outcome: 'rejected' },
        { from: 'record_quotation_release_approved', to: 'prepare_contract_and_production' },
        { from: 'record_quotation_release_rejected', to: 'commercial_rework' },
        { from: 'prepare_contract_and_production', to: 'lifecycle_completed' }
      ],
      entrypoints: [
        { assistant: 'primary', label: { zh_Hans: '全流程协同助手', en_US: 'Orchestrator' } },
        { assistant: 'bom_engineer', label: { zh_Hans: 'BOM 工程助手', en_US: 'BOM Engineer' } }
      ]
    },
    {
      sopKey: 'bom_sop.sales_inquiry@1',
      definitionKey: 'bom_sop.sales_inquiry',
      version: '1.0.0',
      templateRef: 'bom_sop.sales_inquiry@1.0.0',
      title: { zh_Hans: '销售技术征询与协议批准', en_US: 'Sales Inquiry & Agreement' },
      description: { zh_Hans: '受理销售征询参数，按标准/衍生/新品 IPD 分流，比选 PBOM 并审批技术协议后完成移交。', en_US: 'Route sales inquiries across standard, derivative or new-product IPD tracks.' },
      executionAuthority: 'platform',
      stages: [
        { key: 'sales_intake', label: { zh_Hans: '销售征询受理', en_US: 'Sales Inquiry Intake' }, order: 0 },
        { key: 'technical_review', label: { zh_Hans: '技术分类与复核', en_US: 'Classification & Technical Review' }, order: 1 },
        { key: 'pbom_agreement', label: { zh_Hans: 'PBOM 比选与协议批准', en_US: 'PBOM Comparison & Agreement' }, order: 2 },
        { key: 'handoff', label: { zh_Hans: '移交', en_US: 'Handoff' }, order: 3 }
      ],
      assistantSlots: [
        { slot: 'sales_slot', roleKey: 'sales_inquiry_coordinator', label: { zh_Hans: '销售征询助手', en_US: 'Sales Inquiry Coordinator' } },
        { slot: 'inquiry_slot', roleKey: 'inquiry_engineer', label: { zh_Hans: '技术征询工程助手', en_US: 'Inquiry Engineer' } },
        { slot: 'bom_slot', roleKey: 'bom_engineer', label: { zh_Hans: 'BOM 工程助手', en_US: 'BOM Engineer' } }
      ],
      humanGates: ['approve_inquiry_agreement'],
      routers: [{ key: 'product_route_router', label: { zh_Hans: '按产品成熟度分流', en_US: 'Product route router' }, outcomes: ['standard', 'derivative', 'new_product_ipd'] }],
      nodes: [
        { key: 'collect_sales_inquiry', label: { zh_Hans: '采集客户上下文与征询参数', en_US: 'Collect inquiry' }, kind: 'work', stageKey: 'sales_intake', executorSlot: 'sales_slot', executorRole: 'sales_inquiry_coordinator', executorKind: 'assistant' },
        { key: 'classify_and_review_inquiry', label: { zh_Hans: '产品分类与技术偏差复核', en_US: 'Classify & review' }, kind: 'work', stageKey: 'technical_review', executorSlot: 'inquiry_slot', executorRole: 'inquiry_engineer', executorKind: 'assistant' },
        { key: 'product_route_router', label: { zh_Hans: '按产品成熟度分流', en_US: 'Product route' }, kind: 'router', stageKey: 'technical_review', outcomes: ['standard', 'derivative', 'new_product_ipd'] },
        { key: 'compare_pbom_and_draft_agreement', label: { zh_Hans: '比选 PBOM 候选并起草技术协议', en_US: 'Compare PBOM & draft' }, kind: 'work', stageKey: 'pbom_agreement', executorSlot: 'bom_slot', executorRole: 'bom_engineer', executorKind: 'assistant' },
        { key: 'approve_inquiry_agreement', label: { zh_Hans: '批准技术协议', en_US: 'Approve agreement' }, kind: 'human_gate', stageKey: 'pbom_agreement', outcomes: ['approved', 'rejected'] },
        { key: 'record_inquiry_agreement_approved', label: { zh_Hans: '记录协议批准回执', en_US: 'Record approved receipt' }, kind: 'work', stageKey: 'pbom_agreement', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_inquiry_agreement' },
        { key: 'record_inquiry_agreement_rejected', label: { zh_Hans: '记录协议退回回执', en_US: 'Record rejected receipt' }, kind: 'work', stageKey: 'pbom_agreement', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_inquiry_agreement' },
        { key: 'inquiry_rework', label: { zh_Hans: '待修订技术协议后重审', en_US: 'Inquiry rework' }, kind: 'terminal', stageKey: 'pbom_agreement', disposition: 'await_new_subject' },
        { key: 'handoff_to_bom', label: { zh_Hans: '移交至 BOM 工程交付', en_US: 'Hand off to BOM' }, kind: 'work', stageKey: 'handoff', executorSlot: 'bom_slot', executorRole: 'bom_engineer', executorKind: 'assistant' },
        { key: 'handoff_to_ipd', label: { zh_Hans: '移交新品征询至 IPD', en_US: 'Hand off to IPD' }, kind: 'work', stageKey: 'handoff', executorSlot: 'inquiry_slot', executorRole: 'inquiry_engineer', executorKind: 'assistant' },
        { key: 'bom_handed_off', label: { zh_Hans: '已移交 BOM 工程', en_US: 'BOM handed off' }, kind: 'terminal', stageKey: 'handoff', disposition: 'complete' },
        { key: 'ipd_handed_off', label: { zh_Hans: '已移交 IPD', en_US: 'IPD handed off' }, kind: 'terminal', stageKey: 'handoff', disposition: 'complete' }
      ],
      edges: [
        { from: 'collect_sales_inquiry', to: 'classify_and_review_inquiry' },
        { from: 'classify_and_review_inquiry', to: 'product_route_router' },
        { from: 'product_route_router', to: 'compare_pbom_and_draft_agreement', outcome: 'standard' },
        { from: 'product_route_router', to: 'compare_pbom_and_draft_agreement', outcome: 'derivative' },
        { from: 'product_route_router', to: 'handoff_to_ipd', outcome: 'new_product_ipd' },
        { from: 'compare_pbom_and_draft_agreement', to: 'approve_inquiry_agreement' },
        { from: 'approve_inquiry_agreement', to: 'record_inquiry_agreement_approved', outcome: 'approved' },
        { from: 'approve_inquiry_agreement', to: 'record_inquiry_agreement_rejected', outcome: 'rejected' },
        { from: 'record_inquiry_agreement_approved', to: 'handoff_to_bom' },
        { from: 'record_inquiry_agreement_rejected', to: 'inquiry_rework' },
        { from: 'handoff_to_bom', to: 'bom_handed_off' },
        { from: 'handoff_to_ipd', to: 'ipd_handed_off' }
      ],
      entrypoints: [
        { assistant: 'primary', label: { zh_Hans: '全流程协同助手', en_US: 'Orchestrator' } },
        { assistant: 'sales_inquiry_coordinator', label: { zh_Hans: '销售征询助手', en_US: 'Sales Inquiry Coordinator' } }
      ]
    },
    {
      sopKey: 'bom_sop.technical_notice@1',
      definitionKey: 'bom_sop.technical_notice',
      version: '1.0.0',
      templateRef: 'bom_sop.technical_notice@1.0.0',
      title: { zh_Hans: '技术通知单变更执行', en_US: 'Technical Notice Execution' },
      description: { zh_Hans: '解析技术通知单，冻结参考 PBOM 进行变更审核，经人工审批后物化并锁定技术 BOM。', en_US: 'Parse technical notices, freeze reference PBOMs, approve changes and lock updated BOMs.' },
      executionAuthority: 'platform',
      stages: [
        { key: 'notice_parse', label: { zh_Hans: '通知单解析', en_US: 'Notice Parsing' }, order: 0 },
        { key: 'pbom_change_review', label: { zh_Hans: '参考 PBOM 冻结与变更审核', en_US: 'Reference PBOM Freeze & Change Review' }, order: 1 },
        { key: 'notice_bom_lock', label: { zh_Hans: '技术 BOM 物化锁定', en_US: 'Technical BOM Materialization & Lock' }, order: 2 }
      ],
      assistantSlots: [
        { slot: 'inquiry_slot', roleKey: 'inquiry_engineer', label: { zh_Hans: '技术征询工程助手', en_US: 'Inquiry Engineer' } },
        { slot: 'bom_slot', roleKey: 'bom_engineer', label: { zh_Hans: 'BOM 工程助手', en_US: 'BOM Engineer' } }
      ],
      humanGates: ['approve_notice_change'],
      routers: [],
      nodes: [
        { key: 'parse_technical_notice', label: { zh_Hans: '解析技术通知单变更指令', en_US: 'Parse notice' }, kind: 'work', stageKey: 'notice_parse', executorSlot: 'inquiry_slot', executorRole: 'inquiry_engineer', executorKind: 'assistant' },
        { key: 'freeze_pbom_and_propose_change', label: { zh_Hans: '冻结参考 PBOM 并生成变更差异', en_US: 'Freeze PBOM & diff' }, kind: 'work', stageKey: 'pbom_change_review', executorSlot: 'bom_slot', executorRole: 'bom_engineer', executorKind: 'assistant' },
        { key: 'approve_notice_change', label: { zh_Hans: '审批技术通知单变更', en_US: 'Approve notice change' }, kind: 'human_gate', stageKey: 'pbom_change_review', outcomes: ['approved', 'rejected'] },
        { key: 'record_notice_change_approved', label: { zh_Hans: '记录通知单批准回执', en_US: 'Record approved receipt' }, kind: 'work', stageKey: 'pbom_change_review', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_notice_change' },
        { key: 'record_notice_change_rejected', label: { zh_Hans: '记录通知单退回回执', en_US: 'Record rejected receipt' }, kind: 'work', stageKey: 'pbom_change_review', executorSlot: 'bom_system_slot', executorRole: 'bom_system', executorKind: 'service', foldIntoApproval: 'approve_notice_change' },
        { key: 'notice_rework', label: { zh_Hans: '待修订通知单方案后重审', en_US: 'Notice rework' }, kind: 'terminal', stageKey: 'pbom_change_review', disposition: 'await_new_subject' },
        { key: 'materialize_and_lock_notice_bom', label: { zh_Hans: '物化并锁定更新后的技术 BOM', en_US: 'Materialize & lock BOM' }, kind: 'work', stageKey: 'notice_bom_lock', executorSlot: 'bom_slot', executorRole: 'bom_engineer', executorKind: 'assistant' },
        { key: 'notice_bom_locked', label: { zh_Hans: '更新后技术 BOM 已锁定', en_US: 'Notice BOM locked' }, kind: 'terminal', stageKey: 'notice_bom_lock', disposition: 'complete' }
      ],
      edges: [
        { from: 'parse_technical_notice', to: 'freeze_pbom_and_propose_change' },
        { from: 'freeze_pbom_and_propose_change', to: 'approve_notice_change' },
        { from: 'approve_notice_change', to: 'record_notice_change_approved', outcome: 'approved' },
        { from: 'approve_notice_change', to: 'record_notice_change_rejected', outcome: 'rejected' },
        { from: 'record_notice_change_approved', to: 'materialize_and_lock_notice_bom' },
        { from: 'record_notice_change_rejected', to: 'notice_rework' },
        { from: 'materialize_and_lock_notice_bom', to: 'notice_bom_locked' }
      ],
      entrypoints: [
        { assistant: 'primary', label: { zh_Hans: '全流程协同助手', en_US: 'Orchestrator' } },
        { assistant: 'inquiry_engineer', label: { zh_Hans: '技术征询工程助手', en_US: 'Inquiry Engineer' } },
        { assistant: 'bom_engineer', label: { zh_Hans: 'BOM 工程助手', en_US: 'BOM Engineer' } }
      ]
    }
  ],
  projectTypes: [
    {
      key: 'case',
      title: { zh_Hans: 'BOM Case', en_US: 'BOM Case' },
      bindingKind: 'entity',
      providerKey: 'bom_lifecycle_case_project',
      parameters: [
        { key: 'taskExecutionMaxDurationSeconds', type: 'integer', title: { zh_Hans: '单任务最长执行时长（秒）', en_US: 'Max task duration (s)' }, description: { zh_Hans: '单个助手任务最大时长。', en_US: 'Max duration for a task.' }, defaultValue: 3600, constraints: '60..86400' },
        { key: 'defaultMatchingPolicy', type: 'enum', title: { zh_Hans: '默认匹配策略', en_US: 'Default matching policy' }, description: { zh_Hans: 'PBOM 匹配严格度。', en_US: 'PBOM matching strictness.' }, defaultValue: 'balanced', constraints: 'strict | balanced' }
      ]
    },
    {
      key: 'sop_delivery',
      title: { zh_Hans: 'BOM 标准流程项目', en_US: 'BOM SOP Delivery Project' },
      bindingKind: 'project',
      parameters: [
        { key: 'taskExecutionMaxDurationSeconds', type: 'integer', title: { zh_Hans: '单任务最长执行时长（秒）', en_US: 'Max task duration (s)' }, description: { zh_Hans: '单个助手任务最大时长。', en_US: 'Max duration for a task.' }, defaultValue: 3600, constraints: '60..86400' },
        { key: 'matchingStrategy', type: 'enum', title: { zh_Hans: 'PBOM 匹配策略', en_US: 'Matching strategy' }, description: { zh_Hans: '控制原生 SOP 匹配严格度。', en_US: 'SOP matching strictness.' }, defaultValue: 'balanced', constraints: 'strict | balanced' },
        { key: 'notifyOnGateReady', type: 'boolean', title: { zh_Hans: '审批门禁就绪时发送提醒', en_US: 'Notify when gate ready' }, description: { zh_Hans: '门禁就绪时发送站内提醒。', en_US: 'In-app reminder on gate ready.' }, defaultValue: true, constraints: 'true | false' }
      ]
    }
  ],
  notificationsSafety: {
    outbox: {
      middlewareProvider: 'agent-outbox',
      toolName: 'send_notification',
      connectedAssistantCount: 9,
      totalAssistantCount: 9,
      connectedAssistants: assistants.map(({ key, title }) => ({ key, title })),
      titleMaxLength: 60,
      messageMaxLength: 140,
      defaultChannel: 'in_app',
      externalChannelsEnabled: false,
      policySummary: {
        zh_Hans: '9 套助手均已连接平台内置站内通知中间件 agent-outbox。仅在用户明确要求提醒或异步里程碑/阻断需要关注时调用 send_notification，省略敏感明细。',
        en_US: 'All 9 assistants wire built-in agent-outbox. Only call send_notification for requested reminders or async milestones without sensitive details.'
      }
    },
    toolPresentation: {
      whitelistCount: 182,
      samples: [
        {
          toolName: 'bom_lifecycle_lock_technical_bom',
          title: { zh_Hans: '锁定技术 BOM', en_US: 'Lock Technical BOM' },
          exposedFields: ['caseId', 'technicalBomId', 'expectedRevision', 'changeSummary', 'status', 'revision', 'summary'],
          hiddenFields: ['rawRows[]', 'componentTree', 'internalPromptHash', 'stackTrace'],
          rawPreview: '{\n  "caseId": "7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21",\n  "technicalBomId": "tbom-091",\n  "expectedRevision": 7,\n  "changeSummary": "Lock 315kW traction motor TBOM rev 7",\n  "rawRows": [{ "partNo": "M-1001", "costCny": 18240.5, "supplierQuoteRef": "..." }],\n  "internalPromptHash": "sha256:e49a...",\n  "error": "ConflictException: stale revision\\n    at EngineeringLifecycleService.lock (/app/dist/...)"\n}',
          publicPreview: '{\n  "caseId": "7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21",\n  "technicalBomId": "tbom-091",\n  "expectedRevision": 7,\n  "changeSummary": "Lock 315kW traction motor TBOM rev 7",\n  "error": "ConflictException: stale revision"\n}'
        },
        {
          toolName: 'bom_lifecycle_run_pbom_match',
          title: { zh_Hans: '执行 PBOM 匹配', en_US: 'Run PBOM matching' },
          exposedFields: ['caseId', 'productLineId', 'matchRunId', 'status', 'candidateId', 'hitCount', 'summary'],
          hiddenFields: ['featureVectors[]', 'rawDocumentChunks[]', 'sqlTimingMs'],
          rawPreview: '{\n  "caseId": "7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21",\n  "productLineId": "prod-1",\n  "status": "succeeded",\n  "hitCount": 4,\n  "featureVectors": [0.912, 0.884, "... (384 dims)"],\n  "rawDocumentChunks": ["<full OCR clause omitted>"],\n  "sqlTimingMs": 142\n}',
          publicPreview: '{\n  "caseId": "7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21",\n  "productLineId": "prod-1",\n  "status": "succeeded",\n  "hitCount": 4\n}'
        }
      ]
    },
    permissions: {
      integrations: [
        { service: 'baidu-ocr', operations: ['read'] }
      ],
      runtimeCapabilities: [
        { id: 'platform.project.access', category: 'Project', operations: ['listReadable', 'assertManage', 'assertEdit', 'assertAssistant'] },
        { id: 'platform.project.provisioning', category: 'Project', operations: ['ensure'] },
        { id: 'platform.project.pipelines', category: 'Pipeline', operations: ['list', 'graph', 'rounds', 'refresh', 'synchronize'] },
        { id: 'platform.project.pipeline_catalog', category: 'Pipeline', operations: ['list'] },
        { id: 'platform.project.pipeline_commands', category: 'Pipeline', operations: ['configure', 'start', 'decide', 'nextRound', 'cancel', 'retry'] },
        { id: 'platform.project.pipeline_provider_actions', category: 'Pipeline', operations: ['list', 'submit'] },
        { id: 'platform.assistant_task', category: 'Assistant', operations: ['resolvePublishedAgent', 'getPublishedContext', 'getTaskStatus', 'assertExternalAssistantBinding', 'listExternalAssistantBindings', 'listCorrelatedExecutions', 'cancelTask', 'preparePipelineTask', 'startTask'] },
        { id: 'platform.workspace.files', category: 'Files', operations: ['appData', 'uploadBuffer', 'understandFile', 'getUnderstandingStatus', 'validateUnderstandingReferences', 'listUnderstandingChunks', 'searchUnderstandingChunks', 'resolveRuntimeReference', 'readRuntimeBuffer', 'writeRuntimeBuffer', 'readBuffer', 'resolveFile', 'deleteFile'] },
        { id: 'platform.knowledgebase', category: 'Knowledge', operations: ['query', 'get', 'getAccess', 'list', 'search', 'writeChunk', 'deleteChunks'] },
        { id: 'platform.knowledgebase.documents', category: 'Knowledge', operations: ['getProcessingOptions', 'uploadFile', 'listDocuments', 'createFolder', 'moveDocument', 'importArchive', 'createDocuments', 'startProcessing', 'getDocumentStatus', 'deleteDocuments', 'readText', 'readSource', 'readImage'] },
        { id: 'platform.knowledgebase.provisioning', category: 'Knowledge', operations: ['ensure', 'connectAgent'] },
        { id: 'platform.knowledge-graph', category: 'Knowledge', operations: ['queryEntities', 'readNeighborhood', 'publish', 'status'] },
        { id: 'platform.agent-evolution', category: 'Evolution', operations: ['resolveExecutionPlan', 'getCapabilityBundle', 'getCapabilityVersion'] },
        { id: 'platform.agent-evolution.baselines', category: 'Evolution', operations: ['inspect', 'publish'] },
        { id: 'platform.agent-evolution.changes', category: 'Evolution', operations: ['prepare', 'get', 'list', 'decide', 'publish'] }
      ]
    }
  }
}

function page(items, message) {
  const page = Number(message.query?.page ?? 1)
  const pageSize = Number(message.query?.pageSize ?? 20)
  const search = String(message.query?.search ?? '').trim().toLowerCase()
  const filtered = search ? items.filter((item) => JSON.stringify(item).toLowerCase().includes(search)) : items
  return { data: { items: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length, meta: { page, pageSize } } }
}

export default {
  title: 'Application Management Preview',
  workspaceRoot,
  instanceId: 'bom-lifecycle-application-management-preview',
  component: { root: componentRoot, runtime: 'react' },
  hostContext: {
    manifest: { key: 'bom_lifecycle_knowledge_governance' }, payload: {}, initialQuery: {}, locale: 'zh-Hans',
    theme: { mode: 'light', density: 'compact', tokens: {} }, debug: { enabled: false, production: true }
  },
  state: {
    setup: { state: 'ready', provisionedCount: 4, connectedCount: 4, processorMode: 'platform_document_processor', recommendedProcessor: 'baidu_ocr', layers },
    cases: [caseItem],
    customerFolders: layers.map((layer) => ({ id: crypto.randomUUID(), customerCode: 'CUST-001', layer: layer.key, folderKind: 'root', knowledgebaseId: layer.knowledgebaseId, folderPath: 'customers/CUST-001' })),
    documents,
    processorConnections: [{ id: '987f7b87-9f2b-4e65-9fc8-16d5570c1b24', name: 'Baidu OCR · 生产连接', provider: 'baidu-ocr' }],
    featureEvaluationModel: {
      current: { copilotId: '25d2c170-4980-41b3-9022-0736c0d27e32', model: 'qwen3.6-plus' },
      copilots: [{ id: '25d2c170-4980-41b3-9022-0736c0d27e32', name: '组织主模型', role: 'primary', defaultModel: 'qwen3.6-plus', models: ['qwen3.6-flash', 'qwen3.6-plus'] }]
    },
    platformGovernance,
    actionLog: []
  },
  async handleRequest(message, { state }) {
    if (message.type === 'requestData') {
      const table = message.query?.parameters?.table ?? 'case_scopes'
      if (table === 'knowledge_setup') return { data: { item: state.setup } }
      if (table === 'case_scopes') return page(state.cases, message)
      if (table === 'customer_folders') return page(state.customerFolders, message)
      if (table === 'case_documents') return page(state.documents, message)
      if (table === 'customer_shared_documents') return page(state.documents.slice(0, 2), message)
      if (table === 'processor_connections') return page(state.processorConnections, message)
      if (table === 'feature_evaluation_model') return { data: { item: state.featureEvaluationModel } }
      if (table === 'platform_governance') return { data: { item: state.platformGovernance } }
    }
    if (message.type === 'executeAction') {
      state.actionLog.push({ type: message.type, actionKey: message.actionKey, input: message.input })
      if (message.actionKey === 'save_feature_evaluation_model') {
        state.featureEvaluationModel.current = { copilotId: message.input.copilotId, model: message.input.model }
      }
      if (message.actionKey === 'ensure_case_scope') state.cases[0].status = 'active'
      if (message.actionKey === 'validate_case_scope') state.cases[0].validationIssues = []
      if (message.actionKey === 'move_document_to_scope') {
        state.documents.push({ id: message.input.documentId, name: '迁移的历史文档.pdf', status: 'finish', progress: 100, version: 2, folderPath: 'customers/CUST-001/cases/CASE-001/99-其他资料', knowledgebaseId: layers[0].knowledgebaseId })
        state.cases[0].caseRevision += 1
      }
      if (message.actionKey === 'retry_document_processing') {
        const document = state.documents.find((item) => item.id === message.input.documentId)
        if (document) { document.status = 'running'; document.progress = 1 }
      }
      return { result: { success: true, refresh: true, message: { zh_Hans: '操作完成' } } }
    }
    if (message.type === 'executeFileAction') {
      state.actionLog.push({ type: message.type, actionKey: message.actionKey, input: message.input, fileName: message.file?.name })
      state.documents.push({ id: crypto.randomUUID(), name: message.file?.name ?? 'uploaded.pdf', status: 'waiting', progress: 0, version: 1, folderPath: 'customers/CUST-001/cases/CASE-001/02-技术协议', knowledgebaseId: layers[0].knowledgebaseId })
      state.cases[0].caseRevision += 1
      return { result: { success: true, refresh: true, message: { zh_Hans: '文档已上传并自动关联 Case' } } }
    }
    throw new Error(`Unsupported preview request '${message.type}'`)
  }
}
