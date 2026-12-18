import type { JsonValue } from './types'

/** Read-only coverage of current facts, not extraction success or historical uplift. */
export interface OverviewRoot {
  id: string; name: string; itemNumber: string; productFamily: string; sourceSystem: string
  superBomVersionId: string; status: string; definitionKey?: string
}
export interface OverviewValue { rootId: string; featureKey: string; normalizedValue: JsonValue; valueSource: string }
export interface OverviewDefinition { key: string; name: string; assessed?: boolean }
export interface CoverageCounts {
  roots: number; expected: number; imported: number; agent: number; manual: number; other: number
  missing: number; unassessed: number; extra: number
}
export interface OverviewRow extends OverviewRoot {
  expected: number; covered: number; missing: number; missingNames: string[]; assessed: boolean
}
export interface PbomOverview {
  summary: CoverageCounts
  families: Array<CoverageCounts & { name: string }>
  sources: string[]; familyOptions: string[]
  items: OverviewRow[]; total: number; page: number; pageSize: number; generatedAt: string
  demo?: boolean
}
export interface OverviewFilter { sourceSystem?: string; productFamily?: string; missingOnly?: boolean; page?: number; pageSize?: number }
const counts = (): CoverageCounts => ({ roots: 0, expected: 0, imported: 0, agent: 0, manual: 0, other: 0, missing: 0, unassessed: 0, extra: 0 })
export function hasFeatureValue(value: JsonValue | undefined): boolean {
  if (typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value === 'string') return value.trim().length > 0
  return Array.isArray(value) && value.length > 0 && value.every(item => typeof item === 'string' && item.trim().length > 0)
}
export function featureOrigin(source: string): 'imported' | 'agent' | 'manual' | 'other' {
  if (['imported', 'sync', 'upload', 'upload:root_fact', 'upload:feature_sheet'].includes(source)) return 'imported'
  // Reserved explicit provenance; never infer Agent work from text or knowledge indexing.
  if (['agent:extraction', 'agent:reviewed'].includes(source)) return 'agent'
  if (source === 'manual') return 'manual'
  return 'other'
}
export function buildPbomOverview(roots: OverviewRoot[], values: OverviewValue[], definitions: Map<string, OverviewDefinition[]>, filter: OverviewFilter = {}): PbomOverview {
  const active = roots.filter(root => root.status === 'active')
  const selected = active.filter(root => (!filter.sourceSystem || root.sourceSystem === filter.sourceSystem) && (!filter.productFamily || root.productFamily === filter.productFamily))
  const byRoot = new Map<string, Map<string, OverviewValue>>()
  for (const value of values) {
    const group = byRoot.get(value.rootId) ?? new Map<string, OverviewValue>()
    group.set(value.featureKey, value); byRoot.set(value.rootId, group)
  }
  const summary = counts(), families = new Map<string, CoverageCounts & { name: string }>()
  const rows: OverviewRow[] = []
  for (const root of selected) {
    const family = families.get(root.productFamily) ?? { ...counts(), name: root.productFamily }
    families.set(root.productFamily, family)
    const own = counts(); own.roots = 1
    const schema = definitions.get(root.definitionKey ?? root.superBomVersionId)
    const facts = byRoot.get(root.id) ?? new Map<string, OverviewValue>()
    const missingNames: string[] = []
    if (!schema?.length) own.unassessed = 1
    else {
      const unique = new Map(schema.map(feature => [feature.key, feature]))
      own.expected = [...unique.values()].filter(d => d.assessed !== false).length
      for (const definition of unique.values()) {
        if (definition.assessed === false) { own.unassessed = 1; continue }
        const fact = facts.get(definition.key)
        if (fact && hasFeatureValue(fact.normalizedValue)) own[featureOrigin(fact.valueSource)]++
        else { own.missing++; missingNames.push(definition.name) }
      }
      own.extra = [...facts.keys()].filter(key => !unique.has(key)).length
    }
    for (const key of Object.keys(own) as Array<keyof CoverageCounts>) { summary[key] += own[key]; family[key] += own[key] }
    rows.push({ ...root, expected: own.expected, covered: own.expected - own.missing, missing: own.missing, missingNames, assessed: !own.unassessed })
  }
  const result = rows.filter(row => !filter.missingOnly || row.missing > 0).sort((a, b) => b.missing - a.missing || a.itemNumber.localeCompare(b.itemNumber) || a.id.localeCompare(b.id))
  const pageSize = Math.min(100, Math.max(1, Math.floor(filter.pageSize || 20)))
  const page = Math.min(Math.max(1, Math.floor(filter.page || 1)), Math.max(1, Math.ceil(result.length / pageSize)))
  return {
    summary, families: [...families.values()].sort((a, b) => b.missing - a.missing || a.name.localeCompare(b.name)),
    sources: [...new Set(active.map(root => root.sourceSystem))].sort(), familyOptions: [...new Set(active.map(root => root.productFamily))].sort(),
    items: result.slice((page - 1) * pageSize, page * pageSize), total: result.length, page, pageSize, generatedAt: new Date().toISOString()
  }
}
