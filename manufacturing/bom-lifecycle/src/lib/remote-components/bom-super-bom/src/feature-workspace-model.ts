import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { ownerKindLabels } from '../../../domain/super-bom-labels'
const objectArray = (value: unknown): JsonObject[] =>
  Array.isArray(value) ? (value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) as JsonObject[]) : []
const stringValue = (value: unknown) => (typeof value === 'string' ? value : '')
export interface OwnerTarget {
  kind: string
  ref: string
  name: string
  parent?: string
  depth?: number
  nodeRef?: string
  mergedOwners?: OwnerTarget[]
}
export const ownerTargetId = (target: OwnerTarget) => `${target.kind}:${target.ref}`
export function featureOwnerTargets(model: JsonObject): OwnerTarget[] {
  const targets: OwnerTarget[] = [{ kind: 'root', ref: 'root', name: '整机' }]
  for (const c of objectArray(model['objectClasses']))
    targets.push({
      kind: 'object_class',
      ref: stringValue(c['key']),
      name: c['key'] === 'source_object' ? '来源对象（待工程分类）' : stringValue(c['name']),
      parent: c['parentClassId'] ? `object_class:${stringValue(c['parentClassId'])}` : undefined,
    })
  for (const r of objectArray(model['componentRoles']))
    targets.push({ kind: 'component_role', ref: stringValue(r['key']), name: stringValue(r['name']) })
  for (const n of objectArray(model['nodes']))
    targets.push({
      kind: 'structure_node',
      ref: stringValue(n['nodeKey']),
      name: stringValue(n['description']),
      parent: n['parentNodeKey'] ? `structure_node:${stringValue(n['parentNodeKey'])}` : undefined,
    })
  for (const a of [
    ...objectArray(model['featureAssignments']).map((a) => ({
      kind: stringValue(a['ownerKind']),
      ref: stringValue(a['ownerRef']),
    })),
    ...objectArray(model['featureUsages']).map((u) => ({
      kind: stringValue(u['targetOwnerKind']),
      ref: stringValue(u['targetOwnerRef']),
    })),
  ]) {
    if (!targets.some((t) => t.kind === a.kind && t.ref === a.ref))
      targets.push({ ...a, name: `${ownerKindLabels[a.kind] || a.kind}：${a.ref}` })
  }
  // These edges describe class inheritance or explicit configuration hierarchy only.
  const sorted: OwnerTarget[] = [],
    visited = new Set<string>()
  function visit(t: OwnerTarget, depth: number) {
    if (visited.has(ownerTargetId(t))) return
    visited.add(ownerTargetId(t))
    sorted.push({ ...t, depth })
    targets.filter((c) => c.parent === ownerTargetId(t)).forEach((c) => visit(c, depth + 1))
  }
  targets.filter((t) => !t.parent || !targets.some((p) => ownerTargetId(p) === t.parent)).forEach((t) => visit(t, 0))
  targets.forEach((t) => visit(t, 0))
  return sorted
}
export interface FeatureRow {
  definition: JsonObject
  assignment?: JsonObject
  usage?: JsonObject
  usages?: JsonObject[]
  inherited?: boolean
}

/** Only explicit class/role bindings inherit attributes; composition never does. */
export function relatedFeatureRows(model: JsonObject, target: OwnerTarget): FeatureRow[] {
  const definitions = objectArray(model['featureDefinitions'])
  const assignments = objectArray(model['featureAssignments'])
  const classes = objectArray(model['objectClasses'])
  const owners: OwnerTarget[] = [target]
  const addClass = (ref: string) => {
    const seen = new Set<string>()
    while (ref && !seen.has(ref)) {
      seen.add(ref)
      if (!owners.some(o => o.kind === 'object_class' && o.ref === ref))
        owners.push({ kind: 'object_class', ref, name: '' })
      ref = stringValue(classes.find(c => c['key'] === ref)?.['parentClassId'])
    }
  }
  if (target.kind === 'object_class') addClass(target.ref)
  if (target.kind === 'structure_node') {
    const node = objectArray(model['nodes']).find(n => n['nodeKey'] === target.ref)
    const role = stringValue(node?.['componentRoleRef'])
    if (role) owners.push({ kind: 'component_role', ref: role, name: '' })
    addClass(stringValue(node?.['objectClassRef']))
  }
  // allowedClassRefs are alternatives, not multiple inheritance for a role.
  const result: FeatureRow[] = []
  const inheritedDefinitions = new Set<string>()
  for (const owner of owners) {
    for (const assignment of assignments.filter(a => a['ownerKind'] === owner.kind && a['ownerRef'] === owner.ref)) {
      const definition = definitions.find(d => d['key'] === assignment['definitionRef'])
      if (!definition) continue
      const id = stringValue(definition['key'])
      if (owner !== target && inheritedDefinitions.has(id)) continue
      result.push({ definition, assignment, inherited: owner !== target })
      inheritedDefinitions.add(id)
    }
  }
  const byAssignment = new Map<string, FeatureRow>()
  for (const usage of objectArray(model['featureUsages'])) {
    if (!owners.some(o => usage['targetOwnerKind'] === o.kind && usage['targetOwnerRef'] === o.ref)) continue
    const key = stringValue(usage['sourceAssignmentRef'])
    const assignment = assignments.find(a => a['key'] === key)
    const definition = definitions.find(d => d['key'] === assignment?.['definitionRef'])
    if (!definition) continue
    const row = byAssignment.get(key)
    if (row) row.usages!.push(usage)
    else {
      const next = { definition, assignment, usage, usages: [usage] }
      byAssignment.set(key, next)
      result.push(next)
    }
  }
  return result
}

