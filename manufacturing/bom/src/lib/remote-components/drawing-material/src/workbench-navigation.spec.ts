import {
  WORKBENCH_ASSISTANT_CONVERSATION_TARGET,
  WORKBENCH_KNOWLEDGEBASE_DOCUMENTS_TARGET
} from '@xpert-ai/contracts'
import {
  createAssistantConversationNavigationPayload,
  createKnowledgebaseDocumentsNavigationPayload
} from './workbench-navigation'

describe('drawing material workbench navigation', () => {
  it('builds the public knowledgebase documents navigation payload', () => {
    expect(createKnowledgebaseDocumentsNavigationPayload('knowledgebase-1')).toEqual({
      target: WORKBENCH_KNOWLEDGEBASE_DOCUMENTS_TARGET,
      knowledgebaseId: 'knowledgebase-1'
    })
  })

  it('builds the public assistant conversation navigation payload', () => {
    expect(createAssistantConversationNavigationPayload({
      conversationId: 'conversation-1',
      threadId: 'thread-1',
      executionId: 'execution-1'
    })).toEqual({
      target: WORKBENCH_ASSISTANT_CONVERSATION_TARGET,
      conversationId: 'conversation-1',
      threadId: 'thread-1',
      executionId: 'execution-1'
    })
  })
})
