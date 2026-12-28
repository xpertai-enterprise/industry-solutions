import { describe, expect, it, vi } from 'vitest'
import {
  createErpEntityRef,
  erpActorSchema,
  erpEvidenceRefSchema,
  erpScopeSchema,
  ErpCoreError,
} from '@xpert-ai/erp-core'
import {
  toErpComparisonCaseRef,
  toErpEvidenceRef,
  toErpFinancePostingHandoff,
  toErpQuoteDecision,
  toErpRecommendationRef,
} from './erp-adapter.js'
import { readProcurementErpProjection } from './erp-projection.js'
import { ProcurementErpTools } from './erp-tools.js'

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
  status: 'completed' as const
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
const evidence = erpEvidenceRefSchema.parse(toErpEvidenceRef(sourceDocument, scope, 2, 'sha256-quote-demo'))

function service(recommendation: object | null = { id: 'recommendation-001' }) {
  return {
    getWorkbenchData: vi.fn().mockResolvedValue({
      item: {
        case: comparisonCase,
        supplierQuotes: [],
        recommendation: recommendation
          ? {
              ...recommendation,
              tenantId: scope.tenantId,
              organizationId: scope.organizationId,
              workspaceId: scope.workspaceId,
              projectId: scope.projectId
            }
          : null,
        documents: []
      }
    })
  }
}

function decision(decisionValue: 'approve' | 'reject' = 'approve', revision = 3) {
  return toErpQuoteDecision({
    case: comparisonCase,
    scope,
    revision,
    decisionId: 'decision-001',
    decision: decisionValue,
    decidedBy: actor,
    evidence: [evidence],
    decidedAt: '2026-01-02T03:04:05.000Z'
  })
}

function toolContext() {
  return {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    projectId: scope.projectId,
    workspaceId: scope.workspaceId,
    principal: { id: actor.userId, userId: actor.userId }
  } as never
}

