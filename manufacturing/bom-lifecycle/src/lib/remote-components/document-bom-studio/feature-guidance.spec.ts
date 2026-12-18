import { studioEvolutionSchema, type StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import { requirementGuidance, failedPublicationChecks, failureAdvice, requirementStages, initialRevisionFeature, type Request } from './feature-guidance'
import { evolutionProgress, retryPresentation } from '../../document-bom/evolution/requirement-progress'
import { studioStatusNeedsReload, studioWorkInProgress } from './studio-query'
import { studioI18n } from './i18n'

const evolution = studioEvolutionSchema.parse({
  gaps: [{ id: 'gap', productLineId: 'product', requestId: 'request', status: 'proposed', taskStatus: null, taskError: null, resolutionReason: null, input: { category: 'new_feature', label: '汽车电机颜色', value: '蓝色', explanation: '车型要求外壳颜色', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'color', quote: '汽车电机外壳为蓝色' }] } }],
  requests: [{ id: 'request', productLineId: 'product', gapId: 'gap', attempt: 1, preparationExecutionId: null, createdAt: '2026-09-01', updatedAt: '2026-09-01', baselineVersion: '1', baselineHash: 'hash', draftVersionId: null, candidateHash: null, candidate: null, platformChangeId: 'EVO-auto', status: 'preparing', failureReasons: [], evaluation: null, approval: null, receipt: null }], adoptions: []
})
const gap = evolution.gaps[0]

it.each(['identified', 'confirmed'] as const)('reviews %s existing automotive feature mappings without offering evolution', state => {
  const mapped = { ...gap, requestId: null, status: 'open', featureMapping: { featureKey: 'efficiency_class', state, qualified: true }, input: { ...gap.input, category: 'alias' as const } }
  expect(requirementGuidance(mapped, undefined, false, false)).toMatchObject({ action: 'inspectFeature', hint: state === 'confirmed' ? 'guidanceMappingConfirmed' : 'guidanceMappingIdentified' })
})
it('extracts an available existing field before proposing a rule defect', () => {
  const known = { ...gap, requestId: null, featureMapping: { featureKey: 'efficiency_class', state: 'available' as const, qualified: false }, input: { ...gap.input, category: 'alias' as const } }
  expect(requirementGuidance(known, undefined, false, false)).toMatchObject({ action: 'reextract', hint: 'guidanceMappingAvailable' })
})
const request = (patch: Partial<Request> = {}): Request => ({ ...evolution.requests[0], ...patch })
const evaluation: NonNullable<Request['evaluation']> = { runId: 'eval', datasetVersion: '1', datasetHash: 'hash', passed: false, readiness: [], checks: [
  { checkId: 'regression', title: 'Automotive regression', kind: 'regression', origin: 'maintained_regression', passed: false, blocking: true, details: 'Unknown cause', evidenceRefs: [] },
  { checkId: 'engineering', title: 'Engineering readiness', kind: 'engineering', origin: 'business_evidence', passed: false, blocking: false, details: 'Reference missing', evidenceRefs: [] }
] }

