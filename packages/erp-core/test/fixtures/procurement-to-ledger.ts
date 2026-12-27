import { z } from 'zod'
import {
  createErpEntityRef,
  createErpEventEnvelope,
  erpApprovalDecisionSchema,
  erpEvidenceRefSchema,
  erpPostingPreviewSchema,
  erpScopeSchema,
  erpSopHandoffSchema,
  erpActorSchema,
  ERP_EVENT_TYPES,
  ERP_APPROVAL_SCHEMA_VERSION,
  ERP_COLLABORATION_SCHEMA_VERSION,
  ERP_DOCUMENT_SCHEMA_VERSION,
  ERP_EVIDENCE_SCHEMA_VERSION,
  ERP_EVENT_SCHEMA_VERSION,
  type ErpEntityRef
} from '../../src/index.js'

export const procurementToLedgerFixtureScope = erpScopeSchema.parse({
  tenantId: 'tenant-fixture',
  organizationId: 'org-fixture',
  workspaceId: 'workspace-fixture',
  projectId: 'project-fixture'
})

export const procurementToLedgerFixtureActor = erpActorSchema.parse({
  userId: 'buyer-fixture',
  assistantId: 'procurement-assistant-fixture',
  sessionId: 'session-fixture'
})

function entity(plugin: string, kind: string, id: string, revision: number): ErpEntityRef {
  return createErpEntityRef({
    plugin,
    kind,
    id,
    revision,
    scope: procurementToLedgerFixtureScope
  })
}

export function createProcurementToLedgerFixture() {
  const source = entity('procurement', 'quote-decision', 'quote-decision-fixture', 3)
  const ledger = entity('finance', 'ledger', 'ledger-fixture', 4)
  const evidence = erpEvidenceRefSchema.parse({
    schemaVersion: ERP_EVIDENCE_SCHEMA_VERSION,
    evidenceId: 'evidence-fixture',
    source,
    kind: 'decision',
    label: 'Approved supplier decision',
    contentHash: 'sha256-fixture-quote',
    sourceRevision: 3
  })
  const decision = erpApprovalDecisionSchema.parse({
    schemaVersion: ERP_APPROVAL_SCHEMA_VERSION,
    decisionId: 'decision-fixture',
    target: source,
    stage: 'supplier-selection',
    decision: 'approve',
    decidedBy: procurementToLedgerFixtureActor,
    expectedRevision: 3,
    evidence: [evidence],
    decidedAt: '2026-01-02T03:04:05.000Z'
  })
  const handoff = erpSopHandoffSchema.parse({
    schemaVersion: ERP_COLLABORATION_SCHEMA_VERSION,
    handoffId: 'handoff-fixture',
    correlationId: 'procurement-ledger-fixture',
    scope: procurementToLedgerFixtureScope,
    sourceModule: 'procurement',
    targetModule: 'finance',
    sourceRole: 'procurement.buyer',
    targetRole: 'finance.accountant',
    sopKey: 'procurement-to-ledger',
    stepKey: 'prepare-posting-preview',
    status: 'requested',
    action: 'finance.build-posting-preview',
    source,
    targets: [ledger],
    expectedRevision: 3,
    evidence: [evidence],
    createdAt: '2026-01-02T03:04:05.000Z',
    updatedAt: '2026-01-02T03:04:05.000Z'
  })
  const event = createErpEventEnvelope(
    {
      schemaVersion: ERP_EVENT_SCHEMA_VERSION,
      eventId: 'event-fixture',
      eventType: ERP_EVENT_TYPES.approvalDecided,
      eventVersion: '1',
      occurredAt: '2026-01-02T03:04:05.000Z',
      scope: procurementToLedgerFixtureScope,
      actor: procurementToLedgerFixtureActor,
      aggregate: source,
      correlationId: handoff.correlationId,
      payload: { decisionId: decision.decisionId, targetId: source.id },
      evidence: [evidence]
    },
    z.object({ decisionId: z.string(), targetId: z.string() })
  )
  const preview = erpPostingPreviewSchema.parse({
    previewId: 'preview-fixture',
    source,
    ledger,
    status: 'ready',
    lines: [
      {
        lineId: 'preview-line-debit',
        account: entity('finance', 'account', 'ledger-fixture:1405', 4),
        direction: 'debit',
        amount: { amount: '1250.00', currency: 'CNY' },
        description: 'Inventory purchase',
        evidence: [evidence]
      },
      {
        lineId: 'preview-line-credit',
        account: entity('finance', 'account', 'ledger-fixture:2202', 4),
        direction: 'credit',
        amount: { amount: '1250.00', currency: 'CNY' },
        description: 'Supplier payable',
        evidence: [evidence]
      }
    ],
    debitTotal: { amount: '1250.00', currency: 'CNY' },
    creditTotal: { amount: '1250.00', currency: 'CNY' },
    issues: [],
    evidence: [evidence],
    createdAt: '2026-01-02T03:04:05.000Z'
  })

  return { scope: procurementToLedgerFixtureScope, source, ledger, evidence, decision, handoff, event, preview }
}
