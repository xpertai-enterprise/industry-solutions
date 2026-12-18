import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'
const stringValue = (v: unknown) => typeof v === 'string' ? v : ''
const numberValue = (v: unknown) => typeof v === 'number' ? v : 0
const objectValue = (v: unknown): JsonObject | undefined => v && typeof v === 'object' && !Array.isArray(v) ? v as JsonObject : undefined
const objectArray = (v: unknown): JsonObject[] => Array.isArray(v) ? v.flatMap(x => objectValue(x) ? [objectValue(x)!] : []) : []
import { availableFeature, type ManualFeatureValue } from './feature-entry'
export const factKey = (nodeKey: string, featureKey: string) => JSON.stringify([nodeKey, featureKey])
export type FeatureChange = { nodeKey?: string; featureKey: string; value: ManualFeatureValue | null; candidateId?: string }
export type ObjectRow = { kind: 'object'; key: string; node: JsonObject; depth: number; root: boolean; mapping?: JsonObject }
export type FeatureRow = { kind: 'feature'; key: string; node: JsonObject; nodeKey: string; definition: JsonObject; fact?: JsonObject; candidates: JsonObject[]; depth: number; orphan?: boolean; reference?: JsonObject }
export type TreeRow = ObjectRow | FeatureRow
export function valueText(value: unknown): string { return value === undefined || value === null ? '未填写' : Array.isArray(value) ? value.join('、') : typeof value === 'boolean' ? value ? '是' : '否' : String(value) }
export function featureUsage(definition: JsonObject) {
  const policy = objectValue(definition['matchPolicy'])
  return !Array.isArray(definition['purposes']) || !definition['purposes'].some(p => ['configuration_input', 'selection_constraint', 'substitution', 'inspection'].includes(String(p))) ? '仅记录' : definition['ownerKind'] === 'root' ? '整机召回' : '组件校验'
}
export function objectFeatureRows(detail: JsonObject, collapsed: Set<string>, query: string, category: string, pendingOnly: boolean): TreeRow[] {
  const workspace = objectValue(detail['workspace']), root = objectValue(detail['root']) ?? {}
  const nodes = objectArray(detail['nodes'])
  const definitions = objectArray(workspace?.['definitions'])
  const facts = [...objectArray(detail['features']), ...objectArray(detail['nodeFeatures'])]
  const candidateList = objectArray(workspace?.['candidates']).filter(c => c['status'] === 'pending')
  const componentMapping = objectValue(workspace?.['componentMapping'])
  const mappingItems = new Map(objectArray(componentMapping?.['items']).map(item => [stringValue(item['nodeKey']), item]))
  const mappingTargets = new Map(objectArray(componentMapping?.['targets']).map(item => [stringValue(item['nodeKey']), item]))
  const nodeKeys = new Map(objectArray(workspace?.['nodeFeatureKeys']).map(n => [stringValue(n['nodeKey']), Array.isArray(n['featureKeys']) ? n['featureKeys'] as string[] : []]))
  const references = objectArray(workspace?.['featureReferences'])
  // Preview a confirmed draft mapping in the Tree before the new revision is saved.
  // The server remains authoritative; this only projects target-owned definitions and read-only references.
  for (const mapping of mappingItems.values()) {
    if (stringValue(mapping['status']) !== 'mapped') continue
    const nodeKey = stringValue(mapping['nodeKey']), target = mappingTargets.get(stringValue(mapping['superBomNodeKey']))
    if (!nodeKey || !target) continue
    const targetFeatureKeys = Array.isArray(target['ownFeatureKeys']) ? target['ownFeatureKeys'].filter((key): key is string => typeof key === 'string') : []
    nodeKeys.set(nodeKey, [...new Set([...(nodeKeys.get(nodeKey) ?? []), ...targetFeatureKeys])])
    for (const source of objectArray(target['rootReferences'])) {
      const featureKey = stringValue(source['featureKey'])
      if (!featureKey || references.some(reference => stringValue(reference['nodeKey']) === nodeKey && stringValue(reference['featureKey']) === featureKey)) continue
      references.push({ nodeKey, featureKey, sourceResolved: true, sourceNodeKey: '', sourceName: '整机', usages: [] })
    }
  }
  // Proposed class features remain visibly provisional; server requires classification review before saving facts.
  for (const n of objectArray(workspace?.['proposedNodeFeatureKeys'])) {
    const key = stringValue(n['nodeKey'])
    nodeKeys.set(key, [...new Set([...(nodeKeys.get(key) ?? []), ...(Array.isArray(n['featureKeys']) ? n['featureKeys'].filter((k): k is string => typeof k === 'string') : [])])])
  }
  const byParent = new Map<string, JsonObject[]>()
  const allKeys = new Set(nodes.map(n => stringValue(n['nodeKey'])))
  for (const n of nodes) {
    const p = stringValue(n['parentNodeKey']); const key = allKeys.has(p) ? p : ''
    byParent.set(key, [...(byParent.get(key) ?? []), n])
  }
  const queryText = query.trim().toLocaleLowerCase(), filtering = !!queryText || category !== 'all' || pendingOnly
  const seen = new Set<string>()
  function visit(node: JsonObject, depth: number): TreeRow[] {
    const key = stringValue(node['nodeKey']); if (seen.has(key)) return []; seen.add(key)
    const isRoot = !stringValue(node['parentNodeKey']) && numberValue(node['level']) === 0
    const localFacts = facts.filter(f => stringValue(f['nodeKey']) === key || isRoot && !stringValue(f['nodeKey']))
    const defs = definitions.filter(f => (isRoot && f['ownerKind'] === 'root') || nodeKeys.get(key)?.includes(stringValue(f['key'])))
    const own: FeatureRow[] = defs.map(definition => {
      const nodeKey = definition['ownerKind'] === 'root' ? '' : key, fkey = stringValue(definition['key'])
      return { kind: 'feature', key: factKey(nodeKey, fkey), node, nodeKey, definition, fact: facts.find(f => stringValue(f['nodeKey']) === nodeKey && f['featureKey'] === fkey), candidates: candidateList.filter(c => stringValue(c['nodeKey']) === nodeKey && c['featureKey'] === fkey), depth: depth + 1 }
    })
    for (const fact of localFacts) if (!own.some(f => f.definition['key'] === fact['featureKey'] && f.nodeKey === stringValue(fact['nodeKey']))) own.push({ kind: 'feature', key: factKey(stringValue(fact['nodeKey']), stringValue(fact['featureKey'])), node, nodeKey: stringValue(fact['nodeKey']), definition: { key: fact['featureKey'] ?? '', name: fact['featureName'] ?? '' }, fact, candidates: [], depth: depth + 1, orphan: true })
    for (const reference of references.filter(r => r['nodeKey'] === key)) {
      const definition = definitions.find(d => d['key'] === reference['featureKey'])
      if (!definition) continue
      const sourceKey = stringValue(reference['sourceNodeKey']), resolved = reference['sourceResolved'] === true
      own.push({ kind: 'feature', key: JSON.stringify(['reference', key, reference['featureKey']]), node, nodeKey: key, definition, reference, depth: depth + 1,
        fact: resolved ? facts.find(f => stringValue(f['nodeKey']) === sourceKey && f['featureKey'] === reference['featureKey']) : undefined,
        candidates: resolved ? candidateList.filter(c => stringValue(c['nodeKey']) === sourceKey && c['featureKey'] === reference['featureKey']) : [] })
    }
    const objectMatches = `${stringValue(node['name'])} ${stringValue(node['itemNumber'])} ${key}`.toLocaleLowerCase().includes(queryText)
    const shown = own.filter(f => (category === 'all' || f.definition['categoryKey'] === category) && (!pendingOnly || f.candidates.length > 0 || f.orphan || !f.fact) && (!queryText || objectMatches || `${stringValue(f.definition['name'])} ${stringValue(f.definition['key'])}`.toLocaleLowerCase().includes(queryText)))
    const children = (byParent.get(key) ?? []).flatMap(n => visit(n, depth + 1))
    if (filtering && !shown.length && !children.length && !(queryText && objectMatches && category === 'all' && !pendingOnly)) return []
    return [{ kind: 'object', key, node, depth, root: isRoot, mapping: mappingItems.get(key) }, ...(!filtering && collapsed.has(key) ? [] : [...shown, ...children])]
  }
  if (!nodes.length && facts.length) return visit({ nodeKey: '__root__', name: root['name'] ?? '整机', level: 0 }, 0)
  return [...(byParent.get('') ?? []).flatMap(n => visit(n, 0)), ...nodes.filter(n => !seen.has(stringValue(n['nodeKey']))).flatMap(n => visit(n, 0))]
}
export function featureInput(row: FeatureRow) { return availableFeature(row.definition) }
