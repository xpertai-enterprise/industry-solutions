import { describe, expect, it } from 'vitest'
import {
  ERP_PIPELINE_RECEIPT_SCHEMA_VERSION,
  bridgeErpApprovalToControlledCommand,
  createErpPipelineExecutionReceipt,
  createErpPipelineReceiptLinks,
  erpAgentActionIntentSchema,
  erpApprovalDecisionSchema,
  erpConfirmationSchema,
  erpEntityRefSchema,
  erpIdSchema,
  erpPipelineReceiptLinkSchema,
} from '../src/index.js'
import { actor, entityRef, evidence, scope } from './fixtures.js'

function expectCoreError(run: () => void, code: string): void {
  try {
    run()
  } catch (error) {
    expect(error).toMatchObject({ name: 'ErpCoreError', code })
    return
  }
  throw new Error('Expected ErpCoreError(' + code + ')')
}

const receipt = createErpPipelineExecutionReceipt({
  schemaVersion: ERP_PIPELINE_RECEIPT_SCHEMA_VERSION,
  receiptId: 'receipt-links-001',
  idempotencyKey: 'operation-links-001',
  plugin: 'procurement',
  adapterRef: 'procurement.review_comparison@1',
  operationRef: 'procurement.review_comparison@1',
  scope,
  subject: entityRef(),
  execution: {
    instanceId: 'instance-links-001',
    runId: 'run-links-001',
    roundId: 'round-links-001',
    nodeInstanceId: 'node-links-001',
    operationId: 'operation-links-001',
    generation: 2,
    attempt: 1,
  },
  status: 'succeeded',
  outcome: 'succeeded',
  outputs: {
    result: {
      resolverRef: 'procurement.comparison_evidence@1',
      objectKey: 'case-links-001~2',
      version: 'operation-links-001',
      digest: 'a'.repeat(64),
      schemaRef: 'procurement.comparison_projection@1',
    },
  },
  evidence: [],
  observedAt: '2026-12-28T05:00:00.000Z',
  completedAt: '2026-12-28T05:00:01.000Z',
})

describe('P1-B-003 receipt links', () => {
  it('builds evidence and Project Pipeline event links from one receipt', () => {
    const links = createErpPipelineReceiptLinks(receipt, 'b'.repeat(64), '2026-12-28T05:00:02.000Z')

    expect(links.links).toHaveLength(4)
    expect(links.links.filter((link) => link.kind === 'evidence')).toHaveLength(2)
    expect(links.links.filter((link) => link.kind === 'event')).toHaveLength(2)
    expect(links.links.map((link) => link.relation)).toEqual(['receipt', 'output', 'pipeline_run', 'pipeline_operation'])
    expect(links.links.find((link) => link.relation === 'pipeline_run')).toMatchObject({
      eventType: 'erp.project_pipeline.run_completed',
      objectKey: 'run-links-001',
      correlationId: 'instance-links-001',
    })
  })

  it('rejects an evidence link without a digest or an outbox event without correlation', () => {
    expect(() =>
      erpPipelineReceiptLinkSchema.parse({
        schemaVersion: 'erp.receipt-link.v1',
        receiptId: 'receipt-links-001',
        scope,
        kind: 'evidence',
        relation: 'output',
        label: 'missing digest',
        resolverRef: 'procurement.comparison_evidence@1',
        objectKey: 'case-links-001~2',
        version: '1',
        observedAt: '2026-12-28T05:00:00.000Z',
      }),
    ).toThrow()

    expect(() =>
      erpPipelineReceiptLinkSchema.parse({
        schemaVersion: 'erp.receipt-link.v1',
        receiptId: 'receipt-links-001',
        scope,
        kind: 'event',
        relation: 'outbox_event',
        label: 'missing correlation',
        resolverRef: 'erp.outbox_event@1',
        objectKey: 'event-links-001',
        version: '1',
        eventType: 'erp.approval.decided',
        observedAt: '2026-12-28T05:00:00.000Z',
      }),
    ).toThrow()
  })
})

