import { describe, expect, it } from 'vitest'
import {
  createErpEntityRef,
  erpDocumentRefSchema,
  erpEvidenceRefSchema,
  erpScopeSchema,
  ErpCoreError,
} from '@xpert-ai/erp-core'
import { createProcurementQuoteComparisonReview } from './purchase-quote-comparison.js'
import {
  createSupplierAwardRecommendation,
  decideSupplierAwardRecommendation,
} from './purchase-supplier-award.js'
import { PROCUREMENT_ERP_ADAPTER_DESCRIPTORS } from './erp-registry.js'

const scope = erpScopeSchema.parse({ tenantId: 'tenant-purchase', organizationId: 'org-purchase', projectId: 'project-purchase' })
const caseRef = erpDocumentRefSchema.parse({
  ...createErpEntityRef({ plugin: 'procurement', kind: 'comparison-case', id: 'case-award-001', revision: 5, scope }),
  documentType: 'procurement-comparison-case',
  lifecycleStatus: 'in_review',
  domainStatus: 'reviewing',
  expectedRevision: 5,
  schemaVersion: 'erp.document.v1',
})
const quote = createErpEntityRef({ plugin: 'procurement', kind: 'supplier-quote', id: 'quote-award-001', revision: 5, scope })
const source = createErpEntityRef({ plugin: 'procurement', kind: 'source-document', id: 'source-award-001', revision: 5, scope })
const evidence = erpEvidenceRefSchema.parse({
  schemaVersion: 'erp.evidence.v1',
  evidenceId: 'evidence-award-source-001',
  source,
  kind: 'attachment',
  label: 'supplier quote source',
  contentHash: 'sha256-award-source',
  sourceRevision: 5,
})
const approvalEvidence = erpEvidenceRefSchema.parse({
  ...evidence,
  evidenceId: 'evidence-award-decision-001',
  kind: 'decision',
  label: 'human award decision',
})

function projection() {
  return { case: caseRef, quotes: [quote], recommendation: null, sources: [source] }
}

function review() {
  return createProcurementQuoteComparisonReview({ projection: projection(), evidence: [evidence], reviewedAt: '2026-12-28T07:20:00.000Z' })
}

describe('P1-PUR-004 supplier award controlled recommendation', () => {
  it('registers the award operation as a controlled Procurement capability', () => {
    expect(PROCUREMENT_ERP_ADAPTER_DESCRIPTORS.find((item) => item.adapterRef === 'procurement.recommend_supplier_award@1')).toMatchObject({
      ownerPlugin: 'procurement',
      kind: 'operation',
      readOnly: false,
      capabilities: ['execute', 'inspect'],
    })
  })

  it('creates a scoped proposal from a ready comparison without awarding or creating a PO', () => {
    const recommendation = createSupplierAwardRecommendation({
      projection: projection(),
      review: review(),
      supplierQuoteRef: quote,
      supplierKey: 'supplier-001',
      rationale: 'Best total cost with acceptable delivery risk',
      evidence: [evidence],
      recommendationId: 'award-recommendation-001',
      observedAt: '2026-12-28T07:20:01.000Z',
    })

    expect(recommendation).toMatchObject({
      operationRef: 'procurement.recommend_supplier_award@1',
      status: 'proposed',
      revision: 5,
      nextStep: 'human_approval',
      controlled: true,
      readOnly: true,
      createsPurchaseOrder: false,
    })
    expect(recommendation.approvalEvidence).toEqual([])
  })

  it('requires the reviewed quote, source evidence, and exact project scope', () => {
    expect(() => createSupplierAwardRecommendation({
      projection: projection(),
      review: review(),
      supplierQuoteRef: createErpEntityRef({ ...quote, id: 'quote-outside-review' }),
      supplierKey: 'supplier-001',
      rationale: 'out of projection',
      evidence: [evidence],
      recommendationId: 'award-recommendation-002',
      observedAt: '2026-12-28T07:20:01.000Z',
    })).toThrowError(ErpCoreError)

    expect(() => createSupplierAwardRecommendation({
      projection: projection(),
      review: review(),
      supplierQuoteRef: quote,
      supplierKey: 'supplier-001',
      rationale: 'missing evidence',
      evidence: [],
      recommendationId: 'award-recommendation-003',
      observedAt: '2026-12-28T07:20:01.000Z',
    })).toThrowError(ErpCoreError)
  })

  it('applies approve, reject, request-changes, and return decisions only with evidence', () => {
    const proposal = createSupplierAwardRecommendation({
      projection: projection(),
      review: review(),
      supplierQuoteRef: quote,
      supplierKey: 'supplier-001',
      rationale: 'Best total cost with acceptable delivery risk',
      evidence: [evidence],
      recommendationId: 'award-recommendation-004',
      observedAt: '2026-12-28T07:20:01.000Z',
    })
    const approved = decideSupplierAwardRecommendation(proposal, {
      decision: 'approve',
      decisionId: 'award-decision-001',
      decidedBy: { userId: 'approver-001' },
      approvalEvidence: [approvalEvidence],
      expectedRevision: 5,
      decidedAt: '2026-12-28T07:20:02.000Z',
    })
    expect(approved).toMatchObject({ status: 'approved', decision: 'approve', nextStep: 'separate_purchase_order_control' })
    expect(approved.approvalEvidence).toHaveLength(1)
    expect(() => decideSupplierAwardRecommendation(proposal, {
      decision: 'reject',
      decisionId: 'award-decision-002',
      decidedBy: { userId: 'approver-001' },
      approvalEvidence: [],
      expectedRevision: 5,
      decidedAt: '2026-12-28T07:20:02.000Z',
    })).toThrowError(ErpCoreError)
    expect(() => decideSupplierAwardRecommendation(proposal, {
      decision: 'return',
      decisionId: 'award-decision-003',
      decidedBy: { userId: 'approver-001' },
      approvalEvidence: [approvalEvidence],
      expectedRevision: 4,
      decidedAt: '2026-12-28T07:20:02.000Z',
    })).toThrowError(ErpCoreError)
  })

  it('keeps rejection and change-request paths explicit and prevents a second terminal decision', () => {
    const proposal = createSupplierAwardRecommendation({
      projection: projection(), review: review(), supplierQuoteRef: quote, supplierKey: 'supplier-001',
      rationale: 'Review required', evidence: [evidence], recommendationId: 'award-recommendation-005', observedAt: '2026-12-28T07:20:01.000Z',
    })
    const returned = decideSupplierAwardRecommendation(proposal, {
      decision: 'request_changes', decisionId: 'award-decision-004', decidedBy: { userId: 'approver-001' },
      approvalEvidence: [approvalEvidence], expectedRevision: 5, decidedAt: '2026-12-28T07:20:02.000Z',
    })
    expect(returned).toMatchObject({ status: 'changes_requested', nextStep: 'supplier_review' })
    const rejected = decideSupplierAwardRecommendation(returned, {
      decision: 'reject', decisionId: 'award-decision-005', decidedBy: { userId: 'approver-001' },
      approvalEvidence: [approvalEvidence], expectedRevision: 5, decidedAt: '2026-12-28T07:20:03.000Z',
    })
    expect(rejected).toMatchObject({ status: 'rejected', nextStep: 'none' })
    expect(() => decideSupplierAwardRecommendation(rejected, {
      decision: 'approve', decisionId: 'award-decision-006', decidedBy: { userId: 'approver-001' },
      approvalEvidence: [approvalEvidence], expectedRevision: 5, decidedAt: '2026-12-28T07:20:04.000Z',
    })).toThrowError(ErpCoreError)
  })
})
