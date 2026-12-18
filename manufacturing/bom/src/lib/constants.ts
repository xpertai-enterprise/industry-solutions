import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import {
  BOM_ARTIFACT_NAMESPACE,
  bomArtifactCamelName,
  bomArtifactClassName,
  bomArtifactName,
  bomArtifactSlug
} from './artifact-names'

export * from './artifact-names'

/** Build a physical TypeORM table name through the platform SDK contract. */
export function bomArtifactTableName(tableKey: string) {
  if (typeof pluginArtifactTableName === 'function') {
    return pluginArtifactTableName(BOM_ARTIFACT_NAMESPACE, tableKey)
  }

  // A number of unit suites intentionally replace plugin-sdk with a minimal
  // runtime mock. Keep those mocks lightweight while enforcing the exact same
  // naming grammar as pluginArtifactTableName.
  const normalizedTableKey = tableKey.trim()
  if (!/^[a-z0-9_]+$/.test(normalizedTableKey)) {
    throw new Error('artifact table key must contain only lowercase letters, numbers, and underscores')
  }
  return `plugin_${BOM_ARTIFACT_NAMESPACE}_${normalizedTableKey}`
}

export const BOM_DOCUMENT_INTAKE_PLUGIN_NAME = `@xpert-ai/plugin-${BOM_ARTIFACT_NAMESPACE}` as const
export const BOM_DOCUMENT_INTAKE_PROVIDER_KEY = bomArtifactName('document_intake')
export const BOM_DRAWING_MATERIAL_PROVIDER_KEY = bomArtifactName('drawing_material')
export const BOM_QUICK_QUOTATION_PROVIDER_KEY = bomArtifactName('quick_quotation')
export const BOM_ONTOLOGY_MANAGEMENT_PROVIDER_KEY = bomArtifactName('ontology_management')
export const BOM_MATERIAL_GOVERNANCE_PROVIDER_KEY = bomArtifactName('material_governance')
export const BOM_DOCUMENT_INTAKE_VIEW_KEY = 'review'
export const BOM_PRODUCT_PROFILE_VIEW_KEY = 'profile'
export const BOM_PBOM_LIBRARY_VIEW_KEY = 'pbom-library'
export const BOM_TECHNICAL_NOTICE_VIEW_KEY = 'technical-notice'
export const BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY = 'config'
export const BOM_REFERENCE_LIBRARY_VIEW_KEY = 'reference-library'
export const BOM_DRAWING_MATERIAL_VIEW_KEY = 'drawing-material'
export const BOM_MATERIAL_PRICE_LIST_VIEW_KEY = 'material-price-list'
export const BOM_QUICK_QUOTATION_VIEW_KEY = 'quick-quotation'
export const BOM_SUPER_BOM_LIBRARY_VIEW_KEY = 'super-bom-library'
export const BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY = 'ontology-management'
export const BOM_MATERIAL_GOVERNANCE_VIEW_KEY = 'material-governance'
export const BOM_DOCUMENT_INTAKE_PUBLIC_VIEW_KEY = `${BOM_DOCUMENT_INTAKE_PROVIDER_KEY}__${BOM_DOCUMENT_INTAKE_VIEW_KEY}`
export const BOM_PRODUCT_PROFILE_PUBLIC_VIEW_KEY = `${BOM_DOCUMENT_INTAKE_PROVIDER_KEY}__${BOM_PRODUCT_PROFILE_VIEW_KEY}`
export const BOM_PBOM_LIBRARY_PUBLIC_VIEW_KEY = `${BOM_DOCUMENT_INTAKE_PROVIDER_KEY}__${BOM_PBOM_LIBRARY_VIEW_KEY}`
export const BOM_TECHNICAL_NOTICE_PUBLIC_VIEW_KEY = `${BOM_DOCUMENT_INTAKE_PROVIDER_KEY}__${BOM_TECHNICAL_NOTICE_VIEW_KEY}`
export const BOM_REFERENCE_LIBRARY_PUBLIC_VIEW_KEY = `${BOM_DOCUMENT_INTAKE_PROVIDER_KEY}__${BOM_REFERENCE_LIBRARY_VIEW_KEY}`
export const BOM_DRAWING_MATERIAL_PUBLIC_VIEW_KEY = `${BOM_DRAWING_MATERIAL_PROVIDER_KEY}__${BOM_DRAWING_MATERIAL_VIEW_KEY}`
export const BOM_MATERIAL_PRICE_LIST_PUBLIC_VIEW_KEY = `${BOM_DRAWING_MATERIAL_PROVIDER_KEY}__${BOM_MATERIAL_PRICE_LIST_VIEW_KEY}`
export const BOM_QUICK_QUOTATION_PUBLIC_VIEW_KEY = `${BOM_QUICK_QUOTATION_PROVIDER_KEY}__${BOM_QUICK_QUOTATION_VIEW_KEY}`
export const BOM_SUPER_BOM_LIBRARY_PUBLIC_VIEW_KEY = `${BOM_QUICK_QUOTATION_PROVIDER_KEY}__${BOM_SUPER_BOM_LIBRARY_VIEW_KEY}`
export const BOM_ONTOLOGY_MANAGEMENT_PUBLIC_VIEW_KEY = `${BOM_ONTOLOGY_MANAGEMENT_PROVIDER_KEY}__${BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY}`
export const BOM_MATERIAL_GOVERNANCE_PUBLIC_VIEW_KEY = `${BOM_MATERIAL_GOVERNANCE_PROVIDER_KEY}__${BOM_MATERIAL_GOVERNANCE_VIEW_KEY}`
export const BOM_DOCUMENT_INTAKE_REMOTE_ENTRY_KEY = bomArtifactSlug('review')
export const BOM_TECHNICAL_NOTICE_REMOTE_ENTRY_KEY = bomArtifactSlug('technical-notice')
export const BOM_DOCUMENT_INTAKE_CONFIG_REMOTE_ENTRY_KEY = bomArtifactSlug('config')
export const BOM_REFERENCE_LIBRARY_REMOTE_ENTRY_KEY = bomArtifactSlug('reference-library')
export const BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY = 'pbom-library'
// A remote entry is local to its already-namespaced View Provider. Keep this
// scoped key stable because it also names the packaged remote asset directory.
export const BOM_DRAWING_MATERIAL_REMOTE_ENTRY_KEY = 'drawing-material'
export const BOM_MATERIAL_PRICE_LIST_REMOTE_ENTRY_KEY = 'material-price-list'
export const BOM_QUICK_QUOTATION_REMOTE_ENTRY_KEY = 'quick-quotation'
export const BOM_SUPER_BOM_LIBRARY_REMOTE_ENTRY_KEY = 'super-bom-library'
export const BOM_ONTOLOGY_MANAGEMENT_REMOTE_ENTRY_KEY = 'ontology-management'
export const BOM_MATERIAL_GOVERNANCE_REMOTE_ENTRY_KEY = 'material-governance'
export const BOM_DOCUMENT_INTAKE_MATCHING_CONFIG_KEY = 'matching'
export const BOM_DOCUMENT_INTAKE_FEATURE = bomArtifactName('document_intake')
export const BOM_REFERENCE_LIBRARY_ADMIN_FEATURE = bomArtifactName('reference_library_admin')
export const BOM_REFERENCE_LIBRARY_USE_FEATURE = bomArtifactName('reference_library_use')
export const BOM_PRODUCT_PROFILE_ADMIN_FEATURE = bomArtifactName('product_profile_admin')
export const BOM_PRODUCT_PROFILE_USE_FEATURE = bomArtifactName('product_profile_use')
export const BOM_PBOM_LIBRARY_FEATURE = bomArtifactName('pbom_library')
export const BOM_TECHNICAL_NOTICE_FEATURE = bomArtifactName('technical_notice')
export const BOM_MATERIAL_MASTER_ADMIN_FEATURE = bomArtifactName('material_master_admin')
export const BOM_MATERIAL_ONTOLOGY_GOVERNANCE_FEATURE = bomArtifactName('material_ontology_governance')
export const BOM_ALGORITHM_CONFIG_ADMIN_FEATURE = bomArtifactName('algorithm_config_admin')
export const BOM_DRAWING_MATERIAL_FEATURE = bomArtifactName('drawing_material')
export const BOM_QUICK_QUOTATION_FEATURE = bomArtifactName('quick_quotation')
export const BOM_QUICK_QUOTATION_SOURCE_FEATURE = bomArtifactName('quick_quotation_source')
export const BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE = bomArtifactName('autonomous_quick_quotation')
export const BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE = bomArtifactName('autonomous_quick_quotation_source')
export const BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE = bomArtifactName('autonomous_drawing_material')
export const BOM_SUPER_BOM_LIBRARY_FEATURE = bomArtifactName('super_bom_library')
export const BOM_DOCUMENT_INTAKE_APP_KEY = bomArtifactSlug('document-intake')
export const BOM_DRAWING_LIBRARY_DOCUMENT_TYPE = bomArtifactSlug('drawing-library')
export const BOM_MATERIAL_MASTER_DOCUMENT_TYPE = bomArtifactSlug('material-master')
export const BOM_PRODUCT_PROFILE_DOCUMENT_TYPE = bomArtifactSlug('product-profile')
export const BOM_COMPONENT_SOURCE = bomArtifactSlug('component')
export const BOM_MATERIAL_ROOT_SOURCE = bomArtifactSlug('material-root')
export const BOM_REVIEW_WORKBENCH_CAPABILITY = bomArtifactSlug('review-workbench')
export const BOM_CHANGE_GOVERNANCE_CAPABILITY = bomArtifactSlug('change-governance')
export const BOM_CONTRACT_PRODUCT_MATCH_CAPABILITY = bomArtifactSlug('contract-product-match')
export const BOM_MATERIAL_ENGINEER_ASSISTANT_TEMPLATE_CAPABILITY = bomArtifactSlug(
  'material-engineer-assistant-template'
)
export const BOM_QUOTATION_ENGINEER_ASSISTANT_TEMPLATE_CAPABILITY = bomArtifactSlug(
  'quotation-engineer-assistant-template'
)
export const BOM_FULL_PROCESS_QUOTATION_ASSISTANT_TEMPLATE_CAPABILITY = bomArtifactSlug(
  'full-process-quotation-assistant-template'
)
export const BOM_MASTER_DATA_GOVERNANCE_ASSISTANT_TEMPLATE_CAPABILITY = bomArtifactSlug(
  'master-data-governance-assistant-template'
)
export const BOM_AUTONOMOUS_QUICK_QUOTATION_ASSISTANT_TEMPLATE_CAPABILITY = bomArtifactSlug(
  'autonomous-quick-quotation-assistant-template'
)
export const BOM_AUTONOMOUS_DRAWING_MATERIAL_ASSISTANT_TEMPLATE_CAPABILITY = bomArtifactSlug(
  'autonomous-drawing-material-assistant-template'
)
export const BOM_DOCUMENT_INTAKE_TEMPLATE_PROVIDER_NAME = bomArtifactCamelName('DocumentIntakeTemplates')
export const BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME = bomArtifactClassName('DocumentIntakeMiddleware')
export const BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME = bomArtifactClassName('ReviewWorkbenchMiddleware')
export const BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME = bomArtifactClassName('ReferenceLibraryAdminMiddleware')
export const BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME = bomArtifactClassName('ReferenceLibraryUseMiddleware')
export const BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME = bomArtifactClassName('ProductProfileAdminMiddleware')
export const BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME = bomArtifactClassName('ProductProfileUseMiddleware')
export const BOM_PBOM_LIBRARY_MIDDLEWARE_NAME = bomArtifactClassName('PbomLibraryMiddleware')
export const BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME = bomArtifactClassName('TechnicalNoticeMiddleware')
export const BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME = bomArtifactClassName('MaterialMasterAdminMiddleware')
export const BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME = bomArtifactClassName('MaterialOntologyGovernanceMiddleware')
export const BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME = bomArtifactClassName('AlgorithmConfigAdminMiddleware')
export const BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME = bomArtifactClassName('DrawingMaterialMiddleware')
export const BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME = bomArtifactClassName('SuperBomLibraryMiddleware')
export const BOM_QUICK_QUOTATION_MIDDLEWARE_NAME = bomArtifactClassName('QuickQuotationMiddleware')
export const BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME = bomArtifactClassName('QuickQuotationSourceMiddleware')
export const BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME = bomArtifactClassName(
  'AutonomousQuickQuotationMiddleware'
)
export const BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME = bomArtifactClassName(
  'AutonomousQuickQuotationSourceMiddleware'
)
export const BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME = bomArtifactClassName(
  'AutonomousDrawingMaterialMiddleware'
)
export const BOM_QUICK_QUOTATION_ONTOLOGY_TOOL_NAMES = [
  bomArtifactName('quick_quotation_query_ontology'),
  bomArtifactName('quick_quotation_get_ontology_neighborhood'),
  bomArtifactName('quick_quotation_find_similar_projects'),
  bomArtifactName('quick_quotation_publish_semantic_snapshot'),
  bomArtifactName('quick_quotation_check_semantic_quality')
] as const
export const BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES = [
  bomArtifactName('auto_quick_quotation_list_catalog'),
  bomArtifactName('auto_quick_quotation_get_project'),
  bomArtifactName('auto_quick_quotation_query_ontology'),
  bomArtifactName('auto_quick_quotation_get_ontology_neighborhood'),
  bomArtifactName('auto_quick_quotation_find_similar_projects'),
  bomArtifactName('auto_quick_quotation_create_project'),
  bomArtifactName('auto_quick_quotation_upload_source'),
  bomArtifactName('auto_quick_quotation_sync_sources'),
  bomArtifactName('auto_quick_quotation_upsert_fact'),
  bomArtifactName('auto_quick_quotation_review_fact'),
  bomArtifactName('auto_quick_quotation_accept_facts'),
  bomArtifactName('auto_quick_quotation_match_pbom_candidates'),
  bomArtifactName('auto_quick_quotation_select_pbom_candidate'),
  bomArtifactName('auto_quick_quotation_generate_technical_bom'),
  bomArtifactName('auto_quick_quotation_validate_technical_bom'),
  bomArtifactName('auto_quick_quotation_lock_technical_bom'),
  bomArtifactName('auto_quick_quotation_preview_costing'),
  bomArtifactName('auto_quick_quotation_create_costing'),
  bomArtifactName('auto_quick_quotation_lock_costing'),
  bomArtifactName('auto_quick_quotation_publish_semantic_snapshot'),
  bomArtifactName('auto_quick_quotation_check_semantic_quality'),
  bomArtifactName('auto_quick_quotation_create_quotation'),
  bomArtifactName('auto_quick_quotation_lock_quotation'),
  bomArtifactName('auto_quick_quotation_export_excel')
] as const
export const BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_TOOL_NAMES = [
  bomArtifactName('auto_quick_quotation_source_context'),
  bomArtifactName('auto_quick_quotation_classify_source'),
  bomArtifactName('auto_quick_quotation_save_source_observation'),
  bomArtifactName('auto_quick_quotation_finalize_source'),
  bomArtifactName('auto_quick_quotation_report_source_failure')
] as const
export const BOM_AUTONOMOUS_DRAWING_MATERIAL_TOOL_NAMES = [
  bomArtifactName('auto_drawing_material_submit'),
  bomArtifactName('auto_drawing_material_wait_request'),
  bomArtifactName('auto_drawing_material_profile_excel_preview'),
  bomArtifactName('auto_drawing_material_profile_excel_apply'),
  bomArtifactName('auto_drawing_material_get_request'),
  bomArtifactName('auto_drawing_material_get_run'),
  bomArtifactName('auto_drawing_material_prepare_page'),
  bomArtifactName('auto_drawing_material_skip'),
  bomArtifactName('auto_drawing_material_classify'),
  bomArtifactName('auto_drawing_material_save_observation'),
  bomArtifactName('auto_drawing_material_record_empty_crop'),
  bomArtifactName('auto_drawing_material_finalize'),
  bomArtifactName('auto_drawing_material_report_failure')
] as const
export const BOM_DRAWING_MATERIAL_TOOL_NAMES = [
  bomArtifactName('begin_drawing_extraction'),
  bomArtifactName('prepare_drawing_orientation_candidates'),
  bomArtifactName('set_drawing_page_orientation'),
  bomArtifactName('prepare_drawing_upright_artifacts'),
  bomArtifactName('skip_drawing_without_material_number'),
  bomArtifactName('classify_drawing_material'),
  bomArtifactName('upsert_drawing_attribute_observations'),
  bomArtifactName('record_drawing_crop_no_observations'),
  bomArtifactName('upsert_drawing_attribute_observation'),
  bomArtifactName('finalize_drawing_extraction'),
  bomArtifactName('report_drawing_extraction_failure')
] as const
export const BOM_CONTRACT_PROCESSING_TOOL_NAMES = [
  // Temporarily hidden while the BOM work-order parsing workflow is paused.
  // bomArtifactName('save_parsed_work_order'),
  bomArtifactName('upsert_parsed_contract'),
  bomArtifactName('upsert_contract_product_line'),
  bomArtifactName('finalize_parsed_contract'),
  bomArtifactName('match_contract_products'),
  bomArtifactName('save_contract_match_ai_review'),
  bomArtifactName('generate_contract_pbom'),
  bomArtifactName('report_contract_reparse_failure')
] as const
export const BOM_PRODUCT_PROFILE_ADMIN_TOOL_NAMES = [
  bomArtifactName('upsert_manual_product_profile'),
  bomArtifactName('update_product_profile_text_field')
] as const
export const BOM_PBOM_LIBRARY_TOOL_NAMES = [
  bomArtifactName('bind_imported_bom_to_super_bom_version'),
  bomArtifactName('update_imported_bom_profile'),
  bomArtifactName('upsert_imported_bom_profile_field'),
  bomArtifactName('upsert_imported_bom_profile_basic_attribute'),
  bomArtifactName('upsert_imported_bom_profile_component_row'),
  bomArtifactName('upsert_imported_bom_profile_component_fact'),
  bomArtifactName('finalize_imported_bom_profile'),
  bomArtifactName('index_imported_boms_to_knowledgebase')
] as const
export const BOM_SUPER_BOM_LIBRARY_TOOL_NAMES = [
  bomArtifactName('list_super_bom_families'),
  bomArtifactName('get_super_bom_version'),
  bomArtifactName('create_super_bom_family'),
  bomArtifactName('create_super_bom_draft'),
  bomArtifactName('update_super_bom_family'),
  bomArtifactName('set_super_bom_family_status'),
  bomArtifactName('upsert_super_bom_feature'),
  bomArtifactName('upsert_super_bom_feature_option'),
  bomArtifactName('upsert_super_bom_feature_binding'),
  bomArtifactName('upsert_super_bom_node'),
  bomArtifactName('upsert_super_bom_rule'),
  bomArtifactName('validate_super_bom_version'),
  bomArtifactName('publish_super_bom_version'),
  bomArtifactName('delete_super_bom_draft')
] as const
export const BOM_QUICK_QUOTATION_SOURCE_TOOL_NAMES = [
  bomArtifactName('get_quick_quotation_source_extraction_context'),
  bomArtifactName('upsert_quick_quotation_source_observations'),
  bomArtifactName('finalize_quick_quotation_source_extraction'),
  bomArtifactName('report_quick_quotation_source_extraction_failure')
] as const
export const BOM_GET_QUICK_QUOTE_PRICE_MATCH_CONTEXT_TOOL = bomArtifactName(
  'get_quick_quote_price_match_context'
)
export const BOM_SUBMIT_QUICK_QUOTE_PRICE_JUDGEMENT_TOOL = bomArtifactName(
  'submit_quick_quote_price_judgement'
)
export const BOM_QUICK_QUOTATION_PRICE_REVIEW_TOOL_NAMES = [
  BOM_GET_QUICK_QUOTE_PRICE_MATCH_CONTEXT_TOOL,
  BOM_SUBMIT_QUICK_QUOTE_PRICE_JUDGEMENT_TOOL
] as const
export const BOM_MATERIAL_MASTER_ADMIN_TOOL_NAMES = [
  bomArtifactName('upsert_material_master'),
  bomArtifactName('confirm_material_master_merge'),
  bomArtifactName('unmerge_material_master'),
  bomArtifactName('get_material_master_merge_group'),
  bomArtifactName('search_standard_material_masters'),
  bomArtifactName('find_similar_material_masters'),
  bomArtifactName('submit_material_master_similarity_recommendation'),
  bomArtifactName('reindex_material_masters_to_knowledgebase')
] as const
export const BOM_PRODUCT_PROFILE_USE_TOOL_NAMES = [bomArtifactName('get_product_profile_context')] as const
export const BOM_PRODUCT_PROFILE_TOOL_NAMES = [
  ...BOM_PRODUCT_PROFILE_ADMIN_TOOL_NAMES,
  ...BOM_PRODUCT_PROFILE_USE_TOOL_NAMES
] as const
export const BOM_REFERENCE_LIBRARY_ADMIN_TOOL_NAMES = [
  bomArtifactName('create_reference_package'),
  bomArtifactName('upsert_reference_source_document'),
  bomArtifactName('upsert_reference_requirement'),
  bomArtifactName('finalize_reference_package'),
  bomArtifactName('reindex_reference_package_to_knowledgebase'),
  bomArtifactName('report_reference_package_failure')
] as const
export const BOM_REFERENCE_LIBRARY_USE_TOOL_NAMES = [
  bomArtifactName('search_reference_requirements'),
  bomArtifactName('compare_contract_line_with_reference_package')
] as const
export const BOM_REFERENCE_LIBRARY_TOOL_NAMES = [
  ...BOM_REFERENCE_LIBRARY_ADMIN_TOOL_NAMES,
  ...BOM_REFERENCE_LIBRARY_USE_TOOL_NAMES
] as const
export const BOM_TECHNICAL_NOTICE_TOOL_NAMES = [
  bomArtifactName('search_imported_bom_roots'),
  bomArtifactName('bind_technical_notice_original_bom'),
  bomArtifactName('upsert_technical_notice'),
  bomArtifactName('upsert_technical_notice_change_line'),
  bomArtifactName('finalize_technical_notice_parse'),
  bomArtifactName('match_technical_notice_materials'),
  bomArtifactName('save_technical_notice_line_review'),
  bomArtifactName('report_technical_notice_parse_failure'),
  bomArtifactName('search_material_master')
] as const
export const BOM_DOCUMENT_INTAKE_MIDDLEWARE_TOOL_NAMES = [
  ...BOM_CONTRACT_PROCESSING_TOOL_NAMES,
  ...BOM_PRODUCT_PROFILE_TOOL_NAMES,
  ...BOM_PBOM_LIBRARY_TOOL_NAMES,
  ...BOM_SUPER_BOM_LIBRARY_TOOL_NAMES,
  ...BOM_REFERENCE_LIBRARY_TOOL_NAMES,
  ...BOM_MATERIAL_MASTER_ADMIN_TOOL_NAMES,
  ...BOM_TECHNICAL_NOTICE_TOOL_NAMES
] as const
export const AGENT_WORKBENCH_MAIN_SLOT = 'agent.workbench.main'
export const AGENT_WORKBENCH_FIXED_SLOT = 'agent.workbench.fixed'

