import { describe, expect, it } from 'vitest'
import { createErpPipelineExecutionReceipt, erpDocumentRefSchema, erpPipelineExecutionReceiptSchema } from '../src/index.js'
import { entityRef, evidence, scope } from './fixtures.js'

const output = {
  resolverRef: 'procurement.quote_projection_evidence@1',
  objectKey: 'case-001~0',
  version: 'operation-001',
  digest: 'projection-digest',
  schemaRef: 'procurement.comparison_projection@1',
  producerOperationId: 'operation-001',
}

const receipt = () =>
  createErpPipelineExecutionReceipt({
    schemaVersion: 'erp.pipeline-receipt.v1',
    receiptId: 'receipt-001',
    idempotencyKey: 'pipeline:operation-001',
    plugin: 'procurement',
    adapterRef: 'procurement.quote_projection@1',
    operationRef: 'procurement.review_comparison@1',
    scope,
    subject: entityRef({ plugin: 'procurement', kind: 'comparison-case', id: 'case-001' }),
    execution: {
      instanceId: 'instance-001',
      runId: 'run-001',
      roundId: 'round-001',
      nodeInstanceId: 'node-001',
      operationId: 'operation-001',
      generation: 1,
      attempt: 1,
    },
    status: 'succeeded',
    outcome: 'succeeded',
    outputs: { result: output },
    evidence: [evidence()],
    observedAt: '2026-01-02T03:04:05.000Z',
    completedAt: '2026-01-02T03:04:06.000Z',
  })

describe('ERP Project Pipeline execution receipts', () => {
  it('binds a successful result to adapter, operation, generation and output evidence', () => {
    const parsed = erpPipelineExecutionReceiptSchema.parse(receipt())
    expect(parsed.execution.generation).toBe(1)
    expect(parsed.outputs.result.schemaRef).toBe('procurement.comparison_projection@1')
  })

  it('accepts a document subject with lifecycle metadata', () => {
    const documentSubject = erpDocumentRefSchema.parse({
      ...entityRef({ kind: 'comparison-case', id: 'case-001' }),
      documentType: 'procurement-comparison-case',
      lifecycleStatus: 'draft',
      domainStatus: 'draft',
      expectedRevision: 1,
      schemaVersion: 'erp.document.v1',
    })
    const parsed = erpPipelineExecutionReceiptSchema.parse({ ...receipt(), subject: documentSubject })
    expect(parsed.subject).toMatchObject({ documentType: 'procurement-comparison-case', lifecycleStatus: 'draft' })
  })

  it('rejects a successful receipt without outputs and a failed receipt without an error', () => {
    expect(() => erpPipelineExecutionReceiptSchema.parse({ ...receipt(), outputs: {} })).toThrow()
    expect(() => erpPipelineExecutionReceiptSchema.parse({ ...receipt(), status: 'failed', outcome: 'failed', error: undefined })).toThrow()
  })

  it('allows pending and unknown receipts without pretending that business work completed', () => {
    const pending = erpPipelineExecutionReceiptSchema.parse({
      ...receipt(),
      status: 'pending',
      outcome: undefined,
      outputs: {},
      evidence: [],
      completedAt: undefined,
    })
    expect(pending.status).toBe('pending')
  })
})
