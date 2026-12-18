import type { JsonObject, JsonValue } from './types'
import { normalizeFeatureTextFormat } from './feature-value-format'

export const PBOM_MATCH_ALGORITHM_VERSION = 'feature-contract-v1'

export interface PbomCaseFeature {
  featureKey: string
  featureName: string
  normalizedValue: JsonValue | null
  unit?: string
  status: 'confirmed' | 'missing' | 'invalid'
  requiredForMatch: boolean
  matchPolicy: JsonObject
  confidence?: number
}

export interface PbomCandidateFeature {
  featureKey: string
  featureName: string
  normalizedValue: JsonValue
  unit?: string
}

export interface PbomMatchAssessment {
  score: number
  confidence: number
  eligible: boolean
  decision: 'recommended' | 'review' | 'rejected'
  matchedCount: number
  mismatchCount: number
  missingCount: number
  differences: JsonObject[]
  scoreBreakdown: JsonObject
}

export interface PbomMatchOptions {
  developmentOverride?: boolean
  recommendationThreshold?: number
}

/** Pure, deterministic matcher driven by the frozen Super BOM Feature contract. */
export function assessPbomCandidate(
  caseFeatures: PbomCaseFeature[],
  candidateFeatures: PbomCandidateFeature[],
  options: PbomMatchOptions = {}
): PbomMatchAssessment {
  const candidateByKey = new Map(candidateFeatures.map((item) => [normalizeKey(item.featureKey), item]))
  let matchedWeight = 0
  let totalWeight = 0
  let matchedCount = 0
  let mismatchCount = 0
  let missingCount = 0
  let blocked = false
  const differences: JsonObject[] = []

  for (const feature of caseFeatures) {
    if (feature.status !== 'confirmed' || feature.normalizedValue === null) continue
    const policy = feature.matchPolicy
    const weight = positiveNumber(policy['weight'], 1)
    const mode = matchMode(policy['mode'])
    const missingPolicy = stringValue(policy['missingPolicy']) || (feature.requiredForMatch ? 'block' : 'warn')
    const candidate = candidateByKey.get(normalizeKey(feature.featureKey))
    totalWeight += weight
    if (!candidate) {
      missingCount += 1
      const isBlocker = options.developmentOverride !== true
        && (feature.requiredForMatch || missingPolicy === 'block')
      blocked ||= isBlocker
      differences.push({
        featureKey: feature.featureKey,
        featureName: feature.featureName,
        type: 'missing',
        caseValue: feature.normalizedValue,
        candidateValue: null,
        requiredForMatch: feature.requiredForMatch,
        blocking: isBlocker,
        weight
      })
      continue
    }
    const matched = valuesMatch(mode, feature.normalizedValue, candidate.normalizedValue)
    if (matched) {
      matchedCount += 1
      matchedWeight += weight
    } else {
      mismatchCount += 1
      const isBlocker = feature.requiredForMatch
      blocked ||= isBlocker
      differences.push({
        featureKey: feature.featureKey,
        featureName: feature.featureName,
        type: 'mismatch',
        mode,
        caseValue: feature.normalizedValue,
        candidateValue: candidate.normalizedValue,
        caseUnit: feature.unit ?? null,
        candidateUnit: candidate.unit ?? null,
        requiredForMatch: feature.requiredForMatch,
        blocking: isBlocker,
        weight
      })
    }
  }

  const score = round(totalWeight ? matchedWeight / totalWeight : 0)
  const evidenceConfidence = caseFeatures
    .filter((item) => item.status === 'confirmed' && item.normalizedValue !== null)
    .map((item) => typeof item.confidence === 'number' ? item.confidence : 0.7)
  const confidence = round(score * (evidenceConfidence.length
    ? evidenceConfidence.reduce((sum, item) => sum + item, 0) / evidenceConfidence.length
    : 0))
  const eligible = !blocked && matchedCount > 0
  return {
    score,
    confidence,
    eligible,
    decision: !eligible ? 'rejected' : score >= (options.recommendationThreshold ?? 0.85) ? 'recommended' : 'review',
    matchedCount,
    mismatchCount,
    missingCount,
    differences,
    scoreBreakdown: {
      algorithmVersion: PBOM_MATCH_ALGORITHM_VERSION,
      matchedWeight: round(matchedWeight),
      totalWeight: round(totalWeight),
      matchedCount,
      mismatchCount,
      missingCount,
      developmentOverride: options.developmentOverride === true,
      recommendationThreshold: options.recommendationThreshold ?? 0.85
    }
  }
}

