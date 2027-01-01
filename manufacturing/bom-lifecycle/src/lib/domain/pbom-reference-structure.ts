import { z } from 'zod/v3'
import { compareStructure, describeStructure } from './bom-structure'
import { structureIdentity, type QuantityStructureNode } from './bom-structure-target'
import { convertEngineeringValue } from './component-constraints'
import { type ObjectMatchSummary, type ObjectComparison } from './pbom-object-comparison'
import { DomainRuleViolation } from './errors'

export const REFERENCE_MATCH_ALGORITHM = 'family-feature-structure-v4' as const
export const referenceAdmissionSchema = z.enum(['passed', 'blocked', 'unresolved'])
export const referenceStructureSchema = z.object({
  version: z.literal('pbom-structure-v1'), status: z.enum(['evaluated', 'unavailable']), score: z.number().min(0).max(100).nullable(),
  targets: z.number(), aligned: z.number(), missing: z.number(), extra: z.number(), unknown: z.number(),
  relationshipChanges: z.number(), quantityChanges: z.number(), fullMatch: z.boolean(),
  mappings: z.array(z.object({ target: z.string(), candidate: z.string().nullable(), status: z.enum(['aligned', 'missing', 'ambiguous']),
    differences: z.array(z.string()) }).strict()), detailsTruncated: z.boolean(), warnings: z.array(z.string())
}).strict()
export type ReferenceStructure = z.infer<typeof referenceStructureSchema>
export const referenceRetrievalSchema = z.object({
  version: z.enum(['family-feature-structure-v1', 'family-feature-structure-v2', 'family-feature-structure-v3', REFERENCE_MATCH_ALGORITHM]), complete: z.boolean(), scanned: z.number(), qualified: z.number(),
  blocked: z.number(), unresolved: z.number(), returned: z.number(), sourceFingerprint: z.string(), targetNodes: z.number(), targetWarnings: z.array(z.string())
}).strict()

type ConstraintComparison = Pick<ObjectComparison, 'status' | 'required' | 'priority' | 'missingPolicy' | 'referenceMappings'>
export function referenceAdmission(rows: ConstraintComparison[]): z.infer<typeof referenceAdmissionSchema> {
  const states = rows.map(referenceConstraintStatus)
  return states.includes('blocked') ? 'blocked' : states.includes('unresolved') ? 'unresolved' : 'passed'
}
export function referenceConstraintStatus(row: ConstraintComparison): z.infer<typeof referenceAdmissionSchema> {
  // A missing PBOM fact can be reviewed on a draft. It earns no match points.
  if (row.status === 'matched' || row.status === 'reference_missing') return 'passed'
  if (row.status === 'reference_mapping_unresolved' && !row.referenceMappings?.some(m => m.status !== 'unmapped')) return 'passed'
  if (row.status === 'value_mismatch') return row.required ? 'blocked' : 'passed'
  return row.required || row.priority === 'core' || row.missingPolicy === 'block' ? 'unresolved' : 'passed'
}

