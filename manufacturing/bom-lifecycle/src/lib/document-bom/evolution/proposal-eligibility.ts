import type { FeatureGapInput } from './contracts'
import { hasUnresolvedRequirement } from './requirement-classification'

/** Discovery is retained as evidence; only concrete, supported proposals start automatic model preparation. */
export function automaticProposalIssue(input: FeatureGapInput) {
  if (!input.evidence.length) return 'missing_evidence'
  if (hasUnresolvedRequirement(input)) return 'unresolved_requirement'
  if (input.category !== 'new_feature' && input.category !== 'enum_extension') return input.modelChange ? undefined : 'unsupported_automatic_change'
  if (input.value === null || input.value === undefined || typeof input.value === 'string' && !input.value.trim() || Array.isArray(input.value) && !input.value.length) return 'missing_value'
  return undefined
}