export type FeatureViewMode = 'structure' | 'classes' | 'roles'
export function featureDisplayTargets(model: JsonObject, mode: FeatureViewMode = 'structure'): OwnerTarget[] {
  const all = featureOwnerTargets(model)
  const root = all.find(t => t.kind === 'root')!
  const nodes = all.filter(t => t.kind === 'structure_node')
  const others = all.filter(t => !['root', 'object_class', 'component_role', 'structure_node'].includes(t.kind))
  if (mode !== 'structure')
    return [root, ...all.filter(t => t.kind === (mode === 'classes' ? 'object_class' : 'component_role'))]
  if (!nodes.length) return all
  const top = nodes.filter(n => !n.parent)
  const merged = top.length === 1 ? top[0] : undefined
  const displayRoot: OwnerTarget = { ...root, nodeRef: merged?.ref,
    name: merged ? `${root.name} · ${merged.name}` : root.name,
    mergedOwners: merged ? [merged] : [] }
  return [displayRoot, ...nodes.filter(n => n !== merged).map(n => ({ ...n, nodeRef: n.ref,
    parent: !n.parent || (merged && n.parent === ownerTargetId(merged)) ? ownerTargetId(root) : n.parent,
    depth: (n.depth || 0) + (merged ? 0 : 1) })), ...others]
}

/** Preserve global assignment ordering; add new owners after the existing entries. */
export function replaceAssignments(all: JsonObject[], key: string, next: JsonObject[]): JsonObject[] {
  const remaining = new Map(next.map((a) => [a['key'], a]))
  const result: JsonObject[] = []
  for (const a of all) {
    if (a['definitionRef'] !== key) result.push(a)
    else {
      const value = remaining.get(a['key'])
      if (value) {
        result.push(value)
        remaining.delete(a['key'])
      }
    }
  }
  return [...result, ...remaining.values()]
}

export interface FeatureTreeRow {
  id: string
  parent?: string
  depth: number
  target: OwnerTarget
  feature?: FeatureRow
}
export function featureTreeRows(model: JsonObject, search = '', category = 'all', pending?: Set<string>, mode: FeatureViewMode = 'structure'): FeatureTreeRow[] {
  const targets = featureDisplayTargets(model, mode),
    definitions = objectArray(model['featureDefinitions']),
    assignments = objectArray(model['featureAssignments'])
  if (definitions.some((d) => !assignments.some((a) => a['definitionRef'] === d['key'])))
    targets.push({ kind: 'unassigned', ref: 'unassigned', name: '待指定对象' })
  const result: FeatureTreeRow[] = [],
    term = search.trim().toLocaleLowerCase()
  const visit = (target: OwnerTarget) => {
    const targetId = ownerTargetId(target)
    const direct = target.kind === 'unassigned'
      ? definitions.filter(d => !assignments.some(a => a['definitionRef'] === d['key'])).map(definition => ({ definition } as FeatureRow))
      : [target, ...(target.mergedOwners || [])].flatMap(t => relatedFeatureRows(model, t))
    const own = direct.filter(
      (f) =>
        (!term || `${target.name} ${f.definition['name']} ${f.definition['key']}`.toLocaleLowerCase().includes(term)) &&
        (category === 'all' || f.definition['categoryKey'] === category || f.definition['requirementCategoryCode'] === category) &&
        (!pending || pending.has(stringValue(f.definition['key']))),
    )
    const start = result.length
    result.push({ id: targetId, parent: target.parent, depth: target.depth || 0, target })
    for (const feature of own)
      result.push({
        id: `feature:${targetId}:${feature.assignment?.['key'] || feature.definition['key']}:${feature.usage ? 'reference' : feature.inherited ? 'inherited' : 'own'}`,
        parent: targetId,
        depth: (target.depth || 0) + 1,
        target,
        feature,
      })
    targets.filter((t) => t.parent === targetId).forEach(visit)
    if (
      (term || category !== 'all' || pending) &&
      result.length === start + 1 &&
      !(!pending && category === 'all' && target.name.toLocaleLowerCase().includes(term))
    )
      result.splice(start, 1)
  }
  targets.filter((t) => !t.parent || !targets.some((parent) => ownerTargetId(parent) === t.parent)).forEach(visit)
  return result
}
export function visibleFeatureTreeRows(rows: FeatureTreeRow[], closed: Set<string>, filtered = false) {
  const byId = new Map(rows.map((row) => [row.id, row]))
  return rows.filter((row) => {
    let parent = row.parent
    while (parent) {
      if (!filtered && closed.has(parent)) return false
      parent = byId.get(parent)?.parent
    }
    return true
  })
}
