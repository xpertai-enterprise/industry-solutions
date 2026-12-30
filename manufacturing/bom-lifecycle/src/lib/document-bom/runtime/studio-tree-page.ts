import { z } from 'zod/v3'
import { bomNodeSchema, text, type StudioBomNode } from '../contracts'
import type { EngineeringLine } from './engineering'
import { DomainRuleViolation } from '../../domain/errors'

export const STUDIO_TREE_PAGE_SIZE = 50
export const STUDIO_BOM_SEARCH_LIMIT = 200
export const studioTreePageSchema = z.object({
  artifactId: z.string(), nodes: z.array(bomNodeSchema), total: z.number(), matching: z.number(),
  page: z.number(), pageSize: z.number(), hasMore: z.boolean(), globalIssues: z.array(z.string()).default([])
})
export type StudioTreePage = z.infer<typeof studioTreePageSchema>

/** A page carries ancestors for search hits so a partial tree never invents roots. */
export function projectStudioTreePage(lines: readonly EngineeringLine[], input: { artifactId: string; parentKey?: string; search?: string; page?: number; changedKeys?: ReadonlySet<string>; issueKeys?: ReadonlySet<string>; globalIssues?: string[] }): StudioTreePage {
  const byKey = new Map(lines.map(line => [line.key, line]))
  const children = new Map<string | null, EngineeringLine[]>()
  for (const line of lines) {
    if (line.parentKey && !byKey.has(line.parentKey)) throw new DomainRuleViolation('bom_parent_missing', 'BOM parent is missing')
    const list = children.get(line.parentKey) ?? []
    list.push(line); children.set(line.parentKey, list)
  }
  if (byKey.size !== lines.length) throw new DomainRuleViolation('duplicate_bom_node', 'BOM node keys must be unique')
  if (input.parentKey && !byKey.has(input.parentKey)) throw new DomainRuleViolation('bom_node_missing', 'BOM node is missing from this version')
  const counts = new Map<string, { changes: number; issues: number }>()
  const visiting = new Set<string>()
  const count = (line: EngineeringLine): { changes: number; issues: number } => {
    const cached = counts.get(line.key)
    if (cached) return cached
    if (visiting.has(line.key)) throw new DomainRuleViolation('bom_cycle', 'BOM contains a cycle')
    visiting.add(line.key)
    const value = { changes: line.change !== 'unchanged' || input.changedKeys?.has(line.key) ? 1 : 0, issues: line.status === 'active' && (line.materialStatus === 'placeholder' || input.issueKeys?.has(line.key)) ? 1 : 0 }
    for (const child of children.get(line.key) ?? []) { const nested = count(child); value.changes += nested.changes; value.issues += nested.issues }
    visiting.delete(line.key); counts.set(line.key, value); return value
  }
  for (const line of lines) count(line)
  const search = input.search?.trim().toLocaleLowerCase()
  const roots = children.get(null) ?? []
  const candidates = search ? lines.filter(line => `${line.key} ${line.name} ${line.materialNo}`.toLocaleLowerCase().includes(search))
    : input.parentKey ? children.get(input.parentKey) ?? [] : roots.flatMap(root => children.get(root.key) ?? [])
  const page = input.page ?? 1
  const selected = new Set<string>(!search && !input.parentKey ? roots.map(line => line.key) : [])
  const include = (line: EngineeringLine) => {
    selected.add(line.key)
    let parent = line.parentKey
    while (parent) { selected.add(parent); parent = byKey.get(parent)!.parentKey }
  }
  candidates.slice((page - 1) * STUDIO_TREE_PAGE_SIZE, page * STUDIO_TREE_PAGE_SIZE).forEach(include)
  if (input.parentKey) include(byKey.get(input.parentKey)!)
  const nodes: StudioBomNode[] = lines.filter(line => selected.has(line.key)).map(line => ({
    key: line.key, parentKey: line.parentKey, name: text(line.name, line.name), materialNo: line.materialNo,
    quantity: line.quantity, unit: line.unit, change: line.change, childCount: children.get(line.key)?.length ?? 0,
    descendantChanges: counts.get(line.key)!.changes, descendantIssues: counts.get(line.key)!.issues
  }))
  return { artifactId: input.artifactId, nodes, total: lines.length, matching: candidates.length, page, pageSize: STUDIO_TREE_PAGE_SIZE, hasMore: page * STUDIO_TREE_PAGE_SIZE < candidates.length, globalIssues: input.globalIssues ?? [] }
}
