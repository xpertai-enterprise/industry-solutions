import { resolveTenantGlobalScopeKey } from '@xpert-ai/plugin-sdk'

/** Route BOM jobs to the scoped processors registered by the system-level plugin host. */
export function resolveBomManagedQueueScopeKey(scope: { tenantId?: string | null }) {
  return resolveTenantGlobalScopeKey(scope.tenantId)
}
