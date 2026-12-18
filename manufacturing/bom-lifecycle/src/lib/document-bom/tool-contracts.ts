import { DOCUMENT_READ_TOOLS, DOCUMENT_STAGE_ACTIONS, documentToolName } from './runtime/capability-contracts'
import { DOCUMENT_ACTION_SCHEMAS } from './runtime/actions'

/** Live capability contracts. The middleware implementation and execution policy share these lists. */
export const DOCUMENT_BOM_ENGINEERING_TOOLS: Array<{ name: string; input: (typeof DOCUMENT_ACTION_SCHEMAS)[keyof typeof DOCUMENT_ACTION_SCHEMAS] }> = Object.entries(DOCUMENT_ACTION_SCHEMAS)
  .filter(([key]) => key !== 'prepare_feature_extraction' && Object.values(DOCUMENT_STAGE_ACTIONS).some((actions) => actions.some((action) => action === key)))
  .map(([key, input]) => ({ name: documentToolName(key as keyof typeof DOCUMENT_ACTION_SCHEMAS), input }))

export const DOCUMENT_BOM_NODE_TOOLS: Record<string, readonly string[]> = Object.fromEntries(
  ['document-intake', 'document-products', 'product-features', 'product-pbom-match', 'product-change-review', 'product-bom-draft', 'product-material-resolution', 'product-bom-lock']
    .map((node) => [node, [...DOCUMENT_READ_TOOLS, ...(DOCUMENT_STAGE_ACTIONS[node] ?? []).filter(action => action !== 'prepare_feature_extraction').map(documentToolName)]])
)
export const DOCUMENT_BOM_HUMAN_ACTIONS = ['upload_source', 'confirm_products', 'confirm_features', 'approve_change_plan', 'confirm_reuse', 'lock_bom', 'reopen_product'] as const
