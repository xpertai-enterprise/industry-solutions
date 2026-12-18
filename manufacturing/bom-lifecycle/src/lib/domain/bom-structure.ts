import { z } from 'zod/v3'
import type { JsonObject } from './types'

export interface StructureNode {
  nodeKey: string; parentNodeKey?: string | null; attributes: JsonObject; referenceDesignator?: string
}
export const structureDescriptorSchema = z.object({
  materialClass: z.string().optional(), role: z.string().optional(), position: z.string().optional(),
  parentClass: z.string().optional(), productFamily: z.string().optional(),
  ancestorPath: z.array(z.string()), siblingRoles: z.record(z.number()), complete: z.boolean()
})
export type StructureDescriptor = z.infer<typeof structureDescriptorSchema>
export function structureText(attributes: JsonObject, key: string): string | undefined {
  const value = attributes[key]; return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** Saved engineering keys only. Neither names nor material codes imply an occurrence's role. */
export function describeStructure(nodes: StructureNode[], productFamily?: string): Map<string, StructureDescriptor> {
  const byKey = new Map(nodes.map(n => [n.nodeKey, n])), siblings = new Map<string, Record<string, number>>()
  for (const node of nodes) {
    const role = structureText(node.attributes, 'componentRole')
    if (!node.parentNodeKey || !role) continue
    const roles = siblings.get(node.parentNodeKey) ?? {}; roles[role] = (roles[role] ?? 0) + 1; siblings.set(node.parentNodeKey, roles)
  }
  return new Map(nodes.map(node => {
    const path: string[] = [], seen = new Set([node.nodeKey]); let parentKey = node.parentNodeKey, complete = true
    while (parentKey) {
      const parent = byKey.get(parentKey)
      if (!parent || seen.has(parentKey) || seen.size > 32) { complete = false; break }
      seen.add(parentKey)
      const kind = structureText(parent.attributes, 'objectClassRef'), role = structureText(parent.attributes, 'componentRole')
      path.unshift(JSON.stringify([kind ?? null, role ?? null])); parentKey = parent.parentNodeKey
    }
    return [node.nodeKey, { materialClass: structureText(node.attributes, 'objectClassRef'), role: structureText(node.attributes, 'componentRole'),
      position: node.referenceDesignator || structureText(node.attributes, 'referenceDesignator'),
      parentClass: node.parentNodeKey ? structureText(byKey.get(node.parentNodeKey)?.attributes ?? {}, 'objectClassRef') : undefined,
      productFamily, ancestorPath: path, siblingRoles: { ...(siblings.get(node.parentNodeKey ?? '') ?? {}) }, complete }]
  }))
}

export function compareStructure(target: StructureDescriptor, candidate: StructureDescriptor) {
  const matched: string[] = [], unknown: string[] = []; let score = 0, incompatible = false
  for (const [key, weight] of [['materialClass', 25], ['role', 25], ['parentClass', 15], ['position', 10], ['productFamily', 5]] as const) {
    if (!target[key]) continue
    if (!candidate[key]) unknown.push(key)
    else if (target[key] === candidate[key]) { score += weight; matched.push(key) }
    else if (key === 'materialClass' || key === 'role') incompatible = true
  }
  // Empty or entirely unmapped paths are not evidence of similarity.
  const meaningful = (path: string[]) => path.length > 0 && path.some(p => p !== '[null,null]')
  if (meaningful(target.ancestorPath)) {
    if (!candidate.complete || !meaningful(candidate.ancestorPath)) unknown.push('ancestorPath')
    else if (JSON.stringify(target.ancestorPath) === JSON.stringify(candidate.ancestorPath)) { score += 15; matched.push('ancestorPath') }
  }
  const roles = Object.keys(target.siblingRoles)
  if (roles.length) {
    const all = new Set([...roles, ...Object.keys(candidate.siblingRoles)])
    const overlap = [...all].reduce((sum, role) => sum + Math.min(target.siblingRoles[role] ?? 0, candidate.siblingRoles[role] ?? 0), 0)
    const total = [...all].reduce((sum, role) => sum + Math.max(target.siblingRoles[role] ?? 0, candidate.siblingRoles[role] ?? 0), 0)
    if (!Object.keys(candidate.siblingRoles).length) unknown.push('siblingRoles')
    else if (overlap) { score += Math.floor(5 * overlap / total); matched.push('siblingRoles') }
  }
  if (!target.complete || !candidate.complete) unknown.push('structure_context_incomplete')
  return { score, matched, unknown, incompatible }
}
