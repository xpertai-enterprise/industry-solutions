import { assertProductEvidenceScope } from './product-evidence-scope'
import type { DocumentProductInput, DocumentEvidence } from './contracts'
import { slimClauseRefs } from './evidence-refs'

it('rejects another prose product line even when both lines share the same material model', () => {
  const lines = ['行3：轮端总装 AUTO-ADD，前端轴承内径10 mm。', '行4：轮端总装 AUTO-ADD，前端轴承内径12 mm。']
  const source = { id: 'source', revision: 'r1', chunks: [{ id: 'chunk', text: lines.join('\n') }] }
  const ref = (quote: string): DocumentEvidence => ({ sourceId: 'source', sourceRevision: 'r1', chunkId: 'chunk', quote,
    productScope: { kind: 'clause', scopeChunkId: 'chunk', scopeQuote: quote, applicability: 'product', rationale: '该行产品要求' } })
  const product = { lineNo: '3', name: '轮端总装', model: 'AUTO-ADD', orderQuantity: 5, unit: 'SET', sourceReferences: [ref(lines[0])] } as DocumentProductInput
  expect(() => assertProductEvidenceScope(product, ref(lines[1]), source)).toThrow('different product line')
  const valid = ref(lines[0])
  expect(() => assertProductEvidenceScope(product, valid, source)).not.toThrow()
  expect(valid.clauseRecord?.scopeAssessment).toBe('supported')
  expect(slimClauseRefs(source, 120, '3').map(r => r.preview)).toEqual([lines[0]])
  expect(slimClauseRefs({ ...source, chunks: [{ id: 'chunk', text: '所有产品的公共要求\n' + lines.join('\n') }] }, 120, '3').map(r => r.preview)).toEqual(['所有产品的公共要求', lines[0]])
})
