import { DOCUMENT_AGENT_TOOL_NAMES } from './document-bom/runtime/capability-contracts'
import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'

export const BOM_LIFECYCLE_ARTIFACT_NAMESPACE = 'bom_lifecycle' as const
export const BOM_LIFECYCLE_PLUGIN_NAME = '@xpert-ai/plugin-bom-lifecycle' as const
export const BOM_LIFECYCLE_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.workflow` as const
export const BOM_LIFECYCLE_WORKBENCH_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.workbench` as const
export const BOM_PBOM_CONFIGURATION_FEATURE = lifecycleArtifactName('pbom_configuration')
export const BOM_ENGINEERING_FEATURE = lifecycleArtifactName('engineering')
export const BOM_COMMERCIAL_FEATURE = lifecycleArtifactName('commercial')
export const BOM_FULFILLMENT_FEATURE = lifecycleArtifactName('fulfillment')
export const BOM_CASE_COORDINATION_MIDDLEWARE_NAME = lifecycleArtifactName('case_coordination_middleware')
export const BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME = lifecycleArtifactName('pbom_configuration_middleware')
export const BOM_ENGINEERING_MIDDLEWARE_NAME = lifecycleArtifactName('engineering_middleware')
export const BOM_COMMERCIAL_MIDDLEWARE_NAME = lifecycleArtifactName('commercial_middleware')
export const BOM_FULFILLMENT_MIDDLEWARE_NAME = lifecycleArtifactName('fulfillment_middleware')
export const BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME = lifecycleArtifactName('orchestrator_view_capabilities_middleware')
export const BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE = lifecycleArtifactName('case_knowledge_retrieval')
export const BOM_CASE_DOCUMENTS_FEATURE = lifecycleArtifactName('case_documents')
export const BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME = lifecycleArtifactName('case_knowledge_retrieval_middleware')
export const BOM_REQUIREMENT_BASELINE_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.requirement_baseline` as const
export const BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.technical_notice_interpretation` as const
export const BOM_SALES_INQUIRY_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.sales_inquiry` as const
export const BOM_CASE_OPERATIONS_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.case_operations` as const
export const BOM_OPERATIONS_ANALYTICS_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.operations_analytics` as const
export const BOM_KNOWLEDGE_GOVERNANCE_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.view.knowledge_governance` as const
export const BOM_ONTOLOGY_SYNC_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.view.ontology_sync` as const
export const BOM_SUPER_BOM_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.view.super_bom` as const
export const BOM_PBOM_LIBRARY_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.view.pbom_library` as const
export const BOM_MATERIAL_PRICE_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.view.material_price` as const
export const BOM_MATERIAL_CATALOG_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.material_catalog.manage` as const
export const BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME = lifecycleArtifactName('material_catalog_middleware')
export const BOM_MATERIAL_CATALOG_VIEW_KEY = lifecycleArtifactName('material_catalog')
export const BOM_MATERIAL_CATALOG_VIEW_PROVIDER_KEY = lifecycleArtifactName('material_catalog_provider')
export const BOM_MATERIAL_CATALOG_REMOTE_ENTRY_KEY = 'bom-material-catalog' as const
export const BOM_COMPONENT_SUBSTITUTION_POLICY_READ_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.component_substitution_policy.read` as const
export const BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE = `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}.component_substitution_policy.manage` as const
export const BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME = lifecycleArtifactName('knowledge_governance_middleware')
export const BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME = lifecycleArtifactName('ontology_sync_middleware')
export const BOM_SUPER_BOM_MIDDLEWARE_NAME = lifecycleArtifactName('super_bom_middleware')
export const BOM_PBOM_LIBRARY_MIDDLEWARE_NAME = lifecycleArtifactName('pbom_library_middleware')
export const BOM_MATERIAL_PRICE_MIDDLEWARE_NAME = lifecycleArtifactName('material_price_middleware')
export const BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME = lifecycleArtifactName('component_substitution_policy_middleware')
export const BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME = lifecycleArtifactName('requirement_baseline_middleware')
export const BOM_TECHNICAL_NOTICE_INTERPRETATION_MIDDLEWARE_NAME = lifecycleArtifactName('technical_notice_interpretation_middleware')
export const BOM_SALES_INQUIRY_MIDDLEWARE_NAME = lifecycleArtifactName('sales_inquiry_middleware')
export const BOM_CASE_OPERATIONS_MIDDLEWARE_NAME = lifecycleArtifactName('case_operations_middleware')
export const BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME = lifecycleArtifactName('operations_analytics_middleware')
export const BOM_LIFECYCLE_FLOW_VIEW_KEY = lifecycleArtifactName('flow')
export const BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY = lifecycleArtifactName('flow_provider')
export const BOM_LIFECYCLE_FLOW_REMOTE_ENTRY_KEY = 'bom-lifecycle-flow' as const
export const BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY = lifecycleArtifactName('document_center')
export const BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY = lifecycleArtifactName('document_center_provider')
export const BOM_LIFECYCLE_DOCUMENT_CENTER_REMOTE_ENTRY_KEY = 'bom-lifecycle-document-center' as const
// Published identities remain stable for installed Assistant bindings and remote entry requests.
export const BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY = lifecycleArtifactName('knowledge_governance')
export const BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY = lifecycleArtifactName('knowledge_governance_provider')
export const BOM_LIFECYCLE_APPLICATION_MANAGEMENT_REMOTE_ENTRY_KEY = 'bom-lifecycle-knowledge-governance' as const
/** @deprecated Use BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY. */
export const BOM_LIFECYCLE_KNOWLEDGE_GOVERNANCE_VIEW_KEY = BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY
/** @deprecated Use BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY. */
export const BOM_LIFECYCLE_KNOWLEDGE_GOVERNANCE_VIEW_PROVIDER_KEY = BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY
/** @deprecated Use BOM_LIFECYCLE_APPLICATION_MANAGEMENT_REMOTE_ENTRY_KEY. */
export const BOM_LIFECYCLE_KNOWLEDGE_GOVERNANCE_REMOTE_ENTRY_KEY = BOM_LIFECYCLE_APPLICATION_MANAGEMENT_REMOTE_ENTRY_KEY
export const BOM_ONTOLOGY_SYNC_VIEW_KEY = lifecycleArtifactName('ontology_sync')
export const BOM_ONTOLOGY_SYNC_VIEW_PROVIDER_KEY = lifecycleArtifactName('ontology_sync_provider')
export const BOM_ONTOLOGY_SYNC_REMOTE_ENTRY_KEY = 'bom-ontology-sync' as const
export const BOM_SUPER_BOM_VIEW_KEY = lifecycleArtifactName('super_bom')
export const BOM_SUPER_BOM_VIEW_PROVIDER_KEY = lifecycleArtifactName('super_bom_provider')
export const BOM_SUPER_BOM_REMOTE_ENTRY_KEY = 'bom-super-bom' as const
export const BOM_PBOM_LIBRARY_VIEW_KEY = lifecycleArtifactName('pbom_library')
export const BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY = lifecycleArtifactName('pbom_library_provider')
export const BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY = 'bom-pbom-library' as const
export const BOM_MATERIAL_PRICE_VIEW_KEY = lifecycleArtifactName('material_price_list')
export const BOM_MATERIAL_PRICE_VIEW_PROVIDER_KEY = lifecycleArtifactName('material_price_list_provider')
export const BOM_MATERIAL_PRICE_REMOTE_ENTRY_KEY = 'bom-material-price-list' as const
export const BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY = lifecycleArtifactName('component_substitution_policy')
export const BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_PROVIDER_KEY = lifecycleArtifactName('component_substitution_policy_provider')
export const BOM_COMPONENT_SUBSTITUTION_POLICY_REMOTE_ENTRY_KEY = 'bom-component-substitution-policy' as const
export const BOM_QUOTATION_VIEW_KEY = lifecycleArtifactName('quotation_workbench')
export const BOM_QUOTATION_VIEW_PROVIDER_KEY = lifecycleArtifactName('quotation_workbench_provider')
export const BOM_QUOTATION_REMOTE_ENTRY_KEY = 'bom-quotation-workbench' as const
export const BOM_CONTRACT_VIEW_KEY = lifecycleArtifactName('contract_workbench')
export const BOM_CONTRACT_VIEW_PROVIDER_KEY = lifecycleArtifactName('contract_workbench_provider')
export const BOM_CONTRACT_REMOTE_ENTRY_KEY = 'bom-contract-workbench' as const
export const BOM_PRODUCTION_VIEW_KEY = lifecycleArtifactName('production_workbench')
export const BOM_PRODUCTION_VIEW_PROVIDER_KEY = lifecycleArtifactName('production_workbench_provider')
export const BOM_PRODUCTION_REMOTE_ENTRY_KEY = 'bom-production-workbench' as const
export const BOM_CASE_OPERATIONS_VIEW_KEY = lifecycleArtifactName('case_operations')
export const BOM_CASE_OPERATIONS_VIEW_PROVIDER_KEY = lifecycleArtifactName('case_operations_provider')
export const BOM_CASE_OPERATIONS_REMOTE_ENTRY_KEY = 'bom-lifecycle-case-operations' as const
export const BOM_OPERATIONS_DASHBOARD_VIEW_KEY = lifecycleArtifactName('operations_dashboard')
export const BOM_OPERATIONS_DASHBOARD_VIEW_PROVIDER_KEY = lifecycleArtifactName('operations_dashboard_provider')
export const BOM_OPERATIONS_DASHBOARD_REMOTE_ENTRY_KEY = 'bom-lifecycle-operations-dashboard' as const
export const AGENT_WORKBENCH_MAIN_SLOT = 'agent.workbench.main' as const
export const AGENT_WORKBENCH_FIXED_SLOT = 'agent.workbench.fixed' as const

