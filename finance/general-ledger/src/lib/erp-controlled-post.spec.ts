import { describe, expect, it, vi } from 'vitest'
import { erpControlledCommandSchema, erpScopeSchema, type ErpControlledCommand } from '@xpert-ai/erp-core'
import { createBook } from '../simulation/fixtures.js'
import { executeFinanceControlledPost, FINANCE_CONTROLLED_POST_OPERATION } from './erp-controlled-post.js'
import type { FinanceScope } from './platform/index.js'

const scope: FinanceScope = { tenantId: 'tenant-finance', organizationId: 'org-finance', userId: 'poster-1' }
const erpScope = erpScopeSchema.parse({ tenantId: scope.tenantId, organizationId: scope.organizationId, projectId: 'project-finance' })

function controlledCommand(overrides: Partial<ErpControlledCommand> = {}): ErpControlledCommand {
  return erpControlledCommandSchema.parse({
    schemaVersion: 'erp.controlled-command.v1',
    commandId: 'command-finance-post-001',
    actionId: 'action-finance-post-001',
    operationRef: FINANCE_CONTROLLED_POST_OPERATION,
    scope: erpScope,
    target: { plugin: 'finance', kind: 'ledger', id: 'ledger-001', revision: 4, scope: erpScope },
    expectedRevision: 4,
    idempotencyKey: 'finance-post-key-001',
    requestedBy: { userId: 'requester-1', assistantId: 'finance-assistant' },
    approvedBy: { userId: 'reviewer-1' },
    approvalDecisionId: 'approval-finance-post-001',
    confirmationId: 'confirmation-finance-post-001',
    approvalEvidence: [{
      schemaVersion: 'erp.evidence.v1',
      evidenceId: 'evidence-finance-post-001',
      source: { plugin: 'finance', kind: 'approval', id: 'approval-finance-post-001', revision: 4, scope: erpScope },
      kind: 'decision',
      label: 'Human approval',
      contentHash: 'sha256-finance-post-approval',
      sourceRevision: 4,
    }],
    issuedAt: '2026-12-28T07:10:00.000Z',
    ...overrides,
  })
}

describe('P1-C-002 Finance controlled post adapter', () => {
  it('maps a revision-bound controlled command to Finance runCommand without changing Core ownership', async () => {
    const book = createBook('ledger-001', 'Manufacturing', 'Operating ledger', false)
    const act = vi.fn(async () => ({ ok: true as const, book, message: 'posted' }))
    const result = await executeFinanceControlledPost(
      { act } as never,
      scope,
      { command: controlledCommand(), entityId: 'entity-001', periodId: '2026-10', voucherIds: ['voucher-001', 'voucher-002'], locale: 'en-US' },
    )

    expect(result).toMatchObject({ ok: true, message: 'posted' })
    expect(act).toHaveBeenCalledWith(scope, 'runCommand', {
      requestId: 'finance-post-key-001',
      bookId: 'ledger-001',
      entityId: 'entity-001',
      periodId: '2026-10',
      expectedRevision: 4,
      command: { type: 'post', ids: ['voucher-001', 'voucher-002'] },
      locale: 'en-US',
    })
  })

  it('preserves Finance role denial and rejects wrong operation, scope, target, and empty voucher batches', async () => {
    const book = createBook('ledger-001', 'Manufacturing', 'Operating ledger', false)
    const act = vi.fn(async () => ({ ok: false as const, code: 'forbidden', message: 'poster duty required' }))
    await expect(executeFinanceControlledPost({ act } as never, scope, { command: controlledCommand(), entityId: 'entity-001', periodId: '2026-10', voucherIds: ['voucher-001'] })).resolves.toMatchObject({ code: 'forbidden' })

    await expect(executeFinanceControlledPost({ act } as never, scope, { command: controlledCommand({ operationRef: 'finance.preview@1' }), entityId: 'entity-001', periodId: '2026-10', voucherIds: ['voucher-001'] })).rejects.toMatchObject({ code: 'unsupported_operation' })
    await expect(executeFinanceControlledPost({ act } as never, { ...scope, organizationId: 'other-org' }, { command: controlledCommand(), entityId: 'entity-001', periodId: '2026-10', voucherIds: ['voucher-001'] })).rejects.toMatchObject({ code: 'scope_mismatch' })
    await expect(executeFinanceControlledPost({ act } as never, scope, { command: controlledCommand({ target: { ...controlledCommand().target, kind: 'voucher' } }), entityId: 'entity-001', periodId: '2026-10', voucherIds: ['voucher-001'] })).rejects.toMatchObject({ code: 'invalid_reference' })
    await expect(executeFinanceControlledPost({ act } as never, scope, { command: controlledCommand(), entityId: 'entity-001', periodId: '2026-10', voucherIds: [] })).rejects.toMatchObject({ code: 'invalid_reference' })
    expect(book.id).toBe('ledger-001')
  })

  it('requires the target revision to be explicit and equal to the approved revision', async () => {
    const act = vi.fn()
    const command = controlledCommand({ target: { ...controlledCommand().target, revision: undefined } })
    await expect(executeFinanceControlledPost({ act } as never, scope, { command, entityId: 'entity-001', periodId: '2026-10', voucherIds: ['voucher-001'] })).rejects.toMatchObject({ code: 'revision_conflict' })
    expect(act).not.toHaveBeenCalled()
  })
})
