import type {
  XpertAppActionGrant,
  XpertAppRoleDefinition,
  XpertAppToolGrant,
  XpertAppWorkbenchGrant,
  XpertViewFileAccessPurpose,
} from '@xpert-ai/contracts'
import {
  BOM_CASE_COORDINATION_BOM_ENGINEERING_TOOL_NAMES,
  BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
  BOM_CASE_COORDINATION_ORCHESTRATOR_READ_TOOL_NAMES,
  BOM_CASE_COORDINATION_SHARED_TOOL_NAMES,
  BOM_CASE_COORDINATION_SOURCE_INTAKE_TOOL_NAMES,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES,
  BOM_CASE_OPERATIONS_FEATURE,
  BOM_CASE_OPERATIONS_MIDDLEWARE_NAME,
  BOM_CASE_OPERATIONS_VIEW_KEY,
  BOM_CASE_OPERATIONS_VIEW_PROVIDER_KEY,
  BOM_COMMERCIAL_FEATURE,
  BOM_COMMERCIAL_MIDDLEWARE_NAME,
  BOM_COMMERCIAL_TOOL_NAMES,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME,
  BOM_COMPONENT_SUBSTITUTION_POLICY_TOOL_NAMES,
  BOM_CONTRACT_VIEW_KEY,
  BOM_CONTRACT_VIEW_PROVIDER_KEY,
  BOM_ENGINEERING_FEATURE,
  BOM_ENGINEERING_MIDDLEWARE_NAME,
  BOM_ENGINEERING_TOOL_NAMES,
  BOM_FULFILLMENT_FEATURE,
  BOM_FULFILLMENT_MIDDLEWARE_NAME,
  BOM_FULFILLMENT_TOOL_NAMES,
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME,
  BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES,
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY,
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_FEATURE,
  BOM_LIFECYCLE_FLOW_VIEW_KEY,
  BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_MASTER_DATA_FEATURES,
  BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME,
  BOM_MATERIAL_CATALOG_VIEW_KEY,
  BOM_MATERIAL_CATALOG_VIEW_PROVIDER_KEY,
  BOM_MATERIAL_PRICE_MIDDLEWARE_NAME,
  BOM_MATERIAL_PRICE_TOOL_NAMES,
  BOM_MATERIAL_PRICE_VIEW_KEY,
  BOM_MATERIAL_PRICE_VIEW_PROVIDER_KEY,
  BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME,
  BOM_ONTOLOGY_SYNC_TOOL_NAMES,
  BOM_ONTOLOGY_SYNC_VIEW_KEY,
  BOM_ONTOLOGY_SYNC_VIEW_PROVIDER_KEY,
  BOM_OPERATIONS_ANALYTICS_FEATURE,
  BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME,
  BOM_OPERATIONS_ANALYTICS_TOOL_NAMES,
  BOM_OPERATIONS_DASHBOARD_VIEW_KEY,
  BOM_OPERATIONS_DASHBOARD_VIEW_PROVIDER_KEY,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
  BOM_PBOM_CONFIGURATION_TOOL_NAMES,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_PBOM_LIBRARY_TOOL_NAMES,
  BOM_PBOM_LIBRARY_VIEW_KEY,
  BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY,
  BOM_PRODUCTION_VIEW_KEY,
  BOM_QUOTATION_VIEW_KEY,
  BOM_QUOTATION_VIEW_PROVIDER_KEY,
  BOM_REQUIREMENT_BASELINE_COORDINATOR_TOOL_NAMES,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
  BOM_REQUIREMENT_BASELINE_SOURCE_INTAKE_TOOL_NAMES,
  BOM_SALES_INQUIRY_FEATURE,
  BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_TOOL_NAMES,
  BOM_SUPER_BOM_VIEW_KEY,
  BOM_SUPER_BOM_VIEW_PROVIDER_KEY,
  lifecycleArtifactName,
} from './constants'
import {
  DOCUMENT_BOM_ENGINEERING_FEATURE,
  DOCUMENT_BOM_INTAKE_FEATURE,
  DOCUMENT_ENGINEERING_MIDDLEWARE,
  DOCUMENT_INTAKE_MIDDLEWARE,
  documentToolName,
} from './document-bom/runtime/capability-contracts'
import { DOCUMENT_BOM_STUDIO_PROVIDER } from './document-bom/blueprints'
import { DOCUMENT_ACTION_SCHEMAS } from './document-bom/runtime/actions'
import { BOM_NODE_WORKBENCH_KEY, BOM_NODE_WORKBENCH_PROVIDER } from './view/bom-node-workbench.constants'

