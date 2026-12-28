import { ToolMessage } from '@langchain/core/messages'
import {
  AppRoleRuntimeCapability,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
} from '@xpert-ai/plugin-sdk'
const DEFAULT_APP_NAME = 'bom-lifecycle'

/**
 * Verifies the live appointment when the host provides `AppRoleRuntimeCapability`
 * (`xpert.app-role`). When the capability is absent (legacy hosts or standalone
 * unit tests), returns silently so existing feature checks continue to run.
 */
export async function assertLiveAppRole(
  context: IAgentMiddlewareContext | undefined,
  allowedRoleKeys: readonly string[],
  providerName: string,
  toolName: string,
  appName = DEFAULT_APP_NAME,
): Promise<void> {
  const roles = context?.runtime?.capabilities?.get(AppRoleRuntimeCapability)
  if (!roles || typeof roles.resolve !== 'function') return
  const live = await roles.resolve(appName)
  if (!live || !allowedRoleKeys.includes(live.roleKey)) {
    throw new Error(
      `APP_ROLE_NOT_AUTHORIZED: role '${live?.roleKey ?? 'none'}' is not permitted to invoke '${toolName}' on '${providerName}'.`,
    )
  }
  const granted = live.access.tools.some(
    (grant) =>
      grant.provider === providerName &&
      grant.toolName === toolName &&
      grant.operations.includes('call'),
  )
  if (!granted) {
    throw new Error(
      `APP_ROLE_TOOL_NOT_GRANTED: tool '${toolName}' on '${providerName}' is not granted to role '${live.roleKey}'.`,
    )
  }
}

/** Wraps a middleware so calls to its own tools verify the live app role when available. */
export function withAppRoleGuard(
  middleware: AgentMiddleware,
  context: IAgentMiddlewareContext | undefined,
  allowedRoleKeys: readonly string[],
  providerName: string,
): AgentMiddleware {
  const roles = context?.runtime?.capabilities?.get(AppRoleRuntimeCapability)
  if (!roles || typeof roles.resolve !== 'function') return middleware
  const ownedToolNames = new Set((middleware.tools ?? []).map((tool) => tool.name))
  if (!ownedToolNames.size) return middleware
  return {
    ...middleware,
    wrapToolCall: async (request, handler) => {
      if (ownedToolNames.has(request.toolCall.name)) {
        try {
          await assertLiveAppRole(context, allowedRoleKeys, providerName, request.toolCall.name)
        } catch (error) {
          return new ToolMessage({
            tool_call_id: request.toolCall.id ?? request.toolCall.name,
            status: 'error',
            name: request.toolCall.name,
            content: JSON.stringify({
              status: 'blocked',
              code: 'APP_ROLE_NOT_AUTHORIZED',
              message: error instanceof Error ? error.message : 'App role authorization failed',
            }),
          })
        }
      }
      return middleware.wrapToolCall ? middleware.wrapToolCall(request, handler) : handler(request)
    },
  }
}
