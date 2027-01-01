import { describe, expect, it } from 'vitest'
import { createErpEntityRef, erpScopeSchema } from '@xpert-ai/erp-core'
import { createPurchaseHandoffFixture } from './purchase-handoff.fixture.js'
import {
  PURCHASE_INVOICE_HANDOFF_CAPABILITY_REF,
  PURCHASE_INVOICE_HANDOFF_OPERATION,
  PURCHASE_INVOICE_HANDOFF_SCHEMA_VERSION,
  createPurchaseInvoiceHandoff,
  validatePurchaseInvoiceHandoff,
} from './purchase-invoice-handoff.js'

describe('P1-PUR-007 Purchase invoice handoff', () => {
  it('creates a Finance invoice preview handoff and preserves approval evidence', () => {
    const fixture = createPurchaseHandoffFixture()
    expect(fixture.invoice).toMatchObject({
      schemaVersion: PURCHASE_INVOICE_HANDOFF_SCHEMA_VERSION,
      operationRef: PURCHASE_INVOICE_HANDOFF_OPERATION,
      purchaseOrderRevision: fixture.purchaseOrder.revision,
      invoiceNo: 'INV-HANDOFF-001',
      status: 'requested',
      controlled: true,
      readOnly: true,
      createsFinanceDocument: false,
      postsToLedger: false,
      paysSupplier: false,
      handoff: {
        source: { appKey: 'procurement', reference: { id: fixture.purchaseOrder.orderId } },
        target: { appKey: 'finance', capabilityRef: PURCHASE_INVOICE_HANDOFF_CAPABILITY_REF },
      },
    })
    expect(fixture.invoice.approvalEvidence.some((item) => item.kind === 'decision')).toBe(true)
    expect(fixture.invoice.handoff.input.references.map((reference) => reference.type)).toEqual(['purchase-order', 'invoice', 'accounting-period'])
    expect(validatePurchaseInvoiceHandoff(fixture.invoice).total.amount).toBe('1000.00')
  })

  it('rejects the invoice failure matrix with stable ERP errors', () => {
    const fixture = createPurchaseHandoffFixture()
    expectErrorCode(() => createPurchaseInvoiceHandoff({
      ...invoiceInput(fixture),
      purchaseOrder: { ...fixture.purchaseOrder, status: 'approved' },
    }), 'invalid_transition')
    expectErrorCode(() => createPurchaseInvoiceHandoff({ ...invoiceInput(fixture), expectedPurchaseOrderRevision: fixture.purchaseOrder.revision - 1 }), 'revision_conflict')
    expectErrorCode(() => createPurchaseInvoiceHandoff({ ...invoiceInput(fixture), evidence: [] }), 'missing_evidence')
    expectErrorCode(() => createPurchaseInvoiceHandoff({
      ...invoiceInput(fixture),
      total: { amount: '999.00', currency: 'CNY' },
    }), 'validation_failed')
    expectErrorCode(() => createPurchaseInvoiceHandoff({
      ...invoiceInput(fixture),
      total: { amount: '1000.00', currency: 'USD' },
    }), 'validation_failed')
    const otherScope = erpScopeSchema.parse({ tenantId: 'other-tenant', organizationId: 'other-org', projectId: 'other-project' })
    expectErrorCode(() => createPurchaseInvoiceHandoff({
      ...invoiceInput(fixture),
      accountingPeriodRef: createErpEntityRef({ plugin: 'finance', kind: 'accounting-period', id: 'period-other', revision: 0, scope: otherScope }),
    }), 'scope_mismatch')
    expectErrorCode(() => createPurchaseInvoiceHandoff({
      ...invoiceInput(fixture),
      accountingPeriodRef: createErpEntityRef({ plugin: 'finance', kind: 'period', id: 'period-invalid', revision: 0, scope: fixture.purchaseOrder.scope }),
    }), 'invalid_reference')
  })
})

function invoiceInput(fixture: ReturnType<typeof createPurchaseHandoffFixture>) {
  return {
    purchaseOrder: fixture.purchaseOrder,
    expectedPurchaseOrderRevision: fixture.purchaseOrder.revision,
    handoffId: 'handoff-invoice-test',
    correlationId: 'correlation-invoice-test',
    causationId: 'operation-invoice-test',
    idempotencyKey: 'invoice-handoff-test',
    invoiceId: 'invoice-test',
    invoiceNo: 'INV-TEST',
    invoiceDate: '2026-12-30',
    accountingPeriodRef: fixture.invoice.accountingPeriodRef,
    lines: fixture.invoice.lines,
    subtotal: fixture.invoice.subtotal,
    tax: fixture.invoice.tax,
    total: fixture.invoice.total,
    evidence: [fixture.evidence.invoice],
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
  expect(error).toBeInstanceOf(Error)
  expect((error as { code?: string }).code).toBe(code)
}
