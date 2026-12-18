import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import type { StudioExecution } from '../../document-bom/execution-history'
import { requirementGuidance, requirementStages, type Gap, type Request } from './feature-guidance'

export type EvolutionRun = {
  id: string; gap: Gap; request?: Request; createdAt: string; updatedAt: string
  status: StudioExecution['status']; adopted: boolean; current: boolean
}

/** Project real proposals and durable dispatches without manufacturing Assistant conversations. */
export function evolutionExecutionHistory(evolution: StudioEvolution, productLineId: string): EvolutionRun[] {
  const requests = evolution.requests.filter(request => request.productLineId === productLineId)
  const dispatches = (evolution.dispatches ?? []).filter(item => item.productLineId === productLineId)
  const findGap = (id: string) => evolution.gaps.find(gap => gap.productLineId === productLineId && (gap.mergedGapIds ?? [gap.id]).includes(id))
  const runs: EvolutionRun[] = requests.flatMap(request => {
    const gap = findGap(request.gapId)
    if (!gap) return []
    const adopted = evolution.adoptions.some(item => item.productLineId === productLineId && item.requestId === request.id)
    const status: StudioExecution['status'] = request.status === 'withdrawn' ? 'interrupted' : request.statusError ? 'unknown' :
      request.failureReasons.length || ['failed', 'test_failed', 'stale', 'rejected'].includes(request.status) || request.evaluation?.passed === false ? 'failed' :
      ['preparing', 'testing', 'publishing'].includes(request.status) ? 'running' :
      request.receipt || request.evaluation?.passed ? 'succeeded' : 'queued'
    const current = gap.requestId === request.id
    const runGap = current ? gap : { ...gap, taskStatus: null, taskError: null }
    return [{ id: request.id, gap: runGap, request, createdAt: request.createdAt, updatedAt: request.updatedAt, status, adopted, current }]
  })
  for (const dispatch of dispatches) {
    if (dispatch.status === 'published') continue
    for (const gapId of dispatch.gapIds) {
      const gap = findGap(gapId)
      if (!gap) continue
      const next = dispatches.filter(other => other.gapIds.includes(gapId) && other.createdAt > dispatch.createdAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]
      // A reserved proposal owns subsequent progress, even if delivery has not yet been acknowledged.
      if (requests.some(request => request.gapId === gapId && request.createdAt >= dispatch.createdAt && (!next || request.createdAt < next.createdAt))) continue
      runs.push({ id: `${dispatch.id}:${gapId}`, gap: { ...gap, taskStatus: dispatch.status === 'failed' ? 'failed' : 'queued', taskError: dispatch.error, requestId: null },
        createdAt: dispatch.createdAt, updatedAt: dispatch.updatedAt, status: dispatch.status === 'failed' ? 'failed' : 'queued', adopted: false, current: !next && !gap.requestId })
    }
  }
  return runs.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export function evolutionRunHint(run: EvolutionRun) {
  if (run.request?.status === 'withdrawn') return 'evolutionRunSuperseded' as const
  if (!run.request && run.status === 'failed') return 'guidanceStartupFailed' as const
  return requirementGuidance({ ...run.gap, requestId: run.request?.id ?? null, historical: false, ...(run.current ? {} : { status: 'proposed', adoptionProgress: undefined }) }, run.request, run.adopted, false).hint
}

export function evolutionRunStages(run: Pick<EvolutionRun, 'request' | 'gap' | 'adopted'>): ReturnType<typeof requirementStages> {
  if (run.request) return requirementStages(run.request, run.adopted)
  return [
    { label: 'guidanceStageStart', state: run.gap.taskStatus === 'failed' ? 'guidanceFailure' : 'guidanceWaiting' },
    ...(['guidanceStageDraft', 'guidanceStageCheck', 'guidanceStageReview', 'guidanceStagePublish', 'guidanceStageAdopt'] as const).map(label => ({ label, state: 'guidanceNotStarted' as const }))
  ]
}