export const BOM_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256" fill="none">
  <title>BOM clipboard icon</title>
  <desc>Scalable icon with BOM as the core visual element.</desc>
  <rect width="256" height="256" rx="36" fill="transparent"/>

  <!-- Clipboard body -->
  <rect x="52" y="40" width="152" height="184" rx="18" fill="#FFFFFF" stroke="#0D4A8B" stroke-width="8"/>

  <!-- Clipboard clip -->
  <path d="M96 32C96 22.0589 104.059 14 114 14H142C151.941 14 160 22.0589 160 32V40H178C184.627 40 190 45.3726 190 52V68C190 74.6274 184.627 80 178 80H78C71.3726 80 66 74.6274 66 68V52C66 45.3726 71.3726 40 78 40H96V32Z" fill="#D9DEE8"/>
  <circle cx="128" cy="40" r="8" fill="#0D4A8B"/>

  <!-- BOM core text -->
  <text x="128" y="136" text-anchor="middle" font-size="58" font-weight="800" font-family="Arial, Helvetica, sans-serif" fill="#0D4A8B" letter-spacing="1">BOM</text>

  <!-- Minimal checklist accent -->
  <rect x="78" y="160" width="22" height="22" rx="3" stroke="#41A8F5" stroke-width="4"/>
  <path d="M84 171L90.5 177L104 163.5" stroke="#41A8F5" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="114" y="166" width="58" height="8" rx="4" fill="#D9DEE8"/>

  <rect x="78" y="192" width="22" height="22" rx="3" stroke="#41A8F5" stroke-width="4"/>
  <path d="M84 203L90.5 209L104 195.5" stroke="#41A8F5" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="114" y="198" width="58" height="8" rx="4" fill="#D9DEE8"/>
</svg>`
