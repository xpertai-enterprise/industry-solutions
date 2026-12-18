import type { JsonObject } from './types'

export interface RequirementResolutionState {
  requirementKey: string
  scopeId: string
  status: 'candidate' | 'confirmed' | 'conflict' | 'rejected'
  evidence?: Array<{ sourceType?: string }>
  reviewedAt?: Date | string | null
}

/**
 * Extraction diagnostics describe what the Agent observed at run completion.
 * They are immutable audit evidence, but a human review performed afterwards
 * must be allowed to resolve the decision gate without rewriting that history.
 */
export function unresolvedExtractionBlockingIssues(
  rawIssues: readonly JsonObject[],
  requirements: readonly RequirementResolutionState[]
): JsonObject[] {
  return rawIssues.filter((issue) => {
    const code = stringValue(issue['code'])
    const target = stringValue(issue['target'])
    if (!target) return true

    const { scopeId, requirementKey } = parseTarget(target)
    const requirement = requirements.find((item) =>
      item.scopeId === scopeId && item.requirementKey === requirementKey
    )
    if (!requirement || !wasHumanReviewed(requirement)) return true

    if (code === 'required_field_missing') {
      return requirement.status !== 'confirmed'
    }
    if (code === 'requirement_conflict') {
      return requirement.status !== 'confirmed' && requirement.status !== 'rejected'
    }
    return true
  })
}

function wasHumanReviewed(requirement: RequirementResolutionState) {
  return Boolean(
    requirement.reviewedAt
    || requirement.evidence?.some((evidence) => evidence.sourceType === 'human')
  )
}

function parseTarget(target: string) {
  const separator = target.indexOf(':')
  if (separator < 0) return { scopeId: 'case', requirementKey: target }
  return {
    scopeId: target.slice(0, separator) || 'case',
    requirementKey: target.slice(separator + 1)
  }
}

function stringValue(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}
