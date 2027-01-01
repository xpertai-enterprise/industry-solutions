import { z } from 'zod'
import {
  ErpCoreError,
  erpEntityRefSchema,
  erpEvidenceRefSchema,
  erpIdSchema,
  erpLocationRefSchema,
  erpQuantitySchema,
  erpRevisionSchema,
  erpScopeSchema,
  erpTimestampSchema,
  sameErpScope,
  type ErpEntityRef,
  type ErpEvidenceRef,
} from '@xpert-ai/erp-core'
import { purchaseOrderSchema, type PurchaseOrder } from './purchase-order.js'
import {
  assertEvidenceScopes,
  assertReferenceScope,
  createPurchaseHandoffEnvelope,
  purchaseHandoffEnvelopeSchema,
} from './purchase-handoff.js'

export const PURCHASE_RECEIPT_HANDOFF_SCHEMA_VERSION = 'procurement.purchase-receipt-handoff.v1' as const
export const PURCHASE_RECEIPT_HANDOFF_OPERATION = 'procurement.receipt_handoff@1' as const
export const PURCHASE_RECEIPT_HANDOFF_INPUT_SCHEMA_REF = 'erp.procurement.purchase-receipt-handoff-input@1' as const
export const PURCHASE_RECEIPT_HANDOFF_CAPABILITY_REF = 'inventory-warehouse.receipt@1' as const
export const PURCHASE_RECEIPT_HANDOFF_TARGET_APP = 'inventory_warehouse' as const

const purchaseReceiptLineSchema = z
  .object({
    lineId: erpIdSchema,
    itemName: z.string().trim().min(1).max(256),
    quantity: erpQuantitySchema,
  })
  .strict()

export type PurchaseReceiptLine = z.infer<typeof purchaseReceiptLineSchema>

const purchaseReceiptDestinationSchema = z
  .object({
    warehouseRef: erpEntityRefSchema,
    locationRef: erpLocationRefSchema,
  })
  .strict()

export const purchaseReceiptHandoffSchema = z
  .object({
    schemaVersion: z.literal(PURCHASE_RECEIPT_HANDOFF_SCHEMA_VERSION),
    operationRef: z.literal(PURCHASE_RECEIPT_HANDOFF_OPERATION),
    handoff: purchaseHandoffEnvelopeSchema,
    handoffId: erpIdSchema,
    correlationId: erpIdSchema,
    causationId: erpIdSchema.optional(),
    idempotencyKey: erpIdSchema,
    scope: erpScopeSchema,
    purchaseOrderRef: erpEntityRefSchema,
    purchaseOrderRevision: erpRevisionSchema,
    supplierKey: z.string().trim().min(1).max(256),
    destination: purchaseReceiptDestinationSchema,
    lines: z.array(purchaseReceiptLineSchema).min(1).max(1000),
    evidence: z.array(erpEvidenceRefSchema).min(1),
    approvalEvidence: z.array(erpEvidenceRefSchema).min(1),
    status: z.literal('requested'),
    controlled: z.literal(true),
    readOnly: z.literal(true),
    createsInventoryReceipt: z.literal(false),
    mutatesPurchaseOrder: z.literal(false),
    createdAt: erpTimestampSchema,
    updatedAt: erpTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.handoff.target.appKey !== PURCHASE_RECEIPT_HANDOFF_TARGET_APP) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['handoff', 'target', 'appKey'], message: 'Receipt handoff target must be Inventory & Warehouse' })
    }
    if (value.handoff.target.capabilityRef !== PURCHASE_RECEIPT_HANDOFF_CAPABILITY_REF) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['handoff', 'target', 'capabilityRef'], message: 'Receipt handoff capability is unsupported' })
    }
    if (value.purchaseOrderRef.plugin !== 'procurement' || value.purchaseOrderRef.kind !== 'purchase-order') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['purchaseOrderRef'], message: 'Receipt handoff requires a Procurement Purchase Order reference' })
    }
    if (value.purchaseOrderRef.revision !== value.purchaseOrderRevision) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['purchaseOrderRevision'], message: 'Purchase Order reference revision must match the handoff revision' })
    }
    if (!sameErpScope(value.scope, value.handoff.scope) || !sameErpScope(value.scope, value.purchaseOrderRef.scope)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['scope'], message: 'Receipt handoff scope must match the Purchase Order and envelope' })
    }
    if (new Set(value.lines.map((line) => line.lineId)).size !== value.lines.length) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['lines'], message: 'Receipt handoff line IDs must be unique' })
    }
    if (value.destination.warehouseRef.plugin !== PURCHASE_RECEIPT_HANDOFF_TARGET_APP || value.destination.warehouseRef.kind !== 'warehouse') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['destination', 'warehouseRef'], message: 'Receipt destination must reference an Inventory & Warehouse warehouse' })
    }
    if (value.destination.locationRef.plugin !== PURCHASE_RECEIPT_HANDOFF_TARGET_APP) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['destination', 'locationRef'], message: 'Receipt location must belong to Inventory & Warehouse' })
    }
  })

