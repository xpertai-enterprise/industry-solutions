import { describe, expect, it } from 'vitest'
import {
  createErpEntityRef,
  erpDocumentRefSchema,
  erpEvidenceRefSchema,
  erpScopeSchema,
  ErpCoreError,
} from '@xpert-ai/erp-core'
import { createProcurementQuoteComparisonReview } from './purchase-quote-comparison.js'
import { createSupplierAwardRecommendation, decideSupplierAwardRecommendation } from './purchase-supplier-award.js'
import {
  PURCHASE_ORDER_SCHEMA_VERSION,
  applyPurchaseOrderTransition,
  canTransitionPurchaseOrder,
  createPurchaseOrderDraftFromAward,
  parsePurchaseOrder,
  transitionPurchaseOrder,
} from './purchase-order.js'

const scope = erpScopeSchema.parse({ tenantId: 'tenant-po', organizationId: 'org-po', projectId: 'project-po' })
const caseRef = erpDocumentRefSchema.parse({
  ...createErpEntityRef({ plugin: 'procurement', kind: 'comparison-case', id: 'case-po-001', revision: 5, scope }),
  documentType: 'procurement-comparison-case', lifecycleStatus: 'in_review', domainStatus: 'reviewing', expectedRevision: 5, schemaVersion: 'erp.document.v1',
})
const quote = createErpEntityRef({ plugin: 'procurement', kind: 'supplier-quote', id: 'quote-po-001', revision: 5, scope })
const source = createErpEntityRef({ plugin: 'procurement', kind: 'source-document', id: 'source-po-001', revision: 5, scope })

function evidence(id: string, kind: 'attachment' | 'decision' = 'attachment') {
  return erpEvidenceRefSchema.parse({
    schemaVersion: 'erp.evidence.v1', evidenceId: id, source, kind, label: id, contentHash: `sha256-${id}`, sourceRevision: 5,
  })
}

function award() {
  const projection = { case: caseRef, quotes: [quote], recommendation: null, sources: [source] }
  const review = createProcurementQuoteComparisonReview({ projection, evidence: [evidence('source-evidence')], reviewedAt: '2026-12-29T05:00:00.000Z' })
  const proposal = createSupplierAwardRecommendation({
    projection, review, supplierQuoteRef: quote, supplierKey: 'supplier-po-001', rationale: 'Approved sourcing recommendation',
    evidence: [evidence('source-evidence')], recommendationId: 'award-po-001', observedAt: '2026-12-29T05:00:01.000Z',
  })
  return decideSupplierAwardRecommendation(proposal, {
    decision: 'approve', decisionId: 'decision-po-001', decidedBy: { userId: 'approver-po-001' },
    approvalEvidence: [evidence('approval-evidence', 'decision')], expectedRevision: 5, decidedAt: '2026-12-29T05:00:02.000Z',
  })
}

function draft() {
  return createPurchaseOrderDraftFromAward({
    award: award(), orderId: 'order-001', orderNo: 'PO-2026-001', buyer: { userId: 'buyer-po-001', assistantId: 'purchase-rfq-assistant' },
    lines: [{ lineId: 'line-001', itemName: 'Industrial sensor', specification: '24V', quantity: { value: '10', unitId: 'unit:piece' }, unitPrice: { amount: '100.00', currency: 'CNY' }, lineTotal: { amount: '1000.00', currency: 'CNY' }, requiredBy: '2026-07-31' }],
    evidence: [evidence('po-source-evidence')], createdAt: '2026-12-29T05:00:03.000Z', updatedAt: '2026-12-29T05:00:03.000Z',
  })
}

