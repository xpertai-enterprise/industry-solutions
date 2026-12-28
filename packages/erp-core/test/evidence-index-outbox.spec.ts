import { describe, expect, it } from 'vitest'
import {
  ERP_EVIDENCE_INDEX_SCHEMA_VERSION,
  ERP_EVENT_SCHEMA_VERSION,
  ERP_OUTBOX_SCHEMA_VERSION,
  createErpOutboxRecord,
  erpEvidenceIndexEntrySchema,
  erpEventEnvelopeSchema,
  erpIdSchema,
  erpScopeSchema,
  markErpOutboxFailed,
  erpOutboxRecordSchema,
} from '../src/index.js'
import { actor, entityRef, evidence, scope } from './fixtures.js'

const event = erpEventEnvelopeSchema.parse({
  schemaVersion: ERP_EVENT_SCHEMA_VERSION,
  eventId: 'event-outbox-001',
  eventType: 'erp.approval.decided',
  eventVersion: '1',
  occurredAt: '2026-01-02T03:04:05.000Z',
  scope,
  actor,
  aggregate: entityRef(),
  correlationId: 'correlation-outbox-001',
  payload: { decision: 'approve' },
  evidence: [evidence()],
})

describe('ERP evidence index and outbox contracts', () => {
  it('requires indexed evidence and subjects to remain in the indexed scope', () => {
    const entry = erpEvidenceIndexEntrySchema.parse({
      schemaVersion: ERP_EVIDENCE_INDEX_SCHEMA_VERSION,
      indexId: 'evidence-index-001',
      scope,
      subject: entityRef({ id: 'comparison-001' }),
      evidence: evidence(),
      resolverRef: 'procurement.comparison_evidence@1',
      objectKey: 'comparison-001~2',
      visibility: 'scoped',
      indexedAt: '2026-01-02T03:04:05.000Z',
    })
    expect(entry.evidence.source.scope.projectId).toBe(scope.projectId)
    expect(() =>
      erpEvidenceIndexEntrySchema.parse({
        ...entry,
        subject: entityRef({ scope: erpScopeSchema.parse({ ...scope, projectId: 'other-project' }) }),
      }),
    ).toThrow()
  })

  it('creates a pending outbox record with a stable event correlation', () => {
    const record = createErpOutboxRecord({
      outboxId: erpIdSchema.parse('outbox-001'),
      event,
      maxAttempts: 2,
      availableAt: '2026-01-02T03:04:05.000Z',
      createdAt: '2026-01-02T03:04:05.000Z',
    })
    expect(record.schemaVersion).toBe(ERP_OUTBOX_SCHEMA_VERSION)
    expect(record.status).toBe('pending')
    expect(record.attempt).toBe(0)
    expect(record.event.correlationId).toBe('correlation-outbox-001')
  })

  it('moves a failed publishing record to retryable and then dead-letter', () => {
    const pending = createErpOutboxRecord({
      outboxId: erpIdSchema.parse('outbox-002'),
      event,
      maxAttempts: 2,
      availableAt: '2026-01-02T03:04:05.000Z',
      createdAt: '2026-01-02T03:04:05.000Z',
    })
    const publishing = erpOutboxRecordSchema.parse({ ...pending, status: 'publishing', attempt: 1, updatedAt: pending.createdAt })
    const retryable = markErpOutboxFailed(
      publishing,
      { code: 'unsupported_operation', message: 'temporary broker outage', occurredAt: '2026-01-02T03:04:06.000Z' },
      '2026-01-02T03:04:06.000Z',
    )
    expect(retryable.status).toBe('retryable')
    const exhausted = erpOutboxRecordSchema.parse({ ...retryable, status: 'publishing', attempt: 2, updatedAt: retryable.updatedAt })
    const deadLetter = markErpOutboxFailed(
      exhausted,
      { code: 'unsupported_operation', message: 'broker unavailable', occurredAt: '2026-01-02T03:04:07.000Z' },
      '2026-01-02T03:04:07.000Z',
    )
    expect(deadLetter.status).toBe('dead_letter')
  })
})
