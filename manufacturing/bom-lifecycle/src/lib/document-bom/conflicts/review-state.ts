import type { EvolutionChange, EvolutionChangeEvaluation } from '@xpert-ai/contracts'
/** A provider result alone is not an accepted platform assessment. Never enable approval before both agree. */
export function conflictReviewState(row: { candidateHash: string; evaluation?: EvolutionChangeEvaluation | null }, change: EvolutionChange) {
  const accepted = change.candidate?.artifact.hash === row.candidateHash && change.evaluation?.candidateHash === row.candidateHash && change.evaluation?.strategyHash === change.strategy.hash
  const reviewable = accepted && ['pending_approval', 'approved'].includes(change.status)
  const failed = ['failed', 'test_failed', 'stale'].includes(change.status)
  return { status: reviewable ? 'tested' : failed ? 'failed' : 'prepared', evaluation: accepted ? change.evaluation! : row.evaluation ?? null, failureReasons: change.failureReasons ?? [] }
}