const CONFLICT_INVESTIGATION_MIDDLEWARE_NAME = 'bom_lifecycle_conflict_investigation_middleware'

const publicViewKey = (providerKey: string, viewKey: string) => `${providerKey}__${viewKey}`

const FLOW_VIEW = publicViewKey(BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY, BOM_LIFECYCLE_FLOW_VIEW_KEY)
const NODE_WORKBENCH_VIEW = publicViewKey(BOM_NODE_WORKBENCH_PROVIDER, BOM_NODE_WORKBENCH_KEY)
const DOCUMENT_CENTER_VIEW = publicViewKey(BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY)
const CONTRACT_STUDIO_VIEW = publicViewKey(DOCUMENT_BOM_STUDIO_PROVIDER, 'bom_lifecycle_contract_bom_studio')
const SALES_ORDER_STUDIO_VIEW = publicViewKey(DOCUMENT_BOM_STUDIO_PROVIDER, 'bom_lifecycle_sales_order_bom_studio')
const APPLICATION_MANAGEMENT_VIEW = publicViewKey(BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY, BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY)
const ONTOLOGY_SYNC_VIEW = publicViewKey(BOM_ONTOLOGY_SYNC_VIEW_PROVIDER_KEY, BOM_ONTOLOGY_SYNC_VIEW_KEY)
const SUPER_BOM_VIEW = publicViewKey(BOM_SUPER_BOM_VIEW_PROVIDER_KEY, BOM_SUPER_BOM_VIEW_KEY)
const PBOM_LIBRARY_VIEW = publicViewKey(BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY, BOM_PBOM_LIBRARY_VIEW_KEY)
const MATERIAL_PRICE_VIEW = publicViewKey(BOM_MATERIAL_PRICE_VIEW_PROVIDER_KEY, BOM_MATERIAL_PRICE_VIEW_KEY)
const MATERIAL_CATALOG_VIEW = publicViewKey(BOM_MATERIAL_CATALOG_VIEW_PROVIDER_KEY, BOM_MATERIAL_CATALOG_VIEW_KEY)
const SUBSTITUTION_POLICY_VIEW = publicViewKey(BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_PROVIDER_KEY_VALUE(), BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY_VALUE())
const QUOTATION_VIEW = publicViewKey(BOM_QUOTATION_VIEW_PROVIDER_KEY, BOM_QUOTATION_VIEW_KEY)
const CONTRACT_VIEW = publicViewKey(BOM_CONTRACT_VIEW_PROVIDER_KEY, BOM_CONTRACT_VIEW_KEY)
const PRODUCTION_VIEW = publicViewKey(BOM_CONTRACT_VIEW_PROVIDER_KEY, BOM_PRODUCTION_VIEW_KEY)
const CASE_OPERATIONS_VIEW = publicViewKey(BOM_CASE_OPERATIONS_VIEW_PROVIDER_KEY, BOM_CASE_OPERATIONS_VIEW_KEY)
const OPERATIONS_DASHBOARD_VIEW = publicViewKey(BOM_OPERATIONS_DASHBOARD_VIEW_PROVIDER_KEY, BOM_OPERATIONS_DASHBOARD_VIEW_KEY)

function BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_PROVIDER_KEY_VALUE() {
  return lifecycleArtifactName('component_substitution_policy_provider')
}
function BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY_VALUE() {
  return lifecycleArtifactName('component_substitution_policy')
}

function toolGrants(roleKey: string, provider: string, toolNames: readonly string[]): XpertAppToolGrant[] {
  return toolNames.map((toolName) => ({
    provider,
    toolName,
    operations: ['call'],
    projection: `bom_lifecycle.${roleKey}.${toolName}.v1`,
  }))
}

function actions(actionKeys: readonly string[]): XpertAppActionGrant[] {
  return actionKeys.map((actionKey) => ({ actionKey, operations: ['execute'] }))
}

export function canonicalBomViewPageKey(publicOrManifestViewKey: string): string {
  const separatorIndex = publicOrManifestViewKey.indexOf('__')
  return separatorIndex >= 0
    ? publicOrManifestViewKey.slice(separatorIndex + 2)
    : publicOrManifestViewKey
}

