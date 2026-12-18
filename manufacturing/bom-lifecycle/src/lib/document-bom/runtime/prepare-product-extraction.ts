import { DomainRuleViolation } from '../../domain/errors'
import { autoProductRows, sourceProductRows, type RowSource } from './product-source-rows'
import { DocumentBomStore, documentHash, documentPayload, requireDocumentProduct } from './document-bom.store'
import type { DocumentActor } from './contracts'

/** Cache a uniquely located row when possible. Ambiguous layout never blocks extraction or erases observations. */
export async function prepareProductExtraction(store: DocumentBomStore, actor: DocumentActor, revision: number, sources: RowSource[]) {
  const execution = actor.execution!
  return store.mutate(actor, 'prepare_feature_extraction', { caseId: execution.caseId, productLineId: execution.productLineId,
    expectedRevision: revision, operationId: documentHash({ prepare: execution.operationId, revision }) }, async tx => {
    const product = requireDocumentProduct(tx)
    if (product.phase !== 'features_draft') throw new DomainRuleViolation('product_extraction_not_writable', 'Reopen this product before preparing extraction')
    const ownSources = sources.filter(s => product.input.sourceReferences.some(r => r.sourceId === s.id))
    if (product.input.sourceReferences.some(r => !ownSources.some(s => s.id === r.sourceId && s.revision === r.sourceRevision))) throw new DomainRuleViolation('source_revision_stale', 'Refresh the product source binding before preparing extraction')
    // A new run must reach finish_extraction; preserve observations and scan records for resumption.
    product.extractionComplete = false
    const available = ownSources.flatMap(sourceProductRows)
    const existing = product.input.rawExtraction
    const current = existing?.rows.every(r => available.some(a => a.rowId === r.rowId)) ? existing : undefined
    const raw = current ?? autoProductRows(ownSources, product.input)
    if (current) return { status: 'product_scope_current' }
    if (!raw && !existing) return { status: 'product_row_warning' }
    const artifact = await store.artifact(tx, 'source_coverage', documentPayload({ type: 'product_scope_repair', previousRawExtraction: existing ?? null,
      rowIds: raw?.rows.map(r => r.rowId) ?? [], policy: 'warn', operationId: execution.operationId }))
    product.input = { ...product.input, rawExtraction: raw }
    return { artifactId: artifact.id, status: raw ? 'product_rows_cached' : 'product_row_warning' }
  })
}
