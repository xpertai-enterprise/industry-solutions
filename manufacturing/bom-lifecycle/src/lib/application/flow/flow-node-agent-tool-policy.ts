import {
  BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES,
  BOM_COMMERCIAL_TOOL_NAMES,
  BOM_ENGINEERING_TOOL_NAMES,
  BOM_FULFILLMENT_TOOL_NAMES,
  BOM_REQUIREMENT_BASELINE_TOOL_NAMES,
  BOM_SALES_INQUIRY_TOOL_NAMES,
  lifecycleArtifactName
} from '../../constants'

const caseSummary = lifecycleArtifactName('get_case_summary')
const caseFeatureSnapshot = lifecycleArtifactName('get_case_feature_snapshot')
// These are existing graph-owned tools, not additional role or domain permissions.
const requirementEvidenceTools = ['requirement-evidence-specialist', 'knowledge_document_view_images']

/**
 * Positive Agent-tool allowlist for each executable flow node. A missing or
 * empty entry means the node is deterministic or human-operated and must not
 * start an Assistant task.
 */
export const FLOW_NODE_AGENT_TOOL_NAMES: Readonly<Record<string, readonly string[]>> = {
  'sales-inquiry-intake': salesInquiryTools('get_sales_inquiry', 'update_sales_inquiry'),
  'sales-inquiry-parameters': salesInquiryTools('get_sales_inquiry', 'upsert_inquiry_parameter', 'confirm_inquiry_parameters'),
  'sales-inquiry-source-package': sourceIntakeTools(),
  'sales-inquiry-classification': salesInquiryTools('get_sales_inquiry', 'classify_sales_inquiry'),
  'sales-inquiry-technical-review': salesInquiryTools('get_sales_inquiry', 'review_inquiry_deviation', 'complete_inquiry_technical_review'),
  'sales-inquiry-pbom-selection': salesInquiryTools('get_sales_inquiry', 'match_inquiry_pbom_candidates'),
  'sales-inquiry-agreement': salesInquiryTools('get_sales_inquiry', 'generate_inquiry_agreement'),
  'sales-inquiry-bom-handoff': salesInquiryTools('get_sales_inquiry', 'handoff_inquiry_to_bom'),
  'sales-inquiry-ipd-handoff': salesInquiryTools('get_sales_inquiry', 'handoff_inquiry_to_ipd'),
  'source-package': sourceIntakeTools(),
  'master-data-context': unique([
    caseSummary,
    lifecycleArtifactName('get_case_master_data_context'),
    lifecycleArtifactName('bind_case_master_data_context'),
    lifecycleArtifactName('reassign_case_master_data_context'),
    caseFeatureSnapshot
  ]),
  'requirement-baseline': unique([
    caseSummary,
    ...requirementEvidenceTools,
    ...BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES,
    ...BOM_REQUIREMENT_BASELINE_TOOL_NAMES
  ]),
  'pbom-selection': unique([
    caseSummary,
    caseFeatureSnapshot,
    lifecycleArtifactName('list_pbom_library'),
    lifecycleArtifactName('get_pbom_match'),
    lifecycleArtifactName('get_pbom_facets'),
    lifecycleArtifactName('run_pbom_match')
  ]),
  'configuration-difference': unique([
    caseSummary,
    lifecycleArtifactName('get_pbom_match'),
    lifecycleArtifactName('get_configuration_projection'),
    lifecycleArtifactName('review_configuration_difference')
  ]),
  'technical-bom-draft': [],
  'new-material': unique([caseSummary, ...BOM_ENGINEERING_TOOL_NAMES.filter((name) => name.includes('material'))]),
  'technical-bom-lock': unique([
    caseSummary,
    lifecycleArtifactName('validate_technical_bom'),
    lifecycleArtifactName('lock_technical_bom')
  ]),
  quotation: unique([caseSummary, ...BOM_COMMERCIAL_TOOL_NAMES]),
  contract: unique([caseSummary, BOM_FULFILLMENT_TOOL_NAMES[0], lifecycleArtifactName('prepare_contract')]),
  'production-release': unique([caseSummary, BOM_FULFILLMENT_TOOL_NAMES[0], lifecycleArtifactName('prepare_production')]),
  'technical-notice': []
}

/** Returns the immutable Agent-tool contract for one flow node. */
export function flowNodeAgentToolNames(nodeKey: string): readonly string[] {
  return FLOW_NODE_AGENT_TOOL_NAMES[nodeKey] ?? []
}

/** Returns whether a flow node may create an Assistant task. */
export function flowNodeSupportsAgentExecution(nodeKey: string): boolean {
  return flowNodeAgentToolNames(nodeKey).length > 0
}

function sourceIntakeTools() {
  return unique([
    caseSummary,
    lifecycleArtifactName('get_case_knowledge_scope'),
    lifecycleArtifactName('ensure_case_knowledge_scope'),
    lifecycleArtifactName('validate_case_knowledge_scope'),
    lifecycleArtifactName('list_sources'),
    lifecycleArtifactName('register_source'),
    lifecycleArtifactName('sync_source_status'),
    ...BOM_CASE_KNOWLEDGE_RETRIEVAL_TOOL_NAMES
  ])
}

function salesInquiryTools(...keys: string[]) {
  const allowed = new Set(keys.map(lifecycleArtifactName))
  return unique([caseSummary, ...BOM_SALES_INQUIRY_TOOL_NAMES.filter((name) => allowed.has(name))])
}

function unique(values: readonly string[]) {
  return [...new Set(values)]
}