function viewGrant(
  roleKey: string,
  viewKey: string,
  actionKeys: readonly string[],
  filePurposes?: readonly XpertViewFileAccessPurpose[],
): XpertAppWorkbenchGrant {
  const pageKey = canonicalBomViewPageKey(viewKey)
  return {
    viewKey,
    pages: [
      {
        pageKey,
        projection: `bom_lifecycle.${roleKey}.${pageKey}.v1`,
        actions: actions(actionKeys),
        ...(filePurposes?.length ? { filePurposes } : {}),
      },
    ],
  }
}

const COMMON_FEATURES = [
  BOM_LIFECYCLE_FEATURE,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
] as const

const SALES_INQUIRY_SALES_TOOLS = [
  'create_sales_inquiry',
  'get_sales_inquiry',
  'update_sales_inquiry',
  'upsert_inquiry_parameter',
  'confirm_inquiry_parameters',
  'submit_sop_work',
].map(lifecycleArtifactName)

const SALES_INQUIRY_TECHNICAL_TOOLS = [
  'get_sales_inquiry',
  'classify_sales_inquiry',
  'review_inquiry_deviation',
  'complete_inquiry_technical_review',
  'generate_inquiry_agreement',
  'approve_inquiry_agreement',
  'handoff_inquiry_to_ipd',
].map(lifecycleArtifactName)

const SALES_INQUIRY_BOM_TOOLS = [
  'get_sales_inquiry',
  'match_inquiry_pbom_candidates',
  'select_inquiry_pbom_candidate',
  'handoff_inquiry_to_bom',
].map(lifecycleArtifactName)

const DOCUMENT_INTAKE_TOOLS = [
  'bom_lifecycle_document_context',
  'bom_lifecycle_document_read_source',
  'bom_lifecycle_document_reference_tree',
  'bom_lifecycle_document_check_products',
  'bom_lifecycle_upsert_case_product',
  'bom_lifecycle_upsert_case_products',
  'bom_lifecycle_document_save_product_rows',
] as const

const DOCUMENT_ENGINEERING_TOOLS = [
  'bom_lifecycle_document_context',
  'bom_lifecycle_document_read_source',
  'bom_lifecycle_document_reference_tree',
  'bom_lifecycle_document_query_conflict_experiences',
  'bom_lifecycle_document_requirement_scan',
  'bom_lifecycle_document_plan_evidence',
  'bom_lifecycle_document_apply_evidence',
  'bom_lifecycle_document_put_component_changes',
  ...([
    'submit_conflict_analysis',
    'apply_conflict_experience',
    'put_requirement_gap',
    'put_features',
    'put_feature',
    'put_feature_conflict',
    'put_change_intent',
    'review_source_chunk',
    'finish_extraction',
    'match_pbom',
    'search_component_materials',
    'put_component_change',
    'compile_plan',
    'resolve_material',
    'validate_bom',
  ] as const).map(documentToolName),
] as const

const CONFLICT_INVESTIGATION_TOOLS = [
  'bom_lifecycle_document_conflict_search',
  'bom_lifecycle_document_conflict_read',
  'bom_lifecycle_document_conflict_visual',
  'bom_lifecycle_document_submit_feature_investigation',
  'bom_lifecycle_document_save_conflict_research',
] as const

const CASE_OPERATIONS_TOOLS = [
  'operations_list_cases',
  'operations_get_case_detail',
  'operations_list_alerts',
  'operations_update_case',
  'operations_pause_case',
  'operations_resume_case',
  'operations_cancel_case',
  'operations_archive_case',
  'operations_take_over_lane',
  'operations_return_lane',
  'operations_record_external_completion',
  'operations_retry_agent_execution',
  'operations_refresh_projection',
].map(lifecycleArtifactName)

const DOCUMENT_CENTER_READ_ACTIONS = ['open_case_project', 'refresh', 'load_source_preview_engines'] as const
const DOCUMENT_CENTER_WRITE_ACTIONS = [
  ...DOCUMENT_CENTER_READ_ACTIONS,
  'create_customer',
  'create_case',
  'prepare_and_start_extraction',
  'promote_extraction_run',
  'discard_extraction_run',
  'retry_document_processing',
  'delete_document',
  'upload_source_document',
] as const

