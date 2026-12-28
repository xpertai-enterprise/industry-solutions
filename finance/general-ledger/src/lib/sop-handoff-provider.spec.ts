import { describe, expect, it, vi } from 'vitest'
import { createBook } from '../simulation/fixtures.js'
import { FinanceSopHandoffProvider } from './sop-handoff-provider.js'

const actor = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }

function envelope(status: string = 'requested') {
  const bookId = 'ledger-1'
  return {
    schemaVersion: 1 as const,
    handoffId: '11111111-1111-4111-8111-111111111111',
    correlationId: '22222222-2222-4222-8222-222222222222',
    idempotencyKey: 'handoff-1',
    scope: { tenantId: actor.tenantId, organizationId: actor.organizationId, workspaceId: 'workspace-1', projectId: 'project-1' },
    templateRef: 'procurement.quote-to-ledger@1',
    stepKey: 'prepare-posting-preview',
    source: {
      appKey: 'procurement',
      roleKey: 'procurement.buyer',
      reference: { type: 'quote-decision', id: 'quote-1', revision: 3 },
      revision: 3
    },
    target: { appKey: 'finance', roleKey: 'finance.accountant', capabilityRef: 'finance.posting-preview@1' },
    input: {
      schemaRef: 'erp.finance.posting-preview-input@1',
      references: [
        { type: 'ledger', id: bookId, revision: 0 },
        { type: 'accounting-period', id: `${bookId}:2026-10`, revision: 0 }
      ],
      evidence: [{ kind: 'decision', ref: 'erp.quote-decision@1', digest: 'evidence-1' }]
    },
    status,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z'
  }
}

describe('FinanceSopHandoffProvider', () => {
  it('accepts and completes a scoped posting-preview handoff idempotently', async () => {
    const book = createBook('ledger-1', 'Demo', 'Operating ledger', false)
    book.active = true
    const list = vi.fn().mockResolvedValue([book])
    const provider = new FinanceSopHandoffProvider({ list } as never)
    const context = { envelope: envelope(), idempotencyKey: 'handoff-1', actor }

    const accepted = await provider.accept(context)
    const first = await provider.execute({ ...context, envelope: { ...context.envelope, status: 'accepted', updatedAt: accepted.occurredAt } })
    const replay = await provider.inspect({ ...context, envelope: { ...context.envelope, status: 'accepted', updatedAt: accepted.occurredAt } })

    expect(accepted.status).toBe('accepted')
    expect(first).toMatchObject({ status: 'completed', handoffId: context.envelope.handoffId })
    expect(replay).toEqual(first)
    expect(list).toHaveBeenCalledWith(
      { tenantId: actor.tenantId, organizationId: actor.organizationId, userId: actor.userId },
      true
    )
  })

  it('returns a blocked receipt for a closed accounting period', async () => {
    const book = createBook('ledger-1', 'Demo', 'Operating ledger', false)
    book.active = true
    book.periods[0].status = 'closed'
    const provider = new FinanceSopHandoffProvider({ list: vi.fn().mockResolvedValue([book]) } as never)
    const result = await provider.execute({ envelope: envelope('accepted'), idempotencyKey: 'handoff-1', actor })

    expect(result).toMatchObject({ status: 'blocked', code: 'FINANCE_PERIOD_NOT_OPEN' })
  })

  it('rejects an actor outside the handoff organization', async () => {
    const provider = new FinanceSopHandoffProvider({ list: vi.fn() } as never)

    await expect(
      provider.execute({ envelope: envelope('accepted'), idempotencyKey: 'handoff-1', actor: { ...actor, organizationId: 'other' } })
    ).rejects.toMatchObject({ code: 'scope_mismatch' })
  })
})