describe('P1-PUR-005 Purchase Order contract', () => {
  it('creates a current scoped draft from an approved award and carries trace evidence', () => {
    const order = draft()
    expect(order).toMatchObject({
      schemaVersion: PURCHASE_ORDER_SCHEMA_VERSION,
      orderId: 'order-001', orderNo: 'PO-2026-001', status: 'draft', revision: 0,
      supplierKey: 'supplier-po-001', awardRecommendationRef: { kind: 'supplier-award-recommendation', revision: 5 },
    })
    expect(order.evidence.map((item) => item.evidenceId)).toEqual(['source-evidence', 'approval-evidence', 'po-source-evidence'])
    expect(order.issuedAt).toBeUndefined()
  })

  it('does not create a Purchase Order from a proposed award and keeps lifecycle transitions explicit', () => {
    expect(canTransitionPurchaseOrder('draft', 'pending_approval')).toBe(true)
    expect(canTransitionPurchaseOrder('draft', 'issued')).toBe(false)
    expect(transitionPurchaseOrder('pending_approval', 'draft')).toBe('draft')
    expect(() => transitionPurchaseOrder('draft', 'closed')).toThrowError(ErpCoreError)
    const proposed = { ...award(), status: 'proposed' as const, approvalEvidence: [], decision: undefined, decisionId: undefined, decidedBy: undefined, decidedAt: undefined }
    expect(() => createPurchaseOrderDraftFromAward({
      award: proposed, orderId: 'order-proposed', orderNo: 'PO-PROPOSED', buyer: { userId: 'buyer-po-001' }, lines: draft().lines,
      evidence: [evidence('po-proposed-evidence')], createdAt: '2026-12-29T05:00:03.000Z', updatedAt: '2026-12-29T05:00:03.000Z',
    })).toThrowError(ErpCoreError)
  })

  it('requires revision-bound evidence for approval and advances through issue and receipt lifecycle', () => {
    let order = applyPurchaseOrderTransition(draft(), { toStatus: 'pending_approval', expectedRevision: 0, evidence: [], at: '2026-12-29T05:00:04.000Z' })
    order = applyPurchaseOrderTransition(order, { toStatus: 'approved', expectedRevision: 1, actor: { userId: 'approver-po-002' }, evidence: [evidence('order-approval', 'decision')], at: '2026-12-29T05:00:05.000Z' })
    order = applyPurchaseOrderTransition(order, { toStatus: 'issued', expectedRevision: 2, evidence: [evidence('order-issued')], at: '2026-12-29T05:00:06.000Z' })
    order = applyPurchaseOrderTransition(order, { toStatus: 'partially_received', expectedRevision: 3, evidence: [evidence('order-partial-receipt')], at: '2026-12-29T05:00:07.000Z' })
    order = applyPurchaseOrderTransition(order, { toStatus: 'received', expectedRevision: 4, evidence: [evidence('order-received')], at: '2026-12-29T05:00:08.000Z' })
    order = applyPurchaseOrderTransition(order, { toStatus: 'closed', expectedRevision: 5, evidence: [evidence('order-closed')], at: '2026-12-29T05:00:09.000Z' })
    expect(order).toMatchObject({ status: 'closed', revision: 6, approvedAt: '2026-12-29T05:00:05.000Z', issuedAt: '2026-12-29T05:00:06.000Z', receivedAt: '2026-12-29T05:00:08.000Z', closedAt: '2026-12-29T05:00:09.000Z' })
    expect(order.evidence).toHaveLength(8)
  })

  it('rejects stale revisions, missing decision evidence, and direct issue transitions', () => {
    const order = draft()
    expect(() => applyPurchaseOrderTransition(order, { toStatus: 'issued', expectedRevision: 0, evidence: [evidence('direct-issue')], at: '2026-12-29T05:00:04.000Z' })).toThrowError(ErpCoreError)
    const pending = applyPurchaseOrderTransition(order, { toStatus: 'pending_approval', expectedRevision: 0, evidence: [], at: '2026-12-29T05:00:04.000Z' })
    expect(() => applyPurchaseOrderTransition(pending, { toStatus: 'approved', expectedRevision: 0, actor: { userId: 'approver-po-003' }, evidence: [evidence('missing-decision')], at: '2026-12-29T05:00:05.000Z' })).toThrowError(ErpCoreError)
    expect(() => applyPurchaseOrderTransition(pending, { toStatus: 'approved', expectedRevision: 1, actor: { userId: 'approver-po-003' }, evidence: [], at: '2026-12-29T05:00:05.000Z' })).toThrowError(ErpCoreError)
    expect(applyPurchaseOrderTransition(pending, { toStatus: 'draft', expectedRevision: 1, evidence: [], at: '2026-12-29T05:00:05.000Z' }).status).toBe('draft')
    expect(parsePurchaseOrder(pending).revision).toBe(1)
  })
})
