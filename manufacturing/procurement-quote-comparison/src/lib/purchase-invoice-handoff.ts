import { z } from 'zod'
import {
  ErpCoreError,
  erpEntityRefSchema,
  erpEvidenceRefSchema,
  erpIdSchema,
  erpMoneySchema,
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

export const PURCHASE_INVOICE_HANDOFF_SCHEMA_VERSION = 'procurement.purchase-invoice-handoff.v1' as const
export const PURCHASE_INVOICE_HANDOFF_OPERATION = 'procurement.invoice_handoff@1' as const
export const PURCHASE_INVOICE_HANDOFF_INPUT_SCHEMA_REF = 'erp.finance.purchase-invoice-preview-input@1' as const
export const PURCHASE_INVOICE_HANDOFF_CAPABILITY_REF = 'finance.purchase-invoice-preview@1' as const

const purchaseInvoiceLineSchema = z
  .object({
    purchaseOrderLineId: erpIdSchema,
    itemName: z.string().trim().min(1).max(256),
    quantity: erpQuantitySchema,
    unitPrice: erpMoneySchema,
    lineTotal: erpMoneySchema,
  })
  .strict()

export type PurchaseInvoiceLine = z.infer<typeof purchaseInvoiceLineSchema>

export const purchaseInvoiceHandoffSchema = z
  .object({
    schemaVersion: z.literal(PURCHASE_INVOICE_HANDOFF_SCHEMA_VERSION),
    operationRef: z.literal(PURCHASE_INVOICE_HANDOFF_OPERATION),
    handoff: purchaseHandoffEnvelopeSchema,
    handoffId: erpIdSchema,
    correlationId: erpIdSchema,
    causationId: erpIdSchema.optional(),
    idempotencyKey: erpIdSchema,
    scope: erpScopeSchema,
    purchaseOrderRef: erpEntityRefSchema,
    purchaseOrderRevision: erpRevisionSchema,
    supplierKey: z.string().trim().min(1).max(256),
    supplierQuoteRef: erpEntityRefSchema,
    invoiceId: erpIdSchema,
    invoiceNo: z.string().trim().min(1).max(128),
    invoiceDate: z.string().date(),
    accountingPeriodRef: erpEntityRefSchema,
    lines: z.array(purchaseInvoiceLineSchema).min(1).max(1000),
    subtotal: erpMoneySchema,
    tax: erpMoneySchema,
    total: erpMoneySchema,
    evidence: z.array(erpEvidenceRefSchema).min(1),
    approvalEvidence: z.array(erpEvidenceRefSchema).min(1),
    status: z.literal('requested'),
    controlled: z.literal(true),
    readOnly: z.literal(true),
    createsFinanceDocument: z.literal(false),
    postsToLedger: z.literal(false),
    paysSupplier: z.literal(false),
    createdAt: erpTimestampSchema,
    updatedAt: erpTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.handoff.target.appKey !== 'finance') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['handoff', 'target', 'appKey'], message: 'Invoice handoff target must be Finance' })
    }
    if (value.handoff.target.capabilityRef !== PURCHASE_INVOICE_HANDOFF_CAPABILITY_REF) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['handoff', 'target', 'capabilityRef'], message: 'Invoice handoff capability is unsupported' })
    }
    if (value.purchaseOrderRef.plugin !== 'procurement' || value.purchaseOrderRef.kind !== 'purchase-order') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['purchaseOrderRef'], message: 'Invoice handoff requires a Procurement Purchase Order reference' })
    }
    if (value.purchaseOrderRef.revision !== value.purchaseOrderRevision) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['purchaseOrderRevision'], message: 'Purchase Order reference revision must match the handoff revision' })
    }
    if (value.supplierQuoteRef.plugin !== 'procurement' || value.supplierQuoteRef.kind !== 'supplier-quote') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['supplierQuoteRef'], message: 'Invoice handoff requires the Procurement supplier quote reference' })
    }
    if (value.accountingPeriodRef.plugin !== 'finance' || value.accountingPeriodRef.kind !== 'accounting-period') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['accountingPeriodRef'], message: 'Invoice handoff requires a Finance accounting period reference' })
    }
    if (!sameErpScope(value.scope, value.handoff.scope) || !sameErpScope(value.scope, value.purchaseOrderRef.scope)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['scope'], message: 'Invoice handoff scope must match the Purchase Order and envelope' })
    }
    if (new Set(value.lines.map((line) => line.purchaseOrderLineId)).size !== value.lines.length) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['lines'], message: 'Invoice line IDs must be unique' })
    }
  })

export type PurchaseInvoiceHandoff = z.infer<typeof purchaseInvoiceHandoffSchema>

