import type { StudioProduct } from '../../document-bom/contracts'
import type { ObjectComparison } from '../../domain/pbom-object-comparison'
import { referenceConstraintStatus, referenceRankingReason, REFERENCE_MATCH_ALGORITHM } from '../../domain/pbom-reference-structure'
export type MatchCandidate = StudioProduct['candidates'][number]
export function canAssessCandidate(candidate: MatchCandidate | undefined): boolean {
  return Boolean(candidate?.assessment && candidate.assessment.state !== 'unavailable')
}
export function candidateAssessmentKey(candidate: MatchCandidate) {
  if (candidate.admission === 'blocked' || candidate.assessment?.reason === 'required_constraint_conflict') return 'matchAdmissionBlocked' as const
  if (candidate.admission === 'unresolved' || candidate.assessment?.reason === 'required_constraint_unresolved') return 'matchAdmissionUnknown' as const
  if (candidate.assessment?.state === 'matched') return 'matchAssessmentMatched' as const
  if (candidate.assessment?.state === 'changes') return 'matchAssessmentChanges' as const
  return candidate.assessment?.reason === 'structure_invalid' ? 'matchStructureUnavailable' as const : 'matchAssessmentRematch' as const
}
export function candidateBlockers(candidate: MatchCandidate, product: StudioProduct) {
  return candidateObjectRows(candidate, product).filter(row => referenceConstraintStatus(row) !== 'passed')
}
export function activeMatchCandidate(product: StudioProduct, candidateId?: string) {
  return product.candidates.find(c => c.id === candidateId) ?? product.candidates.find(c => c.selected) ?? product.candidates[0]
}
export function recommendationReasonKey(product: StudioProduct) {
  if (product.matchRetrieval?.version !== REFERENCE_MATCH_ALGORITHM) return 'matchOldRanking' as const
  const [first, second] = product.candidates
  if (!first?.eligible) return 'matchCannotAdopt' as const
  if (!second) return 'matchRecommendOnly' as const
  if (!first.objectSummary || !first.structureComparison || !first.admission || !second.objectSummary || !second.structureComparison || !second.admission) return 'matchRematchHelp' as const
  const reason = referenceRankingReason(
    { ...first, objectSummary: first.objectSummary, structureComparison: first.structureComparison, admission: first.admission },
    { ...second, objectSummary: second.objectSummary, structureComparison: second.structureComparison, admission: second.admission }
  )
  return ({ admission: 'matchRecommendAdmission', complete: 'matchRecommendComplete', core: 'matchRecommendCore', structure: 'matchRecommendStructure',
    features: 'matchRecommendFeatures', changes: 'matchRecommendChanges', verification: 'matchRecommendVerification', stable: 'matchRecommendTie' } as const)[reason]
}
export function candidateObjectRows(candidate: MatchCandidate, product: StudioProduct): ObjectComparison[] {
  if (candidate.objectComparisons) return candidate.objectComparisons
  return (candidate.comparisons ?? []).map(r => ({ featureKey: r.featureKey, featureName: r.featureName, definitionRef: r.featureKey,
    objectKey: 'root', objectName: '整机', ownerKind: 'root', ownerRef: 'root', nodeKey: null, parentNodeKey: null, mappingCandidates: [], status: r.status,
    caseValue: r.caseValue, referenceValue: r.referenceValue, caseUnit: r.caseUnit, referenceUnit: r.referenceUnit, required: r.required, weight: r.weight, mode: 'recorded', impacts: [],
    evidence: product.features.filter(f => f.key === r.featureKey && f.evidence).map(f => ({ sourceId: f.evidence!.sourceId, sourceRevision: f.evidence!.sourceRevision ?? '', chunkId: f.evidence!.anchor?.blockId ?? '', quote: f.evidence!.excerpt.zh_Hans ?? f.evidence!.excerpt.en_US ?? '', ...(f.evidence!.originalPage ? { page: f.evidence!.originalPage } : {}) })),
    referenceEvidence: null }))
}
export interface MatchObject { key: string; name: string; nodeKey: string | null; parentKey: string | null; rows: ObjectComparison[]; depth: number }
export function matchObjectGroups(rows: ObjectComparison[]): MatchObject[] {
  const map = new Map<string, MatchObject>()
  for (const row of rows) {
    const group = map.get(row.objectKey) ?? { key: row.objectKey, name: row.objectName, nodeKey: row.nodeKey, parentKey: row.parentNodeKey ? `node:${row.parentNodeKey}` : null, rows: [], depth: 0 }
    group.rows.push(row); map.set(group.key, group)
  }
  for (const group of map.values()) { const seen = new Set([group.key]); let parent = group.parentKey
    while (parent && map.has(parent) && !seen.has(parent)) { seen.add(parent); group.depth++; parent = map.get(parent)!.parentKey }
  }
  const ordered: MatchObject[] = [], emitted = new Set<string>()
  const add = (group: MatchObject) => { if (emitted.has(group.key)) return; emitted.add(group.key); if (group.parentKey && map.has(group.parentKey)) add(map.get(group.parentKey)!); ordered.push(group) }
  for (const group of map.values()) add(group)
  return ordered
}