describe('Procurement ERP adapter failure matrix', () => {
  it('exports stable references and handoff evidence without mutating domain projections', () => {
    const snapshot = structuredClone(comparisonCase)
    const caseRef = toErpComparisonCaseRef(comparisonCase, scope, 3)
    const caseEntity = createErpEntityRef({
      plugin: caseRef.plugin,
      kind: caseRef.kind,
      id: caseRef.id,
      revision: caseRef.revision,
      displayNumber: caseRef.displayNumber,
      scope: caseRef.scope
    })
    const recommendationRef = toErpRecommendationRef(
      { ...comparisonCase, id: 'recommendation-001' },
      scope,
      3
    )
    const ledger = createErpEntityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-001', revision: 4, scope })
    const handoff = toErpFinancePostingHandoff({
      source: caseEntity,
      ledger,
      scope,
      expectedRevision: 3,
      correlationId: 'correlation-001',
      handoffId: 'handoff-001',
      evidence: [evidence],
      createdAt: '2026-01-02T03:04:05.000Z'
    })

    expect(caseRef).toMatchObject({ plugin: 'procurement', kind: 'comparison-case', revision: 3 })
    expect(recommendationRef.kind).toBe('quote-recommendation')
    expect(handoff).toMatchObject({ sourceModule: 'procurement', targetModule: 'finance', status: 'requested' })
    expect(comparisonCase).toEqual(snapshot)
  })

  it('rejects foreign scope, missing ids, and missing evidence', () => {
    expect(() => toErpComparisonCaseRef({ ...comparisonCase, organizationId: 'org-other' }, scope, 3)).toThrowError(
      expect.objectContaining<Partial<ErpCoreError>>({ code: 'scope_mismatch' })
    )
    expect(() => toErpComparisonCaseRef({ ...comparisonCase, id: '' }, scope, 3)).toThrowError(
      expect.objectContaining<Partial<ErpCoreError>>({ code: 'invalid_reference' })
    )
    expect(() =>
      toErpFinancePostingHandoff({
        source: toErpComparisonCaseRef(comparisonCase, scope, 3),
        ledger: createErpEntityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-001', revision: 4, scope }),
        scope,
        expectedRevision: 3,
        correlationId: 'correlation-002',
        handoffId: 'handoff-002',
        evidence: [],
        createdAt: '2026-01-02T03:04:05.000Z'
      })
    ).toThrowError(expect.objectContaining<Partial<ErpCoreError>>({ code: 'missing_evidence' }))
  })

  it('rejects evidence from another scope before creating a decision or handoff', () => {
    const foreignScope = erpScopeSchema.parse({ tenantId: scope.tenantId, organizationId: 'org-other', projectId: scope.projectId })
    const foreignEvidence = erpEvidenceRefSchema.parse({
      ...evidence,
      source: createErpEntityRef({ plugin: 'procurement', kind: 'source-document', id: 'document-foreign', revision: 2, scope: foreignScope })
    })

    expect(() =>
      toErpQuoteDecision({
        case: comparisonCase,
        scope,
        revision: 3,
        decisionId: 'decision-foreign',
        decision: 'approve',
        decidedBy: actor,
        evidence: [foreignEvidence],
        decidedAt: '2026-01-02T03:04:05.000Z'
      })
    ).toThrowError(expect.objectContaining<Partial<ErpCoreError>>({ code: 'scope_mismatch' }))
  })

  it('rejects evidence that has neither a content digest nor a source revision', () => {
    const incompleteEvidence = erpEvidenceRefSchema.parse({
      ...evidence,
      contentHash: undefined,
      sourceRevision: undefined,
      version: undefined
    })

    expect(() =>
      toErpFinancePostingHandoff({
        source: toErpComparisonCaseRef(comparisonCase, scope, 3),
        ledger: createErpEntityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-001', revision: 4, scope }),
        scope,
        expectedRevision: 3,
        correlationId: 'correlation-incomplete-evidence',
        handoffId: 'handoff-incomplete-evidence',
        evidence: [incompleteEvidence],
        createdAt: '2026-01-02T03:04:05.000Z'
      })
    ).toThrowError(expect.objectContaining<Partial<ErpCoreError>>({ code: 'missing_evidence' }))
  })

  it('reports a missing case as a stable invalid reference', async () => {
    const missing = { getWorkbenchData: vi.fn().mockResolvedValue({}) }

    await expect(
      readProcurementErpProjection(missing as never, {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        workspaceId: scope.workspaceId,
        projectId: scope.projectId,
        userId: actor.userId
      }, scope, 'missing-case', 3)
    ).rejects.toMatchObject<Partial<ErpCoreError>>({ code: 'invalid_reference' })
  })

  it('rejects stale, rejected, and recommendation-less decisions at the handoff boundary', async () => {
    const ledger = createErpEntityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-001', revision: 4, scope })
    const staleTools = new ProcurementErpTools(service() as never)
    await expect(
      staleTools.prepareFinanceHandoff({
        caseId: comparisonCase.id,
        revision: 4,
        decision: decision('approve', 3),
        ledger,
        handoffId: 'handoff-stale',
        correlationId: 'correlation-stale',
        evidence: [evidence],
        createdAt: '2026-01-02T03:04:05.000Z'
      }, toolContext())
    ).rejects.toMatchObject<Partial<ErpCoreError>>({ code: 'revision_conflict' })

    const rejectedTools = new ProcurementErpTools(service() as never)
    await expect(
      rejectedTools.prepareFinanceHandoff({
        caseId: comparisonCase.id,
        revision: 3,
        decision: decision('reject'),
        ledger,
        handoffId: 'handoff-rejected',
        correlationId: 'correlation-rejected',
        evidence: [evidence],
        createdAt: '2026-01-02T03:04:05.000Z'
      }, toolContext())
    ).rejects.toMatchObject<Partial<ErpCoreError>>({ code: 'invalid_transition' })

    const noRecommendationTools = new ProcurementErpTools(service(null) as never)
    await expect(
      noRecommendationTools.prepareFinanceHandoff({
        caseId: comparisonCase.id,
        revision: 3,
        decision: decision('approve'),
        ledger,
        handoffId: 'handoff-no-recommendation',
        correlationId: 'correlation-no-recommendation',
        evidence: [evidence],
        createdAt: '2026-01-02T03:04:05.000Z'
      }, toolContext())
    ).rejects.toMatchObject<Partial<ErpCoreError>>({ code: 'invalid_reference' })
  })
})
