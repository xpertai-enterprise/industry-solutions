import { createDocumentBomPreview } from './preview'
import { resolveEvidenceLocation } from './source-preview'
import type { DocumentBomKind, StudioEvidence } from './contracts'

describe('Studio source evidence locations', () => {
  for (const kind of ['contract', 'sales_order', 'technical_notice'] satisfies DocumentBomKind[]) {
    for (const locale of ['zh_Hans', 'en_US'] as const) it(`${kind} resolves every cited feature inside its own file, page and paragraph (${locale})`, () => {
      const snapshot = createDocumentBomPreview(kind)
      for (const product of snapshot.products) for (const feature of product.features) {
        const result = resolveEvidenceLocation(snapshot.sources, feature.evidence, (value) => value[locale])
        if (feature.status === 'missing') { expect(result).toEqual({ status: 'unavailable', reason: 'anchor_missing' }); continue }
        expect(result.status).toBe('located')
        if (result.status !== 'located') throw new Error('Expected located evidence')
        expect(result.block.id).toBe(`${product.id}-${feature.key}`)
        expect(result.block.text[locale].slice(result.start, result.end)).toBe(feature.evidence.anchor?.quote[locale])
        expect(result.source.id).toBe(['cooling', 'protection'].includes(feature.key) ? 'source-002' : 'source-001')
      }
    })
  }
  it('does not fall back to another file, page, paragraph or changed quote', () => {
    const snapshot = createDocumentBomPreview('contract')
    const evidence = snapshot.products[0].features[0].evidence
    const resolve = (value: StudioEvidence) => resolveEvidenceLocation(snapshot.sources, value, (text) => text.en_US)
    expect(resolve({ ...evidence, sourceId: 'unknown' })).toEqual({ status: 'unavailable', reason: 'source_missing' })
    expect(resolve({ ...evidence, page: 100 })).toEqual({ status: 'unavailable', reason: 'page_missing' })
    expect(resolve({ ...evidence, anchor: { blockId: 'other-product', quote: evidence.excerpt } })).toEqual({ status: 'unavailable', reason: 'block_missing' })
    expect(resolve({ ...evidence, anchor: { blockId: evidence.anchor!.blockId, quote: { en_US: 'not in the source', zh_Hans: '不存在的引用' } } })).toEqual({ status: 'unavailable', reason: 'quote_mismatch' })
  })
})
