import { objectValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
function record(value: unknown): JsonObject | undefined {
  if (typeof value === 'string') { try { return record(JSON.parse(value)) } catch { return undefined } }
  const obj = value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined
  if (typeof obj?.['content'] === 'string') return record(obj['content'])
  if (Array.isArray(obj?.['content'])) return obj['content'].map(c => record(objectValue(c)?.['text'])).find(Boolean)
  return obj
}
export function pbomToolEvent(message: JsonObject) {
  const event = objectValue(message['event']) ?? message
  const tool = stringValue(event['toolName'])
  if (!tool.startsWith('pbom_library_')) return undefined
  const data = objectValue(event['data'])
  const output = record(data?.['output'])
  if (['fail', 'failed', 'error', 'running'].includes(stringValue(data?.['status'])) || output?.['error'] || output?.['success'] === false) return undefined
  const root = objectValue(output?.['root'])
  const rootId = stringValue(output?.['resultRootId']) || stringValue(root?.['id'])
  const draft = stringValue(output?.['draft']).split('@')[0]
  const input = record(data?.['argsPreview']) ?? record(data?.['input'])
  const selectionId = rootId || (draft ? `draft:${draft}` : stringValue(input?.['rootId']))
  return { key: stringValue(event['toolCallId']) || stringValue(event['id']), selectionId,
    tab: tool.includes('features') || tool.includes('extraction') || tool.includes('finalize') ? 'features' as const : tool.includes('nodes') || tool.includes('prepare') ? 'structure' as const : undefined }
}
export function rowIdentity(row: JsonObject, kind: 'nodes' | 'features') {
  return kind === 'nodes' ? stringValue(row['nodeKey']) || stringValue(row['id']) : JSON.stringify([stringValue(row['nodeKey']), stringValue(row['featureKey'])])
}
