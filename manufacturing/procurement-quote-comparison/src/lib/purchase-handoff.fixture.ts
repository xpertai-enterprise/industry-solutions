import {
  applyPurchaseOrderTransition,
  PURCHASE_ORDER_SCHEMA_VERSION,
  purchaseOrderSchema,
  type PurchaseOrder,
} from './purchase-order.js'
import { createPurchaseReceiptHandoff, type PurchaseReceiptHandoff } from './purchase-receipt-handoff.js'
import { createPurchaseInvoiceHandoff, type PurchaseInvoiceHandoff } from './purchase-invoice-handoff.js'
import {
  createErpEntityRef,
  erpActorSchema,
  erpEvidenceRefSchema,
  erpMoneySchema,
  erpScopeSchema,
  type ErpEvidenceRef,
} from '@xpert-ai/erp-core'

export const PURCHASE_HANDOFF_FIXTURE_SCOPE = erpScopeSchema.parse({
  tenantId: 'tenant-purchase-handoff',
  organizationId: 'org-purchase-handoff',
  projectId: 'project-purchase-handoff',
})

export function createPurchaseHandoffFixture(): {
  purchaseOrder: PurchaseOrder
  receipt: PurchaseReceiptHandoff
  invoice: PurchaseInvoiceHandoff
  evidence: Record<string, ErpEvidenceRef>
} {
  const source = createErpEntityRef({ plugin: 'procurement', kind: 'source-document', id: 'source-handoff-001', revision: 1, scope: PURCHASE_HANDOFF_FIXTURE_SCOPE })
  const quote = createErpEntityRef({ plugin: 'procurement', kind: 'supplier-quote', id: 'quote-handoff-001', revision: 1, scope: PURCHASE_HANDOFF_FIXTURE_SCOPE })
  const award = createErpEntityRef({ plugin: 'procurement', kind: 'supplier-award-recommendation', id: 'award-handoff-001', revision: 1, scope: PURCHASE_HANDOFF_FIXTURE_SCOPE })
  const warehouse = createErpEntityRef({ plugin: 'inventory_warehouse', kind: 'warehouse', id: 'warehouse-handoff-001', revision: 0, scope: PURCHASE_HANDOFF_FIXTURE_SCOPE })
  const location = createErpEntityRef({ plugin: 'inventory_warehouse', kind: 'location', id: 'location-handoff-001', revision: 0, scope: PURCHASE_HANDOFF_FIXTURE_SCOPE })
  const accountingPeriod = createErpEntityRef({ plugin: 'finance', kind: 'accounting-period', id: 'period-handoff-2026-12', revision: 0, scope: PURCHASE_HANDOFF_FIXTURE_SCOPE })
  const evidence = {
    source: fixtureEvidence('evidence-handoff-source', source, 'attachment'),
    approval: fixtureEvidence('evidence-handoff-approval', source, 'decision'),
    issue: fixtureEvidence('evidence-handoff-issued', source, 'tool_output'),
    receipt: fixtureEvidence('evidence-handoff-receipt-request', source, 'attachment'),
    invoice: fixtureEvidence('evidence-handoff-invoice', source, 'document'),
  }
  const draft = purchaseOrderSchema.parse({
    schemaVersion: PURCHASE_ORDER_SCHEMA_VERSION,
    orderId: 'order-handoff-001',
    orderNo: 'PO-HANDOFF-001',
    scope: PURCHASE_HANDOFF_FIXTURE_SCOPE,
    supplierKey: 'supplier-handoff-001',
    buyer: { userId: 'buyer-handoff-001', assistantId: 'purchase-rfq-assistant' },
    awardRecommendationRef: award,
    supplierQuoteRef: quote,
    status: 'draft',
    revision: 0,
    lines: [
      {
        lineId: 'line-handoff-001',
        itemName: 'Industrial sensor',
        specification: '24V',
        quantity: { value: '10', unitId: 'unit:piece' },
        unitPrice: { amount: '100.00', currency: 'CNY' },
        lineTotal: { amount: '1000.00', currency: 'CNY' },
        requiredBy: '2026-12-31',
      },
    ],
    evidence: [evidence.source],
    approvalEvidence: [],
    createdAt: '2026-12-30T04:00:00.000Z',
    updatedAt: '2026-12-30T04:00:00.000Z',
  })
  let purchaseOrder = applyPurchaseOrderTransition(draft, {
    toStatus: 'pending_approval',
    expectedRevision: 0,
    evidence: [],
    at: '2026-12-30T04:00:01.000Z',
  })
  purchaseOrder = applyPurchaseOrderTransition(purchaseOrder, {
    toStatus: 'approved',
    expectedRevision: 1,
    actor: erpActorSchema.parse({ userId: 'approver-handoff-001' }),
    evidence: [evidence.approval],
    at: '2026-12-30T04:00:02.000Z',
  })
  purchaseOrder = applyPurchaseOrderTransition(purchaseOrder, {
    toStatus: 'issued',
    expectedRevision: 2,
    evidence: [evidence.issue],
    at: '2026-12-30T04:00:03.000Z',
  })

  const receipt = createPurchaseReceiptHandoff({
    purchaseOrder,
    expectedPurchaseOrderRevision: purchaseOrder.revision,
    handoffId: 'handoff-receipt-001',
    correlationId: 'correlation-purchase-to-pay-001',
    causationId: 'operation-purchase-order-issued-001',
    idempotencyKey: 'purchase-receipt-handoff-001',
    warehouseRef: warehouse,
    locationRef: location,
    lines: [{ lineId: purchaseOrder.lines[0]!.lineId, itemName: purchaseOrder.lines[0]!.itemName, quantity: purchaseOrder.lines[0]!.quantity }],
    evidence: [evidence.receipt],
    createdAt: '2026-12-30T04:00:04.000Z',
    updatedAt: '2026-12-30T04:00:04.000Z',
  })
  const invoice = createPurchaseInvoiceHandoff({
    purchaseOrder,
    expectedPurchaseOrderRevision: purchaseOrder.revision,
    handoffId: 'handoff-invoice-001',
    correlationId: 'correlation-purchase-to-pay-001',
    causationId: 'operation-purchase-order-issued-001',
    idempotencyKey: 'purchase-invoice-handoff-001',
    invoiceId: 'invoice-handoff-001',
    invoiceNo: 'INV-HANDOFF-001',
    invoiceDate: '2026-12-30',
    accountingPeriodRef: accountingPeriod,
    lines: [{
      purchaseOrderLineId: purchaseOrder.lines[0]!.lineId,
      itemName: purchaseOrder.lines[0]!.itemName,
      quantity: purchaseOrder.lines[0]!.quantity,
      unitPrice: purchaseOrder.lines[0]!.unitPrice,
      lineTotal: purchaseOrder.lines[0]!.lineTotal,
    }],
    subtotal: erpMoneySchema.parse({ amount: '1000.00', currency: 'CNY' }),
    tax: erpMoneySchema.parse({ amount: '0.00', currency: 'CNY' }),
    total: erpMoneySchema.parse({ amount: '1000.00', currency: 'CNY' }),
    evidence: [evidence.invoice],
    createdAt: '2026-12-30T04:00:05.000Z',
    updatedAt: '2026-12-30T04:00:05.000Z',
  })
  return { purchaseOrder, receipt, invoice, evidence }
}

function fixtureEvidence(id: string, source: ReturnType<typeof createErpEntityRef>, kind: 'attachment' | 'decision' | 'tool_output' | 'document'): ErpEvidenceRef {
  return erpEvidenceRefSchema.parse({
    schemaVersion: 'erp.evidence.v1',
    evidenceId: id,
    source,
    kind,
    label: id,
    contentHash: `sha256-${id}`,
    sourceRevision: 1,
  })
}