export function lifecycleTableName(key: string) {
  return pluginArtifactTableName(BOM_LIFECYCLE_ARTIFACT_NAMESPACE, key)
}

export function lifecycleArtifactName<const TKey extends string>(key: TKey): `${typeof BOM_LIFECYCLE_ARTIFACT_NAMESPACE}_${TKey}` {
  return `${BOM_LIFECYCLE_ARTIFACT_NAMESPACE}_${key}`
}

export const BOM_CASE_COORDINATION_TOOL_NAMES = [
  lifecycleArtifactName('complete_drawing_rule_trial'),
  lifecycleArtifactName('get_knowledge_setup'),
  lifecycleArtifactName('get_case_knowledge_scope'),
  lifecycleArtifactName('ensure_case_knowledge_scope'),
  lifecycleArtifactName('validate_case_knowledge_scope'),
  lifecycleArtifactName('create_case'),
  lifecycleArtifactName('get_case_summary'),
  lifecycleArtifactName('get_case_master_data_context'),
  lifecycleArtifactName('bind_case_master_data_context'),
  lifecycleArtifactName('reassign_case_master_data_context'),
  lifecycleArtifactName('get_case_feature_snapshot'),
  lifecycleArtifactName('submit_sop_work')
] as const

export const BOM_CASE_COORDINATION_INQUIRY_TOOL_NAMES = BOM_CASE_COORDINATION_TOOL_NAMES.filter((name) => (
  name !== lifecycleArtifactName('complete_drawing_rule_trial')
  && name !== lifecycleArtifactName('reassign_case_master_data_context')
))

