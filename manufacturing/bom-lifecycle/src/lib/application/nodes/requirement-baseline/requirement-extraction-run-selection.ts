import type { EntityManager } from 'typeorm'
import type { LifecycleScope } from '../../../domain/types'
import { RequirementBaselineEntity, RequirementExtractionRunEntity } from '../../../infrastructure/entities'
import { scopedWhere } from '../../core/scope'

/**
 * Resolves the immutable extraction snapshot that is allowed to drive the UI and
 * downstream gates. A collecting supplemental run never replaces this pointer.
 */
export async function findActiveExtractionRun(
  manager: EntityManager,
  baseline: RequirementBaselineEntity,
  scope: LifecycleScope
) {
  const repository = manager.getRepository(RequirementExtractionRunEntity)
  if (baseline.activeExtractionRunId) {
    const active = await repository.findOne({
      where: scopedWhere<RequirementExtractionRunEntity>(scope, {
        id: baseline.activeExtractionRunId,
        baselineId: baseline.id,
        caseId: baseline.caseId
      })
    })
    if (active) return active
  }
  return repository.findOne({
    where: scopedWhere<RequirementExtractionRunEntity>(scope, {
      baselineId: baseline.id,
      caseId: baseline.caseId,
      mode: 'production',
      status: 'completed'
    }),
    order: { createdAt: 'DESC', id: 'DESC' }
  })
}

export async function findPendingSupplementRun(
  manager: EntityManager,
  baseline: RequirementBaselineEntity,
  scope: LifecycleScope
) {
  const runs = await findPendingSupplementRuns(manager, baseline, scope)
  return runs[0]
}

export function isPendingExtractionRun(run: RequirementExtractionRunEntity) {
  return run.status === 'collecting' || run.status === 'resolving' || run.status === 'review_ready'
}

/**
 * Selects the one initial Run that may still write to the draft baseline.
 * Pending Runs older than the active immutable snapshot are legacy orphans and
 * are deliberately ignored so historical records cannot block new work.
 */
export async function findCurrentPendingInitialRun(
  manager: EntityManager,
  baseline: RequirementBaselineEntity,
  scope: LifecycleScope
) {
  const repository = manager.getRepository(RequirementExtractionRunEntity)
  const [runs, active] = await Promise.all([
    repository.find({
      where: scopedWhere<RequirementExtractionRunEntity>(scope, {
        baselineId: baseline.id,
        caseId: baseline.caseId,
        kind: 'initial'
      }),
      order: { createdAt: 'DESC', id: 'DESC' }
    }),
    findActiveExtractionRun(manager, baseline, scope)
  ])
  return runs.find((run) => isPendingExtractionRun(run)
    && (!active || run.createdAt.getTime() > active.createdAt.getTime()))
}

/**
 * Returns every unfinished supplemental round for a baseline. Normal runtime
 * should have at most one, while returning the full set lets terminal domain
 * actions safely clean up orphaned legacy or interrupted runs in one step.
 */
export async function findPendingSupplementRuns(
  manager: EntityManager,
  baseline: RequirementBaselineEntity,
  scope: LifecycleScope
) {
  const repository = manager.getRepository(RequirementExtractionRunEntity)
  const runs = await repository.find({
    where: scopedWhere<RequirementExtractionRunEntity>(scope, {
      baselineId: baseline.id,
      caseId: baseline.caseId,
      kind: 'supplemental'
    }),
    order: { createdAt: 'DESC', id: 'DESC' }
  })
  return runs.filter(isPendingExtractionRun)
}