export type PurchaseInvoiceHandoffInput = {
  purchaseOrder: PurchaseOrder
  expectedPurchaseOrderRevision: number
  handoffId: string
  correlationId: string
  causationId?: string
  idempotencyKey: string
  invoiceId: string
  invoiceNo: string
  invoiceDate: string
  accountingPeriodRef: ErpEntityRef
  lines: readonly PurchaseInvoiceLine[]
  subtotal: { amount: string; currency: string }
  tax: { amount: string; currency: string }
  total: { amount: string; currency: string }
  evidence: readonly ErpEvidenceRef[]
  createdAt: string
  updatedAt: string
}

/**
 * Creates a Finance invoice preview handoff from an issued Purchase Order.
 * This is a read-only, revision-bound input contract. It never creates a
 * Finance document, posts to a ledger, approves an invoice, or pays a supplier.
 */
export function createPurchaseInvoiceHandoff(input: PurchaseInvoiceHandoffInput): PurchaseInvoiceHandoff {
  const order = purchaseOrderSchema.parse(input.purchaseOrder)
  if (!['issued', 'partially_received', 'received', 'closed'].includes(order.status)) {
    throw new ErpCoreError('invalid_transition', `Purchase Order status ${order.status} cannot hand off an invoice`)
  }
  if (input.expectedPurchaseOrderRevision !== order.revision) {
    throw new ErpCoreError('revision_conflict', 'Invoice handoff Purchase Order revision is stale', {
      expectedRevision: String(order.revision),
      actualRevision: String(input.expectedPurchaseOrderRevision),
    })
  }
  if (order.status === 'cancelled') throw new ErpCoreError('invalid_transition', 'Cancelled Purchase Orders cannot hand off invoices')
  const purchaseOrderRef = purchaseOrderReference(order)
  const accountingPeriodRef = erpEntityRefSchema.parse(input.accountingPeriodRef)
  if (accountingPeriodRef.plugin !== 'finance' || accountingPeriodRef.kind !== 'accounting-period') {
    throw new ErpCoreError('invalid_reference', 'Invoice handoff requires a Finance accounting period reference')
  }
  if (accountingPeriodRef.revision === undefined) {
    throw new ErpCoreError('invalid_reference', 'Finance accounting period reference requires a revision')
  }
  assertReferenceScope(order.scope, accountingPeriodRef, 'Accounting period scope does not match the Purchase Order')
  const lines = input.lines.map((line) => purchaseInvoiceLineSchema.parse(line))
  assertInvoiceLinesMatchOrder(order, lines)
  const subtotal = erpMoneySchema.parse(input.subtotal)
  const tax = erpMoneySchema.parse(input.tax)
  const total = erpMoneySchema.parse(input.total)
  assertInvoiceAmountsMatchOrder(order, lines, subtotal, tax, total)
  const invoiceEvidence = input.evidence.map((item) => erpEvidenceRefSchema.parse(item))
  if (invoiceEvidence.length === 0) throw new ErpCoreError('missing_evidence', 'Invoice handoff requires invoice source evidence')
  assertEvidenceScopes(order.scope, invoiceEvidence, 'Invoice handoff evidence scope must match the Purchase Order')
  const evidence = dedupeEvidence([...order.evidence, ...invoiceEvidence])
  const approvalEvidence = order.approvalEvidence.map((item) => erpEvidenceRefSchema.parse(item))
  const createdAt = erpTimestampSchema.parse(input.createdAt)
  const updatedAt = erpTimestampSchema.parse(input.updatedAt)
  const handoff = createPurchaseHandoffEnvelope({
    handoffId: input.handoffId,
    correlationId: input.correlationId,
    causationId: input.causationId,
    idempotencyKey: input.idempotencyKey,
    scope: order.scope,
    stepKey: 'invoice-handoff',
    sourceReference: { type: 'purchase-order', id: order.orderId, revision: order.revision },
    sourceRevision: order.revision,
    sourceRole: 'procurement.buyer',
    targetAppKey: 'finance',
    targetRole: 'finance.accountant',
    capabilityRef: PURCHASE_INVOICE_HANDOFF_CAPABILITY_REF,
    schemaRef: PURCHASE_INVOICE_HANDOFF_INPUT_SCHEMA_REF,
    references: [
      { type: 'purchase-order', id: order.orderId, revision: order.revision },
      { type: 'invoice', id: input.invoiceId, revision: 0 },
      { type: 'accounting-period', id: accountingPeriodRef.id, revision: accountingPeriodRef.revision },
    ],
    evidence,
    approvalEvidence,
    approvedBy: order.approvedBy,
    decidedAt: order.approvedAt,
    createdAt,
    updatedAt,
  })
  return purchaseInvoiceHandoffSchema.parse({
    schemaVersion: PURCHASE_INVOICE_HANDOFF_SCHEMA_VERSION,
    operationRef: PURCHASE_INVOICE_HANDOFF_OPERATION,
    handoff,
    handoffId: input.handoffId,
    correlationId: input.correlationId,
    ...(input.causationId === undefined ? {} : { causationId: input.causationId }),
    idempotencyKey: input.idempotencyKey,
    scope: order.scope,
    purchaseOrderRef,
    purchaseOrderRevision: order.revision,
    supplierKey: order.supplierKey,
    supplierQuoteRef: order.supplierQuoteRef,
    invoiceId: input.invoiceId,
    invoiceNo: input.invoiceNo,
    invoiceDate: input.invoiceDate,
    accountingPeriodRef,
    lines,
    subtotal,
    tax,
    total,
    evidence,
    approvalEvidence,
    status: 'requested',
    controlled: true,
    readOnly: true,
    createsFinanceDocument: false,
    postsToLedger: false,
    paysSupplier: false,
    createdAt,
    updatedAt,
  })
}

