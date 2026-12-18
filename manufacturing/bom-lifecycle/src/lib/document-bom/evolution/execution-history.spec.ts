import { studioExecutionSchema } from '../execution-history'
import { studioEvolutionSchema } from './ui-contracts'
import { featurePreparationHistory, featureProposalPreparationPresentation, featureTestHistory, featureTestPresentation } from './execution-history'

const execution = (id: string, overrides = {}) => studioExecutionSchema.parse({ id, productLineId: 'auto-product-a', operationId: 'gap-a', nodeKey: 'feature-model-draft', status: 'succeeded', errorMessage: null, executionId: `execution-${id}`, conversationId: `conversation-${id}`, threadId: null, executorAssistantTemplateKey: null, createdAt: '2026-09-01T10:00:00Z', updatedAt: '2026-09-01T10:05:00Z', completedAt: '2026-09-01T10:05:00Z', ...overrides })
const request = (id: string, attempt: number, overrides = {}) => studioEvolutionSchema.shape.requests.element.parse({ id, attempt, gapId: 'gap-a', productLineId: 'auto-product-a', preparationExecutionId: `prepare-${attempt}`, createdAt: '2026-09-01T10:00:00Z', updatedAt: '2026-09-01T10:05:00Z', baselineVersion: '1', baselineHash: 'auto-baseline', draftVersionId: null, candidateHash: null, candidate: '{}', platformChangeId: null, status: 'failed', failureReasons: ['Draft validation failed'], evaluation: null, approval: null, receipt: null, ...overrides })
const evaluation = { runId: 'run-auto-1', passed: true, datasetVersion: 'auto-regression@1', datasetHash: 'auto-dataset-hash', checks: [], readiness: [] }

it.each([
  ['pending', null, [], 'queued'], ['preparing', null, [], 'running'], ['failed', null, ['generation failed'], 'failed'],
  ['test_failed', '{}', ['test failed'], 'succeeded'], ['withdrawn', null, [], 'unknown']
])('shows proposal preparation separately from tests: %s', (status, candidate, failureReasons, expected) => {
  expect(featureProposalPreparationPresentation(request('proposal', 0, { status, candidate, failureReasons })).status).toBe(expected)
})

it('shows failed preparations without a candidate and keeps each retry bound to its own requirement', () => {
  const records = [execution('second', { createdAt: '2026-09-01T11:00:00Z' }), execution('first', { status: 'failed' }), execution('other-gap', { operationId: 'gap-b' }), execution('other-product', { productLineId: 'auto-product-b' }), execution('ordinary-task', { nodeKey: 'product-features' })]
  expect(featurePreparationHistory(records, 'auto-product-a', 'gap-a').map(({ execution, sequence }) => [execution.id, sequence, execution.status])).toEqual([['first', 1, 'failed'], ['second', 2, 'succeeded']])
  expect(records[0].id).toBe('second')
})

it('keeps withdrawn and previous failed evaluations in attempt order, without attaching another product or gap', () => {
  const records = [request('retry', 2), request('old', 0, { status: 'withdrawn', evaluation }), request('other-gap', 1, { gapId: 'gap-b' }), request('other-product', 1, { productLineId: 'auto-product-b' })]
  expect(featureTestHistory(records, 'auto-product-a', 'gap-a').map(item => [item.id, item.attempt, item.evaluation?.runId])).toEqual([['old', 0, 'run-auto-1'], ['retry', 2, undefined]])
})

it('does not report tests passed when an Agent submitted a candidate that failed before evaluation', () => {
  expect(featureTestPresentation(request('failed', 0))).toEqual({ status: 'failed', label: { zh_Hans: '草稿校验失败，尚无测试结果', en_US: 'Draft validation failed; no test result' } })
  expect(featureTestPresentation(request('passed', 0, { evaluation, status: 'pending_approval', failureReasons: [] })).status).toBe('succeeded')
})

it.each([
  ['failed', evaluation, 'failed'], ['test_failed', { ...evaluation, passed: false }, 'failed'],
  ['testing', null, 'running'], ['preparing', null, 'queued'], ['stale', evaluation, 'unknown'],
  ['withdrawn', null, 'unknown'], ['published', null, 'unknown'], ['withdrawn', { ...evaluation, passed: false }, 'failed']
])('keeps evaluation evidence separate from request status %s', (status, result, expected) => {
  expect(featureTestPresentation(request('attempt', 0, { status, evaluation: result, failureReasons: [] })).status).toBe(expected)
})

it('preserves a failed gate when a retry has withdrawn the old request', () => {
  const old = request('old', 1, { status: 'withdrawn', evaluation, failureReasons: ['target_test_coverage_incomplete'] })
  expect(featureTestPresentation(old).status).toBe('failed')
  expect(featureTestPresentation(old).label.zh_Hans).toBe('测试已完成，后续检查失败')
})
