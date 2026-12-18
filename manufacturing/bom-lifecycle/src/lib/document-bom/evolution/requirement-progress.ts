import type { StudioEvolution } from './ui-contracts'

/** Compare domain progress, independent of product revisions and Assistant executions. */
export function evolutionProgress(evolution: StudioEvolution) {
  const adopted = new Set(evolution.adoptions.map(item => `${item.requestId}:${item.productLineId}`))
  const current = new Set(evolution.gaps.filter(item => !item.historical && !item.advisory && !item.optionalAbsence && !item.supersededById && !adopted.has(`${item.requestId}:${item.productLineId}`) && !['adopted', 'resolved', 'dismissed'].includes(item.status)).map(item => item.requestId))
  const active = evolution.gaps.some(item => !item.historical && ['queued', 'running'].includes(item.taskStatus ?? '')) || evolution.requests.some(item => current.has(item.id) && (Boolean(item.statusError) || ['pending', 'preparing', 'drafted', 'testing', 'pending_approval', 'approved', 'publishing', 'published'].includes(item.status)))
  const revision = JSON.stringify([
    (evolution.dispatches ?? []).map(item => [item.id, item.status, item.updatedAt, item.error, item.errorCode]).sort(),
    evolution.requests.map(item => [item.id, item.status, Boolean(item.candidate), item.evaluation?.runId, item.evaluation?.passed, item.receipt?.receiptId, item.failureReasons, item.statusError, item.executionConversation?.conversationId]).sort(),
    [...new Set(evolution.gaps.filter(item => item.taskStatus || item.taskError || item.adoptionProgress).map(item => JSON.stringify([item.productLineId, item.requestId, item.taskStatus, item.taskError, item.adoptionProgress])))].sort(),
    evolution.adoptions.map(item => item.id).sort()
  ])
  return { active, revision }
}

/** Decode only the exact prefix written by earlier releases; preserve the user's reason. */
export function retryPresentation(attempt: number, reason?: string | null) {
  const prefix = `Retry ${attempt}: `
  return { retryCount: attempt, retryReason: attempt > 0 && reason ? (reason.startsWith(prefix) ? reason.slice(prefix.length) : reason) : null }
}
