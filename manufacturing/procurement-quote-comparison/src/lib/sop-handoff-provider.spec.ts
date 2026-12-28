import { describe, expect, it, vi } from 'vitest'
import { ProcurementSopHandoffProvider } from './sop-handoff-provider.js'

const actor = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }

function envelope(approved = true) {
  return {
    schemaVersion: 1 as const,
    handoffId: '33333333-3333-4333-8333-333333333333',
    correlationId: '44444444-4444-4444-8444-444444444444',
    idempotencyKey: 'handoff-procurement-1',
    scope: { tenantId: actor.tenantId, organizationId: actor.organizationId, workspaceId: 'workspace-1', projectId: 'project-1' },
    templateRef: 'procurement.quote-comparison@1',
    stepKey: 'review-comparison',
    source: {
      appKey: 'finance',
      roleKey: 'finance.accountant',
      reference: { type: 'ledger', id: 'ledger-1', revision: 2 },
      revision: 2
    },
    target: { appKey: 'procurement', roleKey: 'procurement.buyer', capabilityRef: 'procurement.quote-comparison@1' },
    input: {
      schemaRef: 'erp.procurement.quote-comparison-input@1',
      references: [{ type: 'comparison-case', id: 'case-1', revision: 2 }],
      evidence: [{ kind: 'decision', ref: 'erp.quote-decision@1', digest: 'evidence-1' }]
    },
    ...(approved
      ? { approval: { decisionId: 'decision-1', decision: 'approved' as const, actorRef: 'buyer-1', revision: 2, decidedAt: '2026-12-28T00:00:00.000Z', evidence: [] } }
      : {}),
    status: 'accepted',
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z'
  }
}

function service() {
  return {
    getWorkbenchData: vi.fn().mockResolvedValue({
      item: {
        case: {
          id: 'case-1',
          tenantId: actor.tenantId,
          organizationId: actor.organizationId,
          workspaceId: 'workspace-1',
          projectId: 'project-1',
          purchaseNo: 'PO-001',
          status: 'reviewing'
        },
        documents: [],
        supplierQuotes: [],
        recommendation: null
      }
    })
  }
}

describe('ProcurementSopHandoffProvider', () => {
  it('accepts and completes an approved comparison handoff from the real projection service', async () => {
    const provider = new ProcurementSopHandoffProvider(service() as never)
    const context = { envelope: envelope(), idempotencyKey: 'handoff-procurement-1', actor }

    const accepted = await provider.accept(context)
    const completed = await provider.execute(context)
    const inspected = await provider.inspect(context)

    expect(accepted.status).toBe('accepted')
    expect(completed).toMatchObject({ status: 'completed', outputs: [{ type: 'comparison-case', id: 'case-1', revision: 2 }] })
    expect(inspected).toEqual(completed)
  })

  it('blocks an unapproved comparison handoff without reading the case', async () => {
    const fake = service()
    const provider = new ProcurementSopHandoffProvider(fake as never)
    const result = await provider.execute({ envelope: envelope(false), idempotencyKey: 'handoff-procurement-1', actor })

    expect(result).toMatchObject({ status: 'blocked', code: 'PROCUREMENT_APPROVAL_REQUIRED' })
    expect(fake.getWorkbenchData).not.toHaveBeenCalled()
  })

  it('rejects a handoff from another organization', async () => {
    const provider = new ProcurementSopHandoffProvider(service() as never)

    await expect(
      provider.execute({ envelope: envelope(), idempotencyKey: 'handoff-procurement-1', actor: { ...actor, organizationId: 'other' } })
    ).rejects.toMatchObject({ code: 'scope_mismatch' })
  })
})