export type PurchaseReceiptHandoff = z.infer<typeof purchaseReceiptHandoffSchema>

export type PurchaseReceiptHandoffInput = {
  purchaseOrder: PurchaseOrder
  expectedPurchaseOrderRevision: number
  handoffId: string
  correlationId: string
  causationId?: string
  idempotencyKey: string
  warehouseRef: ErpEntityRef
  locationRef: ErpEntityRef
  lines: readonly PurchaseReceiptLine[]
  evidence: readonly ErpEvidenceRef[]
  createdAt: string
  updatedAt: string
}

/**
 * Creates a revision-bound receipt request for Inventory & Warehouse. The
 * result is a transport contract only. It does not create a warehouse receipt,
 * increase stock, or transition the Purchase Order.
 */
export function createPurchaseReceiptHandoff(input: PurchaseReceiptHandoffInput): PurchaseReceiptHandoff {
  const order = purchaseOrderSchema.parse(input.purchaseOrder)
  if (!['issued', 'partially_received'].includes(order.status)) {
    throw new ErpCoreError('invalid_transition', `Purchase Order status ${order.status} cannot hand off a receipt`)
  }
  if (input.expectedPurchaseOrderRevision !== order.revision) {
    throw new ErpCoreError('revision_conflict', 'Receipt handoff Purchase Order revision is stale', {
      expectedRevision: String(order.revision),
      actualRevision: String(input.expectedPurchaseOrderRevision),
    })
  }
  if (order.status === 'cancelled' || order.status === 'closed' || order.status === 'received') {
    throw new ErpCoreError('invalid_transition', `Purchase Order status ${order.status} cannot hand off a receipt`)
  }
  const purchaseOrderRef = purchaseOrderReference(order)
  const warehouseRef = erpEntityRefSchema.parse(input.warehouseRef)
  const locationRef = erpLocationRefSchema.parse(input.locationRef)
  if (warehouseRef.plugin !== PURCHASE_RECEIPT_HANDOFF_TARGET_APP || warehouseRef.kind !== 'warehouse') {
    throw new ErpCoreError('invalid_reference', 'Receipt handoff requires an Inventory & Warehouse warehouse reference')
  }
  if (locationRef.plugin !== PURCHASE_RECEIPT_HANDOFF_TARGET_APP) {
    throw new ErpCoreError('invalid_reference', 'Receipt handoff requires an Inventory & Warehouse location reference')
  }
  assertReferenceScope(order.scope, warehouseRef, 'Receipt warehouse scope does not match the Purchase Order')
  assertReferenceScope(order.scope, locationRef, 'Receipt location scope does not match the Purchase Order')
  const lines = input.lines.map((line) => purchaseReceiptLineSchema.parse(line))
  assertReceiptLinesMatchOrder(order, lines)
  const handoffEvidence = input.evidence.map((item) => erpEvidenceRefSchema.parse(item))
  if (handoffEvidence.length === 0) throw new ErpCoreError('missing_evidence', 'Receipt handoff requires current receiving evidence')
  assertEvidenceScopes(order.scope, handoffEvidence, 'Receipt handoff evidence scope must match the Purchase Order')
  const evidence = dedupeEvidence([...order.evidence, ...handoffEvidence])
  const approvalEvidence = order.approvalEvidence.map((item) => erpEvidenceRefSchema.parse(item))
  const createdAt = erpTimestampSchema.parse(input.createdAt)
  const updatedAt = erpTimestampSchema.parse(input.updatedAt)
  const handoff = createPurchaseHandoffEnvelope({
    handoffId: input.handoffId,
    correlationId: input.correlationId,
    causationId: input.causationId,
    idempotencyKey: input.idempotencyKey,
    scope: order.scope,
    stepKey: 'receipt-handoff',
    sourceReference: { type: 'purchase-order', id: order.orderId, revision: order.revision },
    sourceRevision: order.revision,
    sourceRole: 'procurement.buyer',
    targetAppKey: PURCHASE_RECEIPT_HANDOFF_TARGET_APP,
    targetRole: 'inventory_warehouse.receiving_clerk',
    capabilityRef: PURCHASE_RECEIPT_HANDOFF_CAPABILITY_REF,
    schemaRef: PURCHASE_RECEIPT_HANDOFF_INPUT_SCHEMA_REF,
    references: [
      { type: 'purchase-order', id: order.orderId, revision: order.revision },
      { type: 'warehouse', id: warehouseRef.id, revision: requiredReferenceRevision(warehouseRef) },
      { type: 'location', id: locationRef.id, revision: requiredReferenceRevision(locationRef) },
    ],
    evidence,
    approvalEvidence,
    approvedBy: order.approvedBy,
    decidedAt: order.approvedAt,
    createdAt,
    updatedAt,
  })
  return purchaseReceiptHandoffSchema.parse({
    schemaVersion: PURCHASE_RECEIPT_HANDOFF_SCHEMA_VERSION,
    operationRef: PURCHASE_RECEIPT_HANDOFF_OPERATION,
    handoff,
    handoffId: input.handoffId,
    correlationId: input.correlationId,
    ...(input.causationId === undefined ? {} : { causationId: input.causationId }),
    idempotencyKey: input.idempotencyKey,
    scope: order.scope,
    purchaseOrderRef,
    purchaseOrderRevision: order.revision,
    supplierKey: order.supplierKey,
    destination: { warehouseRef, locationRef },
    lines,
    evidence,
    approvalEvidence,
    status: 'requested',
    controlled: true,
    readOnly: true,
    createsInventoryReceipt: false,
    mutatesPurchaseOrder: false,
    createdAt,
    updatedAt,
  })
}

