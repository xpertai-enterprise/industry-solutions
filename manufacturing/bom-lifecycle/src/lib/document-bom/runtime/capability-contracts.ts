import { SOURCE_SCAN_WORKFLOW_KEY } from '../workflow-keys'
export const DOCUMENT_CONFLICT_RESEARCH_TOOLS = ['bom_lifecycle_document_conflict_read', 'bom_lifecycle_document_conflict_search', 'bom_lifecycle_document_conflict_visual', 'bom_lifecycle_document_save_conflict_research'] as const
import { DOCUMENT_EVIDENCE_AGENT_TOOL, DOCUMENT_EVIDENCE_OWNED_TOOLS } from './evidence-groups'
import type { DocumentActionKey } from './actions'

export const DOCUMENT_BOM_INTAKE_FEATURE = 'bom_lifecycle.document_intake'
export const DOCUMENT_BOM_ENGINEERING_FEATURE = 'bom_lifecycle.document_engineering'
export const DOCUMENT_INTAKE_MIDDLEWARE = 'bom_lifecycle_document_intake_middleware'
export const DOCUMENT_ENGINEERING_MIDDLEWARE = 'bom_lifecycle_document_engineering_middleware'
export const DOCUMENT_READ_TOOLS = ['bom_lifecycle_document_context', 'bom_lifecycle_document_read_source', 'bom_lifecycle_document_reference_tree']
export const DOCUMENT_STAGE_ACTIONS: Record<string, readonly DocumentActionKey[]> = {
  'document-products': ['upsert_product'], 'product-features': ['prepare_feature_extraction', 'put_requirement_gap', 'put_features', 'put_feature', 'put_feature_conflict', 'put_change_intent', 'review_source_chunk', 'apply_conflict_experience', 'finish_extraction'],
  'product-feature-conflict': ['submit_conflict_analysis'],
  'product-feature-investigation': ['submit_feature_investigation'],
  'product-pbom-match': ['match_pbom'], 'product-change-review': ['search_component_materials', 'put_component_change', 'put_change_intent', 'compile_plan'],
  'product-material-resolution': ['resolve_material'], 'product-bom-lock': ['validate_bom']
}
export const documentToolName = (key: DocumentActionKey) => key === 'upsert_product' ? 'bom_lifecycle_upsert_case_product' : `bom_lifecycle_document_${key}`

export const DOCUMENT_AGENT_TOOL_NAMES = [
  ...DOCUMENT_EVIDENCE_OWNED_TOOLS,
  ...DOCUMENT_CONFLICT_RESEARCH_TOOLS,
  'bom_lifecycle_document_submit_feature_investigation',
  'bom_lifecycle_document_plan_evidence',
  'bom_lifecycle_document_requirement_scan',
  'bom_lifecycle_document_apply_evidence',
  'bom_lifecycle_document_context',
  'bom_lifecycle_document_read_source',
  'bom_lifecycle_document_reference_tree',
  'bom_lifecycle_document_check_products',
  'bom_lifecycle_upsert_case_product',
  'bom_lifecycle_upsert_case_products',
  'bom_lifecycle_document_save_product_rows',
  'bom_lifecycle_document_query_conflict_experiences',
  'bom_lifecycle_document_review_source_chunk',
  'bom_lifecycle_document_submit_conflict_analysis',
  'bom_lifecycle_document_apply_conflict_experience',
  'bom_lifecycle_document_put_feature',
  'bom_lifecycle_document_put_features',
  'bom_lifecycle_document_put_feature_conflict',
  'bom_lifecycle_document_put_requirement_gap',
  'bom_lifecycle_document_put_change_intent',
  'bom_lifecycle_document_finish_extraction',
  'bom_lifecycle_document_match_pbom',
  'bom_lifecycle_document_search_component_materials',
  'bom_lifecycle_document_put_component_change',
  'bom_lifecycle_document_put_component_changes',
  'bom_lifecycle_document_compile_plan',
  'bom_lifecycle_document_resolve_material',
  'bom_lifecycle_document_validate_bom',
] as const

export function documentStageToolNames(nodeKey: string, workflowKey?: string | null): string[] {
  if (nodeKey === 'product-features' && workflowKey === SOURCE_SCAN_WORKFLOW_KEY) {
    return ['bom_lifecycle_document_context', 'bom_lifecycle_document_read_source', 'bom_lifecycle_document_requirement_scan',
      documentToolName('put_requirement_gap'), documentToolName('put_change_intent'), documentToolName('review_source_chunk'), documentToolName('finish_extraction')]
  }
  if (nodeKey === 'product-feature-investigation') return ['bom_lifecycle_document_context', 'bom_lifecycle_document_plan_evidence', ...DOCUMENT_CONFLICT_RESEARCH_TOOLS.filter(name => name !== 'bom_lifecycle_document_save_conflict_research'), 'knowledge_document_view_images', 'bom_lifecycle_document_submit_feature_investigation']
  const actions = DOCUMENT_STAGE_ACTIONS[nodeKey]
  if (!actions) return []
  return ['bom_lifecycle_document_context', 'bom_lifecycle_document_read_source',
    ...(nodeKey === 'document-products' ? ['bom_lifecycle_document_check_products', 'bom_lifecycle_document_save_product_rows', 'bom_lifecycle_upsert_case_products'] : ['bom_lifecycle_document_reference_tree']),
    ...(['product-features', 'product-feature-conflict'].includes(nodeKey) ? ['bom_lifecycle_document_query_conflict_experiences'] : []),
    ...(nodeKey === 'product-feature-conflict' ? ['bom_lifecycle_document_plan_evidence', ...DOCUMENT_CONFLICT_RESEARCH_TOOLS, 'knowledge_document_view_images'] : []),
    ...(nodeKey === 'product-features' ? ['bom_lifecycle_document_plan_evidence', 'bom_lifecycle_document_requirement_scan', 'bom_lifecycle_document_apply_evidence', DOCUMENT_EVIDENCE_AGENT_TOOL] : []),
    ...(nodeKey === 'product-change-review' ? ['bom_lifecycle_document_put_component_changes'] : []),
    ...actions.filter(action => action !== 'prepare_feature_extraction').map(documentToolName)]
}
