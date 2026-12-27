import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  ERP_EVENT_TYPES,
  createErpEventEnvelope,
  hasEvidenceIntegrity,
  erpEvidenceRefSchema,
  erpScopeSchema,
  parseErpEventEnvelope,
} from '../src/index.js'
import { actor, entityRef, evidence, schemaVersions, scope } from './fixtures.js'

describe('ERP evidence and event contracts', () => {
  it('keeps evidence as a scoped, revision-aware reference', () => {
    const parsed = erpEvidenceRefSchema.parse(evidence())
    expect(parsed.source.scope.organizationId).toBe(scope.organizationId)
    expect(parsed.sourceRevision).toBe(2)
    expect(hasEvidenceIntegrity(parsed)).toBe(true)
    expect(hasEvidenceIntegrity({ ...parsed, contentHash: undefined, sourceRevision: undefined })).toBe(false)
  })

  it('validates a typed event payload while preserving the envelope', () => {
    const payloadSchema = z.object({
      quoteId: z.string(),
      decision: z.enum(['approved', 'rejected']),
    })
    const event = createErpEventEnvelope(
      {
        schemaVersion: schemaVersions.event,
        eventId: 'event-001',
        eventType: ERP_EVENT_TYPES.approvalDecided,
        eventVersion: '1',
        occurredAt: '2026-01-02T03:04:05.000Z',
        scope,
        actor,
        aggregate: entityRef(),
        correlationId: 'correlation-001',
        payload: { quoteId: 'quote-001', decision: 'approved' },
        evidence: [evidence()],
      },
      payloadSchema,
    )

    expect(event.payload.decision).toBe('approved')
    expect(parseErpEventEnvelope(event, payloadSchema).correlationId).toBe('correlation-001')
  })

  it('rejects events without correlation identifiers', () => {
    expect(() =>
      parseErpEventEnvelope(
        {
          schemaVersion: schemaVersions.event,
          eventId: 'event-002',
          eventType: ERP_EVENT_TYPES.documentSubmitted,
          eventVersion: '1',
          occurredAt: '2026-01-02T03:04:05.000Z',
          scope,
          actor,
          aggregate: entityRef(),
          payload: {},
          evidence: [],
        },
        z.object({}),
      ),
    ).toThrow()
  })

  it('rejects an aggregate that crosses the event scope boundary', () => {
    expect(() =>
      parseErpEventEnvelope(
        {
          schemaVersion: schemaVersions.event,
          eventId: 'event-003',
          eventType: ERP_EVENT_TYPES.documentSubmitted,
          eventVersion: '1',
          occurredAt: '2026-01-02T03:04:05.000Z',
          scope,
          actor,
          aggregate: entityRef({
            scope: erpScopeSchema.parse({ ...scope, organizationId: 'org-other' }),
          }),
          correlationId: 'correlation-003',
          payload: {},
          evidence: [],
        },
        z.object({}),
      ),
    ).toThrow()
  })
})