it.each(['pending', 'preparing', 'drafted', 'testing'])('shows progress and no new submission for %s', status => {
  expect(requirementGuidance(gap, request({ status }), false, false).action).toBe('progress')
})
it.each(['failed', 'test_failed', 'stale', 'rejected'])('opens failures for %s', status => {
  expect(requirementGuidance(gap, request({ status }), false, true).action).toBe('failure')
})
it('counts blocking failures separately from engineering notices and keeps unknown causes unclassified', () => {
  const r = request({ status: 'test_failed', candidate: '{}', evaluation })
  expect(failedPublicationChecks(r)).toHaveLength(1)
  expect(failureAdvice(r)).toBe('guidanceVerify')
  expect(requirementStages(r, false).map(s => s.state)).toEqual(['guidancePassed', 'guidanceFailure', 'guidanceNotStarted', 'guidanceNotStarted', 'guidanceNotStarted'])
})
it('does not let a failed draft appear to be waiting for downstream work', () => {
  expect(requirementStages(request({ status: 'failed' }), false).map(s => s.state)).toEqual(['guidanceFailure', 'guidanceNotStarted', 'guidanceNotStarted', 'guidanceNotStarted', 'guidanceNotStarted'])
})
it('only shows the review action to an authorized reviewer', () => {
  expect(requirementGuidance(gap, request({ status: 'pending_approval' }), false, true).action).toBe('review')
  expect(requirementGuidance(gap, request({ status: 'pending_approval' }), false, false).action).toBe('details')
})
it('distinguishes published from adopted and does not infer publication from status alone', () => {
  const published = request({ status: 'published', receipt: { receiptId: 'receipt', completedAt: '2026-09-01', resource: { resourceId: 'model', version: '2', hash: 'hash' } } })
  expect(requirementGuidance(gap, published, false, false).action).toBe('adopt')
  expect(requirementGuidance(gap, published, true, false).hint).toBe('guidanceAdopted')
  expect(requirementGuidance(gap, request({ status: 'published' }), false, false).action).toBe('details')
})
it('keeps business questions and rule feedback distinct from model changes', () => {
  for (const [category, action] of [['new_feature', 'submit'], ['enum_extension', 'submit'], ['alias', 'feedback'], ['normalization', 'feedback'], ['clarification', 'clarify'], ['business_info', 'business'], ['structure_change', 'engineering']] as const) {
    expect(requirementGuidance({ ...gap, requestId: null, input: { ...gap.input, category } }, undefined, false, false).action).toBe(action)
  }
})
it('never chooses an unrelated first model feature', () => {
  expect(initialRevisionFeature(gap, ['model'])).toBe('')
  expect(initialRevisionFeature({ ...gap, input: { ...gap.input, featureKey: 'color' } }, ['color'])).toBe('color')
})
it('renders legacy retry count separately without translating the original reason', () => {
  expect(retryPresentation(1, 'Retry 1: fixed configuration')).toEqual({ retryCount: 1, retryReason: 'fixed configuration' })
  expect(retryPresentation(2, 'Retry 1: user-entered text')).toEqual({ retryCount: 2, retryReason: 'Retry 1: user-entered text' })
  expect(studioI18n('zh-Hans').t('guidanceRetry', { count: 1, reason: 'fixed configuration' })).toBe('第 1 次重试：fixed configuration')
  expect(studioI18n('en-US').t('guidanceRetry', { count: 1, reason: '已修复' })).toBe('Retry 1: 已修复')
})
it('polls evolution without any Assistant execution and reloads when only that request changes', () => {
  const watch = (e: StudioEvolution) => ({ products: [], sources: [], productIntake: null, executions: [], evolution: evolutionProgress(e) })
  const initial = watch(evolution)
  const completed = watch({ ...evolution, requests: [request({ status: 'test_failed', candidate: '{}', evaluation })] })
  expect(studioWorkInProgress(initial)).toBe(true)
  expect(studioStatusNeedsReload(initial, initial)).toBe(false)
  expect(studioStatusNeedsReload(initial, completed)).toBe(true)
  expect(studioWorkInProgress(completed)).toBe(false)
})
it('detects the transition from draft to checks even when the product revision is unchanged', () => {
  expect(evolutionProgress(evolution).revision).not.toBe(evolutionProgress({ ...evolution, requests: [request({ candidate: '{}', status: 'testing' })] }).revision)
})
it('recognizes exact error codes only', () => {
  expect(failureAdvice(request({ failureReasons: ['feature_evaluation_model_not_configured'] }))).toBe('guidanceMaintainer')
  expect(failureAdvice(request({ failureReasons: ['something may be missing'] }))).toBe('guidanceVerify')
})

it('keeps the polling revision stable when the UI groups historical duplicate requirements', () => {
  const raw = { ...evolution, gaps: [...evolution.gaps, { ...gap, id: 'duplicate' }] }
  expect(evolutionProgress(raw).revision).toBe(evolutionProgress(evolution).revision)
})


it('uses persisted feedback submission data without guessing from the reason text', () => {
  const feedback = { ...gap, requestId: null, input: { ...gap.input, category: 'alias' as const }, resolutionReason: 'Rules submitted' }
  expect(requirementGuidance(feedback, undefined, false, false).action).toBe('feedback')
  expect(requirementGuidance({ ...feedback, ruleFeedbackSubmitted: true }, undefined, false, false).action).toBe('ruleProgress')
})


it('keeps re-extraction actionable but leaves result confirmation to the product toolbar', () => {
  expect(requirementGuidance({ ...gap, status: 'adopted', adoptionProgress: 'needs_extraction' }, request(), true, false).action).toBe('reextract')
  expect(requirementGuidance({ ...gap, status: 'adopted', adoptionProgress: 'needs_review' }, request(), true, false).action).toBe('details')
  expect(requirementGuidance(gap, request({ statusError: 'Temporary provider error' }), false, false).hint).toBe('analysisStatusUnavailable')
})
it('polls queued background intents before a platform request exists', () => {
  const queued = { ...evolution, requests: [], gaps: [{ ...gap, requestId: null, taskStatus: 'queued' }] }
  expect(evolutionProgress(queued).active).toBe(true)
  expect(requirementGuidance(queued.gaps[0], undefined, false, false).hint).toBe('analysisQueue')
  expect(evolutionProgress({ ...queued, gaps: [{ ...queued.gaps[0], taskStatus: 'failed', taskError: 'queue unavailable' }] }).active).toBe(false)
})

it('does not attribute an old dispatch error to a submitted request and refreshes a new conversation link', () => {
  expect(failureAdvice(request({ status: 'test_failed', evaluation }), { taskError: 'Evolution cannot proceed: identity_mismatch', taskStatus: 'failed' })).toBe('guidanceVerify')
  const linked = { ...evolution, requests: [request({ executionConversation: { conversationId: 'conversation-auto', threadId: 'thread-auto', executionId: 'execution-auto' } })] }
  expect(evolutionProgress(linked).revision).not.toBe(evolutionProgress(evolution).revision)
})

it('offers records without another review after the adopted automotive feature is confirmed', () => {
  expect(requirementGuidance({ ...gap, status: 'adopted', adoptionProgress: 'confirmed' }, request(), true, false)).toEqual({
    action: 'details', hint: 'analysisAdoptedConfirmed', label: 'guidanceDetailsButton'
  })
})
