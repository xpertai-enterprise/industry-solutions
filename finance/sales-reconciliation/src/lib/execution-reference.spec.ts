import { resolveExecutionReference } from './execution-reference'

describe('execution conversation identity', () => {
  it('records invocation-local handles instead of reusing construction-time identity', () => {
    expect(resolveExecutionReference({ conversationId: 'old', executionId: 'old-run' }, {
      conversationId: 'current', thread_id: 'thread', executionId: 'execution'
    })).toEqual({ conversationId: 'current', threadId: 'thread', executionId: 'execution' })
  })
  it('preserves handles crossing a queue boundary', () => {
    expect(resolveExecutionReference({ conversationId: 'conversation', threadId: 'thread', executionId: 'execution' }))
      .toEqual({ conversationId: 'conversation', threadId: 'thread', executionId: 'execution' })
  })
  it('never fabricates a conversation for human actions or a thread-only context', () => {
    expect(resolveExecutionReference({})).toBeNull()
    expect(resolveExecutionReference({}, { thread_id: 'not-a-conversation' })).toBeNull()
  })
})
