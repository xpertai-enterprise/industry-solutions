import { DomainRuleViolation } from '../../domain/errors'
import type { StudioRuntime } from './ui-contracts'

/** Shared by execution and its public action descriptor; start still rechecks under the Case lock. */
export function assertDocumentExecutionReady(
  input: { nodeKey: string; productLineId?: string; featureKey?: string },
  document: { productsConfirmed: boolean },
  runtime: Pick<StudioRuntime, 'products' | 'sources'>,
  hasRequirementGap = false
) {
  const product = runtime.products.find(item => item.id === input.productLineId)
  if (input.nodeKey === 'document-products') {
    if (input.productLineId || document.productsConfirmed)
      throw new DomainRuleViolation('product_manifest_frozen', 'Product identification is only available before confirming the manifest')
    if (!runtime.sources.length || runtime.sources.some(item => !['recognized', 'reviewed'].includes(item.status)))
      throw new DomainRuleViolation('sources_not_ready', 'Wait for all source documents to be readable')
    return
  }
  if (!product || !document.productsConfirmed)
    throw new DomainRuleViolation('confirmed_product_required', 'Select a confirmed product')
  if (['locked', 'reused'].includes(product.phase))
    throw new DomainRuleViolation('product_result_immutable', 'This product has a completed result')
  const allowed: Record<string, boolean> = {
    'product-feature-investigation': Boolean(product.artifacts.context && (hasRequirementGap || product.featureContract.some(f => f.key === input.featureKey))),
    'product-feature-conflict': Boolean(input.featureKey && product.artifacts.context && new Set(product.observations.filter(o => o.featureKey === input.featureKey).map(o => JSON.stringify(o.value))).size > 1),
    'product-features': Boolean(product.artifacts.context) && product.phase === 'features_draft',
    'product-pbom-match': product.phase === 'features_confirmed',
    'product-change-review': ['matched', 'plan_draft'].includes(product.phase),
    'product-material-resolution': product.phase === 'bom_draft' && product.materialRequests.some(item => item.status !== 'coded'),
    'product-bom-lock': ['bom_draft', 'validated'].includes(product.phase)
  }
  if (!allowed[input.nodeKey]) throw new DomainRuleViolation('document_node_not_ready', 'Complete this node prerequisites first')
}
