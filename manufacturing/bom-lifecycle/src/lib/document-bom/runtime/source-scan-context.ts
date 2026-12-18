import type { StudioRuntime } from './ui-contracts'

/** Scanning needs product scope and known meanings, not full enum catalogs or model definitions. */
export function sourceScanContext(runtime: StudioRuntime, productId: string) {
  const product = runtime.products.find(p => p.id === productId)
  if (!product) throw new Error('Product does not belong to this scan task')
  return {
    productsConfirmed: runtime.productsConfirmed,
    product: { id: product.id, revision: product.revision, contextId: product.artifacts.context,
      identity: { lineNo: product.input.lineNo, name: product.input.name, model: product.input.model, equipmentTag: product.input.equipmentTag },
      sourceReferences: [...new Map(product.input.sourceReferences.map(({ sourceId, sourceRevision }) => [`${sourceId}:${sourceRevision}`, { sourceId, sourceRevision }])).values()],
      fields: product.featureContract.map(f => ({ key: f.key, name: f.name, ownerKind: f.ownerKind, ownerRef: f.ownerRef })),
      observations: product.observations.map(o => ({ featureKey: o.featureKey, value: o.value, unit: o.unit })) },
    requirements: runtime.evolution.gaps.filter(g => g.productLineId === productId).map(g => ({ id: g.id, label: g.input.label, category: g.input.category, value: g.input.value, status: g.status })),
    coverage: runtime.coverage.find(c => c.productLineId === productId),
    nextAction: 'Call document_requirement_scan. It returns bounded source text with writable references for the same chunks. Do not fill all fields during this scan. Preserve every applicable requirement not fully expressed by the current fields and observations; uncertain mapping remains a requirement for review.'
  }
}
