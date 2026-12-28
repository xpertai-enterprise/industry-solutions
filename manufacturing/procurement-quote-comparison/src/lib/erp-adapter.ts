import {
  assertErpScopeWithin,
  createErpEntityRef,
  erpApprovalDecisionSchema,
  erpDocumentRefSchema,
  erpEvidenceRefSchema,
  erpRevisionSchema,
  erpSopHandoffSchema,
  type ErpActor,
  type ErpApprovalDecision,
  type ErpDocumentRef,
  type ErpEntityRef,
  type ErpEvidenceRef,
  type ErpScope,
  type ErpSopHandoff
} from '@xpert-ai/erp-core'
import { ErpCoreError } from '@xpert-ai/erp-core'
import type { ProcurementComparisonStatus, ProcurementDocumentRole } from './types.js'

const PROCUREMENT_PLUGIN = 'procurement' as const

export type ProcurementAdapterRevision = number

type ScopedProcurementRecord = {
  tenantId: string
  organizationId?: string | null
  workspaceId?: string | null
  projectId?: string | null
}

type ComparisonCaseProjection = ScopedProcurementRecord & {
  id?: string
  purchaseNo: string
  status?: ProcurementComparisonStatus
}

type SupplierQuoteProjection = ScopedProcurementRecord & {
  id?: string
  supplierName: string
}

type RecommendationProjection = ScopedProcurementRecord & { id?: string }

type SourceDocumentProjection = ScopedProcurementRecord & {
  id?: string
  role: ProcurementDocumentRole
  name: string
}

export type ProcurementQuoteDecisionInput = {
  case: ComparisonCaseProjection
  scope: ErpScope
  revision: ProcurementAdapterRevision
  decisionId: string
  stage?: string
  decision: ErpApprovalDecision['decision']
  decidedBy: ErpActor
  evidence: readonly ErpEvidenceRef[]
  reason?: string
  decidedAt: string
}

export type ProcurementFinanceHandoffInput = {
  source: ErpEntityRef
  ledger: ErpEntityRef
  scope: ErpScope
  expectedRevision: number
  correlationId: string
  handoffId: string
  evidence: readonly ErpEvidenceRef[]
  createdAt: string
}

function requiredId(id: string | undefined, label: string): string {
  if (!id?.trim()) throw new ErpCoreError('invalid_reference', `${label} requires a persistent id`)
  return id
}

function assertRevision(revision: number): number {
  return erpRevisionSchema.parse(revision)
}

function assertScopedEntity(
  entity: ScopedProcurementRecord,
  scope: ErpScope
) {
  if (entity.tenantId !== scope.tenantId || (entity.organizationId && entity.organizationId !== scope.organizationId)) {
    throw new ErpCoreError('scope_mismatch', 'Procurement entity is outside the requested ERP scope')
  }
  // Project Pipeline contexts may intentionally omit the legacy workspace
  // identity. The project and organization checks still constrain the read,
  // while a supplied workspace remains exact-match enforced.
  if (scope.workspaceId && entity.workspaceId && entity.workspaceId !== scope.workspaceId) {
    throw new ErpCoreError('scope_mismatch', 'Procurement entity is outside the requested workspace')
  }
  if (entity.projectId && entity.projectId !== scope.projectId) {
    throw new ErpCoreError('scope_mismatch', 'Procurement entity is outside the requested project')
  }
}

function entityRef(kind: string, id: string, scope: ErpScope, revision: number, displayNumber?: string): ErpEntityRef {
  return createErpEntityRef({
    plugin: PROCUREMENT_PLUGIN,
    kind,
    id,
    revision,
    displayNumber,
    scope
  })
}

function lifecycleStatus(status: ProcurementComparisonStatus): ErpDocumentRef['lifecycleStatus'] {
  switch (status) {
    case 'draft':
      return 'draft'
    case 'files_uploaded':
    case 'parsing':
    case 'parsed':
      return 'submitted'
    case 'reviewing':
      return 'in_review'
    case 'completed':
      return 'completed'
    case 'failed':
      return 'rejected'
  }
}

export function toErpComparisonCaseRef(
  comparisonCase: ComparisonCaseProjection,
  scope: ErpScope,
  revision: ProcurementAdapterRevision
): ErpDocumentRef {
  assertScopedEntity(comparisonCase, scope)
  const currentRevision = assertRevision(revision)
  return erpDocumentRefSchema.parse({
    ...entityRef('comparison-case', requiredId(comparisonCase.id, 'Comparison case'), scope, currentRevision, comparisonCase.purchaseNo),
    documentType: 'procurement-comparison-case',
    lifecycleStatus: lifecycleStatus(comparisonCase.status ?? 'draft'),
    domainStatus: comparisonCase.status ?? 'draft',
    expectedRevision: currentRevision,
    schemaVersion: 'erp.document.v1'
  })
}

