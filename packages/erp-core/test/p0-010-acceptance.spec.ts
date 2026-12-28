import { describe, expect, it } from 'vitest'
import { createProcurementToLedgerFixture } from './fixtures/procurement-to-ledger.js'

describe('P0-010 procurement-to-ledger acceptance fixture', () => {
  it('walks from the procurement decision to a read-only Finance preview', () => {
    const fixture = createProcurementToLedgerFixture()

    expect(fixture.source.plugin).toBe('procurement')
    expect(fixture.decision.target.id).toBe(fixture.source.id)
    expect(fixture.handoff.source.plugin).toBe('procurement')
    expect(fixture.handoff.targetModule).toBe('finance')
    expect(fixture.event.correlationId).toBe(fixture.handoff.correlationId)
    expect(fixture.preview.source.id).toBe(fixture.source.id)
    expect(fixture.preview.status).toBe('ready')
    expect(fixture.preview.debitTotal).toEqual(fixture.preview.creditTotal)
    expect(fixture.preview.lines).toHaveLength(2)
  })

  it('keeps business mutation outside the fictional acceptance chain', () => {
    const fixture = createProcurementToLedgerFixture()
    expect(fixture.handoff.action).toBe('finance.build-posting-preview')
    expect(fixture.preview.status).not.toBe('posted')
  })
})
