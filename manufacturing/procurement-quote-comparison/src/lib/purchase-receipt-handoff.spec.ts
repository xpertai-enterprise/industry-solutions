import { describe, expect, it } from 'vitest'
import { ErpCoreError, createErpEntityRef, erpScopeSchema } from '@xpert-ai/erp-core'
import { createPurchaseHandoffFixture } from './purchase-handoff.fixture.js'
import {
  PURCHASE_RECEIPT_HANDOFF_CAPABILITY_REF,
  PURCHASE_RECEIPT_HANDOFF_OPERATION,
  PURCHASE_RECEIPT_HANDOFF_SCHEMA_VERSION,
  createPurchaseReceiptHandoff,
  validatePurchaseReceiptHandoff,
} from './purchase-receipt-handoff.js'

describe('P1-PUR-006 Purchase receipt handoff', () => {
  it('creates a revision-bound Inventory & Warehouse handoff without side effects', () => {
    const fixture = createPurchaseHandoffFixture()
    expect(fixture.receipt).toMatchObject({
      schemaVersion: PURCHASE_RECEIPT_HANDOFF_SCHEMA_VERSION,
      operationRef: PURCHASE_RECEIPT_HANDOFF_OPERATION,
      purchaseOrderRevision: fixture.purchaseOrder.revision,
      status: 'requested',
      controlled: true,
      readOnly: true,
      createsInventoryReceipt: false,
      mutatesPurchaseOrder: false,
      handoff: {
        source: { appKey: 'procurement', reference: { id: fixture.purchaseOrder.orderId } },
        target: { appKey: 'inventory_warehouse', capabilityRef: PURCHASE_RECEIPT_HANDOFF_CAPABILITY_REF },
      },
    })
    expect(fixture.receipt.handoff.input.references.map((reference) => reference.type)).toEqual(['purchase-order', 'warehouse', 'location'])
    expect(fixture.purchaseOrder.status).toBe('issued')
    expect(validatePurchaseReceiptHandoff(fixture.receipt).correlationId).toBe('correlation-purchase-to-pay-001')
  })

  it('rejects the receipt failure matrix with stable ERP errors', () => {
    const fixture = createPurchaseHandoffFixture()
    expect(() => createPurchaseReceiptHandoff({
      ...receiptInput(fixture),
      purchaseOrder: { ...fixture.purchaseOrder, status: 'approved' },
    })).toThrowError(ErpCoreError)
    expectErrorCode(() => createPurchaseReceiptHandoff({ ...receiptInput(fixture), expectedPurchaseOrderRevision: fixture.purchaseOrder.revision - 1 }), 'revision_conflict')
    const otherScope = erpScopeSchema.parse({ tenantId: 'other-tenant', organizationId: 'other-org', projectId: 'other-project' })
    expectErrorCode(() => createPurchaseReceiptHandoff({
      ...receiptInput(fixture),
      warehouseRef: createErpEntityRef({ plugin: 'inventory_warehouse', kind: 'warehouse', id: 'warehouse-other', revision: 0, scope: otherScope }),
    }), 'scope_mismatch')
    expectErrorCode(() => createPurchaseReceiptHandoff({ ...receiptInput(fixture), evidence: [] }), 'missing_evidence')
    expectErrorCode(() => createPurchaseReceiptHandoff({
      ...receiptInput(fixture),
      lines: [{ lineId: 'line-handoff-001', itemName: 'Industrial sensor', quantity: { value: '9', unitId: 'unit:piece' } }],
    }), 'validation_failed')
    expectErrorCode(() => createPurchaseReceiptHandoff({
      ...receiptInput(fixture),
      warehouseRef: createErpEntityRef({ plugin: 'finance', kind: 'warehouse', id: 'warehouse-finance', revision: 0, scope: fixture.purchaseOrder.scope }),
    }), 'invalid_reference')
  })
})

function receiptInput(fixture: ReturnType<typeof createPurchaseHandoffFixture>) {
  return {
    purchaseOrder: fixture.purchaseOrder,
    expectedPurchaseOrderRevision: fixture.purchaseOrder.revision,
    handoffId: 'handoff-receipt-test',
    correlationId: 'correlation-receipt-test',
    causationId: 'operation-receipt-test',
    idempotencyKey: 'receipt-handoff-test',
    warehouseRef: fixture.receipt.destination.warehouseRef,
    locationRef: fixture.receipt.destination.locationRef,
    lines: fixture.receipt.lines,
    evidence: [fixture.evidence.receipt],
    createdAt: '2026-12-30T04:10:00.000Z',
    updatedAt: '2026-12-30T04:10:00.000Z',
  }
}

function expectErrorCode(run: () => unknown, code: string): void {
  let error: unknown
  try {
    run()
  } catch (caught) {
    error = caught
  }
  expect(error).toBeInstanceOf(ErpCoreError)
  expect((error as ErpCoreError).code).toBe(code)
}
