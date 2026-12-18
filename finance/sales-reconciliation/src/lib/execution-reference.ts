import { AsyncLocalStorageProviderSingleton } from '@langchain/core/singletons'
import type { ReconciliationScope } from './types'

export interface ExecutionReference {
  conversationId: string
  threadId?: string
  executionId?: string
}

/** Read host-owned invocation identity, never model inputs or browser payloads. */
export function executionReference(scope: ReconciliationScope): ExecutionReference | null {
  return resolveExecutionReference(scope, AsyncLocalStorageProviderSingleton.getRunnableConfig()?.configurable)
}
export function resolveExecutionReference(scope: ReconciliationScope, config?: {
  conversationId?: string; conversation_id?: string; thread_id?: string; executionId?: string
}): ExecutionReference | null {
  const conversationId = text(config?.conversationId) ?? text(config?.conversation_id) ?? text(scope.conversationId)
  if (!conversationId) return null
  return {
    conversationId,
    threadId: text(config?.thread_id) ?? text(scope.threadId),
    executionId: text(config?.executionId) ?? text(scope.executionId)
  }
}
function text(value?: string | null) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
