import { ToolMessage } from '@langchain/core/messages'
import { KnowledgebaseRuntimeCapability, type AgentMiddleware, type IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'

import { managedKnowledgeLayerMarker } from '../../application/capabilities/knowledge/managed-knowledge-policy'

const rawKnowledgeTool = /^(?:retriever-|knowledge-filter-options-|knowledge-graph-explorer-)(.+)$/
type Admission = 'allowed' | 'managed' | 'unavailable'

/** Connection setup never owns retrieval settings; BOM evidence boundaries are enforced at invocation. */
export function withManagedKnowledgeToolGuard(middleware: AgentMiddleware, context?: IAgentMiddlewareContext): AgentMiddleware {
  const inspect = async (knowledgebaseId: string): Promise<Admission> => {
    try {
      const api = context?.runtime?.capabilities?.get(KnowledgebaseRuntimeCapability)
      let knowledgebase: { id: string; description?: string | null } | undefined
      if (api?.get) knowledgebase = await api.get({ knowledgebaseId })
      else if (api?.query && context?.workspaceId) {
        let cursor: string | null = null
        do {
          const page = await api.query({ scope: { kind: 'workspace', workspaceId: context.workspaceId, relation: 'available' },
            ...(cursor ? { page: { cursor } } : {}) })
          knowledgebase = page.items.find(item => item.id === knowledgebaseId)
          cursor = page.nextCursor
        } while (!knowledgebase && cursor)
      }
      if (!knowledgebase || knowledgebase.id !== knowledgebaseId) return 'unavailable'
      return managedKnowledgeLayerMarker.test(knowledgebase.description ?? '') ? 'managed' : 'allowed'
    } catch {
      return 'unavailable'
    }
  }
  return {
    ...middleware,
    wrapModelCall: async (request, handler) => {
      const guardedHandler: typeof handler = async prepared => {
        const admissions = new Map<string, Promise<Admission>>()
        const visible = await Promise.all(prepared.tools.map(async tool => {
          const id = typeof tool.name === 'string' ? rawKnowledgeTool.exec(tool.name)?.[1] : undefined
          if (!id) return true
          if (!admissions.has(id)) admissions.set(id, inspect(id))
          return await admissions.get(id) === 'allowed'
        }))
        return handler(visible.every(Boolean) ? prepared : { ...prepared, tools: prepared.tools.filter((_, index) => visible[index]) })
      }
      return middleware.wrapModelCall ? middleware.wrapModelCall(request, guardedHandler) : guardedHandler(request)
    },
    wrapToolCall: async (request, handler) => {
      const id = rawKnowledgeTool.exec(request.toolCall.name)?.[1]
      if (id) {
        const admission = await inspect(id)
        if (admission !== 'allowed') return new ToolMessage({
          name: request.toolCall.name, tool_call_id: request.toolCall.id ?? '', status: 'error',
          content: JSON.stringify({ status: 'blocked',
            code: admission === 'managed' ? 'managed_knowledge_requires_governed_tool' : 'knowledgebase_boundary_unavailable',
            message: admission === 'managed'
              ? 'Use the BOM evidence tools to retrieve application-managed knowledge within the authorized business scope.'
              : 'Knowledgebase ownership could not be verified. Raw retrieval is blocked; use the governed BOM evidence tools.' })
        })
      }
      return middleware.wrapToolCall ? middleware.wrapToolCall(request, handler) : handler(request)
    }
  }
}
