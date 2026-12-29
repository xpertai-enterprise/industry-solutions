import { z } from 'zod'
import {
  ErpCoreError,
  assertErpScopeWithin,
  erpActorSchema,
  erpDocumentRefSchema,
  erpEntityRefSchema,
  erpEvidenceRefSchema,
  erpIdSchema,
  erpRevisionSchema,
  erpScopeSchema,
  erpTimestampSchema,
  sameErpScope,
  type ErpActor,
  type ErpEntityRef,
  type ErpEvidenceRef,
} from '@xpert-ai/erp-core'
import { procurementErpProjectionSchema, type ProcurementErpProjection } from './erp-projection.js'
import {
  procurementQuoteComparisonReviewSchema,
  type ProcurementQuoteComparisonReview,
} from './purchase-quote-comparison.js'

export const PURCHASE_SUPPLIER_AWARD_SCHEMA_VERSION = 'procurement.supplier-award.v1' as const
export const PURCHASE_SUPPLIER_AWARD_OPERATION = 'procurement.recommend_supplier_award@1' as const

export const supplierAwardStatusSchema = z.enum(['proposed', 'approved', 'rejected', 'changes_requested', 'returned'])
export type SupplierAwardStatus = z.infer<typeof supplierAwardStatusSchema>

export const supplierAwardDecisionSchema = z.enum(['approve', 'reject', 'request_changes', 'return'])
export type SupplierAwardDecision = z.infer<typeof supplierAwardDecisionSchema>

const supplierAwardNextStepSchema = z.enum(['human_approval', 'separate_purchase_order_control', 'supplier_review', 'none'])

export const supplierAwardRecommendationSchema = z
  .object({
    schemaVersion: z.literal(PURCHASE_SUPPLIER_AWARD_SCHEMA_VERSION),
    operationRef: z.literal(PURCHASE_SUPPLIER_AWARD_OPERATION),
    recommendationId: erpIdSchema,
    scope: erpScopeSchema,
    caseRef: erpDocumentRefSchema,
    supplierQuoteRef: erpEntityRefSchema,
    supplierKey: z.string().trim().min(1).max(256),
    revision: erpRevisionSchema,
    rationale: z.string().trim().min(1).max(4000),
    status: supplierAwardStatusSchema,
    evidence: z.array(erpEvidenceRefSchema).min(1),
    approvalEvidence: z.array(erpEvidenceRefSchema),
    decision: supplierAwardDecisionSchema.optional(),
    decisionId: erpIdSchema.optional(),
    decidedBy: erpActorSchema.optional(),
    decidedAt: erpTimestampSchema.optional(),
    nextStep: supplierAwardNextStepSchema,
    controlled: z.literal(true),
    readOnly: z.literal(true),
    createsPurchaseOrder: z.literal(false),
    observedAt: erpTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.status === 'proposed') {
      if (value.decision !== undefined || value.decisionId !== undefined || value.decidedBy !== undefined || value.decidedAt !== undefined) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['decision'], message: 'A proposed supplier award has no decision' })
      }
      if (value.approvalEvidence.length !== 0) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['approvalEvidence'], message: 'A proposed supplier award has no approval evidence' })
      }
      return
    }
    if (value.decision === undefined || value.decisionId === undefined || value.decidedBy === undefined || value.decidedAt === undefined) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['decision'], message: 'A decided supplier award requires decision metadata' })
    }
    if (value.approvalEvidence.length === 0) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['approvalEvidence'], message: 'A decided supplier award requires approval evidence' })
    }
    const expectedDecision: Record<Exclude<SupplierAwardStatus, 'proposed'>, SupplierAwardDecision> = {
      approved: 'approve',
      rejected: 'reject',
      changes_requested: 'request_changes',
      returned: 'return',
    }
    if (value.decision !== undefined && value.decision !== expectedDecision[value.status]) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['decision'], message: `Decision ${value.decision} does not match status ${value.status}` })
    }
  })

export type SupplierAwardRecommendation = z.infer<typeof supplierAwardRecommendationSchema>

export type SupplierAwardRecommendationInput = {
  projection: ProcurementErpProjection
  review: ProcurementQuoteComparisonReview
  supplierQuoteRef: ErpEntityRef
  supplierKey: string
  rationale: string
  evidence: readonly ErpEvidenceRef[]
  recommendationId: string
  observedAt: string
}

function sameEntity(left: ErpEntityRef, right: ErpEntityRef): boolean {
  return left.plugin === right.plugin && left.kind === right.kind && left.id === right.id && left.revision === right.revision && sameErpScope(left.scope, right.scope)
}

function assertAwardScope(scope: SupplierAwardRecommendation['scope'], quote: ErpEntityRef, evidence: readonly ErpEvidenceRef[]) {
  assertErpScopeWithin(scope, quote.scope)
  for (const item of evidence) assertErpScopeWithin(scope, item.source.scope)
  if (!sameErpScope(scope, quote.scope)) throw new ErpCoreError('scope_mismatch', 'Supplier quote scope must exactly match the comparison case')
  for (const item of evidence) {
    if (!sameErpScope(scope, item.source.scope)) throw new ErpCoreError('scope_mismatch', 'Supplier award evidence scope must exactly match the comparison case')
  }
}