export function valuesMatch(mode: 'exact' | 'set_contains' | 'numeric_range' | 'semantic', expected: JsonValue, actual: JsonValue) {
  if (mode === 'set_contains') {
    const expectedItems = Array.isArray(expected) ? expected : [expected]
    const actualItems = Array.isArray(actual) ? actual : [actual]
    const normalized = new Set(actualItems.map(normalizedScalar))
    return expectedItems.every((item) => normalized.has(normalizedScalar(item)))
  }
  if (mode === 'numeric_range') {
    const expectedNumber = numericValue(expected)
    if (expectedNumber === undefined) return false
    if (actual && typeof actual === 'object' && !Array.isArray(actual)) {
      const min = numericValue(actual['min'] ?? actual['minimum'])
      const max = numericValue(actual['max'] ?? actual['maximum'])
      return (min === undefined || expectedNumber >= min) && (max === undefined || expectedNumber <= max)
    }
    const actualNumber = numericValue(actual)
    return actualNumber !== undefined && Math.abs(expectedNumber - actualNumber) <= Math.max(1e-9, Math.abs(expectedNumber) * 0.001)
  }
  if (mode === 'semantic') return tokenSimilarity(String(scalarValue(expected)), String(scalarValue(actual))) >= 0.8
  return stableValue(expected) === stableValue(actual)
}

function tokenSimilarity(left: string, right: string) {
  const leftTokens = new Set(normalizeText(left).split(/\s+/).filter(Boolean))
  const rightTokens = new Set(normalizeText(right).split(/\s+/).filter(Boolean))
  if (!leftTokens.size || !rightTokens.size) return normalizeText(left) === normalizeText(right) ? 1 : 0
  const intersection = [...leftTokens].filter((item) => rightTokens.has(item)).length
  return intersection / (leftTokens.size + rightTokens.size - intersection)
}

function stableValue(value: JsonValue): string {
  if (Array.isArray(value)) return JSON.stringify(value.map(stableValue).sort())
  if (value && typeof value === 'object') return JSON.stringify(Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))))
  return normalizedScalar(value)
}

function normalizedScalar(value: JsonValue) {
  if (typeof value === 'number') return String(round(value))
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (value === null) return 'null'
  return normalizeText(String(value))
}

function scalarValue(value: JsonValue): string | number | boolean | null {
  if (Array.isArray(value) || (value && typeof value === 'object')) return JSON.stringify(value)
  return value
}

function numericValue(value: JsonValue | undefined) {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  return Number.isFinite(number) ? number : undefined
}

function normalizeKey(value: string) { return value.trim().toLowerCase().replace(/[^a-z0-9._\u4e00-\u9fff-]+/g, '_') }
function normalizeText(value: string) { return normalizeFeatureTextFormat(value) }
function positiveNumber(value: JsonValue | undefined, fallback: number) { return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback }
function stringValue(value: JsonValue | undefined) { return typeof value === 'string' ? value : '' }
function matchMode(value: JsonValue | undefined): 'exact' | 'set_contains' | 'numeric_range' | 'semantic' { return value === 'set_contains' || value === 'numeric_range' || value === 'semantic' ? value : 'exact' }
function round(value: number) { return Math.round(value * 10_000) / 10_000 }
