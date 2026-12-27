import { describe, expect, it } from 'vitest'
import { createProcurementToLedgerFixture } from './fixtures/procurement-to-ledger.js'

describe('procurement to ledger cross-plugin fixture', () => {
  it('keeps the same scope, evidence, revision, and correlation chain', () => {
    const fixture = createProcurementToLedgerFixture()

    expect(fixture.decision.target.id).toBe(fixture.source.id)
    expect(fixture.decision.expectedRevision).toBe(fixture.source.revision)
    expect(fixture.handoff.correlationId).toBe(fixture.event.correlationId)
    expect(fixture.preview.source.id).toBe(fixture.source.id)
    expect(fixture.preview.ledger.id).toBe(fixture.ledger.id)
    expect(fixture.preview.evidence[0]?.source.id).toBe(fixture.source.id)
    expect(fixture.preview.debitTotal).toEqual(fixture.preview.creditTotal)
  })

  it('keeps the fixture review-only', () => {
    const fixture = createProcurementToLedgerFixture()

    expect(fixture.preview.status).toBe('ready')
    expect(fixture.handoff.action).toBe('finance.build-posting-preview')
    expect(fixture.handoff.status).toBe('requested')
  })
})
