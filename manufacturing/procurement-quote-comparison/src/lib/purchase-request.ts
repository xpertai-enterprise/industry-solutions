import { z } from 'zod'
import {
  createErpEntityRef,
  erpActorSchema,
  erpEvidenceRefSchema,
  erpIdSchema,
  erpMoneySchema,
  erpQuantitySchema,
  erpRevisionSchema,
  erpScopeSchema,
  erpTimestampSchema,
  ErpCoreError,
  type ErpEntityRef,
} from '@xpert-ai/erp-core'

export const PURCHASE_REQUEST_SCHEMA_VERSION = 'procurement.purchase-request.v1' as const

export const purchaseRequestStatusSchema = z.enum([
  'draft',
  'submitted',
  'in_review',
  'approved',
  'rejected',
  'cancelled',
  'converted_to_rfq',
])
export type PurchaseRequestStatus = z.infer<typeof purchaseRequestStatusSchema>

export const purchaseRequestLineSchema = z
  .object({
    lineId: erpIdSchema,
    itemName: z.string().trim().min(1).max(256),
    specification: z.string().trim().max(2000).optional(),
    quantity: erpQuantitySchema,
    budget: erpMoneySchema.optional(),
    requiredBy: z.string().date().optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict()

export type PurchaseRequestLine = z.infer<typeof purchaseRequestLineSchema>

export const purchaseRequestSchema = z
  .object({
    schemaVersion: z.literal(PURCHASE_REQUEST_SCHEMA_VERSION),
    requestId: erpIdSchema,
    requestNo: z.string().trim().min(1).max(128),
    scope: erpScopeSchema,
    requester: erpActorSchema,
    department: z.string().trim().max(256).optional(),
    title: z.string().trim().min(1).max(256),
    description: z.string().trim().max(4000).optional(),
    status: purchaseRequestStatusSchema,
    revision: erpRevisionSchema,
    lines: z.array(purchaseRequestLineSchema).min(1).max(1000),
    evidence: z.array(erpEvidenceRefSchema),
    createdAt: erpTimestampSchema,
    updatedAt: erpTimestampSchema,
  })
  .strict()

export type PurchaseRequest = z.infer<typeof purchaseRequestSchema>

const purchaseRequestTransitions: Readonly<Record<PurchaseRequestStatus, readonly PurchaseRequestStatus[]>> = {
  draft: ['submitted', 'cancelled'],
  submitted: ['in_review', 'cancelled'],
  in_review: ['approved', 'rejected', 'submitted', 'cancelled'],
  approved: ['converted_to_rfq', 'cancelled'],
  rejected: ['submitted', 'cancelled'],
  cancelled: [],
  converted_to_rfq: [],
}

export function canTransitionPurchaseRequest(from: PurchaseRequestStatus, to: PurchaseRequestStatus): boolean {
  return purchaseRequestTransitions[from].includes(to)
}

export function transitionPurchaseRequest(from: PurchaseRequestStatus, to: PurchaseRequestStatus): PurchaseRequestStatus {
  if (!canTransitionPurchaseRequest(from, to)) {
    throw new ErpCoreError('invalid_transition', `Purchase Request cannot transition from ${from} to ${to}`, { from, to })
  }
  return to
}

export function createPurchaseRequestRef(request: Pick<PurchaseRequest, 'requestId' | 'revision' | 'scope' | 'requestNo'>): ErpEntityRef {
  return createErpEntityRef({
    plugin: 'procurement',
    kind: 'purchase-request',
    id: request.requestId,
    revision: request.revision,
    displayNumber: request.requestNo,
    scope: request.scope,
  })
}

export function parsePurchaseRequest(input: unknown): PurchaseRequest {
  return purchaseRequestSchema.parse(input)
}
