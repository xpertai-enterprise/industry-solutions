/** Both sources count persistent tasks, never the internal tool calls. */
export function combinedPbomExecutions(extractions?: Record<string, unknown>, imports?: Record<string, unknown>) {
  const n = (record: Record<string, unknown> | undefined, key: string) => typeof record?.[key] === 'number' && Number.isFinite(record[key]) ? Math.max(0, record[key] as number) : 0
  return {
    total: n(extractions, 'total') + n(imports, 'total'),
    queued: n(extractions, 'queued'),
    running: n(extractions, 'running') + n(imports, 'processing') + n(imports, 'draft'),
    waiting: n(imports, 'blocked'),
    succeeded: n(extractions, 'succeeded') + n(imports, 'completed'),
    failed: n(extractions, 'failed') + n(imports, 'failed')
  }
}
