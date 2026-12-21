import type { ToolMessage } from '@langchain/core/messages'

// Unaddressed direct invocation returns text. A protocol invocation carries a correlated ToolMessage.
export function toolReceipt(value: string | ToolMessage) {
  const text = typeof value === 'string' ? value : value.content
  if (typeof text !== 'string') throw new Error('Expected a text receipt')
  return JSON.parse(text)
}
