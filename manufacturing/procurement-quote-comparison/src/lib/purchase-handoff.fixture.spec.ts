import { describe, expect, it } from 'vitest'
import { ErpCoreError } from '@xpert-ai/erp-core'
import { assertUniquePurchaseHandoffKeys } from './purchase-handoff.js'
import { createPurchaseHandoffFixture } from './purchase-handoff.fixture.js'

describe('Purchase cross-App handoff fixture', () => {
  it('traces one issued Purchase Order to Inventory and Finance with one correlation chain', () => {
    const fixture = createPurchaseHandoffFixture()
    expect(fixture.receipt.scope).toEqual(fixture.invoice.scope)
    expect(fixture.receipt.correlationId).toBe(fixture.invoice.correlationId)
    expect(fixture.receipt.purchaseOrderRevision).toBe(fixture.purchaseOrder.revision)
    expect(fixture.invoice.purchaseOrderRevision).toBe(fixture.purchaseOrder.revision)
    expect(fixture.receipt.handoff.target.appKey).toBe('inventory_warehouse')
    expect(fixture.invoice.handoff.target.appKey).toBe('finance')
    expect(fixture.receipt.evidence.map((item) => item.evidenceId)).toContain('evidence-handoff-issued')
    expect(fixture.invoice.approvalEvidence.map((item) => item.evidenceId)).toContain('evidence-handoff-approval')
    expect(fixture.purchaseOrder.status).toBe('issued')
  })

  it('keeps idempotency uniqueness as a provider boundary instead of mutating business data', () => {
    const fixture = createPurchaseHandoffFixture()
    expect(() => assertUniquePurchaseHandoffKeys([fixture.receipt, fixture.invoice])).not.toThrow()
    expectErrorCode(() => assertUniquePurchaseHandoffKeys([fixture.receipt, { idempotencyKey: fixture.receipt.idempotencyKey }]), 'duplicate_action')
    expect(fixture.purchaseOrder.status).toBe('issued')
  })
})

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