const BOM_CASE_COORDINATION_SHARED_EXCLUDED_TOOL_NAMES = new Set<string>([
  lifecycleArtifactName('complete_drawing_rule_trial'),
  lifecycleArtifactName('create_case'),
  lifecycleArtifactName('bind_case_master_data_context'),
  lifecycleArtifactName('reassign_case_master_data_context')
])
export const BOM_CASE_COORDINATION_SHARED_TOOL_NAMES = BOM_CASE_COORDINATION_TOOL_NAMES.filter((name) => (
  !BOM_CASE_COORDINATION_SHARED_EXCLUDED_TOOL_NAMES.has(name)
))

const BOM_CASE_COORDINATION_ORCHESTRATOR_EXCLUDED_TOOL_NAMES = new Set<string>([
  lifecycleArtifactName('complete_drawing_rule_trial'),
  lifecycleArtifactName('ensure_case_knowledge_scope'),
  lifecycleArtifactName('validate_case_knowledge_scope'),
  lifecycleArtifactName('create_case'),
  lifecycleArtifactName('bind_case_master_data_context'),
  lifecycleArtifactName('reassign_case_master_data_context'),
  lifecycleArtifactName('submit_sop_work')
])
export const BOM_CASE_COORDINATION_ORCHESTRATOR_READ_TOOL_NAMES = BOM_CASE_COORDINATION_TOOL_NAMES.filter((name) => (
  !BOM_CASE_COORDINATION_ORCHESTRATOR_EXCLUDED_TOOL_NAMES.has(name)
))

