import { describe, expect, it } from 'vitest'
import { erpSopHandoffSchema, parseErpSopHandoff } from '../src/index.js'
import { entityRef, evidence, schemaVersions, scope } from './fixtures.js'

describe('ERP role and SOP handoffs', () => {
  it('carries a role-owned cross-module handoff without owning scheduling', () => {
    const handoff = parseErpSopHandoff({
      schemaVersion: schemaVersions.collaboration,
      handoffId: 'handoff-001',
      correlationId: 'procurement-ledger-001',
      scope,
      sourceModule: 'procurement',
      targetModule: 'finance',
      sourceRole: 'procurement.buyer',
      targetRole: 'finance.accountant',
      sopKey: 'procurement-to-ledger',
      stepKey: 'prepare-posting-preview',
      status: 'requested',
      action: 'finance.build-posting-preview',
      source: entityRef({ plugin: 'procurement', kind: 'quote-decision' }),
      targets: [entityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-001' })],
      expectedRevision: 2,
      evidence: [evidence()],
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-02T03:04:05.000Z',
    })

    expect(handoff.sourceRole).toBe('procurement.buyer')
    expect(handoff.targetRole).toBe('finance.accountant')
    expect(handoff.targets[0]?.plugin).toBe('finance')
  })

  it('rejects a handoff whose module and reference disagree', () => {
    expect(() =>
      erpSopHandoffSchema.parse({
        schemaVersion: schemaVersions.collaboration,
        handoffId: 'handoff-002',
        correlationId: 'procurement-ledger-002',
        scope,
        sourceModule: 'procurement',
        targetModule: 'finance',
        sourceRole: 'procurement.buyer',
        targetRole: 'finance.accountant',
        sopKey: 'procurement-to-ledger',
        stepKey: 'prepare-posting-preview',
        status: 'requested',
        action: 'finance.build-posting-preview',
        source: entityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-002' }),
        targets: [entityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-002' })],
        expectedRevision: 2,
        evidence: [],
        createdAt: '2026-01-02T03:04:05.000Z',
        updatedAt: '2026-01-02T03:04:05.000Z',
      }),
    ).toThrow()
  })
})
