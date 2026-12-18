import { evidenceRefs, resolveEvidenceRefs } from './evidence-refs'
import { expandExtractionInput, agentRequirementGapSchema } from './agent-extraction-inputs'
import { sourceProductRows } from './product-source-rows'

const source = { id: '10000000-0000-4000-8000-000000000001', revision: 'r1', chunks: [{ id: 'c1', page: 2,
  text: '| 序号 | 型号 | 功率 |\n| 1 | EV-A | 120 |\n| 2 | EV-B | 180 |\nAll products: coating "blue"; path C:\\motor\\paint; 中文“色号”\n通用条款：适用于所有产品。' }] }
const rows = sourceProductRows(source)

it('round trips quotes, backslashes and Unicode through IDs without retyping source prose', () => {
  const refs = evidenceRefs([source], [rows[0]])
  const clause = refs.find(ref => ref.text.startsWith('All products'))!
  const gap = { label: '外观颜色', category: 'business_info', value: 'blue', evidence: [{ refId: clause.refId, applicability: 'all_products' }] }
  const wire = JSON.parse(JSON.stringify(gap))
  expect(agentRequirementGapSchema.safeParse(wire).success).toBe(true)
  expect(JSON.stringify(wire)).not.toContain('sourceRevision')
  const expanded = expandExtractionInput('put_requirement_gap', { gap: wire }, [source], [rows[0]]) as { gap: { evidence: ReturnType<typeof resolveEvidenceRefs>; explanation: string } }
  expect(expanded.gap.evidence[0]).toMatchObject({ sourceId: source.id, sourceRevision: 'r1', chunkId: 'c1', page: 2, quote: clause.text })
  expect(expanded.gap.explanation).toBeTruthy()
  expect(expanded.gap.evidence[0].productScope).toMatchObject({ kind: 'clause', scopeQuote: clause.text })
})

it('restores row scope and rejects stale, foreign product, forged and mis-scoped references', () => {
  const all = evidenceRefs([source])
  const first = all.find(ref => ref.rowId === rows[0].rowId && ref.text === '120')!
  const second = all.find(ref => ref.rowId === rows[1].rowId && ref.text === '180')!
  expect(all.filter(ref => ref.kind === 'clause').some(ref => ref.text.includes('EV-B'))).toBe(false)
  const [evidence] = resolveEvidenceRefs([{ refId: first.refId }], [source], [rows[0]])
  expect(evidence.productScope).toEqual({ kind: 'row', rowId: rows[0].rowId })
  for (const [inputs, sources] of [
    [[{ refId: second.refId }], [source]], [[{ refId: 'f'.repeat(64) }], [source]],
    [[{ refId: first.refId }], [{ ...source, revision: 'r2' }]],
    [[{ refId: first.refId, applicability: 'all_products' }], [source]]
  ] as const) expect(() => resolveEvidenceRefs([...inputs], [...sources], [rows[0]])).toThrow()
})

it('requires a clause scope decision and rejects scope evidence from another source', () => {
  const other = { ...source, id: '10000000-0000-4000-8000-000000000002' }
  const first = evidenceRefs([source]).find(ref => ref.kind === 'clause')!
  const foreign = evidenceRefs([other]).find(ref => ref.kind === 'clause')!
  expect(() => resolveEvidenceRefs([{ refId: first.refId }], [source])).toThrow(/applicability/)
  expect(() => resolveEvidenceRefs([{ refId: first.refId, scopeRefId: foreign.refId, applicability: 'product' }], [source, other])).toThrow(/same source/)
})

it('keeps independent batch writes independent when one reference cannot resolve', () => {
  const ref = evidenceRefs([source], [rows[0]]).find(ref => ref.text === '120')!
  const result = (refId: string) => ({ status: 'identified', observation: { featureKey: 'power', value: 120, confidence: 1, evidence: [{ refId }] } })
  const converted = expandExtractionInput('put_features', { results: [result('f'.repeat(64)), result(ref.refId)] }, [source], [rows[0]])
  expect(converted).toMatchObject({ results: [{ evidenceResolutionError: expect.any(String) }, { observation: { evidence: [{ quote: '120' }] } }] })
})
