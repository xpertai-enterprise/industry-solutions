import { describe, expect, it } from 'vitest'
import {
  canTransitionErpLifecycle,
  erpDocumentEnvelopeSchema,
  erpDocumentRefSchema,
  parseErpDocumentEnvelope,
  transitionErpLifecycle,
} from '../src/index.js'
import { z } from 'zod'
import { entityRef, schemaVersions } from './fixtures.js'

describe('ERP document lifecycle', () => {
  it('allows the shared review and posting path', () => {
    expect(canTransitionErpLifecycle('draft', 'submitted')).toBe(true)
    expect(canTransitionErpLifecycle('submitted', 'in_review')).toBe(true)
    expect(transitionErpLifecycle('approved', 'posted')).toBe('posted')
    expect(canTransitionErpLifecycle('cancelled', 'posted')).toBe(false)
  })

  it('returns a stable invalid-transition error', () => {
    expect(() => transitionErpLifecycle('posted', 'draft')).toThrowError(
      'ERP lifecycle cannot transition from posted to draft',
    )
  })

  it('validates document references with a domain status and expected revision', () => {
    const document = erpDocumentRefSchema.parse({
      ...entityRef({ kind: 'purchase-order' }),
      documentType: 'purchase-order',
      lifecycleStatus: 'approved',
      domainStatus: 'awaiting_receipt',
      expectedRevision: 4,
      schemaVersion: schemaVersions.document,
    })

    expect(document.expectedRevision).toBe(4)
    expect(document.domainStatus).toBe('awaiting_receipt')
  })

  it('validates a document envelope and its typed payload', () => {
    const input = {
      schemaVersion: schemaVersions.document,
      document: {
        ...entityRef({ kind: 'purchase-request', id: 'purchase-request-001' }),
        documentType: 'purchase-request',
        lifecycleStatus: 'submitted',
        expectedRevision: 1,
        schemaVersion: schemaVersions.document,
      },
      relations: [
        {
          relationId: 'relation-001',
          relation: 'derived_from',
          from: entityRef({ kind: 'purchase-request', id: 'purchase-request-001' }),
          to: entityRef({ kind: 'quote-decision', id: 'quote-decision-001' }),
          createdAt: '2026-01-02T03:04:05.000Z',
        },
      ],
      payload: { requestNumber: 'PR-001', lineCount: 2 },
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:05:05.000Z',
    }

    expect(erpDocumentEnvelopeSchema.parse(input).document.id).toBe('purchase-request-001')
    const envelope = parseErpDocumentEnvelope(
      input,
      z.object({ requestNumber: z.string(), lineCount: z.number().int() }),
    )
    expect(envelope.payload.lineCount).toBe(2)
    expect(envelope.relations[0]?.relation).toBe('derived_from')
  })
})