export function toErpSupplierQuoteRef(
  quote: SupplierQuoteProjection,
  scope: ErpScope,
  revision: ProcurementAdapterRevision
): ErpEntityRef {
  assertScopedEntity(quote, scope)
  return entityRef('supplier-quote', requiredId(quote.id, 'Supplier quote'), scope, assertRevision(revision), quote.supplierName)
}

export function toErpRecommendationRef(
  recommendation: RecommendationProjection,
  scope: ErpScope,
  revision: ProcurementAdapterRevision
): ErpEntityRef {
  assertScopedEntity(recommendation, scope)
  return entityRef('quote-recommendation', requiredId(recommendation.id, 'Quote recommendation'), scope, assertRevision(revision))
}

export function toErpSourceDocumentRef(
  document: SourceDocumentProjection,
  scope: ErpScope,
  revision: ProcurementAdapterRevision
): ErpEntityRef {
  assertScopedEntity(document, scope)
  return entityRef('source-document', requiredId(document.id, 'Source document'), scope, assertRevision(revision), document.name)
}

function evidenceKind(role: ProcurementDocumentRole): ErpEvidenceRef['kind'] {
  return role === 'other' ? 'document' : 'attachment'
}

function assertEvidenceForScope(
  evidence: readonly ErpEvidenceRef[],
  scope: ErpScope,
  message: string
) {
  if (!evidence.length) {
    throw new ErpCoreError('missing_evidence', message)
  }

  for (const item of evidence) {
    assertErpScopeWithin(scope, item.source.scope)
    if (item.contentHash === undefined && item.sourceRevision === undefined) {
      throw new ErpCoreError('missing_evidence', `${message}: every evidence reference needs a digest or source revision`)
    }
  }
}

export function toErpEvidenceRef(
  document: SourceDocumentProjection,
  scope: ErpScope,
  revision: ProcurementAdapterRevision,
  contentHash?: string
): ErpEvidenceRef {
  const sourceRevision = assertRevision(revision)
  return erpEvidenceRefSchema.parse({
    schemaVersion: 'erp.evidence.v1',
    evidenceId: `${requiredId(document.id, 'Source document')}:v${sourceRevision}`,
    source: toErpSourceDocumentRef(document, scope, sourceRevision),
    kind: evidenceKind(document.role),
    label: document.name,
    ...(contentHash ? { contentHash } : {}),
    version: `v${sourceRevision}`,
    sourceRevision
  })
}

export function toErpQuoteDecision(input: ProcurementQuoteDecisionInput): ErpApprovalDecision {
  const document = toErpComparisonCaseRef(input.case, input.scope, input.revision)
  assertEvidenceForScope(input.evidence, input.scope, 'Supplier selection requires evidence')
  const target = createErpEntityRef({
    plugin: document.plugin,
    kind: document.kind,
    id: document.id,
    revision: document.revision,
    displayNumber: document.displayNumber,
    scope: document.scope
  })
  return erpApprovalDecisionSchema.parse({
    schemaVersion: 'erp.approval.v1',
    decisionId: input.decisionId,
    target,
    stage: input.stage ?? 'supplier-selection',
    decision: input.decision,
    decidedBy: input.decidedBy,
    expectedRevision: document.expectedRevision,
    evidence: [...input.evidence],
    ...(input.reason ? { reason: input.reason } : {}),
    decidedAt: input.decidedAt
  })
}

/**
 * Creates the business handoff consumed by the next role-owned SOP step.
 * Project Pipeline remains the scheduler and execution-history owner.
 */
export function toErpFinancePostingHandoff(input: ProcurementFinanceHandoffInput): ErpSopHandoff {
  assertEvidenceForScope(input.evidence, input.scope, 'Finance handoff requires evidence')
  return erpSopHandoffSchema.parse({
    schemaVersion: 'erp.collaboration.v1',
    handoffId: input.handoffId,
    correlationId: input.correlationId,
    scope: input.scope,
    sourceModule: PROCUREMENT_PLUGIN,
    targetModule: 'finance',
    sourceRole: 'procurement.buyer',
    targetRole: 'finance.accountant',
    sopKey: 'procurement-to-ledger',
    stepKey: 'prepare-posting-preview',
    status: 'requested',
    action: 'finance.build-posting-preview',
    source: input.source,
    targets: [input.ledger],
    expectedRevision: input.expectedRevision,
    evidence: [...input.evidence],
    createdAt: input.createdAt,
    updatedAt: input.createdAt
  })
}
