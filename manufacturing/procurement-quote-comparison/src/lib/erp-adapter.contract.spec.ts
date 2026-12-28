import { describe, expect, it } from 'vitest'
import {
  createErpEntityRef,
  erpActorSchema,
  erpScopeSchema,
  type ErpEvidenceRef
} from '@xpert-ai/erp-core'
import {
  toErpComparisonCaseRef,
  toErpEvidenceRef,
  toErpFinancePostingHandoff,
  toErpQuoteDecision,
  toErpRecommendationRef,
  toErpSourceDocumentRef,
  toErpSupplierQuoteRef
} from './erp-adapter.js'

const scope = erpScopeSchema.parse({
  tenantId: 'tenant-demo',
  organizationId: 'org-demo',
  workspaceId: 'workspace-demo',
  projectId: 'project-demo'
})

const actor = erpActorSchema.parse({ userId: 'buyer-001', assistantId: 'procurement-assistant' })

const comparisonCase = {
  id: 'case-001',
  tenantId: scope.tenantId,
  organizationId: scope.organizationId,
  workspaceId: scope.workspaceId,
  projectId: scope.projectId,
  purchaseNo: 'PR-2026-001',
  status: 'reviewing' as const
}

const sourceDocument = {
  id: 'document-001',
  tenantId: scope.tenantId,
  organizationId: scope.organizationId,
  workspaceId: scope.workspaceId,
  projectId: scope.projectId,
  role: 'supplier_quote' as const,
  name: 'supplier-a-quote.xlsx'
}

describe('Procurement ERP read-only adapter', () => {
  it('exports scoped case, quote, recommendation, and evidence references', () => {
    const caseRef = toErpComparisonCaseRef(comparisonCase, scope, 3)
    const quoteRef = toErpSupplierQuoteRef(
      { ...comparisonCase, id: 'quote-001', supplierName: 'Supplier A' },
      scope,
      3
    )
    const recommendationRef = toErpRecommendationRef(
      { ...comparisonCase, id: 'recommendation-001' },
      scope,
      3
    )
    const sourceRef = toErpSourceDocumentRef(sourceDocument, scope, 2)
    const evidence = toErpEvidenceRef(sourceDocument, scope, 2, 'sha256-quote-demo')

    expect(caseRef).toMatchObject({ plugin: 'procurement', kind: 'comparison-case', lifecycleStatus: 'in_review' })
    expect(quoteRef).toMatchObject({ plugin: 'procurement', kind: 'supplier-quote', id: 'quote-001', revision: 3 })
    expect(recommendationRef.kind).toBe('quote-recommendation')
    expect(sourceRef.kind).toBe('source-document')
    expect(evidence).toMatchObject({ kind: 'attachment', sourceRevision: 2, contentHash: 'sha256-quote-demo' })
  })

  it('maps a human supplier decision and standard finance handoff', () => {
    const evidence: ErpEvidenceRef = toErpEvidenceRef(sourceDocument, scope, 2, 'sha256-quote-demo')
    const decision = toErpQuoteDecision({
      case: comparisonCase,
      scope,
      revision: 3,
      decisionId: 'decision-001',
      decision: 'approve',
      decidedBy: actor,
      evidence: [evidence],
      reason: 'Lowest total cost with acceptable delivery risk',
      decidedAt: '2026-01-02T03:04:05.000Z'
    })
    const ledger = createErpEntityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-001', revision: 4, scope })
    const handoff = toErpFinancePostingHandoff({
      source: decision.target,
      ledger,
      scope,
      expectedRevision: decision.expectedRevision,
      correlationId: 'procurement-ledger-001',
      handoffId: 'handoff-001',
      evidence: [evidence],
      createdAt: '2026-01-02T03:04:05.000Z'
    })

    expect(decision.target.kind).toBe('comparison-case')
    expect(decision.expectedRevision).toBe(3)
    expect(handoff.sourceRole).toBe('procurement.buyer')
    expect(handoff.targetRole).toBe('finance.accountant')
    expect(handoff.targets[0]?.plugin).toBe('finance')
  })

  it('rejects a case from another organization before exporting a reference', () => {
    expect(() =>
      toErpComparisonCaseRef(
        { ...comparisonCase, organizationId: 'org-other' },
        scope,
        3
      )
    ).toThrowError(/scope/)
  })

  it('allows a project-scoped pipeline reference when the legacy workspace is omitted', () => {
    const projectScope = erpScopeSchema.parse({
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      projectId: scope.projectId
    })

    const caseRef = toErpComparisonCaseRef(comparisonCase, projectScope, 3)

    expect(caseRef.scope.workspaceId).toBeUndefined()
    expect(caseRef.scope.projectId).toBe(scope.projectId)
  })
})