export function validatePurchaseReceiptHandoff(input: unknown): PurchaseReceiptHandoff {
  return purchaseReceiptHandoffSchema.parse(input)
}

function purchaseOrderReference(order: PurchaseOrder): ErpEntityRef {
  return erpEntityRefSchema.parse({
    plugin: 'procurement',
    kind: 'purchase-order',
    id: order.orderId,
    revision: order.revision,
    displayNumber: order.orderNo,
    scope: order.scope,
  })
}

function requiredReferenceRevision(reference: { revision?: number }): number {
  if (reference.revision === undefined) throw new ErpCoreError('invalid_reference', 'Cross-App handoff references require a revision')
  return reference.revision
}

function assertReceiptLinesMatchOrder(order: PurchaseOrder, lines: readonly PurchaseReceiptLine[]): void {
  if (lines.length !== order.lines.length) throw new ErpCoreError('validation_failed', 'Receipt handoff lines must cover the Purchase Order lines')
  for (const expected of order.lines) {
    const actual = lines.find((line) => line.lineId === expected.lineId)
    if (!actual || actual.itemName !== expected.itemName || actual.quantity.value !== expected.quantity.value || actual.quantity.unitId !== expected.quantity.unitId) {
      throw new ErpCoreError('validation_failed', `Receipt handoff quantity or item does not match Purchase Order line ${expected.lineId}`)
    }
  }
}

function dedupeEvidence(items: readonly ErpEvidenceRef[]): ErpEvidenceRef[] {
  return [...new Map(items.map((item) => [item.evidenceId, item])).values()]
}