export const BOM_CASE_COORDINATION_SOURCE_INTAKE_TOOL_NAMES = [
  lifecycleArtifactName('get_knowledge_setup'),
  lifecycleArtifactName('get_case_knowledge_scope'),
  lifecycleArtifactName('ensure_case_knowledge_scope'),
  lifecycleArtifactName('validate_case_knowledge_scope'),
  lifecycleArtifactName('create_case'),
  lifecycleArtifactName('get_case_summary'),
  lifecycleArtifactName('submit_sop_work')
] as const

export const BOM_CASE_COORDINATION_BOM_ENGINEERING_TOOL_NAMES = [
  lifecycleArtifactName('get_case_summary'),
  lifecycleArtifactName('get_case_master_data_context'),
  lifecycleArtifactName('bind_case_master_data_context'),
  lifecycleArtifactName('reassign_case_master_data_context'),
  lifecycleArtifactName('get_case_feature_snapshot'),
  lifecycleArtifactName('submit_sop_work')
] as const

export const BOM_PBOM_CONFIGURATION_TOOL_NAMES = [
  lifecycleArtifactName('list_pbom_library'),
  lifecycleArtifactName('get_pbom_match'),
  lifecycleArtifactName('get_pbom_facets'),
  lifecycleArtifactName('run_pbom_match'),
  lifecycleArtifactName('select_pbom_candidate'),
  lifecycleArtifactName('get_configuration_projection'),
  lifecycleArtifactName('review_configuration_difference')
] as const

export const BOM_ENGINEERING_TOOL_NAMES = [
  lifecycleArtifactName('upsert_bom_line'),
  lifecycleArtifactName('validate_technical_bom'),
  lifecycleArtifactName('lock_technical_bom'),
  lifecycleArtifactName('create_material_request'),
  lifecycleArtifactName('get_material_requests'),
  lifecycleArtifactName('search_formal_materials'),
  lifecycleArtifactName('submit_material_request'),
  lifecycleArtifactName('resolve_material_request'),
  lifecycleArtifactName('cancel_material_request')
  ,lifecycleArtifactName('create_substitution_policy_draft_from_case')
] as const

export const BOM_COMMERCIAL_TOOL_NAMES = [
  lifecycleArtifactName('get_quotation_workbench'),
  lifecycleArtifactName('list_material_price_lists'),
  lifecycleArtifactName('search_material_prices'),
  lifecycleArtifactName('create_costing_revision'),
  lifecycleArtifactName('validate_costing_revision'),
  lifecycleArtifactName('lock_costing_revision'),
  lifecycleArtifactName('create_quotation_from_costing'),
  lifecycleArtifactName('create_quotation'),
  lifecycleArtifactName('lock_quotation')
] as const

export const BOM_FULFILLMENT_TOOL_NAMES = [
  lifecycleArtifactName('get_fulfillment_workbench'),
  lifecycleArtifactName('prepare_contract'),
  lifecycleArtifactName('prepare_production')
] as const

/** Complete tool set contributed by the five lifecycle capability providers. */
export const BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES = [
  ...BOM_CASE_COORDINATION_TOOL_NAMES,
  ...BOM_PBOM_CONFIGURATION_TOOL_NAMES,
  ...BOM_ENGINEERING_TOOL_NAMES,
  ...BOM_COMMERCIAL_TOOL_NAMES,
  ...BOM_FULFILLMENT_TOOL_NAMES
] as const

