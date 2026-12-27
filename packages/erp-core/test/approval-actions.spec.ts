import { describe, expect, it } from 'vitest'
import {
  erpAgentActionIntentSchema,
  erpAgentActionResultSchema,
  erpApprovalDecisionSchema,
  erpConfirmationSchema,
  erpScopeSchema,
} from '../src/index.js'
import { actor, entityRef, evidence, schemaVersions, scope } from './fixtures.js'

describe('ERP approvals and Agent action intents', () => {
  it('requires complete human confirmation metadata', () => {
    expect(() => erpConfirmationSchema.parse({ state: 'human_confirmed' })).toThrow()

    const confirmation = erpConfirmationSchema.parse({
      state: 'human_confirmed',
      source: 'platform_confirmation',
      confirmationId: 'confirmation-001',
      confirmedBy: actor,
      confirmedAt: '2026-01-02T03:04:05.000Z',
    })

    expect(confirmation.state).toBe('human_confirmed')
  })

  it('records a revision-bound approval decision with evidence', () => {
    const decision = erpApprovalDecisionSchema.parse({
      schemaVersion: schemaVersions.approval,
      decisionId: 'decision-001',
      target: entityRef(),
      stage: 'supplier-selection',
      decision: 'approve',
      decidedBy: actor,
      expectedRevision: 2,
      evidence: [evidence()],
      decidedAt: '2026-01-02T03:04:05.000Z',
    })

    expect(decision.evidence).toHaveLength(1)
    expect(decision.expectedRevision).toBe(2)
  })

  it('rejects execute actions without a declared confirmation state', () => {
    expect(() =>
      erpAgentActionIntentSchema.parse({
        schemaVersion: schemaVersions.action,
        actionId: 'action-001',
        mode: 'execute',
        operation: 'finance.post-preview',
        target: entityRef(),
        requestedBy: actor,
        scope,
        confirmation: { state: 'none' },
        evidence: [evidence()],
      }),
    ).toThrow()
  })

  it('rejects targets outside the action organization', () => {
    expect(() =>
      erpAgentActionIntentSchema.parse({
        schemaVersion: schemaVersions.action,
        actionId: 'action-002',
        mode: 'draft',
        operation: 'procurement.create-order-draft',
        target: entityRef({ scope: erpScopeSchema.parse({ ...scope, organizationId: 'org-other' }) }),
        requestedBy: actor,
        scope,
        confirmation: { state: 'none' },
        evidence: [],
      }),
    ).toThrow()
  })

  it('represents confirmation, conflict, and retry outcomes explicitly', () => {
    const pending = erpAgentActionResultSchema.parse({
      schemaVersion: schemaVersions.action,
      actionId: 'action-003',
      status: 'pending_confirmation',
      message: 'Human confirmation is required before posting',
      evidence: [],
    })
    const conflict = erpAgentActionResultSchema.parse({
      schemaVersion: schemaVersions.action,
      actionId: 'action-004',
      status: 'conflict',
      target: entityRef({ revision: 3 }),
      message: 'The source revision changed before execution',
      evidence: [evidence()],
    })

    expect(pending.status).toBe('pending_confirmation')
    expect(conflict.status).toBe('conflict')
  })
})