/** Align occurrences once, parent first. Ties remain unknown instead of depending on row order. */
export function compareReferenceStructure(targets: QuantityStructureNode[], candidates: QuantityStructureNode[], family: string, warnings: string[] = [], unknownTargets = 0): ReferenceStructure {
  const td = describeStructure(targets, family), cd = describeStructure(candidates, family)
  const result: ReferenceStructure = { version: 'pbom-structure-v1', status: targets.length ? 'evaluated' : 'unavailable', score: null,
    targets: targets.length, aligned: 0, missing: 0, extra: 0, unknown: unknownTargets, relationshipChanges: 0, quantityChanges: 0,
    fullMatch: false, mappings: [], detailsTruncated: false, warnings: [...warnings] }
  if (!targets.length) return result
  const used = new Set<string>(), aligned = new Map<string, string>(), reserved = new Set<string>()
  const identity = new Map<string, QuantityStructureNode[]>(), children = new Map<string, QuantityStructureNode[]>()
  const targetKeys = new Set(targets.map(n => n.nodeKey)), uncertain = new Set<string>()
  for (const node of candidates) {
    for (const [map, key] of [[identity, structureIdentity(node)], [children, node.parentNodeKey ?? '']] as const) {
      const bucket = map.get(key) ?? []; bucket.push(node); map.set(key, bucket)
    }
  }
  const ordered = [...targets].sort((a,b) => td.get(a.nodeKey)!.ancestorPath.length - td.get(b.nodeKey)!.ancestorPath.length || a.nodeKey.localeCompare(b.nodeKey))
  let matchedScore = 0, comparisons = 0
  for (const target of ordered) {
    const descriptor = td.get(target.nodeKey)!, differences: string[] = []
    const explicit = identity.get(target.nodeKey) ?? []
    const parent = target.parentNodeKey ? aligned.get(target.parentNodeKey) : null
    const pool = explicit.length ? explicit : (children.get(parent ?? '') ?? []).filter(n => (!target.parentNodeKey || parent) && !targetKeys.has(structureIdentity(n)))
    comparisons += pool.length
    if (comparisons > 500000) throw new DomainRuleViolation('pbom_structure_too_broad', '结构对应范围过大，请补充明确的节点映射后重新匹配')
    const scored = pool.filter(n => !used.has(n.nodeKey)).map(node => ({ node, compared: compareStructure(descriptor, cd.get(node.nodeKey)!) }))
      .filter(x => !x.compared.incompatible && (explicit.length || x.compared.matched.some(k => ['materialClass','role','position'].includes(k))))
      .sort((a,b) => b.compared.score-a.compared.score)
    const best = scored[0]
    const competingTarget = best && !explicit.length && targets.some(other => other.nodeKey !== target.nodeKey && other.parentNodeKey === target.parentNodeKey && !identity.has(other.nodeKey) && !aligned.has(other.nodeKey)
      && (() => { const alternative = compareStructure(td.get(other.nodeKey)!, cd.get(best.node.nodeKey)!); return !alternative.incompatible && alternative.score === best.compared.score })())
    const ambiguous = Boolean(best && (explicit.length > 1 || scored[1]?.compared.score === best.compared.score || competingTarget))
    if (ambiguous || (target.parentNodeKey && uncertain.has(target.parentNodeKey)) || (!explicit.length && !descriptor.materialClass && !descriptor.role && !descriptor.position)) {
      result.unknown++; scored.forEach(x => reserved.add(x.node.nodeKey))
      uncertain.add(target.nodeKey)
      result.mappings.push({ target: target.nodeKey, candidate: null, status: 'ambiguous', differences: ['occurrence_unresolved'] }); continue
    }
    if (!best) {
      result.missing++; result.mappings.push({ target: target.nodeKey, candidate: null, status: 'missing', differences: ['node_missing'] }); continue
    }
    const candidate = best.node, compared = best.compared, candidateDescriptor = cd.get(candidate.nodeKey)!
    used.add(candidate.nodeKey); aligned.set(target.nodeKey, candidate.nodeKey); result.aligned++
    differences.push(...compared.unknown)
    if (!descriptor.materialClass && !descriptor.role) differences.push('target_semantics_unknown')
    if (descriptor.position && candidateDescriptor.position && descriptor.position !== candidateDescriptor.position) differences.push('position_changed')
    if (target.parentNodeKey ? !parent || candidate.parentNodeKey !== parent : Boolean(candidate.parentNodeKey)) {
      result.relationshipChanges++; differences.push('parent_changed')
    }
    const quantity = convertEngineeringValue(candidate.quantity, candidate.unit, target.unit)
    if (target.quantityUnknown || quantity === undefined) differences.push('quantity_unknown')
    else if (Math.abs(quantity-target.quantity) > Number.EPSILON * Math.max(1, Math.abs(quantity), Math.abs(target.quantity)) * 4) { result.quantityChanges++; differences.push('quantity_changed') }
    const knownDifferences = new Set(['quantity_changed', 'parent_changed', 'position_changed'])
    if (differences.some(d => !knownDifferences.has(d))) result.unknown++
    // Normalize only against criteria actually present on the target, not a fictitious 100 points.
    const possible = compareStructure(descriptor, descriptor).score
    if (compared.score < possible && !compared.unknown.length && !differences.includes('position_changed')) differences.push('structure_changed')
    matchedScore += possible ? Math.min(compared.score, possible) / possible * (differences.includes('parent_changed') ? 0.5 : 1) * (differences.includes('quantity_changed') ? 0.9 : 1) : 0
    result.mappings.push({ target: target.nodeKey, candidate: candidate.nodeKey, status: 'aligned', differences })
  }
  result.extra = candidates.filter(n => !used.has(n.nodeKey) && !reserved.has(n.nodeKey)).length
  result.score = Math.round(matchedScore / Math.max(targets.length + result.extra, 1) * 10000) / 100
  result.fullMatch = !result.missing && !result.extra && !result.unknown && !warnings.length && result.mappings.every(m => !m.differences.length)
  result.detailsTruncated = result.mappings.length > 40
  result.mappings = result.mappings.slice(0,40)
  return result
}