export const BOM_REQUIREMENT_BASELINE_TOOL_NAMES = [
  lifecycleArtifactName('list_sources'),
  lifecycleArtifactName('list_requirements'),
  lifecycleArtifactName('get_requirement'),
  lifecycleArtifactName('register_source'),
  lifecycleArtifactName('sync_source_status'),
  lifecycleArtifactName('ensure_draft_baseline'),
  lifecycleArtifactName('start_requirement_extraction'),
  lifecycleArtifactName('start_requirement_supplement'),
  lifecycleArtifactName('get_requirement_extraction_contract'),
  lifecycleArtifactName('search_requirement_scope_evidence'),
  lifecycleArtifactName('search_requirement_source_evidence'),
  lifecycleArtifactName('upsert_requirement_observation'),
  lifecycleArtifactName('finalize_requirement_source'),
  lifecycleArtifactName('report_requirement_source_failure'),
  lifecycleArtifactName('resolve_requirement_candidates'),
  lifecycleArtifactName('get_requirement_extraction_diagnostics'),
  lifecycleArtifactName('get_requirement_supplement_diff'),
  lifecycleArtifactName('finalize_requirement_extraction'),
  lifecycleArtifactName('lock_baseline')
] as const

export const BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES = [
  lifecycleArtifactName('search_case_knowledge')
] as const

export const BOM_SALES_INQUIRY_TOOL_NAMES = [
  lifecycleArtifactName('create_sales_inquiry'),
  lifecycleArtifactName('get_sales_inquiry'),
  lifecycleArtifactName('update_sales_inquiry'),
  lifecycleArtifactName('upsert_inquiry_parameter'),
  lifecycleArtifactName('confirm_inquiry_parameters'),
  lifecycleArtifactName('classify_sales_inquiry'),
  lifecycleArtifactName('review_inquiry_deviation'),
  lifecycleArtifactName('complete_inquiry_technical_review'),
  lifecycleArtifactName('match_inquiry_pbom_candidates'),
  lifecycleArtifactName('select_inquiry_pbom_candidate'),
  lifecycleArtifactName('generate_inquiry_agreement'),
  lifecycleArtifactName('approve_inquiry_agreement'),
  lifecycleArtifactName('handoff_inquiry_to_bom'),
  lifecycleArtifactName('handoff_inquiry_to_ipd')
] as const

export const BOM_REQUIREMENT_BASELINE_COORDINATOR_TOOL_NAMES = [
  lifecycleArtifactName('list_sources'),
  lifecycleArtifactName('list_requirements'),
  lifecycleArtifactName('get_requirement'),
  lifecycleArtifactName('register_source'),
  lifecycleArtifactName('sync_source_status'),
  lifecycleArtifactName('ensure_draft_baseline'),
  lifecycleArtifactName('start_requirement_extraction'),
  lifecycleArtifactName('start_requirement_supplement'),
  lifecycleArtifactName('get_requirement_extraction_contract'),
  lifecycleArtifactName('resolve_requirement_candidates'),
  lifecycleArtifactName('get_requirement_extraction_diagnostics'),
  lifecycleArtifactName('get_requirement_supplement_diff'),
  lifecycleArtifactName('finalize_requirement_extraction'),
  lifecycleArtifactName('lock_baseline')
] as const

export const BOM_REQUIREMENT_BASELINE_SOURCE_INTAKE_TOOL_NAMES = [
  lifecycleArtifactName('list_sources'),
  lifecycleArtifactName('register_source'),
  lifecycleArtifactName('sync_source_status')
] as const

export const BOM_REQUIREMENT_EVIDENCE_RETRIEVAL_TOOL_NAMES = [
  lifecycleArtifactName('list_sources'),
  lifecycleArtifactName('list_requirements'),
  lifecycleArtifactName('get_requirement'),
  lifecycleArtifactName('get_requirement_extraction_contract'),
  lifecycleArtifactName('search_requirement_scope_evidence'),
  lifecycleArtifactName('search_requirement_source_evidence'),
  lifecycleArtifactName('upsert_requirement_observation'),
  lifecycleArtifactName('finalize_requirement_source'),
  lifecycleArtifactName('report_requirement_source_failure'),
  lifecycleArtifactName('get_requirement_extraction_diagnostics')
] as const

