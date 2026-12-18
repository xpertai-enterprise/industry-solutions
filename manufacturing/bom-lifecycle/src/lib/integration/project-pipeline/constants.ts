export const BOM_PIPELINE_PROVIDER = 'bom_lifecycle.pipeline@1'
export const BOM_PIPELINE_SUBJECT = 'bom_lifecycle.case@1'
export const BOM_PIPELINE_RUN_NODE = 'bom_lifecycle.run_node@1'
export const BOM_PIPELINE_EVIDENCE = 'bom_lifecycle.artifact@1'
export const BOM_PIPELINE_FEATURE_TASK = 'bom_lifecycle.analyze_feature_target@1'

export function documentExecutionOwner(nodeKey: string) {
  return nodeKey === 'product-feature-conflict' || nodeKey === 'product-feature-investigation' ? 'product-features' : nodeKey
}
