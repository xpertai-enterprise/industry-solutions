import { studioEvolutionSchema, type StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import { evolutionExecutionHistory, evolutionRunHint, evolutionRunStages } from './evolution-execution-history'
import { failureAdvice } from './feature-guidance'
import { evolutionProgress } from '../../document-bom/evolution/requirement-progress'

const gap = studioEvolutionSchema.shape.gaps.element.parse({ id: 'auto-gap', productLineId: 'auto-product', status: 'open', requestId: null, taskError: null, taskStatus: null, resolutionReason: null,
  input: { category: 'new_feature', label: '汽车电机颜色', value: 'blue', explanation: '车型需要颜色字段', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'color', quote: '汽车电机颜色为蓝色' }] } })
const request = studioEvolutionSchema.shape.requests.element.parse({ id: 'auto-request', gapId: gap.id, productLineId: gap.productLineId, attempt: 1, status: 'preparing', createdAt: '2026-09-01T10:01:00Z', updatedAt: '2026-09-01T10:02:00Z', candidate: null, preparationExecutionId: null, platformChangeId: 'change-auto', baselineVersion: '1', baselineHash: 'hash', draftVersionId: null, candidateHash: null, failureReasons: [], evaluation: null, approval: null, receipt: null })
const dispatch: NonNullable<StudioEvolution['dispatches']>[number] = { id: 'auto-dispatch', productLineId: gap.productLineId, gapIds: [gap.id], status: 'failed', createdAt: '2026-09-01T10:00:00Z', updatedAt: '2026-09-01T10:00:30Z', error: 'Evolution cannot proceed: identity_mismatch', errorCode: 'feature_dispatch_identity_mismatch' }
const evolution = (patch: Partial<StudioEvolution> = {}): StudioEvolution => ({ gaps: [gap], requests: [], adoptions: [], dispatches: [dispatch], ...patch })

it('shows a failed start without inventing a candidate, evaluation or Assistant conversation', () => {
  const [run] = evolutionExecutionHistory(evolution(), gap.productLineId)
  expect(run).toMatchObject({ status: 'failed', current: true, gap: { taskStatus: 'failed', taskError: dispatch.error } })
  expect(run.request).toBeUndefined()
  expect(evolutionRunHint(run)).toBe('guidanceStartupFailed')
  expect(evolutionRunStages(run).map(step => step.state)).toEqual(['guidanceFailure', ...Array(5).fill('guidanceNotStarted')])
  expect(failureAdvice(undefined, run.gap)).toBe('guidanceIdentityFailure')
})
it('keeps an earlier failed start separate from the newly queued retry and refreshes its status', () => {
  const retry = { ...dispatch, id: 'retry', status: 'pending' as const, createdAt: '2026-09-01T11:00:00Z', error: null, errorCode: null }
  const data = evolution({ dispatches: [dispatch, retry] })
  const runs = evolutionExecutionHistory(data, gap.productLineId)
  expect(runs.map(run => [run.status, run.current])).toEqual([['failed', false], ['queued', true]])
  expect(evolutionRunStages(runs[1])[0].state).toBe('guidanceWaiting')
  expect(evolutionProgress(data).revision).not.toBe(evolutionProgress(evolution()).revision)
})
it('hands off to a persisted proposal without showing a duplicate start or another product', () => {
  const data = evolution({ gaps: [{ ...gap, requestId: request.id }], requests: [request, { ...request, id: 'other', productLineId: 'other-product' }], dispatches: [{ ...dispatch, status: 'pending' }] })
  const runs = evolutionExecutionHistory(data, gap.productLineId)
  expect(runs).toHaveLength(1)
  expect(runs[0]).toMatchObject({ id: request.id, status: 'running', current: true })
  expect(evolutionRunStages(runs[0]).slice(0, 2).map(step => step.state)).toEqual(['guidanceWorking', 'guidanceNotStarted'])
})
it('keeps failed checks, human review, publication and adoption distinct', () => {
  const passed = { runId: 'eval', passed: true, datasetVersion: '1', datasetHash: 'hash', checks: [], readiness: [] }
  const run = (patch: Partial<typeof request>, adopted = false) => evolutionExecutionHistory(evolution({ requests: [{ ...request, ...patch }], adoptions: adopted ? [{ id: 'adoption', requestId: request.id, productLineId: gap.productLineId, versionId: 'version', versionHash: 'hash', adoptedAt: '2026-09-01T11:00:00Z' }] : [] }), gap.productLineId)[0]
  expect(evolutionRunHint(run({ status: 'test_failed', candidate: '{}', evaluation: { ...passed, passed: false } }))).toBe('guidanceFailed')
  expect(evolutionRunHint(run({ status: 'pending_approval', candidate: '{}', evaluation: passed }))).toBe('guidanceReview')
  const published = { status: 'published', candidate: '{}', evaluation: passed, receipt: { receiptId: 'receipt', completedAt: '2026-09-01T11:00:00Z', resource: { resourceId: 'version', version: '2', hash: 'hash' } } }
  expect(evolutionRunHint(run(published))).toBe('guidancePublished')
  expect(evolutionRunStages(run(published)).at(-1)?.state).toBe('guidanceWaiting')
  expect(evolutionRunStages(run(published, true)).at(-1)?.state).toBe('guidancePassed')
})
it('does not relabel unknown errors or mix a historical proposal with a failed current dispatch', () => {
  expect(failureAdvice(undefined, { taskStatus: 'failed', taskError: 'unknown source' })).toBe('guidanceStartupHelp')
  const old = { ...request, status: 'withdrawn', createdAt: '2026-09-01T09:00:00Z' }
  const runs = evolutionExecutionHistory(evolution({ gaps: [{ ...gap, taskStatus: 'failed', taskError: dispatch.error }], requests: [old] }), gap.productLineId)
  expect(runs.map(run => run.id)).toEqual([old.id, `${dispatch.id}:${gap.id}`])
  expect(evolutionRunHint(runs[0])).toBe('evolutionRunSuperseded')
  expect(runs[0].gap).toMatchObject({ taskStatus: null, taskError: null })
  expect(failureAdvice(runs[0].request, runs[0].gap)).not.toBe('guidanceIdentityFailure')
  expect(runs[1].request).toBeUndefined()
})