export function validatePurchaseInvoiceHandoff(input: unknown): PurchaseInvoiceHandoff {
  return purchaseInvoiceHandoffSchema.parse(input)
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

function assertInvoiceLinesMatchOrder(order: PurchaseOrder, lines: readonly PurchaseInvoiceLine[]): void {
  if (lines.length !== order.lines.length) throw new ErpCoreError('validation_failed', 'Invoice lines must cover the Purchase Order lines')
  for (const expected of order.lines) {
    const actual = lines.find((line) => line.purchaseOrderLineId === expected.lineId)
    if (!actual || actual.itemName !== expected.itemName || !sameDecimal(actual.quantity.value, expected.quantity.value) || actual.quantity.unitId !== expected.quantity.unitId) {
      throw new ErpCoreError('validation_failed', `Invoice quantity or item does not match Purchase Order line ${expected.lineId}`)
    }
    if (!sameMoney(actual.unitPrice, expected.unitPrice) || !sameMoney(actual.lineTotal, expected.lineTotal)) {
      throw new ErpCoreError('validation_failed', `Invoice amount does not match Purchase Order line ${expected.lineId}`)
    }
  }
}

function assertInvoiceAmountsMatchOrder(
  order: PurchaseOrder,
  lines: readonly PurchaseInvoiceLine[],
  subtotal: { amount: string; currency: string },
  tax: { amount: string; currency: string },
  total: { amount: string; currency: string },
): void {
  const expectedCurrency = order.lines[0]?.unitPrice.currency
  if (!expectedCurrency || [subtotal, tax, total, ...lines.map((line) => line.lineTotal)].some((money) => money.currency !== expectedCurrency)) {
    throw new ErpCoreError('validation_failed', 'Invoice currency must match the Purchase Order currency')
  }
  const expectedSubtotal = sumDecimal(lines.map((line) => line.lineTotal.amount))
  if (!sameDecimal(subtotal.amount, expectedSubtotal)) throw new ErpCoreError('validation_failed', 'Invoice subtotal does not match invoice lines')
  if (!sameDecimal(total.amount, sumDecimal([subtotal.amount, tax.amount]))) throw new ErpCoreError('validation_failed', 'Invoice total does not match subtotal plus tax')
  const purchaseOrderTotal = sumDecimal(order.lines.map((line) => line.lineTotal.amount))
  if (!sameDecimal(total.amount, purchaseOrderTotal)) throw new ErpCoreError('validation_failed', 'Invoice total does not match the Purchase Order total')
}

function sameMoney(left: { amount: string; currency: string }, right: { amount: string; currency: string }): boolean {
  return left.currency === right.currency && sameDecimal(left.amount, right.amount)
}

function sameDecimal(left: string, right: string): boolean {
  const a = parseDecimal(left)
  const b = parseDecimal(right)
  const scale = Math.max(a.scale, b.scale)
  return a.value * 10n ** BigInt(scale - a.scale) === b.value * 10n ** BigInt(scale - b.scale)
}

function sumDecimal(values: readonly string[]): string {
  const parsed = values.map(parseDecimal)
  const scale = Math.max(...parsed.map((item) => item.scale), 0)
  const value = parsed.reduce((total, item) => total + item.value * 10n ** BigInt(scale - item.scale), 0n)
  const negative = value < 0n
  const absolute = negative ? -value : value
  const digits = absolute.toString().padStart(scale + 1, '0')
  const integer = scale === 0 ? digits : digits.slice(0, -scale)
  const fraction = scale === 0 ? '' : digits.slice(-scale).replace(/0+$/, '')
  return `${negative ? '-' : ''}${integer || '0'}${fraction ? `.${fraction}` : ''}`
}

function parseDecimal(value: string): { value: bigint; scale: number } {
  const negative = value.startsWith('-')
  const unsigned = negative ? value.slice(1) : value
  const [integer, fraction = ''] = unsigned.split('.')
  const digits = `${integer}${fraction}`.replace(/^0+(?=\d)/, '') || '0'
  return { value: BigInt(`${negative ? '-' : ''}${digits}`), scale: fraction.length }
}

function dedupeEvidence(items: readonly ErpEvidenceRef[]): ErpEvidenceRef[] {
  return [...new Map(items.map((item) => [item.evidenceId, item])).values()]
}
