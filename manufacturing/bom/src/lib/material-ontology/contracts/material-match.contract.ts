import type { MaterialNormalizedDraft } from './material-ontology.contract'

export type MaterialMatchPurpose = 'price_estimation' | 'material_resolution' | 'technical_substitution'
export type MaterialMatchStatus = 'exact' | 'review_required' | 'not_found'
export type MaterialCandidateRelation = 'same_material' | 'substitute' | 'quote_analog' | 'no_match' | 'uncertain'

export interface MaterialMatchRequest {
  purpose: MaterialMatchPurpose
  queryMaterialId?: string
  sourceRecordId?: string
  normalizedDraft?: MaterialNormalizedDraft
  quantity?: number
  unitCode?: string
  currency?: string
  pricingDate?: string
  topK?: number
  /** Optional review-only floor used by bounded callers such as quotation price analogy. */
  minimumScore?: number
  /** Restrict recall to an allowlist, for example canonical materials with active prices. */
  candidateMaterialIds?: string[]
  /** Keep category and attribute conflicts as review warnings instead of excluding candidates. */
  ignoreHardFilters?: boolean
  projectId?: string
  technicalBomLineId?: string
}

export interface MaterialAttributeDifferenceDto {
  attributeCode: string
  result: 'match' | 'conflict' | 'missing_query' | 'missing_candidate'
  queryValue?: unknown
  candidateValue?: unknown
  score: number
  hardFilter: boolean
}

export interface MaterialMatchCandidateDto {
  candidateMaterialId: string
  canonicalName: string
  materialNo?: string
  categoryCode?: string
  rank: number
  score: number
  identityScore: number
  specificationScore: number
  applicationScore: number
  structuredScore: number
  categoryScore: number
  hardFilterPassed: boolean
  differences: MaterialAttributeDifferenceDto[]
  warnings: string[]
}

export interface MaterialMatchResult {
  runId: string
  queryFingerprint: string
  exactMaterialId?: string
  candidates: MaterialMatchCandidateDto[]
  status: MaterialMatchStatus
  ontologyVersion: string
  indexVersion: string
}

export type MaterialLlmJudgement = {
  candidateMaterialId: string
  relationType: 'substitute' | 'quote_analog' | 'no_match' | 'uncertain'
  confidence: number
  matchedAttributeCodes: string[]
  conflictingAttributeCodes: string[]
  missingCriticalAttributeCodes: string[]
  rationale: string
}

export interface ConfirmPriceAnalogyInput {
  matchRunId: string
  candidateMaterialId: string
  priceConditionId: string
  baseRevision: number
  adjustmentRate: number
  comment: string
  confirmationMode?: 'agent_assisted' | 'manual'
}
