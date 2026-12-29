import { describe, expect, it } from 'vitest'
import {
  ERP_EVIDENCE_SCHEMA_VERSION,
  erpApprovalDecisionSchema,
  erpConfirmationSchema,
  erpEntityRefSchema,
  erpIdSchema,
  erpScopeSchema,
  type ErpActor,
} from '@xpert-ai/erp-core'
import { erpAgentActionIntentSchema } from '@xpert-ai/erp-core'
import { ErpControlledCommandBridge } from '../src/controlled-command.js'

const scope = erpScopeSchema.parse({
  tenantId: 'tenant-runtime',
  organizationId: 'organization-runtime',
  projectId: 'project-runtime',
})
const actor: ErpActor = {
  userId: erpIdSchema.parse('user-runtime'),
  assistantId: erpIdSchema.parse('assistant-runtime'),
  sessionId: erpIdSchema.parse('session-runtime'),
}
const target = erpEntityRefSchema.parse({
  plugin: 'procurement',
  kind: 'comparison-case',
  id: 'case-runtime',
  revision: 4,
  scope,
})
const approvalEvidence = {
  schemaVersion: ERP_EVIDENCE_SCHEMA_VERSION,
  evidenceId: erpIdSchema.parse('evidence-runtime'),
  source: target,
  kind: 'decision' as const,
  label: 'Human approval',
  contentHash: 'sha256-runtime-approval',
  sourceRevision: 4,
}
const approval = erpApprovalDecisionSchema.parse({
  schemaVersion: 'erp.approval.v1',
  decisionId: 'decision-runtime',
  target,
  stage: 'supplier-selection',
  decision: 'approve',
  decidedBy: actor,
  expectedRevision: 4,
  evidence: [approvalEvidence],
  decidedAt: '2026-12-28T06:00:00.000Z',
})
const confirmation = erpConfirmationSchema.parse({
  state: 'human_confirmed',
  source: 'platform_confirmation',
  confirmationId: 'confirmation-runtime',
  confirmedBy: actor,
  confirmedAt: '2026-12-28T06:00:01.000Z',
})
const action = erpAgentActionIntentSchema.parse({
  schemaVersion: 'erp.action.v1',
  actionId: 'action-runtime',
  mode: 'execute',
  operation: 'procurement.create_purchase_order_draft',
  target,
  requestedBy: actor,
  scope,
  expectedRevision: 4,
  confirmation,
  evidence: [],
})

describe('ErpControlledCommandBridge', () => {
  it('delegates to the Core bridge and returns an evidence-preserving command', () => {
    const command = new ErpControlledCommandBridge().authorize({
      action,
      approval,
      confirmation,
      currentRevision: 4,
      commandId: 'command-runtime',
      idempotencyKey: 'command-runtime-key',
      issuedAt: '2026-12-28T06:00:02.000Z',
    })

    expect(command).toMatchObject({
      schemaVersion: 'erp.controlled-command.v1',
      target,
      approvalDecisionId: 'decision-runtime',
      confirmationId: 'confirmation-runtime',
    })
    expect(command.approvalEvidence).toEqual([approvalEvidence])
  })
})
