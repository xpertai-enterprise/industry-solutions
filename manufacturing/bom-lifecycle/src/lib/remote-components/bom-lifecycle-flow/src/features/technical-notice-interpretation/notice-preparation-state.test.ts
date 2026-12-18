import { noticePreparationFailureFromAction, noticePreparationFailureFromNode } from './notice-preparation-state'

describe('technical-notice preparation state', () => {
  it('reads the governed blocked receipt returned by automatic preparation', () => {
    expect(noticePreparationFailureFromAction({
      success: false,
      data: {
        disposition: 'blocked',
        errorCode: 'assistant_binding_missing',
        reason: 'assistant_binding_missing',
        execution: { reason: 'assistant_binding_missing' }
      }
    })).toEqual({ code: 'assistant_binding_missing', state: 'blocked' })
  })

  it('uses the nested execution reason when the blocked receipt has no top-level code', () => {
    expect(noticePreparationFailureFromAction({
      success: false,
      data: {
        disposition: 'blocked',
        execution: { reason: 'assistant_binding_incompatible' }
      }
    })).toEqual({ code: 'assistant_binding_incompatible', state: 'blocked' })
  })

  it('does not block a genuinely started preparation', () => {
    expect(noticePreparationFailureFromAction({
      success: true,
      data: { disposition: 'started', execution: { disposition: 'started' } }
    })).toBeUndefined()
  })

  it('derives the recoverable failure from the current flow node', () => {
    expect(noticePreparationFailureFromNode({
      runtimeBinding: 'unavailable',
      executionUnavailableReason: 'assistant_unpublished'
    } as never)).toEqual({ code: 'assistant_unpublished', state: 'unavailable' })
  })

  it('does not block a node with an executable runtime binding', () => {
    expect(noticePreparationFailureFromNode({
      runtimeBinding: 'external_assistant',
      executionUnavailableReason: ''
    } as never)).toBeUndefined()
  })
})