export const BOM_REQUIREMENT_BASELINE_MUTATION_TOOL_NAMES = [
  lifecycleArtifactName('register_source'),
  lifecycleArtifactName('sync_source_status'),
  lifecycleArtifactName('ensure_draft_baseline'),
  lifecycleArtifactName('start_requirement_extraction'),
  lifecycleArtifactName('start_requirement_supplement'),
  lifecycleArtifactName('search_requirement_scope_evidence'),
  lifecycleArtifactName('search_requirement_source_evidence'),
  lifecycleArtifactName('upsert_requirement_observation'),
  lifecycleArtifactName('finalize_requirement_source'),
  lifecycleArtifactName('report_requirement_source_failure'),
  lifecycleArtifactName('resolve_requirement_candidates'),
  lifecycleArtifactName('finalize_requirement_extraction'),
  lifecycleArtifactName('lock_baseline')
] as const

export const BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES = [
  'knowledge_governance_get_status',
  'knowledge_governance_initialize',
  'knowledge_governance_list_documents',
  'knowledge_governance_ensure_case_scope',
  'knowledge_governance_validate_case_scope',
  'knowledge_governance_move_document'
] as const

export const BOM_ONTOLOGY_SYNC_TOOL_NAMES = [
  'ontology_sync_get_status',
  'ontology_sync_publish_definition'
] as const

export const BOM_SUPER_BOM_TOOL_NAMES = [
  'super_bom_complete_drawing_rule_trial',
  'super_bom_list_source_documents',
  'super_bom_search_source_evidence',
  'super_bom_prepare_visual_review',
  'super_bom_report_source_failure',
  'super_bom_list_library',
  'super_bom_get_version_summary',
  'super_bom_list_items',
  'super_bom_create_family',
  'super_bom_update_family',
  'super_bom_create_draft',
  'super_bom_register_evidence',
  'super_bom_upsert_category',
  'super_bom_upsert_definition',
  'super_bom_upsert_assignment',
  'super_bom_upsert_object_class',
  'super_bom_upsert_component_role',
  'super_bom_upsert_binding',
  'super_bom_upsert_node',
  'super_bom_upsert_rule',
  'super_bom_remove_item',
  'super_bom_apply_yaml_manifest',
  'super_bom_validate_draft',
  'super_bom_publish_version',
  'super_bom_set_family_status',
  'super_bom_delete_draft'
] as const

export const BOM_PBOM_LIBRARY_TOOL_NAMES = [
  'pbom_library_mapping_review_context', 'pbom_library_confirm_component_mappings',
  'pbom_library_extraction_batch_context', 'pbom_library_submit_extraction_batch',
  'pbom_library_begin_document_import', 'pbom_library_read_import_sources', 'pbom_library_prepare_import_target',
  'pbom_library_write_import_nodes', 'pbom_library_write_import_features', 'pbom_library_validate_document_import', 'pbom_library_finalize_document_import', 'pbom_library_get_document_import',
  'pbom_library_extraction_context',
  'pbom_library_submit_extraction',
  'pbom_library_list',
  'pbom_library_get',
  'pbom_library_list_super_bom_versions',
  'pbom_library_synchronize',
  'pbom_library_rebuild_knowledge_index',
  'pbom_library_set_status'
] as const

export const BOM_MATERIAL_PRICE_TOOL_NAMES = [
  'material_price_list_tables',
  'material_price_search_entries',
  'material_price_create_simulated_table',
  'material_price_set_table_status'
] as const

export const BOM_COMPONENT_SUBSTITUTION_POLICY_TOOL_NAMES = [
  'component_substitution_list',
  'component_substitution_get',
  'component_substitution_create_draft',
  'component_substitution_update_draft',
  'component_substitution_preflight',
  'component_substitution_publish',
  'component_substitution_retire',
  'component_substitution_derive_draft'
] as const

