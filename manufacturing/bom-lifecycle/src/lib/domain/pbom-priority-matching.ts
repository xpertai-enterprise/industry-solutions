// Ordered matching stops accumulating its sequence score at the first difference.
// Remaining comparisons are diagnostics only; a reference selection is not a reuse approval.
import { z } from 'zod/v3'
import type { SuperBomFeature } from './super-bom-model'
import type { JsonValue } from './types'
import { createFeatureValueMatcher } from './feature-value-comparison'
import type { PbomCandidateFeature } from './pbom-matching'

export const PBOM_PRIORITY_ALGORITHM = 'family-priority-prefix-v3' as const
export const PBOM_CANDIDATE_LIMIT = 10
export const pbomFeatureComparisonSchema = z.object({
  featureKey: z.string(), featureName: z.string(), order: z.number().int().positive(),
  required: z.boolean(), weight: z.number().positive(),
  status: z.enum(['matched', 'case_missing', 'reference_missing', 'value_mismatch', 'unit_mismatch']),
  caseValue: z.string().nullable(), referenceValue: z.string().nullable(),
  caseUnit: z.string().nullable(), referenceUnit: z.string().nullable(),
  sequenceMatched: z.boolean(), cumulativeScore: z.number().min(0).max(1)
}).strict()
export const pbomPrioritySummarySchema = z.object({
  comparedCount: z.number().int().nonnegative(), sequenceMatchedCount: z.number().int().nonnegative(),
  matchedCount: z.number().int().nonnegative(), requiredCount: z.number().int().nonnegative(),
  requiredMatchedCount: z.number().int().nonnegative(), requiredScore: z.number().min(0).max(1),
  totalScore: z.number().min(0).max(1), firstDifferenceKey: z.string().nullable(), fullyMatched: z.boolean()
}).strict()
export type PbomFeatureComparison = z.infer<typeof pbomFeatureComparisonSchema>
export type PbomPrioritySummary = z.infer<typeof pbomPrioritySummarySchema>

export type PriorityFeature = Pick<SuperBomFeature, 'required' | 'position' | 'key'> & { matchPolicy: Pick<SuperBomFeature['matchPolicy'], 'requiredForMatch' | 'weight'> }
export function compareFeatureImportance(a: PriorityFeature, b: PriorityFeature) {
  return Number(b.required || b.matchPolicy.requiredForMatch) - Number(a.required || a.matchPolicy.requiredForMatch)
    || b.matchPolicy.weight - a.matchPolicy.weight || a.position - b.position || a.key.localeCompare(b.key)
}
export interface PriorityObservation { featureKey: string; value: JsonValue; unit?: string }

export function assessPriorityCandidate(definitions: SuperBomFeature[], observations: PriorityObservation[], values: PbomCandidateFeature[]) {
  const matches = createFeatureValueMatcher()
  const targets = new Map(observations.map(item => [item.featureKey, item]))
  const reference = new Map(values.map(item => [item.featureKey, item]))
  const fields = definitions.filter(field => field.ownerKind === 'root' && (field.required || field.matchPolicy.requiredForMatch || hasValue(targets.get(field.key)?.value))).sort(compareFeatureImportance)
  const totalWeight = fields.reduce((sum, field) => sum + field.matchPolicy.weight, 0)
  const comparisons: PbomFeatureComparison[] = []
  let sequenceWeight = 0; let matchedWeight = 0; let requiredWeight = 0; let requiredMatchedWeight = 0
  let firstDifferenceKey: string | null = null
  for (const [index, field] of fields.entries()) {
    const target = targets.get(field.key); const candidate = reference.get(field.key)
    const required = field.required || field.matchPolicy.requiredForMatch
    const status = !hasValue(target?.value) ? 'case_missing' : !hasValue(candidate?.normalizedValue) ? 'reference_missing'
      : (target?.unit?.trim() ?? '') !== (candidate?.unit?.trim() ?? '') ? 'unit_mismatch'
        : matches(field, target!.value, candidate!.normalizedValue, field.matchPolicy.mode) ? 'matched' : 'value_mismatch'
    if (required) requiredWeight += field.matchPolicy.weight
    if (status === 'matched') {
      matchedWeight += field.matchPolicy.weight
      if (required) requiredMatchedWeight += field.matchPolicy.weight
      if (firstDifferenceKey === null) sequenceWeight += field.matchPolicy.weight
    } else if (firstDifferenceKey === null) firstDifferenceKey = field.key
    comparisons.push({ featureKey: field.key, featureName: field.name, order: index + 1, required, weight: field.matchPolicy.weight,
      status, caseValue: displayValue(target?.value), referenceValue: displayValue(candidate?.normalizedValue),
      caseUnit: target?.unit || null, referenceUnit: candidate?.unit || null,
      sequenceMatched: firstDifferenceKey === null, cumulativeScore: ratio(sequenceWeight, totalWeight) })
  }
  const summary: PbomPrioritySummary = {
    comparedCount: comparisons.length, sequenceMatchedCount: comparisons.filter(row => row.sequenceMatched).length,
    matchedCount: comparisons.filter(row => row.status === 'matched').length,
    requiredCount: comparisons.filter(row => row.required).length,
    requiredMatchedCount: comparisons.filter(row => row.required && row.status === 'matched').length,
    requiredScore: ratio(requiredMatchedWeight, requiredWeight), totalScore: ratio(matchedWeight, totalWeight),
    firstDifferenceKey, fullyMatched: comparisons.length > 0 && firstDifferenceKey === null
  }
  return { score: ratio(sequenceWeight, totalWeight), comparisons, summary,
    eligible: comparisons.length > 0 && comparisons.every(row => !row.required || row.status === 'matched') }
}

export function comparePriorityCandidates(a: { id: string; code: string; version: string; summary: PbomPrioritySummary }, b: typeof a) {
  return b.summary.sequenceMatchedCount - a.summary.sequenceMatchedCount
    || b.summary.requiredScore - a.summary.requiredScore || b.summary.totalScore - a.summary.totalScore
    || a.code.localeCompare(b.code) || b.version.localeCompare(a.version) || a.id.localeCompare(b.id)
}
function ratio(value: number, total: number) { return total ? Math.round(value / total * 10_000) / 10_000 : 0 }
function hasValue(value: JsonValue | undefined) { return value !== undefined && value !== null && !(typeof value === 'string' && !value.trim()) && !(Array.isArray(value) && !value.length) }
function displayValue(value: JsonValue | undefined) { return !hasValue(value) ? null : typeof value === 'string' ? value : JSON.stringify(value) ?? null }
