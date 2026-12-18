import { conflictReviewState } from './review-state'
import type { EvolutionChange, EvolutionChangeEvaluation } from '@xpert-ai/contracts'
const evaluation = { runId: 'AUTO-CHECK-1', candidateHash: 'auto-candidate', passed: true } as EvolutionChangeEvaluation
const row = { candidateHash: 'auto-candidate', evaluation }
const change = { status: 'failed', candidate: { artifact: { hash: 'auto-candidate' } }, strategy: { hash: 'strategy-1' }, failureReasons: ['evaluation_snapshot_mismatch'] } as EvolutionChange
it('never presents a provider pass as approvable when platform validation rejected the snapshot', () => {
  expect(conflictReviewState(row, change)).toMatchObject({ status: 'failed', failureReasons: ['evaluation_snapshot_mismatch'] })
})
it('enables review only for the platform-accepted candidate, evaluation and frozen strategy', () => {
  const accepted = { ...change, status: 'pending_approval', evaluation: { ...evaluation, strategyHash: 'strategy-1' } } as EvolutionChange
  expect(conflictReviewState(row, accepted).status).toBe('tested')
  expect(conflictReviewState(row, { ...accepted, evaluation: { ...accepted.evaluation!, strategyHash: 'changed' } }).status).toBe('prepared')
  expect(conflictReviewState(row, { ...accepted, evaluation: { ...accepted.evaluation!, candidateHash: 'changed' } }).status).toBe('prepared')
})