/**
 * Creates a recommendation from a ready Quote Comparison review. The result
 * is a controlled, read-only proposal. It never awards a supplier or creates
 * a Purchase Order.
 */
export function createSupplierAwardRecommendation(input: SupplierAwardRecommendationInput): SupplierAwardRecommendation {
  const projection = procurementErpProjectionSchema.parse(input.projection)
  const review = procurementQuoteComparisonReviewSchema.parse(input.review)
  const supplierQuoteRef = erpEntityRefSchema.parse(input.supplierQuoteRef)
  const evidence = input.evidence.map((item) => erpEvidenceRefSchema.parse(item))
  const scope = erpScopeSchema.parse(projection.case.scope)
  if (review.status !== 'ready_for_review') throw new ErpCoreError('invalid_transition', 'A supplier award recommendation requires a ready comparison review')
  if (!sameErpScope(review.scope, scope)) throw new ErpCoreError('scope_mismatch', 'Quote comparison review scope does not match the case')
  if (supplierQuoteRef.plugin !== 'procurement' || supplierQuoteRef.kind !== 'supplier-quote') {
    throw new ErpCoreError('invalid_reference', 'Supplier award requires a Procurement supplier quote reference')
  }
  const quote = projection.quotes.find((item) => sameEntity(item, supplierQuoteRef))
  if (!quote) throw new ErpCoreError('invalid_reference', 'Supplier quote is not part of the reviewed comparison projection')
  if (quote.revision !== review.revision) {
    throw new ErpCoreError('revision_conflict', 'Supplier quote revision does not match the reviewed comparison revision', {
      expectedRevision: String(review.revision),
      actualRevision: quote.revision === undefined ? 'missing' : String(quote.revision),
    })
  }
  if (evidence.length === 0) throw new ErpCoreError('missing_evidence', 'Supplier award recommendation requires source evidence')
  assertAwardScope(scope, supplierQuoteRef, evidence)
  return supplierAwardRecommendationSchema.parse({
    schemaVersion: PURCHASE_SUPPLIER_AWARD_SCHEMA_VERSION,
    operationRef: PURCHASE_SUPPLIER_AWARD_OPERATION,
    recommendationId: input.recommendationId,
    scope,
    caseRef: projection.case,
    supplierQuoteRef,
    supplierKey: input.supplierKey,
    revision: review.revision,
    rationale: input.rationale,
    status: 'proposed',
    evidence,
    approvalEvidence: [],
    nextStep: 'human_approval',
    controlled: true,
    readOnly: true,
    createsPurchaseOrder: false,
    observedAt: input.observedAt,
  })
}

export type DecideSupplierAwardInput = {
  decision: SupplierAwardDecision
  decisionId: string
  decidedBy: ErpActor
  approvalEvidence: readonly ErpEvidenceRef[]
  expectedRevision: number
  decidedAt: string
}

/** Applies a human decision to a proposal while retaining the same revision-bound references. */
export function decideSupplierAwardRecommendation(
  recommendation: SupplierAwardRecommendation,
  input: DecideSupplierAwardInput,
): SupplierAwardRecommendation {
  const current = supplierAwardRecommendationSchema.parse(recommendation)
  const evidence = input.approvalEvidence.map((item) => erpEvidenceRefSchema.parse(item))
  if (current.status === 'approved' || current.status === 'rejected') {
    throw new ErpCoreError('invalid_transition', `Supplier award recommendation is already ${current.status}`)
  }
  if (input.expectedRevision !== current.revision) {
    throw new ErpCoreError('revision_conflict', 'Supplier award decision revision does not match the recommendation', {
      expectedRevision: String(current.revision),
      actualRevision: String(input.expectedRevision),
    })
  }
  if (evidence.length === 0 || !evidence.some((item) => item.kind === 'decision')) {
    throw new ErpCoreError('missing_evidence', 'Supplier award decisions require decision evidence')
  }
  for (const item of evidence) {
    assertErpScopeWithin(current.scope, item.source.scope)
    if (!sameErpScope(current.scope, item.source.scope)) throw new ErpCoreError('scope_mismatch', 'Supplier award decision evidence scope mismatch')
  }
  const status: Exclude<SupplierAwardStatus, 'proposed'> = input.decision === 'approve'
    ? 'approved'
    : input.decision === 'reject'
      ? 'rejected'
      : input.decision === 'request_changes'
        ? 'changes_requested'
        : 'returned'
  return supplierAwardRecommendationSchema.parse({
    ...current,
    status,
    approvalEvidence: [...current.approvalEvidence, ...evidence],
    decision: input.decision,
    decisionId: erpIdSchema.parse(input.decisionId),
    decidedBy: erpActorSchema.parse(input.decidedBy),
    decidedAt: erpTimestampSchema.parse(input.decidedAt),
    nextStep: status === 'approved' ? 'separate_purchase_order_control' : status === 'rejected' ? 'none' : 'supplier_review',
  })
}