interface RankedReference {
  id: string; code: string; version: string; eligible: boolean; objectSummary: ObjectMatchSummary;
  admission: z.infer<typeof referenceAdmissionSchema>; structureComparison: ReferenceStructure
}
export function compareReferenceCandidates(a: RankedReference, b: RankedReference) {
  return referenceRankingCriteria(a,b).find(([difference]) => difference !== 0)?.[0] ?? 0
}
export function referenceRankingReason(a: RankedReference, b: RankedReference) {
  return referenceRankingCriteria(a,b).find(([difference]) => difference !== 0)?.[1] ?? 'stable'
}
type ReferenceRankingReason = 'admission' | 'complete' | 'core' | 'structure' | 'features' | 'changes' | 'verification' | 'stable'
/** The explanation uses the same first decisive criterion as the comparator. */
function referenceRankingCriteria(a: RankedReference, b: RankedReference): [number, ReferenceRankingReason][] {
  const rank = (x: RankedReference) => x.eligible ? 0 : x.admission === 'unresolved' ? 1 : 2
  const exact = (x: RankedReference) => x.objectSummary.compared > 0 && x.objectSummary.compared === x.objectSummary.matched && x.structureComparison.fullMatch
  const changes = (x: ReferenceStructure) => x.missing+x.extra+x.relationshipChanges+x.quantityChanges
  const mismatched = (x: ObjectMatchSummary) => x.mismatched ?? x.compared-x.matched-x.unresolved
  return [
    [rank(a)-rank(b), 'admission'], [Number(exact(b))-Number(exact(a)), 'complete'],
    [(b.objectSummary.core?.score ?? 0)-(a.objectSummary.core?.score ?? 0), 'core'],
    [(b.structureComparison.score ?? -1)-(a.structureComparison.score ?? -1), 'structure'],
    [a.structureComparison.unknown-b.structureComparison.unknown, 'structure'],
    [changes(a.structureComparison)-changes(b.structureComparison), 'structure'],
    [(a.objectSummary.required-a.objectSummary.requiredMatched)-(b.objectSummary.required-b.objectSummary.requiredMatched), 'admission'],
    [b.objectSummary.score-a.objectSummary.score, 'features'],
    [mismatched(a.objectSummary)-mismatched(b.objectSummary), 'changes'],
    [(a.objectSummary.knownChangedObjects ?? a.objectSummary.changedObjects)-(b.objectSummary.knownChangedObjects ?? b.objectSummary.changedObjects), 'changes'],
    [a.objectSummary.unresolved-b.objectSummary.unresolved, 'verification'],
    [a.code.localeCompare(b.code) || b.version.localeCompare(a.version) || a.id.localeCompare(b.id), 'stable']
  ]
}
