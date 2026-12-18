import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'
export type ComponentMappingDraft = { nodeKey: string; status: 'mapped' | 'unmapped' | 'unmodeled' | 'not_required'; superBomNodeKey?: string; evidenceFeatureKeys: string[]; reason: string }
const text = (v: JsonObject[string]) => typeof v === 'string' ? v : ''
export function mappingDraft(item: JsonObject): ComponentMappingDraft {
  const status = item['status']
  return { nodeKey: text(item['nodeKey']), status: status === 'mapped' || status === 'unmodeled' || status === 'not_required' ? status : 'unmapped',
    ...(text(item['superBomNodeKey']) ? { superBomNodeKey: text(item['superBomNodeKey']) } : {}), reason: text(item['reason']),
    evidenceFeatureKeys: Array.isArray(item['evidenceFeatureKeys']) ? item['evidenceFeatureKeys'].filter((v): v is string => typeof v === 'string') : [] }
}
export function mappingReady(draft: ComponentMappingDraft) {
  return draft.status === 'mapped' ? !!draft.superBomNodeKey : ['unmodeled', 'not_required'].includes(draft.status) && !!draft.reason.trim()
}
/** Only a unique valid candidate is preselected. Multiple candidates require a choice. */
export function prepareMappingDraft(item: JsonObject, targets: JsonObject[]) {
  const draft = mappingDraft(item)
  if (draft.status !== 'unmapped') return draft
  const keys = new Set((Array.isArray(item['candidates']) ? item['candidates'] : []).flatMap(c => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return []
    return targets.some(t => t['nodeKey'] === c['nodeKey']) ? [text(c['nodeKey'])] : []
  }))
  return keys.size === 1 ? { ...draft, status: 'mapped' as const, superBomNodeKey: [...keys][0], evidenceFeatureKeys: [] } : draft
}
export function confirmedMappingBatch(items: JsonObject[], choices: Record<string, ComponentMappingDraft>, targets: JsonObject[], keys: Set<string>) {
  return items.filter(i => keys.has(text(i['nodeKey']))).map(i => choices[text(i['nodeKey'])] ?? prepareMappingDraft(i, targets)).filter(d => mappingReady(d) && (d.status !== 'mapped' || targets.some(t => t['nodeKey'] === d.superBomNodeKey)))
}