describe('P1-C-001 controlled command bridge', () => {
  const target = entityRef({ id: 'comparison-bridge-001', revision: 2 })
  const approval = erpApprovalDecisionSchema.parse({
    schemaVersion: 'erp.approval.v1',
    decisionId: 'decision-bridge-001',
    target,
    stage: 'supplier-selection',
    decision: 'approve',
    decidedBy: actor,
    expectedRevision: 2,
    evidence: [evidence({ evidenceId: erpIdSchema.parse('approval-evidence-001') })],
    decidedAt: '2026-12-28T05:00:00.000Z',
  })
  const confirmation = erpConfirmationSchema.parse({
    state: 'human_confirmed',
    source: 'platform_confirmation',
    confirmationId: 'confirmation-bridge-001',
    confirmedBy: actor,
    confirmedAt: '2026-12-28T05:00:01.000Z',
  })
  const action = erpAgentActionIntentSchema.parse({
    schemaVersion: 'erp.action.v1',
    actionId: 'action-bridge-001',
    mode: 'execute',
    operation: 'procurement.create_purchase_order_draft',
    target,
    requestedBy: actor,
    scope,
    expectedRevision: 2,
    confirmation,
    evidence: [],
  })

  it('preserves the exact approved evidence in an executable command envelope', () => {
    const command = bridgeErpApprovalToControlledCommand({
      action,
      approval,
      confirmation,
      currentRevision: 2,
      commandId: 'command-bridge-001',
      idempotencyKey: 'command-key-001',
      issuedAt: '2026-12-28T05:00:02.000Z',
    })

    expect(command).toMatchObject({
      schemaVersion: 'erp.controlled-command.v1',
      actionId: 'action-bridge-001',
      operationRef: 'procurement.create_purchase_order_draft',
      approvalDecisionId: 'decision-bridge-001',
      confirmationId: 'confirmation-bridge-001',
    })
    expect(command.approvalEvidence).toEqual(approval.evidence)
  })

  it('rejects missing confirmation, rejected decisions, mismatched targets, and stale revisions', () => {
    expectCoreError(() =>
      bridgeErpApprovalToControlledCommand({
        action: erpAgentActionIntentSchema.parse({ ...action, confirmation: erpConfirmationSchema.parse({ state: 'human_required' }) }),
        approval,
        confirmation: erpConfirmationSchema.parse({ state: 'none' }),
        currentRevision: 2,
        commandId: 'command-bridge-002',
        idempotencyKey: 'command-key-002',
        issuedAt: '2026-12-28T05:00:02.000Z',
      }),
      'confirmation_required')

    expectCoreError(() =>
      bridgeErpApprovalToControlledCommand({
        action,
        approval: erpApprovalDecisionSchema.parse({ ...approval, decision: 'reject' }),
        confirmation: action.confirmation,
        currentRevision: 2,
        commandId: 'command-bridge-003',
        idempotencyKey: 'command-key-003',
        issuedAt: '2026-12-28T05:00:02.000Z',
      }),
      'not_authorized')

    expectCoreError(() =>
      bridgeErpApprovalToControlledCommand({
        action,
        approval: erpApprovalDecisionSchema.parse({
          ...approval,
          target: erpEntityRefSchema.parse({ ...target, id: 'other-target' }),
        }),
        confirmation: action.confirmation,
        currentRevision: 2,
        commandId: 'command-bridge-004',
        idempotencyKey: 'command-key-004',
        issuedAt: '2026-12-28T05:00:02.000Z',
      }),
      'invalid_reference')

    expectCoreError(() =>
      bridgeErpApprovalToControlledCommand({
        action,
        approval,
        confirmation: action.confirmation,
        currentRevision: 3,
        commandId: 'command-bridge-005',
        idempotencyKey: 'command-key-005',
        issuedAt: '2026-12-28T05:00:02.000Z',
      }),
      'revision_conflict')
  })
})
