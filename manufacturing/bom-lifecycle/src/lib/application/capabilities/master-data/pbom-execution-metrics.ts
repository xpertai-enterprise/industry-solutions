import type { EntityManager } from 'typeorm'
import type { LifecycleScope } from '../../../domain/types'
import { PbomExtractionRunEntity, PbomRootEntity } from '../../../infrastructure/entities'
import { scopedWhere } from '../../core/scope'

export interface PbomExecutionMetrics { total: number; queued: number; running: number; succeeded: number; failed: number; extracted: number }
/** Count tasks once across the revision history of the currently selected active PBOM lineages. */
export async function pbomExecutionMetrics(manager: EntityManager, scope: LifecycleScope, roots: Array<{ rootExternalKey: string }>): Promise<PbomExecutionMetrics> {
  const result: PbomExecutionMetrics = { total: 0, queued: 0, running: 0, succeeded: 0, failed: 0, extracted: 0 }
  const keys = [...new Set(roots.map(root => root.rootExternalKey))]
  for (let start = 0; start < keys.length; start += 1000) {
    const rows = await manager.getRepository(PbomExtractionRunEntity).createQueryBuilder('run')
      .innerJoin(PbomRootEntity, 'source', 'source.id = run.rootId AND source.scopeKey = run.scopeKey')
      .where(scopedWhere<PbomExtractionRunEntity>(scope, {})).andWhere('source.rootExternalKey IN (:...keys)', { keys: keys.slice(start, start + 1000) })
      .select('run.status', 'status').addSelect('COUNT(*)', 'count').addSelect('SUM(run.extractedCount)', 'extracted')
      .groupBy('run.status').getRawMany<{ status: string; count: string; extracted: string }>()
    for (const row of rows) {
      const count = Number(row.count)
      result.total += count; result.extracted += Number(row.extracted ?? 0)
      if (row.status === 'queued' || row.status === 'running' || row.status === 'succeeded' || row.status === 'failed') result[row.status] += count
    }
  }
  return result
}
