export function toolCompletedHostEvents(key: string, toolNames: readonly string[], debounceMs = 500) {
  return {
    subscriptions: [{
      key: `bom-lifecycle-${key}-tool-completed`,
      event: 'assistant.tool.completed' as const,
      filter: { sources: ['chatkit'], toolNames: [...toolNames] },
      action: { type: 'forward' as const, debounceMs }
    }]
  }
}
