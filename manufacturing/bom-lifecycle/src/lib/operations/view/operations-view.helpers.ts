import type { XpertResolvedViewHostContext, XpertViewActionResult } from '@xpert-ai/contracts'
import type { LifecycleScope } from '../../domain/types'

export function operationsAgentKey(context: XpertResolvedViewHostContext) {
  const agent = context.hostState?.['agent']
  if (!agent || typeof agent !== 'object' || Array.isArray(agent) || !('key' in agent)) return undefined
  return typeof agent.key === 'string' && agent.key.trim() ? agent.key.trim() : undefined
}

export function supportsOperationsHost(context: XpertResolvedViewHostContext, agentKey: string, featureKey: string) {
  return context.hostType === 'agent'
    && Boolean(context.organizationId)
    && operationsAgentKey(context) === agentKey
    && (context.capabilities?.features ?? []).includes(featureKey)
}

export function operationsScope(context: XpertResolvedViewHostContext): LifecycleScope {
  if (!context.organizationId) throw new Error('operations_scope_required')
  return { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId, xpertId: context.hostId }
}

export function operationFailure(error: unknown): XpertViewActionResult {
  const message = error instanceof Error ? error.message : String(error)
  const known = new Set([
    'operations_action_not_available', 'operations_scope_required', 'operations_stale_revision', 'operations_invalid_transition',
    'operations_external_completion_not_allowed', 'operations_sla_policy_missing', 'operations_projection_lagging', 'executor_unavailable'
  ])
  const errorCode = known.has(message) ? message : 'operations_action_not_available'
  return { success: false, message: { en_US: message, zh_Hans: message }, data: { errorCode } }
}

export function operationSuccess(message: string, data?: unknown): XpertViewActionResult {
  return { success: true, refresh: true, message: { en_US: message, zh_Hans: message }, ...(data === undefined ? {} : { data: data as never }) }
}

export function parameterString(value: unknown) { return typeof value === 'string' && value.trim() ? value.trim() : undefined }
export function parameterBoolean(value: unknown) { return value === true || value === 'true' ? true : value === false || value === 'false' ? false : undefined }
