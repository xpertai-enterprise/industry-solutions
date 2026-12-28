import { describe, expect, it } from 'vitest'
import {
  assertErpEvidencePresent,
  assertErpRevision,
  assertErpScopeWithin,
  ErpCoreError,
  erpScopeSchema,
} from '../src/index.js'
import { createProcurementToLedgerFixture } from './fixtures/procurement-to-ledger.js'

describe('Procurement to Finance cross-App failure matrix', () => {
  it('keeps the accepted fixture inside one tenant and organization scope', () => {
    const fixture = createProcurementToLedgerFixture()

    expect(() => assertErpScopeWithin(fixture.scope, fixture.handoff.scope)).not.toThrow()
    expect(fixture.handoff.correlationId).toBe(fixture.event.correlationId)
    expect(fixture.preview.source.id).toBe(fixture.source.id)
  })

  it('rejects a foreign organization before a cross-App read', () => {
    const fixture = createProcurementToLedgerFixture()
    const foreignScope = erpScopeSchema.parse({
      ...fixture.scope,
      organizationId: 'org-foreign',
    })

    expect(() => assertErpScopeWithin(fixture.scope, foreignScope)).toThrowError(
      expect.objectContaining<Partial<ErpCoreError>>({ code: 'scope_mismatch' })
    )
  })

  it('rejects a stale approval or handoff revision before execution', () => {
    const fixture = createProcurementToLedgerFixture()

    expect(() => assertErpRevision(fixture.decision.expectedRevision, (fixture.source.revision ?? 0) + 1)).toThrowError(
      expect.objectContaining<Partial<ErpCoreError>>({ code: 'revision_conflict' })
    )
  })

  it('requires evidence before a decision or module handoff is emitted', () => {
    expect(() => assertErpEvidencePresent([], 'Supplier selection requires evidence')).toThrowError(
      expect.objectContaining<Partial<ErpCoreError>>({ code: 'missing_evidence' })
    )
  })
})
