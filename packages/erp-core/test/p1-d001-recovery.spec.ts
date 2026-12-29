import { describe, expect, it } from 'vitest'
import {
  ERP_PIPELINE_RECEIPT_SCHEMA_VERSION,
  ERP_PIPELINE_RECOVERY_SCHEMA_VERSION,
  createErpPipelineExecutionReceipt,
  erpIdSchema,
  planErpPipelineRecovery,
} from '../src/index.js'
import { entityRef, scope } from './fixtures.js'

function receipt(status: 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'unknown') {
  return createErpPipelineExecutionReceipt({
    schemaVersion: ERP_PIPELINE_RECEIPT_SCHEMA_VERSION,
    receiptId: `receipt-recovery-${status}`,
    idempotencyKey: `recovery-key-${status}`,
    plugin: 'procurement',
    adapterRef: 'procurement.review_comparison@1',
    operationRef: 'procurement.review_comparison@1',
    scope,
    subject: entityRef({ id: `case-recovery-${status}`, revision: 2 }),
    execution: {
      instanceId: 'instance-recovery-001',
      runId: 'run-recovery-001',
      roundId: `round-recovery-${status}`,
      nodeInstanceId: 'node-recovery-001',
      operationId: 'operation-recovery-001',
      generation: 2,
      attempt: 1,
    },
    status,
    ...(status === 'succeeded' ? { outcome: 'succeeded' as const } : {}),
    ...(status === 'failed' ? { outcome: 'failed' as const, error: { code: 'supplier_timeout', message: 'Supplier service timed out' } } : {}),
    ...(status === 'cancelled' ? { outcome: 'cancelled' as const } : {}),
    outputs: status === 'succeeded' ? { result: { resolverRef: 'procurement.result@1', objectKey: 'case-1', version: '2', digest: 'a'.repeat(64), schemaRef: 'procurement.result@1' } } : {},
    evidence: [],
    observedAt: '2026-12-28T07:00:00.000Z',
    ...(status === 'succeeded' || status === 'failed' || status === 'cancelled' ? { completedAt: '2026-12-28T07:00:01.000Z' } : {}),
  })
}

function plan(
  value: ReturnType<typeof receipt>,
  action: 'inspect' | 'replay' | 'cancel' | 'return',
  overrides: Partial<{ inspected: boolean; currentRevision: number }> = {},
) {
  return planErpPipelineRecovery({
    schemaVersion: ERP_PIPELINE_RECOVERY_SCHEMA_VERSION,
    recoveryId: erpIdSchema.parse(`recovery-${action}-${value.receiptId}`),
    recoveryRoundId: erpIdSchema.parse(`round-recovery-action-${action}`),
    receipt: value,
    action,
    inspected: overrides.inspected ?? false,
    ...(overrides.currentRevision === undefined ? {} : { currentRevision: overrides.currentRevision }),
    observedAt: '2026-12-28T07:00:02.000Z',
  })
}

describe('P1-D-001 ERP receipt recovery contract', () => {
  it('keeps uncertain outcomes visible and requires inspection before replay', () => {
    const inspect = plan(receipt('unknown'), 'inspect')
    expect(inspect).toMatchObject({
      state: 'unknown',
      resolution: 'no_action',
      allowed: true,
      requiresHumanIntervention: true,
      preserveHistory: true,
      originalRoundId: 'round-recovery-unknown',
    })

    const replay = plan(receipt('unknown'), 'replay', { inspected: true })
    expect(replay).toMatchObject({ state: 'unknown', resolution: 'replay_blocked', allowed: false })
  })

  it('allows an inspected deterministic failure to replay with the same idempotency key', () => {
    const replay = plan(receipt('failed'), 'replay', { inspected: true, currentRevision: 2 })
    expect(replay).toMatchObject({
      state: 'failed',
      resolution: 'replay_allowed',
      allowed: true,
      replayIdempotencyKey: 'recovery-key-failed',
      preserveHistory: true,
    })
  })

  it('blocks stale receipts until the current subject revision is refreshed', () => {
    const replay = plan(receipt('failed'), 'replay', { inspected: true, currentRevision: 3 })
    expect(replay).toMatchObject({
      state: 'stale_revision',
      resolution: 'replay_blocked',
      allowed: false,
      requiresHumanIntervention: true,
    })

    const cancel = plan(receipt('failed'), 'cancel', { currentRevision: 3 })
    expect(cancel).toMatchObject({ state: 'stale_revision', resolution: 'cancel_requested', requiresHumanIntervention: true })
  })

  it('preserves terminal history and rejects replay of succeeded or cancelled receipts', () => {
    expect(plan(receipt('succeeded'), 'replay', { inspected: true })).toMatchObject({
      state: 'succeeded',
      resolution: 'replay_blocked',
      allowed: false,
    })
    expect(plan(receipt('cancelled'), 'replay', { inspected: true })).toMatchObject({
      state: 'cancelled',
      resolution: 'replay_blocked',
      allowed: false,
    })
    expect(plan(receipt('pending'), 'cancel')).toMatchObject({
      state: 'unknown',
      resolution: 'cancel_requested',
      allowed: true,
    })
    expect(plan(receipt('failed'), 'return')).toMatchObject({
      state: 'failed',
      resolution: 'return_requested',
      allowed: true,
      requiresHumanIntervention: true,
    })
  })
})
