import { studioEvolutionSchema, type StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import { requirementInbox, requirementSection } from './requirement-inbox'

const evolution = studioEvolutionSchema.parse({ gaps: [{ id: 'gap', productLineId: 'auto', status: 'proposed', requestId: 'request', taskStatus: null, taskError: null, resolutionReason: null,
  input: { category: 'new_feature', label: '汽车电机颜色', value: '蓝色', explanation: '汽车外观要求', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'clause', quote: '汽车电机外壳蓝色' }] } }],
  requests: [{ id: 'request', productLineId: 'auto', gapId: 'gap', attempt: 0, status: 'pending_approval', preparationExecutionId: null, createdAt: '2026-09-01', updatedAt: '2026-09-01', baselineVersion: '1', baselineHash: 'baseline', draftVersionId: 'draft', candidateHash: 'candidate', candidate: '{}', platformChangeId: 'EVO-auto', failureReasons: [], approval: null, receipt: null,
    evaluation: { runId: 'run', passed: true, datasetVersion: '1', datasetHash: 'dataset', checks: [], readiness: [] } }], adoptions: [] })
const gap = evolution.gaps[0]
const request = evolution.requests[0]

it('keeps identified existing fields out of evolution approval while retaining human review and evidence', () => {
  const mapped = { ...gap, requestId: null, status: 'open', input: { ...gap.input, category: 'alias' as const }, featureMapping: { featureKey: 'efficiency_class', state: 'identified' as const, qualified: true } }
  const inbox = requirementInbox({ ...evolution, gaps: [mapped], requests: [] }, 'auto')
  expect(inbox.input).toEqual([mapped])
  expect(inbox.applied).toEqual([])
  expect(inbox.ready).toEqual([])
})
it('retains human-confirmed existing mappings as results without reopening pending questions', () => {
  const mapped = { ...gap, requestId: null, status: 'adopted', input: { ...gap.input, category: 'alias' as const }, featureMapping: { featureKey: 'efficiency_class', state: 'confirmed' as const, qualified: true } }
  expect(requirementInbox({ ...evolution, gaps: [mapped], requests: [] }, 'auto').applied).toEqual([mapped])
})
type Request = StudioEvolution['requests'][number]

it.each(['pending_approval', 'approved'])('shows checked %s proposals as actionable', status => {
  expect(requirementSection(gap, { ...request, status })).toBe('ready')
})
it.each(['pending', 'preparing', 'drafted', 'testing', 'publishing'])('keeps %s out of the approval inbox', status => {
  expect(requirementSection(gap, { ...request, status })).toBe('background')
})
it.each(['failed', 'test_failed', 'stale', 'rejected', 'withdrawn'])('retains %s in diagnostic records instead of approval tasks', status => {
  expect(requirementSection(gap, { ...request, status })).toBe('unavailable')
})
it('requires a draft and successful evaluation before presenting an approval task', () => {
  for (const patch of [{ candidate: null }, { draftVersionId: null }, { evaluation: null }] satisfies Partial<Request>[]) expect(requirementSection(gap, { ...request, ...patch })).toBe('background')
  expect(requirementSection(gap, { ...request, evaluation: { ...request.evaluation!, passed: false } })).toBe('unavailable')
  expect(requirementSection(gap, { ...request, statusError: 'provider unavailable' })).toBe('background')
})
it('keeps publication distinct from product adoption and does not offer approval again after publishing', () => {
  const published = { ...request, status: 'published', receipt: { receiptId: 'receipt', completedAt: '2026-09-01', resource: { resourceId: 'model', version: '2', hash: 'hash' } } }
  expect(requirementSection(gap, published)).toBe('ready')
  expect(requirementInbox({ ...evolution, requests: [published], gaps: [{ ...gap, status: 'adopted', adoptionProgress: 'confirmed' }] }, 'auto').ready).toEqual([])
  expect(requirementInbox({ ...evolution, requests: [published], gaps: [{ ...gap, status: 'adopted', adoptionProgress: 'needs_extraction' }] }, 'auto').ready).toHaveLength(1)
  const extracted = requirementInbox({ ...evolution, requests: [published], gaps: [{ ...gap, status: 'adopted', adoptionProgress: 'needs_review' }] }, 'auto')
  expect(extracted.ready).toEqual([])
  expect(extracted.applied).toHaveLength(1)
  expect(extracted.reference).toEqual([])
})
it('retains actual product questions and preserves commercial evidence without turning it into model approval', () => {
  const business = { ...gap, input: { ...gap.input, category: 'business_info' as const, engineeringImpact: false } }
  expect(requirementSection(business)).toBe('input')
  expect(requirementSection({ ...business, input: { ...business.input, engineeringImpact: true } })).toBe('input')
  expect(requirementSection(gap)).toBe('unavailable')
  expect(requirementSection({ ...gap, taskStatus: 'queued' })).toBe('background')
  expect(requirementInbox(evolution, 'other-product').ready).toEqual([])
})

it.each(['needs_review', 'confirmed'] as const)('keeps applied automotive features visible at %s without adding approval tasks', adoptionProgress => {
  const applied = { ...gap, status: 'adopted', adoptionProgress }
  const result = requirementInbox({ ...evolution, gaps: [applied] }, 'auto')
  expect(result.applied).toEqual([applied])
  expect(result.ready).toEqual([])
  expect(result.input).toEqual([])
  expect(result.reference).toEqual([])
  expect(requirementSection(applied, request)).toBe('applied')
})
it('keeps other products and superseded adoption records out of the visible applied group', () => {
  const applied = { ...gap, status: 'adopted', adoptionProgress: 'confirmed' as const }
  const result = requirementInbox({ ...evolution, gaps: [
    applied, { ...applied, id: 'other-product', productLineId: 'other' },
    { ...applied, id: 'old', supersededById: gap.id }
  ] }, 'auto')
  expect(result.applied).toEqual([applied])
})

it('keeps financial references visible and rechecks legacy business flags against the source', () => {
  const payment = { ...gap, status: 'open', requestId: null, input: { ...gap.input, category: 'business_info' as const,
    label: '付款方式', value: '银行转账', evidence: [{ ...gap.input.evidence[0], quote: '付款方式：银行转账' }] } }
  expect(requirementInbox({ ...evolution, gaps: [payment] }, 'auto').reference).toEqual([payment])
  expect(requirementSection({ ...payment, input: { ...payment.input, value: '需木箱', engineeringImpact: false } })).toBe('input')
})
