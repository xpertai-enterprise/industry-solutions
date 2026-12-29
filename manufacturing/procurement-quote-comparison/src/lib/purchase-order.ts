import { z } from 'zod'
import {
  ErpCoreError,
  assertErpScopeWithin,
  createErpEntityRef,
  erpActorSchema,
  erpEntityRefSchema,
  erpEvidenceRefSchema,
  erpIdSchema,
  erpMoneySchema,
  erpQuantitySchema,
  erpRevisionSchema,
  erpScopeSchema,
  erpTimestampSchema,
  sameErpScope,
  type ErpActor,
  type ErpEvidenceRef,
  type ErpEntityRef,
} from '@xpert-ai/erp-core'
import type { SupplierAwardRecommendation } from './purchase-supplier-award.js'

export const PURCHASE_ORDER_SCHEMA_VERSION = 'procurement.purchase-order.v1' as const

export const purchaseOrderStatusSchema = z.enum([
  'draft',
  'pending_approval',
  'approved',
  'issued',
  'partially_received',
  'received',
  'cancelled',
  'closed',
])
export type PurchaseOrderStatus = z.infer<typeof purchaseOrderStatusSchema>

export const purchaseOrderLineSchema = z
  .object({
    lineId: erpIdSchema,
    itemName: z.string().trim().min(1).max(256),
    specification: z.string().trim().max(2000).optional(),
    quantity: erpQuantitySchema,
    unitPrice: erpMoneySchema,
    lineTotal: erpMoneySchema,
    requiredBy: z.string().date().optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict()

export type PurchaseOrderLine = z.infer<typeof purchaseOrderLineSchema>

export const purchaseOrderSchema = z
  .object({
    schemaVersion: z.literal(PURCHASE_ORDER_SCHEMA_VERSION),
    orderId: erpIdSchema,
    orderNo: z.string().trim().min(1).max(128),
    scope: erpScopeSchema,
    supplierKey: z.string().trim().min(1).max(256),
    buyer: erpActorSchema,
    awardRecommendationRef: erpEntityRefSchema,
    supplierQuoteRef: erpEntityRefSchema,
    status: purchaseOrderStatusSchema,
    revision: erpRevisionSchema,
    lines: z.array(purchaseOrderLineSchema).min(1).max(1000),
    evidence: z.array(erpEvidenceRefSchema).min(1),
    approvalEvidence: z.array(erpEvidenceRefSchema),
    approvedBy: erpActorSchema.optional(),
    approvedAt: erpTimestampSchema.optional(),
    issuedAt: erpTimestampSchema.optional(),
    receivedAt: erpTimestampSchema.optional(),
    closedAt: erpTimestampSchema.optional(),
    createdAt: erpTimestampSchema,
    updatedAt: erpTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.lines.map((line) => line.lineId)).size !== value.lines.length) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['lines'], message: 'Purchase Order line IDs must be unique' })
    }
    if (value.status === 'approved' || ['issued', 'partially_received', 'received', 'closed'].includes(value.status)) {
      if (!value.approvedBy || !value.approvedAt || value.approvalEvidence.length === 0) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['approvalEvidence'], message: 'Approved Purchase Orders require approval metadata and evidence' })
      }
    }
    if (['issued', 'partially_received', 'received', 'closed'].includes(value.status) && !value.issuedAt) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['issuedAt'], message: 'Issued Purchase Orders require issuedAt' })
    }
    if (['received', 'closed'].includes(value.status) && !value.receivedAt) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['receivedAt'], message: 'Received Purchase Orders require receivedAt' })
    }
    if (value.status === 'closed' && !value.closedAt) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['closedAt'], message: 'Closed Purchase Orders require closedAt' })
    }
  })

export type PurchaseOrder = z.infer<typeof purchaseOrderSchema>

const purchaseOrderTransitions: Readonly<Record<PurchaseOrderStatus, readonly PurchaseOrderStatus[]>> = {
  draft: ['pending_approval', 'cancelled'],
  pending_approval: ['approved', 'draft', 'cancelled'],
  approved: ['issued', 'cancelled'],
  issued: ['partially_received', 'received', 'cancelled'],
  partially_received: ['received', 'cancelled'],
  received: ['closed'],
  cancelled: [],
  closed: [],
}

export function canTransitionPurchaseOrder(from: PurchaseOrderStatus, to: PurchaseOrderStatus): boolean {
  return purchaseOrderTransitions[from].includes(to)
}

export function transitionPurchaseOrder(from: PurchaseOrderStatus, to: PurchaseOrderStatus): PurchaseOrderStatus {
  if (!canTransitionPurchaseOrder(from, to)) {
    throw new ErpCoreError('invalid_transition', `Purchase Order cannot transition from ${from} to ${to}`, { from, to })
  }
  return to
}

function sameReference(left: ErpEntityRef, right: ErpEntityRef): boolean {
  return left.plugin === right.plugin && left.kind === right.kind && left.id === right.id && left.revision === right.revision && sameErpScope(left.scope, right.scope)
}

