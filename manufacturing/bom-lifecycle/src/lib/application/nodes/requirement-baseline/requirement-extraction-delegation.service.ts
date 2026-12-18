import { Injectable } from '@nestjs/common'
import type {
  RequirementContractField,
  RequirementExtractionContractSnapshot
} from '../../../domain/requirement-extraction'
import type {
  LifecycleSourceDocumentEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity
} from '../../../infrastructure/entities'

export const REQUIREMENT_DELEGATION_MAX_FIELDS = 8
export const REQUIREMENT_DELEGATION_MAX_SOURCES = 2
export const REQUIREMENT_DELEGATION_MAX_SEARCH_CALLS = 3
export const REQUIREMENT_DELEGATION_MAX_VISUAL_CALLS = 2

export type RequirementDelegationReason = 'coverage_missing' | 'visual_confirmation_required'

export interface RequirementDelegationGroup {
  targetRequirementKeys: string[]
  sourceDocumentIds: string[]
  reason: RequirementDelegationReason
  maxSearchCalls: number
  maxVisualCalls: number
  maxSourceDocuments: number
}

export interface RequirementDelegationPlan {
  groups: RequirementDelegationGroup[]
  remainingPairCount: number
  targetRequirementKeys: string[]
}

/**
 * Builds the deterministic field-by-source coverage plan used by the coordinator.
 * A successful exact-source search closes one pair even when it returns no facts;
 * semantic hit consumption remains the evidence specialist's responsibility.
 */
@Injectable()
export class RequirementExtractionDelegationService {
  build(input: {
    run: RequirementExtractionRunEntity
    contract: RequirementExtractionContractSnapshot
    sources: LifecycleSourceDocumentEntity[]
    sourceStates: RequirementExtractionSourceEntity[]
  }): RequirementDelegationPlan {
    const targetKeys = new Set(
      input.run.kind === 'supplemental' && input.run.targetRequirementKeys.length
        ? input.run.targetRequirementKeys
        : input.contract.fields.map((field) => field.key)
    )
    const targetFields = input.contract.fields
      .filter((field) => targetKeys.has(field.key))
      .sort((left, right) => left.position - right.position || left.key.localeCompare(right.key))
    const visualKeys = new Set(input.contract.visualExtractionRules.map((rule) => rule.featureKey))
    const stateBySource = new Map(input.sourceStates.map((state) => [state.sourceDocumentId, state]))
    const usableSources = input.sources
      .filter((source) => stateBySource.get(source.id)?.status !== 'failed')
      .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id))
    const buckets = new Map<string, { reason: RequirementDelegationReason; sourceIds: string[]; fields: RequirementContractField[] }>()
    let remainingPairCount = 0

    for (const field of targetFields) {
      const pendingSources = usableSources.filter((source) => {
        const searched = stateBySource.get(source.id)?.searchedRequirementKeys ?? []
        return !searched.includes(field.key)
      })
      remainingPairCount += pendingSources.length
      const reason: RequirementDelegationReason = visualKeys.has(field.key)
        ? 'visual_confirmation_required'
        : 'coverage_missing'
      for (const sourceBatch of chunk(pendingSources, REQUIREMENT_DELEGATION_MAX_SOURCES)) {
        const sourceIds = sourceBatch.map((source) => source.id)
        // Keep the visual/text capability boundary, but do not fragment delegation by
        // contract category. Category-sized groups caused a 42-field contract to fan
        // out into enough child tasks to exhaust the coordinator recursion budget
        // before its final resolve/finalize calls.
        const bucketKey = `${reason}|${sourceIds.join(',')}`
        const bucket = buckets.get(bucketKey) ?? { reason, sourceIds, fields: [] }
        bucket.fields.push(field)
        buckets.set(bucketKey, bucket)
      }
    }

    const groups = [...buckets.values()].flatMap((bucket) =>
      chunk(bucket.fields, REQUIREMENT_DELEGATION_MAX_FIELDS).map((fields): RequirementDelegationGroup => ({
        targetRequirementKeys: fields.map((field) => field.key),
        sourceDocumentIds: [...bucket.sourceIds],
        reason: bucket.reason,
        maxSearchCalls: Math.min(REQUIREMENT_DELEGATION_MAX_SEARCH_CALLS, bucket.sourceIds.length + 1),
        maxVisualCalls: bucket.reason === 'visual_confirmation_required' ? REQUIREMENT_DELEGATION_MAX_VISUAL_CALLS : 0,
        maxSourceDocuments: bucket.sourceIds.length
      }))
    )

    return {
      groups,
      remainingPairCount,
      targetRequirementKeys: targetFields.map((field) => field.key)
    }
  }
}

function chunk<T>(items: T[], size: number) {
  const groups: T[][] = []
  for (let index = 0; index < items.length; index += size) groups.push(items.slice(index, index + size))
  return groups
}
