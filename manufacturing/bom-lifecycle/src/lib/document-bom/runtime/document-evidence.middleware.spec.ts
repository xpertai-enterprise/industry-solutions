import { documentEvidenceSubmitInput } from './evidence-submit-contracts'

const observation = { value: 20, unit: 'kW', confidence: 1, evidence: [{ refId: 'a'.repeat(64) }] }
const payload = { groupId: '10000000-0000-4000-8000-000000000002', results: [{ featureKey: 'rated_power', status: 'identified', observations: [observation] }] }

it('accepts reference-only evidence without redundant feature keys or source text', () => {
  expect(documentEvidenceSubmitInput.parse(payload).results[0].observations[0]).toEqual(observation)
})
it('rejects retyped text and misplaced scope while allowing a brief no-result receipt', () => {
  for (const evidence of [[{ refId: 'a'.repeat(64), quote: '20' }], [{ sourceId: '10000000-0000-4000-8000-000000000001', sourceRevision: 'r1', chunkId: 'c1', quote: '20' }]]) {
    expect(documentEvidenceSubmitInput.safeParse({ ...payload, results: [{ ...payload.results[0], observations: [{ ...observation, evidence }] }] }).success).toBe(false)
  }
  expect(documentEvidenceSubmitInput.safeParse({ ...payload, results: [{ ...payload.results[0], observations: [{ ...observation, productScope: { kind: 'row', rowId: 'a'.repeat(64) } }] }] }).success).toBe(false)
  expect(documentEvidenceSubmitInput.parse({ ...payload, results: [{ featureKey: 'rated_power', status: 'no_result', reason: '汽车电机资料未提供本行功率' }] }).results[0].observations).toEqual([])
})
it('retains a bounded transcription path for actual image-only evidence', () => {
  const evidence = [{ visualAssetId: 'image-1', sourceId: '10000000-0000-4000-8000-000000000001', sourceRevision: 'r1', chunkId: 'c1', quote: '20 kW', productScope: { kind: 'row', rowId: 'a'.repeat(64) } }]
  expect(documentEvidenceSubmitInput.safeParse({ ...payload, results: [{ ...payload.results[0], observations: [{ ...observation, evidence }] }] }).success).toBe(true)
})
