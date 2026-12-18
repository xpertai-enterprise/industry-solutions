import { findDocumentMatches } from './document-search'
import { createDocumentBomPreview } from './preview'
import { resolveEvidenceLocation } from './source-preview'

describe('document keyword search and product source evidence', () => {
  it('finds every occurrence across pages and preserves original text offsets', () => {
    const text = 'AUTO- MOTOR 150 kW; auto-motor 75 kW'
    const matches = findDocumentMatches([{ id: 'page-1', text }, { id: 'page-2', text: 'ＡＵＴＯ－ＭＯＴＯＲ' }], 'auto-motor')
    expect(matches).toHaveLength(3)
    expect(text.slice(matches[0].start, matches[0].end)).toBe('AUTO- MOTOR')
    expect(matches[2].segmentId).toBe('page-2')
  })
  it('treats punctuation literally, supports repeated matches and blank input', () => {
    expect(findDocumentMatches([{ id: 'one', text: 'IP67 IP67 IP54' }], 'IP67')).toHaveLength(2)
    expect(findDocumentMatches([{ id: 'one', text: 'IP67' }], 'IP.*')).toEqual([])
    expect(findDocumentMatches([{ id: 'one', text: 'IP67' }], ' \n ')).toEqual([])
    expect(findDocumentMatches([{ id: 'one', text: 'IP67 '.repeat(150) }], 'IP67')).toHaveLength(150)
  })
  it.each(['contract', 'sales_order', 'technical_notice'] as const)('%s product names resolve their own source block without crossing products', (kind) => {
    const snapshot = createDocumentBomPreview(kind)
    for (const product of snapshot.products) {
      const evidence = product.sourceEvidence[0]
      const location = resolveEvidenceLocation(snapshot.sources, evidence, (value) => value.zh_Hans)
      expect(location.status).toBe('located')
      if (location.status === 'located') expect(location.block.id).toBe(`${product.id}-identity`)
      expect(evidence.anchor?.quote.zh_Hans).toContain(product.model)
    }
  })
})
