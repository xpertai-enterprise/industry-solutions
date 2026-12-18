import { z } from 'zod/v3'
import { studioExecutionSchema } from '../../document-bom/execution-history'
import type { JsonObject } from '../bom-lifecycle-flow/src/bridge'

export function studioQueryCaseId(query: JsonObject): string {
  if (typeof query['selectionId'] === 'string' && query['selectionId']) return query['selectionId']
  const parameters = query['parameters']
  if (parameters && typeof parameters === 'object' && !Array.isArray(parameters) && typeof parameters['caseId'] === 'string') return parameters['caseId']
  return ''
}

/** Navigation can reuse the loaded Case; host events invalidate its data even when the Case is unchanged. */
export function shouldRefreshStudioData(loadedCaseId: string | undefined, nextQuery: JsonObject, reason: 'navigation' | 'host-event' = 'navigation'): boolean {
  if (reason === 'host-event' || !loadedCaseId) return true
  return studioQueryCaseId(nextQuery) !== loadedCaseId
}

/** Tab and product changes reload their scoped data locally. Opening another Case still goes through the host. */
export function shouldOpenStudioHost(loadedCaseId: string | undefined, nextCaseId: string): boolean {
  return loadedCaseId !== nextCaseId
}

export const studioStatusResponseSchema = z.object({
  evolution: z.object({ active: z.boolean(), revision: z.string() }).optional(),
  executions: z.array(studioExecutionSchema),
  products: z.array(z.object({ id: z.string(), phase: z.string(), revision: z.number() })),
  sources: z.array(z.object({ id: z.string(), status: z.string(), processMessage: z.string().max(500).optional() })),
  productIntake: z.object({ status: z.string() }).nullable()
})
const ACTIVE_EXECUTION_STATUSES = new Set(['queued', 'running', 'unknown'])
const SETTLED_SOURCE_STATUSES = new Set(['recognized', 'reviewed', 'failed'])
export interface StudioWatchStatus {
  evolution?: { active: boolean; revision: string }
  products: readonly { id: string; phase: string; revision: number }[]
  sources: readonly { id: string; status: string; processMessage?: string }[]
  productIntake: { status: string } | null
  executions: readonly { status: string }[]
}

export function studioWorkInProgress(status: Pick<StudioWatchStatus, 'productIntake' | 'sources' | 'executions' | 'evolution'>): boolean {
  if (status.evolution?.active) return true
  if (status.productIntake?.status === 'running') return true
  if (status.sources.some((source) => !SETTLED_SOURCE_STATUSES.has(source.status))) return true
  return status.executions.some((execution) => ACTIVE_EXECUTION_STATUSES.has(execution.status))
}

/** Reload the Case only when identities move. A still-running task keeps the loaded snapshot. */
export function studioStatusNeedsReload(loaded: StudioWatchStatus, next: StudioWatchStatus): boolean {
  if (next.evolution && loaded.evolution?.revision !== next.evolution.revision) return true
  const products = (items: StudioWatchStatus['products']) => items.map((item) => `${item.id}:${item.phase}:${item.revision}`).sort().join('|')
  const sources = (items: StudioWatchStatus['sources']) => JSON.stringify(items.map((item) => [item.id, item.status, item.processMessage ?? '']).sort((a, b) => a[0].localeCompare(b[0])))
  if (products(loaded.products) !== products(next.products)) return true
  if (sources(loaded.sources) !== sources(next.sources)) return true
  if ((loaded.productIntake?.status ?? null) !== (next.productIntake?.status ?? null)) return true
  const active = (items: StudioWatchStatus['executions']) => items.some((item) => ACTIVE_EXECUTION_STATUSES.has(item.status))
  return active(loaded.executions) && !active(next.executions)
}
