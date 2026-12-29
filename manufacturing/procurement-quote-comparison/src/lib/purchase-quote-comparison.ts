import { z } from 'zod'
import {
  assertErpScopeWithin,
  erpDocumentRefSchema,
  erpEvidenceRefSchema,
  erpRevisionSchema,
  erpScopeSchema,
  erpTimestampSchema,
  type ErpEvidenceRef,
  type ErpScope,
} from '@xpert-ai/erp-core'
import { procurementErpProjectionSchema, type ProcurementErpProjection } from './erp-projection.js'

export const PURCHASE_QUOTE_COMPARISON_SCHEMA_VERSION = 'procurement.quote-comparison-review.v1' as const

export const procurementQuoteComparisonBlockerSchema = z.enum([
  'supplier_quotes_required',
  'source_documents_required',
  'source_evidence_required',
  'case_not_reviewable',
])
export type ProcurementQuoteComparisonBlocker = z.infer<typeof procurementQuoteComparisonBlockerSchema>

export const procurementQuoteComparisonReviewSchema = z
  .object({
    schemaVersion: z.literal(PURCHASE_QUOTE_COMPARISON_SCHEMA_VERSION),
    operationRef: z.literal('procurement.review_comparison@1'),
    scope: erpScopeSchema,
    caseRef: erpDocumentRefSchema,
    revision: erpRevisionSchema,
    quoteCount: z.number().int().nonnegative(),
    sourceCount: z.number().int().nonnegative(),
    recommendationPresent: z.boolean(),
    status: z.enum(['ready_for_review', 'blocked']),
    blockers: z.array(procurementQuoteComparisonBlockerSchema),
    nextStep: z.enum(['supplier_selection', 'collect_quotes', 'none']),
    readOnly: z.literal(true),
    evidence: z.array(erpEvidenceRefSchema),
    reviewedAt: erpTimestampSchema,
  })
  .strict()

export type ProcurementQuoteComparisonReview = z.infer<typeof procurementQuoteComparisonReviewSchema>

export type ProcurementQuoteComparisonReviewInput = {
  projection: ProcurementErpProjection
  evidence: readonly ErpEvidenceRef[]
  reviewedAt: string
}

function assertProjectionScope(projection: ProcurementErpProjection, scope: ErpScope, evidence: readonly ErpEvidenceRef[]): void {
  for (const quote of projection.quotes) assertErpScopeWithin(scope, quote.scope)
  for (const source of projection.sources) assertErpScopeWithin(scope, source.scope)
  if (projection.recommendation) assertErpScopeWithin(scope, projection.recommendation.scope)
  for (const item of evidence) assertErpScopeWithin(scope, item.source.scope)
}

/**
 * Turns the existing Procurement projection into a sourcing review result.
 * This is intentionally read-only. A ready result authorizes a later supplier
 * selection stage, but never awards a supplier or creates a purchase order.
 */
export function createProcurementQuoteComparisonReview(
  input: ProcurementQuoteComparisonReviewInput,
): ProcurementQuoteComparisonReview {
  const projection = procurementErpProjectionSchema.parse(input.projection)
  const scope = erpScopeSchema.parse(projection.case.scope)
  const evidence = input.evidence.map((item) => erpEvidenceRefSchema.parse(item))
  assertProjectionScope(projection, scope, evidence)

  const blockers: ProcurementQuoteComparisonBlocker[] = []
  if (projection.quotes.length === 0) blockers.push('supplier_quotes_required')
  if (projection.sources.length === 0) blockers.push('source_documents_required')
  if (evidence.length === 0) blockers.push('source_evidence_required')
  if (projection.case.lifecycleStatus !== 'in_review') blockers.push('case_not_reviewable')

  const status = blockers.length === 0 ? 'ready_for_review' : 'blocked'
  const nextStep = status === 'ready_for_review'
    ? 'supplier_selection'
    : blockers.includes('case_not_reviewable') && blockers.length === 1
      ? 'none'
      : 'collect_quotes'

  return procurementQuoteComparisonReviewSchema.parse({
    schemaVersion: PURCHASE_QUOTE_COMPARISON_SCHEMA_VERSION,
    operationRef: 'procurement.review_comparison@1',
    scope,
    caseRef: projection.case,
    revision: projection.case.expectedRevision,
    quoteCount: projection.quotes.length,
    sourceCount: projection.sources.length,
    recommendationPresent: projection.recommendation !== null,
    status,
    blockers,
    nextStep,
    readOnly: true,
    evidence,
    reviewedAt: input.reviewedAt,
  })
}
