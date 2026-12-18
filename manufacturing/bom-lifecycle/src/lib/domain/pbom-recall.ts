import type { JsonObject, JsonValue } from './types'
import type { PbomMatchAssessment } from './pbom-matching'

export const PBOM_RECALL_FUSION_VERSION = 'pbom-multi-recall-v1'

export type PbomRecallProvider = 'feature' | 'exact' | 'knowledgebase'

export interface PbomRecallHit {
  provider: PbomRecallProvider
  rank: number
  score: number
  evidence?: JsonObject[]
}

export interface PbomRecallFusion extends PbomMatchAssessment {
  recallProviders: PbomRecallProvider[]
  recallEvidence: JsonObject[]
}

const ROUTE_WEIGHT: Record<PbomRecallProvider, number> = {
  feature: 0.65,
  exact: 0.15,
  knowledgebase: 0.2
}

const CORROBORATION_WEIGHT: Record<Exclude<PbomRecallProvider, 'feature'>, number> = {
  exact: 0.35,
  knowledgebase: 0.65
}

/**
 * Fuse incomparable recall ranks with weighted RRF, then apply a deterministic
 * domain rerank. Feature eligibility remains the non-negotiable selection gate.
 */
export function fusePbomRecall(
  featureAssessment: PbomMatchAssessment,
  hits: PbomRecallHit[],
  availableProviders: PbomRecallProvider[]
): PbomRecallFusion {
  const byProvider = new Map(hits.map((hit) => [hit.provider, hit]))
  const providers = uniqueProviders(['feature', ...hits.filter((hit) => hit.score > 0).map((hit) => hit.provider)])
  const available = uniqueProviders(['feature', ...availableProviders])
  const providerScores = Object.fromEntries(available.map((provider) => [
    provider,
    round(provider === 'feature' ? featureAssessment.score : byProvider.get(provider)?.score ?? 0)
  ]))
  const providerRanks = Object.fromEntries(hits.map((hit) => [hit.provider, hit.rank]))
  const rrfDenominator = available.reduce((sum, provider) => sum + ROUTE_WEIGHT[provider] / 61, 0)
  const rrf = available.reduce((sum, provider) => {
    const hit = byProvider.get(provider)
    if (!hit) return sum
    return sum + ROUTE_WEIGHT[provider] / (60 + Math.max(1, hit.rank))
  }, 0)
  const normalizedRrf = round(rrfDenominator ? clamp(rrf / rrfDenominator) : 0)
  const corroborationProviders = available.filter((provider): provider is Exclude<PbomRecallProvider, 'feature'> => provider !== 'feature')
  const corroborationWeightTotal = corroborationProviders.reduce((sum, provider) => sum + CORROBORATION_WEIGHT[provider], 0)
  const corroboration = corroborationProviders.reduce((sum, provider) => (
    sum + (byProvider.get(provider)?.score ?? 0) * CORROBORATION_WEIGHT[provider]
  ), 0) / Math.max(corroborationWeightTotal, Number.EPSILON)
  // Recall is positive corroboration, not negative evidence: a vector miss must
  // never erase a deterministic Feature match. It only adds a bounded tie-break bonus.
  const score = round(clamp(featureAssessment.score
    + (1 - featureAssessment.score) * (0.12 * corroboration + 0.03 * normalizedRrf)))
  const agreement = round(providers.length / Math.max(1, available.length))
  const confidence = round(clamp(featureAssessment.confidence * 0.8 + score * 0.1 + agreement * 0.1))
  const eligible = featureAssessment.eligible
  const recallEvidence = hits.flatMap((hit) => hit.evidence ?? []).slice(0, 24)
  return {
    ...featureAssessment,
    score,
    confidence,
    eligible,
    decision: !eligible ? 'rejected' : score >= 0.85 ? 'recommended' : 'review',
    recallProviders: providers,
    recallEvidence,
    scoreBreakdown: {
      ...featureAssessment.scoreBreakdown,
      fusionVersion: PBOM_RECALL_FUSION_VERSION,
      featureContractScore: round(featureAssessment.score),
      providerScores,
      providerRanks,
      normalizedRrf,
      corroborationScore: round(corroboration),
      routeAgreement: agreement,
      finalScore: score
    }
  }
}

export function buildPbomExactTerms(input: {
  caseNo?: string
  title?: string
  productFamily?: string
  featureValues: Array<JsonValue | null>
}) {
  const values = input.featureValues.flatMap(flattenSearchValues)
  return uniqueStrings([
    input.caseNo,
    input.title,
    input.productFamily,
    ...values
  ].flatMap(searchPhrases)).filter((item) => item.length >= 2).slice(0, 120)
}

export function scorePbomExactRecall(terms: string[], candidateValues: Array<JsonValue | string | null | undefined>) {
  const corpus = normalizeText(candidateValues.flatMap(flattenSearchValues).join(' '))
  if (!terms.length || !corpus) return { score: 0, matchedTerms: [] as string[] }
  const weightedTerms = terms.map((term) => ({ term, weight: Math.min(4, Math.max(1, term.replace(/\s/g, '').length / 4)) }))
  const totalWeight = weightedTerms.reduce((sum, item) => sum + item.weight, 0)
  const matched = weightedTerms.filter((item) => corpus.includes(item.term))
  return {
    score: round(matched.reduce((sum, item) => sum + item.weight, 0) / Math.max(totalWeight, Number.EPSILON)),
    matchedTerms: matched.map((item) => item.term).slice(0, 20)
  }
}

function flattenSearchValues(value: JsonValue | string | null | undefined): string[] {
  if (value === null || value === undefined) return []
  if (Array.isArray(value)) return value.flatMap(flattenSearchValues)
  if (typeof value === 'object') return Object.values(value).flatMap(flattenSearchValues)
  return [String(value)]
}

function searchPhrases(value: string | undefined) {
  const normalized = normalizeText(value ?? '')
  if (!normalized) return []
  return [normalized, ...normalized.split(' ').filter((token) => token.length >= 2)]
}

function normalizeText(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').replace(/\s+/g, ' ')
}

function uniqueStrings(values: Array<string | undefined>) {
  return [...new Set(values.map((value) => normalizeText(value ?? '')).filter(Boolean))]
}

function uniqueProviders(values: PbomRecallProvider[]) {
  return [...new Set(values)]
}

function clamp(value: number) { return Math.max(0, Math.min(1, value)) }
function round(value: number) { return Math.round(value * 10_000) / 10_000 }