const FLOW_READ_ACTIONS = ['refresh', 'open_case_project'] as const
const SALES_FLOW_ACTIONS = [
  ...FLOW_READ_ACTIONS,
  'create_case',
  'ensure_case_scope',
  'upload_case_document',
  'update_sales_inquiry',
  'upsert_inquiry_parameter',
  'confirm_inquiry_parameters',
] as const
const INQUIRY_FLOW_ACTIONS = [
  ...SALES_FLOW_ACTIONS,
  'register_source',
  'register_all_sources',
  'sync_source',
  'classify_sales_inquiry',
  'review_inquiry_deviation',
  'complete_inquiry_technical_review',
  'generate_inquiry_agreement',
  'approve_inquiry_agreement',
  'handoff_inquiry_to_ipd',
] as const
const BOM_FLOW_ACTIONS = [
  ...FLOW_READ_ACTIONS,
  'bind_master_data_context',
  'reassign_master_data_context',
  'start_baseline',
  'run_inquiry_agent',
  'run_flow_node_agent',
  'restart_inquiry_agent',
  'refresh_agent_execution',
  'update_requirement_value',
  'upsert_requirement_value',
  'lock_baseline',
  'run_pbom_match',
  'select_pbom_candidate',
  'generate_configuration_projection',
  'review_configuration_difference',
  'confirm_configuration_projection',
  'create_technical_bom',
  'upsert_bom_line',
  'create_material_request',
  'submit_material_request',
  'resolve_material_request',
  'cancel_material_request',
  'simulate_approve_all_material_requests',
  'validate_technical_bom',
  'lock_technical_bom',
  'match_inquiry_pbom_candidates',
  'select_inquiry_pbom_candidate',
  'handoff_inquiry_to_bom',
] as const

const ORCHESTRATOR_FLOW_ACTIONS = [...new Set([...INQUIRY_FLOW_ACTIONS, ...BOM_FLOW_ACTIONS])]
const QUOTATION_WRITE_ACTIONS = [
  'refresh',
  'create_costing_revision',
  'validate_costing_revision',
  'lock_costing_revision',
  'create_quotation_revision',
  'lock_quotation_revision',
  'export_quotation_excel',
  'test_quotation_system',
  'submit_quotation_system',
] as const

const STUDIO_INTAKE_SCHEMA_ACTIONS = [
  'create_case',
  'upload_source',
  'retry_source',
  'delete_source',
  'upsert_product',
  'correct_product_row',
  'confirm_products',
  'reset_products',
  'review_product_scope',
] as const
const STUDIO_INTAKE_SCHEMA_SET = new Set<string>(STUDIO_INTAKE_SCHEMA_ACTIONS)
const STUDIO_ENGINEERING_SCHEMA_ACTIONS = Object.keys(DOCUMENT_ACTION_SCHEMAS).filter(
  (key) => !STUDIO_INTAKE_SCHEMA_SET.has(key),
)
const STUDIO_INTAKE_ACTIONS = [
  'load_source_preview_engines',
  'open_case_project',
  'ensure_case_scope',
  'get_source_processing_options',
  'run_document_node',
  'cancel_product_intake',
  ...STUDIO_INTAKE_SCHEMA_ACTIONS,
] as const
const STUDIO_ENGINEERING_ACTIONS = [
  'load_source_preview_engines',
  'open_case_project',
  'ensure_case_scope',
  'run_document_node',
  'adopt_feature_model_and_analyze',
  'extract_all_features',
  'cancel_feature_batch',
  'export_result',
  ...STUDIO_ENGINEERING_SCHEMA_ACTIONS,
] as const
const STUDIO_FULL_ACTIONS = [...new Set([...STUDIO_INTAKE_ACTIONS, ...STUDIO_ENGINEERING_ACTIONS])]

/**
 * Nine governed app roles for `bom-lifecycle`.
 * Each role's `requiredFeatures` and `access.tools` align strictly with the
 * direct middlewares on its matching Assistant template primary Agent.
 */
