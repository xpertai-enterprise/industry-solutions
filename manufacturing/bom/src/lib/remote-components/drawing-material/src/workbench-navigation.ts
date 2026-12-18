import {
  WORKBENCH_ASSISTANT_CONVERSATION_TARGET,
  WORKBENCH_KNOWLEDGEBASE_DOCUMENTS_TARGET,
  type WorkbenchNavigationOpenPayload
} from '@xpert-ai/contracts'

export function createAssistantConversationNavigationPayload(input: {
  conversationId: string
  threadId?: string
  executionId?: string
}) {
  return {
    target: WORKBENCH_ASSISTANT_CONVERSATION_TARGET,
    conversationId: input.conversationId,
    ...(input.threadId ? { threadId: input.threadId } : {}),
    ...(input.executionId ? { executionId: input.executionId } : {})
  } satisfies WorkbenchNavigationOpenPayload
}

export function createKnowledgebaseDocumentsNavigationPayload(
  knowledgebaseId: string
) {
  return {
    target: WORKBENCH_KNOWLEDGEBASE_DOCUMENTS_TARGET,
    knowledgebaseId
  } satisfies WorkbenchNavigationOpenPayload
}