function assertEvidenceScope(scope: PurchaseOrder['scope'], evidence: readonly ErpEvidenceRef[]): void {
  for (const item of evidence) {
    assertErpScopeWithin(scope, item.source.scope)
    if (!sameErpScope(scope, item.source.scope)) throw new ErpCoreError('scope_mismatch', 'Purchase Order evidence scope must exactly match the order')
  }
}

export type PurchaseOrderDraftInput = {
  award: SupplierAwardRecommendation
  orderId: string
  orderNo: string
  buyer: ErpActor
  lines: readonly PurchaseOrderLine[]
  evidence: readonly ErpEvidenceRef[]
  createdAt: string
  updatedAt: string
}

/**
 * Creates an explicit Purchase Order draft from an approved award
 * recommendation. This is a pure App-owned contract operation. It does not
 * persist an order, issue it to a supplier, receive goods, or make payment.
 */
export function createPurchaseOrderDraftFromAward(input: PurchaseOrderDraftInput): PurchaseOrder {
  const award = input.award
  if (award.status !== 'approved') {
    throw new ErpCoreError('invalid_transition', 'A Purchase Order draft requires an approved supplier award recommendation')
  }
  const scope = erpScopeSchema.parse(award.scope)
  const supplierQuoteRef = erpEntityRefSchema.parse(award.supplierQuoteRef)
  if (!sameErpScope(scope, supplierQuoteRef.scope)) throw new ErpCoreError('scope_mismatch', 'Supplier quote scope does not match the approved award')
  const awardRecommendationRef = createErpEntityRef({
    plugin: 'procurement',
    kind: 'supplier-award-recommendation',
    id: award.recommendationId,
    revision: award.revision,
    displayNumber: award.recommendationId,
    scope,
  })
  const extraEvidence = input.evidence.map((item) => erpEvidenceRefSchema.parse(item))
  assertEvidenceScope(scope, extraEvidence)
  const mergedEvidence = [...award.evidence, ...award.approvalEvidence, ...extraEvidence]
  const evidence = [...new Map(mergedEvidence.map((item) => [item.evidenceId, item])).values()]
  return purchaseOrderSchema.parse({
    schemaVersion: PURCHASE_ORDER_SCHEMA_VERSION,
    orderId: input.orderId,
    orderNo: input.orderNo,
    scope,
    supplierKey: award.supplierKey,
    buyer: erpActorSchema.parse(input.buyer),
    awardRecommendationRef,
    supplierQuoteRef,
    status: 'draft',
    revision: 0,
    lines: input.lines,
    evidence,
    approvalEvidence: [],
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  })
}

export type PurchaseOrderTransitionInput = {
  toStatus: PurchaseOrderStatus
  expectedRevision: number
  actor?: ErpActor
  evidence: readonly ErpEvidenceRef[]
  at: string
}

/** Applies a revision-bound lifecycle transition without persistence. */
export function applyPurchaseOrderTransition(order: PurchaseOrder, input: PurchaseOrderTransitionInput): PurchaseOrder {
  const current = purchaseOrderSchema.parse(order)
  if (input.expectedRevision !== current.revision) {
    throw new ErpCoreError('revision_conflict', 'Purchase Order transition revision does not match the current order', {
      expectedRevision: String(current.revision),
      actualRevision: String(input.expectedRevision),
    })
  }
  const nextStatus = transitionPurchaseOrder(current.status, input.toStatus)
  const evidence = input.evidence.map((item) => erpEvidenceRefSchema.parse(item))
  assertEvidenceScope(current.scope, evidence)
  if (['approved', 'issued', 'partially_received', 'received', 'closed', 'cancelled'].includes(nextStatus) && evidence.length === 0) {
    throw new ErpCoreError('missing_evidence', `Purchase Order transition to ${nextStatus} requires evidence`)
  }
  if (nextStatus === 'approved' && (!input.actor || !evidence.some((item) => item.kind === 'decision'))) {
    throw new ErpCoreError('missing_evidence', 'Purchase Order approval requires a decision actor and decision evidence')
  }
  const at = erpTimestampSchema.parse(input.at)
  return purchaseOrderSchema.parse({
    ...current,
    status: nextStatus,
    revision: current.revision + 1,
    evidence: [...current.evidence, ...evidence],
    ...(nextStatus === 'approved' ? { approvalEvidence: [...current.approvalEvidence, ...evidence.filter((item) => item.kind === 'decision')], approvedBy: erpActorSchema.parse(input.actor), approvedAt: at } : {}),
    ...(nextStatus === 'issued' ? { issuedAt: at } : {}),
    ...(nextStatus === 'received' ? { receivedAt: at } : {}),
    ...(nextStatus === 'closed' ? { closedAt: at } : {}),
    updatedAt: at,
  })
}

export function parsePurchaseOrder(input: unknown): PurchaseOrder {
  return purchaseOrderSchema.parse(input)
}