export const BOM_OPERATIONS_ANALYTICS_TOOL_NAMES = [
  lifecycleArtifactName('operations_query_common_metrics'),
  lifecycleArtifactName('operations_get_dashboard'),
  lifecycleArtifactName('operations_metric_drilldown')
] as const

export const BOM_FEATURE_EVOLUTION_DRAFT_MIDDLEWARE_NAME = 'bom_lifecycle_feature_evolution_draft_middleware'
export const BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES = ['bom_lifecycle_feature_gap_context', 'bom_lifecycle_propose_feature_change'] as const

export const BOM_AGENT_TOOL_NAMES = [
  'material_catalog_read',
  ...BOM_FEATURE_EVOLUTION_DRAFT_TOOL_NAMES,
  ...DOCUMENT_AGENT_TOOL_NAMES,
  ...BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES,
  ...BOM_SALES_INQUIRY_TOOL_NAMES,
  ...BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES,
  ...BOM_REQUIREMENT_BASELINE_TOOL_NAMES,
  ...BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES,
  ...BOM_ONTOLOGY_SYNC_TOOL_NAMES,
  ...BOM_SUPER_BOM_TOOL_NAMES,
  ...BOM_PBOM_LIBRARY_TOOL_NAMES,
  ...BOM_MATERIAL_PRICE_TOOL_NAMES,
  ...BOM_COMPONENT_SUBSTITUTION_POLICY_TOOL_NAMES,
  ...BOM_OPERATIONS_ANALYTICS_TOOL_NAMES
] as const

export const BOM_KNOWLEDGE_GOVERNANCE_MUTATION_TOOL_NAMES = BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES.filter((name) => ![
  'knowledge_governance_get_status', 'knowledge_governance_list_documents'
].includes(name))
export const BOM_ONTOLOGY_SYNC_MUTATION_TOOL_NAMES = ['ontology_sync_publish_definition'] as const
export const BOM_SUPER_BOM_MUTATION_TOOL_NAMES = BOM_SUPER_BOM_TOOL_NAMES.filter((name) => ![
  'super_bom_complete_drawing_rule_trial',
  'super_bom_list_source_documents', 'super_bom_search_source_evidence', 'super_bom_prepare_visual_review',
  'super_bom_report_source_failure', 'super_bom_list_library', 'super_bom_get_version_summary',
  'super_bom_list_items', 'super_bom_validate_draft'
].includes(name))
export const BOM_PBOM_LIBRARY_MUTATION_TOOL_NAMES = [
  'pbom_library_submit_extraction_batch',
  'pbom_library_begin_document_import', 'pbom_library_prepare_import_target',
  'pbom_library_write_import_nodes', 'pbom_library_write_import_features', 'pbom_library_finalize_document_import',
  'pbom_library_submit_extraction', 'pbom_library_synchronize', 'pbom_library_rebuild_knowledge_index', 'pbom_library_set_status'
] as const
export const BOM_MATERIAL_PRICE_MUTATION_TOOL_NAMES = [
  'material_price_create_simulated_table', 'material_price_set_table_status'
] as const
export const BOM_COMPONENT_SUBSTITUTION_POLICY_MUTATION_TOOL_NAMES = BOM_COMPONENT_SUBSTITUTION_POLICY_TOOL_NAMES.filter((name) => ![
  'component_substitution_list', 'component_substitution_get', 'component_substitution_preflight'
].includes(name))

export const BOM_MASTER_DATA_FEATURES = [
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_ONTOLOGY_SYNC_FEATURE,
  BOM_SUPER_BOM_FEATURE,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_MATERIAL_PRICE_FEATURE, BOM_MATERIAL_CATALOG_FEATURE
  ,BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE
] as const

export const BOM_MASTER_DATA_MIDDLEWARE_NAMES = [
  BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME,
  BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME,
  BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_MIDDLEWARE_NAME,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_MATERIAL_PRICE_MIDDLEWARE_NAME
  ,BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME
] as const
