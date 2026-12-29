import { describe, expect, it } from 'vitest'
import { createErpEntityRef, erpDocumentRefSchema, erpScopeSchema, ErpCoreError } from '@xpert-ai/erp-core'
import { createProcurementQuoteComparisonReview } from './purchase-quote-comparison.js'

const scope = erpScopeSchema.parse({ tenantId: 'tenant-1', organizationId: 'org-1', projectId: 'project-1' })
const caseRef = erpDocumentRefSchema.parse({
  ...createErpEntityRef({ plugin: 'procurement', kind: 'comparison-case', id: 'case-1', revision: 3, scope }),
  documentType: 'procurement-comparison-case',
  lifecycleStatus: 'in_review',
  domainStatus: 'reviewing',
  expectedRevision: 3,
  schemaVersion: 'erp.document.v1',
})
const quote = createErpEntityRef({ plugin: 'procurement', kind: 'supplier-quote', id: 'quote-1', revision: 3, scope })
const source = createErpEntityRef({ plugin: 'procurement', kind: 'source-document', id: 'source-1', revision: 3, scope })
const evidence = {
  schemaVersion: 'erp.evidence.v1' as const,
  evidenceId: 'source-1:v3',
  source,
  kind: 'attachment' as const,
  label: 'supplier-a.xlsx',
  contentHash: 'sha256-source-1',
  sourceRevision: 3,
}

function projection(overrides: Partial<{ quotes: Array<typeof quote>; sources: Array<typeof source>; recommendation: ReturnType<typeof createErpEntityRef> | null; caseRef: typeof caseRef }> = {}) {
  return {
    case: overrides.caseRef ?? caseRef,
    quotes: overrides.quotes ?? [quote],
    recommendation: overrides.recommendation ?? null,
    sources: overrides.sources ?? [source],
  }
}

describe('P1-PUR-003 Quote Comparison sourcing capability', () => {
  it('marks a scoped projection with quotes and source evidence ready for supplier selection', () => {
    const review = createProcurementQuoteComparisonReview({
      projection: projection(),
      evidence: [evidence],
      reviewedAt: '2026-12-28T06:00:00.000Z',
    })

    expect(review).toMatchObject({
      operationRef: 'procurement.review_comparison@1',
      status: 'ready_for_review',
      nextStep: 'supplier_selection',
      quoteCount: 1,
      sourceCount: 1,
      recommendationPresent: false,
      readOnly: true,
    })
    expect(review.blockers).toEqual([])
  })

  it('does not require a recommendation before the comparison can be reviewed', () => {
    const review = createProcurementQuoteComparisonReview({
      projection: projection({ recommendation: null }),
      evidence: [evidence],
      reviewedAt: '2026-12-28T06:00:00.000Z',
    })

    expect(review.status).toBe('ready_for_review')
    expect(review.recommendationPresent).toBe(false)
  })

  it('returns a visible blocker matrix when quotes, sources, or evidence are missing', () => {
    const review = createProcurementQuoteComparisonReview({
      projection: projection({ quotes: [], sources: [] }),
      evidence: [],
      reviewedAt: '2026-12-28T06:00:00.000Z',
    })

    expect(review.status).toBe('blocked')
    expect(review.blockers).toEqual(['supplier_quotes_required', 'source_documents_required', 'source_evidence_required'])
    expect(review.nextStep).toBe('collect_quotes')
  })

  it('does not treat a completed case as a new sourcing review', () => {
    const completed = erpDocumentRefSchema.parse({ ...caseRef, lifecycleStatus: 'completed', domainStatus: 'completed' })
    const review = createProcurementQuoteComparisonReview({
      projection: projection({ caseRef: completed }),
      evidence: [evidence],
      reviewedAt: '2026-12-28T06:00:00.000Z',
    })

    expect(review).toMatchObject({ status: 'blocked', blockers: ['case_not_reviewable'], nextStep: 'none' })
  })

  it('rejects cross-project quote references before producing a review result', () => {
    const otherScope = erpScopeSchema.parse({ ...scope, projectId: 'project-other' })
    expect(() =>
      createProcurementQuoteComparisonReview({
        projection: projection({ quotes: [createErpEntityRef({ ...quote, scope: otherScope })] }),
        evidence: [evidence],
        reviewedAt: '2026-12-28T06:00:00.000Z',
      }),
    ).toThrowError(ErpCoreError)
  })
})
