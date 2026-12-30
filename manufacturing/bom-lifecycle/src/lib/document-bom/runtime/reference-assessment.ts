import type { ReferenceAssessment } from '../reference-assessment'
import { validateEngineeringTree, type EngineeringMatch } from './engineering'
import { referenceAdmission } from '../../domain/pbom-reference-structure'

export function documentReferenceAdmission(candidate: EngineeringMatch['candidates'][number]) {
  if (candidate.admission === 'blocked') return 'blocked'
  const rows = candidate.objectComparisons ?? candidate.comparisons
  if (!rows?.length) return candidate.admission
  // Reopen an earlier unresolved decision only if the frozen evidence contains the relaxed case.
  const admission = referenceAdmission(rows)
  if (candidate.admission === 'unresolved' && admission === 'passed' &&
      (!candidate.snapshot?.lines.length || !rows.some(r => r.status === 'reference_missing' || r.status === 'reference_mapping_unresolved'))) {
    return 'unresolved'
  }
  return admission
}

/** Recompute from the frozen snapshot, including searches saved before this policy existed. */
export function assessDocumentReference(candidate: EngineeringMatch['candidates'][number]): ReferenceAssessment {
  if (!candidate.snapshot) return { state: 'unavailable', reason: 'snapshot_missing' }
  if (!candidate.snapshot.lines.length || validateEngineeringTree(candidate.snapshot.lines).length) return { state: 'unavailable', reason: 'structure_invalid' }
  const admission = documentReferenceAdmission(candidate)
  if (admission === 'blocked') return { state: 'unavailable', reason: 'required_constraint_conflict' }
  if (admission === 'unresolved') return { state: 'unavailable', reason: 'required_constraint_unresolved' }
  const rows = candidate.objectComparisons ?? candidate.comparisons
  if (!rows?.length) return { state: 'unavailable', reason: 'comparisons_missing' }
  return rows.every(row => row.status === 'matched') && candidate.structureComparison?.fullMatch === true
    ? { state: 'matched', reason: 'features_matched' }
    : { state: 'changes', reason: 'differences_require_review' }
}