export const BOM_LIFECYCLE_APP_ROLES: readonly XpertAppRoleDefinition[] = [
  {
    key: 'orchestrator',
    title: { en_US: 'BOM Lifecycle Coordinator', zh_Hans: 'BOM 全流程协同助手' },
    requiredFeatures: [
      ...COMMON_FEATURES,
      DOCUMENT_BOM_INTAKE_FEATURE,
      DOCUMENT_BOM_ENGINEERING_FEATURE,
      BOM_SALES_INQUIRY_FEATURE,
      BOM_REQUIREMENT_BASELINE_FEATURE,
      BOM_PBOM_CONFIGURATION_FEATURE,
      BOM_ENGINEERING_FEATURE,
      BOM_COMMERCIAL_FEATURE,
    ],
    access: {
      tools: [
        ...toolGrants('orchestrator', BOM_CASE_COORDINATION_MIDDLEWARE_NAME, BOM_CASE_COORDINATION_ORCHESTRATOR_READ_TOOL_NAMES),
        ...toolGrants('orchestrator', BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME, BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES),
      ],
      views: [
        viewGrant('orchestrator', FLOW_VIEW, ORCHESTRATOR_FLOW_ACTIONS),
        viewGrant('orchestrator', NODE_WORKBENCH_VIEW, ORCHESTRATOR_FLOW_ACTIONS),
        viewGrant('orchestrator', DOCUMENT_CENTER_VIEW, DOCUMENT_CENTER_WRITE_ACTIONS, ['preview', 'download']),
        viewGrant('orchestrator', CONTRACT_STUDIO_VIEW, STUDIO_FULL_ACTIONS, ['preview', 'download']),
        viewGrant('orchestrator', SALES_ORDER_STUDIO_VIEW, STUDIO_FULL_ACTIONS, ['preview', 'download']),
        viewGrant('orchestrator', QUOTATION_VIEW, QUOTATION_WRITE_ACTIONS, ['download']),
        viewGrant('orchestrator', PBOM_LIBRARY_VIEW, ['refresh']),
      ],
      landing: { viewKey: FLOW_VIEW, pageKey: canonicalBomViewPageKey(FLOW_VIEW) },
    },
  },
  {
    key: 'sales_inquiry_coordinator',
    title: { en_US: 'Sales Inquiry Coordinator', zh_Hans: '销售征询助理' },
    requiredFeatures: [...COMMON_FEATURES, BOM_SALES_INQUIRY_FEATURE],
    access: {
      tools: [
        ...toolGrants('sales_inquiry_coordinator', BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME, BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES),
        ...toolGrants('sales_inquiry_coordinator', BOM_SALES_INQUIRY_MIDDLEWARE_NAME, SALES_INQUIRY_SALES_TOOLS),
      ],
      views: [
        viewGrant('sales_inquiry_coordinator', FLOW_VIEW, SALES_FLOW_ACTIONS),
        viewGrant('sales_inquiry_coordinator', NODE_WORKBENCH_VIEW, SALES_FLOW_ACTIONS),
        viewGrant('sales_inquiry_coordinator', DOCUMENT_CENTER_VIEW, DOCUMENT_CENTER_WRITE_ACTIONS, ['preview', 'download']),
      ],
      landing: { viewKey: FLOW_VIEW, pageKey: canonicalBomViewPageKey(FLOW_VIEW) },
    },
  },
  {
    key: 'inquiry_engineer',
    title: { en_US: 'Technical Inquiry Engineer', zh_Hans: '技术征询工程师' },
    requiredFeatures: [
      ...COMMON_FEATURES,
      DOCUMENT_BOM_INTAKE_FEATURE,
      BOM_REQUIREMENT_BASELINE_FEATURE,
      BOM_SALES_INQUIRY_FEATURE,
    ],
    access: {
      tools: [
        ...toolGrants('inquiry_engineer', DOCUMENT_INTAKE_MIDDLEWARE, DOCUMENT_INTAKE_TOOLS),
        ...toolGrants('inquiry_engineer', BOM_CASE_COORDINATION_MIDDLEWARE_NAME, BOM_CASE_COORDINATION_SOURCE_INTAKE_TOOL_NAMES),
        ...toolGrants('inquiry_engineer', BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME, BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES),
        ...toolGrants('inquiry_engineer', BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME, BOM_REQUIREMENT_BASELINE_SOURCE_INTAKE_TOOL_NAMES),
        ...toolGrants('inquiry_engineer', BOM_SALES_INQUIRY_MIDDLEWARE_NAME, SALES_INQUIRY_TECHNICAL_TOOLS),
      ],
      views: [
        viewGrant('inquiry_engineer', FLOW_VIEW, INQUIRY_FLOW_ACTIONS),
        viewGrant('inquiry_engineer', NODE_WORKBENCH_VIEW, INQUIRY_FLOW_ACTIONS),
        viewGrant('inquiry_engineer', DOCUMENT_CENTER_VIEW, DOCUMENT_CENTER_WRITE_ACTIONS, ['preview', 'download']),
        viewGrant('inquiry_engineer', CONTRACT_STUDIO_VIEW, STUDIO_INTAKE_ACTIONS, ['preview', 'download']),
        viewGrant('inquiry_engineer', SALES_ORDER_STUDIO_VIEW, STUDIO_INTAKE_ACTIONS, ['preview', 'download']),
      ],
      landing: { viewKey: FLOW_VIEW, pageKey: canonicalBomViewPageKey(FLOW_VIEW) },
    },
  },
  {
    key: 'bom_engineer',
    title: { en_US: 'BOM Engineer', zh_Hans: 'BOM 工程师' },
    requiredFeatures: [
      ...COMMON_FEATURES,
      DOCUMENT_BOM_ENGINEERING_FEATURE,
      BOM_REQUIREMENT_BASELINE_FEATURE,
      BOM_PBOM_CONFIGURATION_FEATURE,
      BOM_ENGINEERING_FEATURE,
      BOM_SALES_INQUIRY_FEATURE,
    ],
    access: {
      tools: [
        ...toolGrants('bom_engineer', DOCUMENT_ENGINEERING_MIDDLEWARE, DOCUMENT_ENGINEERING_TOOLS),
        ...toolGrants('bom_engineer', BOM_CASE_COORDINATION_MIDDLEWARE_NAME, BOM_CASE_COORDINATION_BOM_ENGINEERING_TOOL_NAMES),
        ...toolGrants('bom_engineer', BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME, BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES),
        ...toolGrants('bom_engineer', BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME, BOM_REQUIREMENT_BASELINE_COORDINATOR_TOOL_NAMES),
        ...toolGrants('bom_engineer', BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME, BOM_PBOM_CONFIGURATION_TOOL_NAMES),
        ...toolGrants('bom_engineer', BOM_ENGINEERING_MIDDLEWARE_NAME, BOM_ENGINEERING_TOOL_NAMES),
        ...toolGrants('bom_engineer', BOM_SALES_INQUIRY_MIDDLEWARE_NAME, SALES_INQUIRY_BOM_TOOLS),
        ...toolGrants('bom_engineer', CONFLICT_INVESTIGATION_MIDDLEWARE_NAME, CONFLICT_INVESTIGATION_TOOLS),
      ],
      views: [
        viewGrant('bom_engineer', FLOW_VIEW, BOM_FLOW_ACTIONS),
        viewGrant('bom_engineer', NODE_WORKBENCH_VIEW, BOM_FLOW_ACTIONS),
        viewGrant('bom_engineer', DOCUMENT_CENTER_VIEW, DOCUMENT_CENTER_READ_ACTIONS, ['preview', 'download']),
        viewGrant('bom_engineer', CONTRACT_STUDIO_VIEW, STUDIO_ENGINEERING_ACTIONS, ['preview', 'download']),
        viewGrant('bom_engineer', SALES_ORDER_STUDIO_VIEW, STUDIO_ENGINEERING_ACTIONS, ['preview', 'download']),
        viewGrant('bom_engineer', PBOM_LIBRARY_VIEW, ['refresh']),
      ],
      landing: { viewKey: FLOW_VIEW, pageKey: canonicalBomViewPageKey(FLOW_VIEW) },
    },
  },
  {
    key: 'commercial_engineer',
    title: { en_US: 'Commercial Engineer', zh_Hans: '成本报价工程师' },
    requiredFeatures: [...COMMON_FEATURES, BOM_COMMERCIAL_FEATURE],
    access: {
      tools: [
        ...toolGrants('commercial_engineer', BOM_CASE_COORDINATION_MIDDLEWARE_NAME, BOM_CASE_COORDINATION_SHARED_TOOL_NAMES),
        ...toolGrants('commercial_engineer', BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME, BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES),
        ...toolGrants('commercial_engineer', BOM_COMMERCIAL_MIDDLEWARE_NAME, BOM_COMMERCIAL_TOOL_NAMES),
      ],
      views: [
        viewGrant('commercial_engineer', QUOTATION_VIEW, QUOTATION_WRITE_ACTIONS, ['download']),
        viewGrant('commercial_engineer', FLOW_VIEW, FLOW_READ_ACTIONS),
        viewGrant('commercial_engineer', DOCUMENT_CENTER_VIEW, DOCUMENT_CENTER_READ_ACTIONS, ['preview', 'download']),
      ],
      landing: { viewKey: QUOTATION_VIEW, pageKey: canonicalBomViewPageKey(QUOTATION_VIEW) },
    },
  },
  {
    key: 'fulfillment_coordinator',
    title: { en_US: 'Fulfillment Coordinator', zh_Hans: '合同履约协调员' },
    requiredFeatures: [...COMMON_FEATURES, BOM_FULFILLMENT_FEATURE],
    access: {
      tools: [
        ...toolGrants('fulfillment_coordinator', BOM_CASE_COORDINATION_MIDDLEWARE_NAME, BOM_CASE_COORDINATION_SHARED_TOOL_NAMES),
        ...toolGrants('fulfillment_coordinator', BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME, BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES),
        ...toolGrants('fulfillment_coordinator', BOM_FULFILLMENT_MIDDLEWARE_NAME, BOM_FULFILLMENT_TOOL_NAMES),
      ],
      views: [
        viewGrant(
          'fulfillment_coordinator',
          CONTRACT_VIEW,
          ['refresh', 'export_document', 'prepare_contract', 'update_contract_draft', 'confirm_contract_signed'],
          ['preview', 'download'],
        ),
        viewGrant(
          'fulfillment_coordinator',
          PRODUCTION_VIEW,
          ['refresh', 'export_document', 'prepare_production', 'update_production_draft', 'confirm_production_accepted'],
          ['preview', 'download'],
        ),
        viewGrant('fulfillment_coordinator', FLOW_VIEW, FLOW_READ_ACTIONS),
        viewGrant('fulfillment_coordinator', DOCUMENT_CENTER_VIEW, DOCUMENT_CENTER_READ_ACTIONS, ['preview', 'download']),
      ],
      landing: { viewKey: CONTRACT_VIEW, pageKey: canonicalBomViewPageKey(CONTRACT_VIEW) },
    },
  },
  {
    key: 'base_data_administrator',
    title: { en_US: 'Base Data Administrator', zh_Hans: '基础数据管理员' },
    requiredFeatures: [...BOM_MASTER_DATA_FEATURES],
    access: {
      tools: [
        ...toolGrants('base_data_administrator', BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME, ['material_catalog_read']),
        ...toolGrants('base_data_administrator', BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME, BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES),
        ...toolGrants('base_data_administrator', BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME, BOM_ONTOLOGY_SYNC_TOOL_NAMES),
        ...toolGrants('base_data_administrator', BOM_SUPER_BOM_MIDDLEWARE_NAME, BOM_SUPER_BOM_TOOL_NAMES),
        ...toolGrants('base_data_administrator', BOM_PBOM_LIBRARY_MIDDLEWARE_NAME, BOM_PBOM_LIBRARY_TOOL_NAMES),
        ...toolGrants('base_data_administrator', BOM_MATERIAL_PRICE_MIDDLEWARE_NAME, BOM_MATERIAL_PRICE_TOOL_NAMES),
        ...toolGrants('base_data_administrator', BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME, BOM_COMPONENT_SUBSTITUTION_POLICY_TOOL_NAMES),
      ],
      views: [
        viewGrant('base_data_administrator', APPLICATION_MANAGEMENT_VIEW, [
          'refresh',
          'publish_rule_baseline',
          'initialize_four_layers',
          'ensure_case_scope',
          'validate_case_scope',
          'move_document_to_scope',
          'retry_document_processing',
          'upload_source_document',
          'save_feature_evaluation_model',
        ]),
        viewGrant('base_data_administrator', ONTOLOGY_SYNC_VIEW, [
          'refresh',
          'sync_bom_ontology_definition',
          'export_bom_ontology_template',
        ]),
        viewGrant(
          'base_data_administrator',
          SUPER_BOM_VIEW,
          [
            'refresh',
            'generate_feature_mapping',
            'prepare_super_bom_semantics',
            'review_super_bom_description',
            'export_super_bom_package',
            'inspect_super_bom_package',
            'import_super_bom_package',
            'upload_super_bom_drawing_source',
            'run_super_bom_drawing_rule_trial',
            'create_super_bom_family',
            'update_super_bom_family',
            'set_super_bom_family_status',
            'delete_super_bom_family',
            'renumber_super_bom_draft',
            'create_super_bom_draft',
            'ensure_super_bom_initial_draft',
            'save_super_bom_model',
            'publish_super_bom_version',
            'delete_super_bom_draft',
          ],
          ['preview', 'download'],
        ),
        viewGrant(
          'base_data_administrator',
          PBOM_LIBRARY_VIEW,
          [
            'refresh',
            'import_pbom_object_package',
            'preview_pbom_object_match',
            'save_pbom_object_features',
            'start_pbom_extraction',
            'retry_pbom_extraction_batches',
            'download_pbom_template',
            'preview_pbom_workbook',
            'import_pbom_workbook',
            'sync_pbom_library',
            'index_pbom_domain_knowledge',
            'preview_pbom_super_bom_rebind',
            'rebind_pbom_super_bom_version',
            'set_pbom_status',
            'add_pbom_feature',
          ],
          ['download'],
        ),
        viewGrant(
          'base_data_administrator',
          MATERIAL_PRICE_VIEW,
          ['refresh', 'download_price_template', 'import_price_workbook', 'generate_simulated_prices', 'set_price_list_status'],
          ['download'],
        ),
        viewGrant(
          'base_data_administrator',
          MATERIAL_CATALOG_VIEW,
          ['download_catalog_template', 'import_catalog', 'update_catalog_settings', 'publish_catalog'],
          ['download'],
        ),
        viewGrant('base_data_administrator', SUBSTITUTION_POLICY_VIEW, [
          'refresh',
          'create_policy_draft',
          'update_policy_draft',
          'preflight_policy',
          'publish_policy',
          'retire_policy',
          'derive_policy_draft',
        ]),
      ],
      landing: { viewKey: APPLICATION_MANAGEMENT_VIEW, pageKey: canonicalBomViewPageKey(APPLICATION_MANAGEMENT_VIEW) },
    },
  },
  {
    key: 'case_operations_manager',
    title: { en_US: 'Case Operations Manager', zh_Hans: 'Case 运营管理助手' },
    requiredFeatures: [BOM_CASE_OPERATIONS_FEATURE],
    access: {
      tools: toolGrants('case_operations_manager', BOM_CASE_OPERATIONS_MIDDLEWARE_NAME, CASE_OPERATIONS_TOOLS),
      views: [
        viewGrant(
          'case_operations_manager',
          CASE_OPERATIONS_VIEW,
          [
            'refresh_operations_projection',
            'update_case_operations',
            'bulk_update_case_operations',
            'pause_case_operations',
            'resume_case_operations',
            'cancel_case_operations',
            'archive_case_operations',
            'take_over_case_lane',
            'return_case_lane',
            'record_external_completion',
            'retry_case_agent_execution',
            'export_case_operations_csv',
          ],
          ['download'],
        ),
      ],
      landing: { viewKey: CASE_OPERATIONS_VIEW, pageKey: canonicalBomViewPageKey(CASE_OPERATIONS_VIEW) },
    },
  },
  {
    key: 'operations_executive_analyst',
    title: { en_US: 'Operations Executive Analyst', zh_Hans: '流程运营分析助手' },
    requiredFeatures: [BOM_OPERATIONS_ANALYTICS_FEATURE],
    access: {
      tools: toolGrants('operations_executive_analyst', BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME, BOM_OPERATIONS_ANALYTICS_TOOL_NAMES),
      views: [
        viewGrant(
          'operations_executive_analyst',
          OPERATIONS_DASHBOARD_VIEW,
          ['refresh_operations_projection', 'export_case_operations_csv'],
          ['download'],
        ),
      ],
      landing: { viewKey: OPERATIONS_DASHBOARD_VIEW, pageKey: canonicalBomViewPageKey(OPERATIONS_DASHBOARD_VIEW) },
    },
  },
] as const

export function findBomLifecycleAppRole(roleKey: string): XpertAppRoleDefinition | undefined {
  return BOM_LIFECYCLE_APP_ROLES.find((role) => role.key === roleKey)
}

// Re-export feature sanity marker for consumers needing the full governance feature list.
export const BOM_LIFECYCLE_ROLE_GOVERNANCE_FEATURES = [
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE,
] as const
