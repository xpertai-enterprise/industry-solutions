import { describe, expect, it } from 'vitest'
import {
  ERP_PIPELINE_RECEIPT_SCHEMA_VERSION,
  ERP_PIPELINE_RECOVERY_SCHEMA_VERSION,
  createErpPipelineExecutionReceipt,
  erpIdSchema,
  erpScopeSchema,
} from '@xpert-ai/erp-core'
import { ErpPipelineRecoveryPlanner } from '../src/recovery.js'

const scope = erpScopeSchema.parse({ tenantId: 'tenant-runtime', organizationId: 'org-runtime', projectId: 'project-runtime' })

describe('ERP Xpert runtime recovery planner', () => {
  it('delegates recovery planning without owning scheduling or persistence', () => {
    const receipt = createErpPipelineExecutionReceipt({
      schemaVersion: ERP_PIPELINE_RECEIPT_SCHEMA_VERSION,
      receiptId: 'runtime-receipt-001',
      idempotencyKey: 'runtime-key-001',
      plugin: 'procurement',
      adapterRef: 'procurement.review_comparison@1',
      operationRef: 'procurement.review_comparison@1',
      scope,
      execution: {
        instanceId: 'runtime-instance-001',
        runId: 'runtime-run-001',
        roundId: 'runtime-round-001',
        nodeInstanceId: 'runtime-node-001',
        operationId: 'runtime-operation-001',
        generation: 1,
        attempt: 1,
      },
      status: 'failed',
      outcome: 'failed',
      outputs: {},
      evidence: [],
      error: { code: 'runtime_failure', message: 'reference failure' },
      observedAt: '2026-12-28T07:00:00.000Z',
    })

    const plan = new ErpPipelineRecoveryPlanner().plan({
      schemaVersion: ERP_PIPELINE_RECOVERY_SCHEMA_VERSION,
      recoveryId: erpIdSchema.parse('runtime-recovery-001'),
      recoveryRoundId: erpIdSchema.parse('runtime-round-002'),
      receipt,
      action: 'replay',
      inspected: true,
      observedAt: '2026-12-28T07:00:01.000Z',
    })

    expect(plan).toMatchObject({ resolution: 'replay_allowed', replayIdempotencyKey: 'runtime-key-001' })
  })
})
