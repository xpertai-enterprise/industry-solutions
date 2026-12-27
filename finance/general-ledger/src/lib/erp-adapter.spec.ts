import { describe, expect, it } from 'vitest'
import {
  createErpEntityRef,
  erpEvidenceRefSchema,
  erpScopeSchema,
  isErpPostingPreviewBalanced,
} from '@xpert-ai/erp-core'
import { createBook } from '../simulation/fixtures.js'
import {
  buildPostingPreview,
  readExternalDocument,
  toErpAccountingPeriodRef,
  toErpLedgerRef,
  toErpVoucherRef
} from './erp-adapter.js'

const scope = erpScopeSchema.parse({
  tenantId: 'tenant-demo',
  organizationId: 'org-demo',
  workspaceId: 'workspace-demo',
  projectId: 'project-demo'
})

const evidence = erpEvidenceRefSchema.parse({
  schemaVersion: 'erp.evidence.v1',
  evidenceId: 'quote-evidence-001',
  source: createErpEntityRef({
    plugin: 'procurement',
    kind: 'quote-decision',
    id: 'quote-decision-001',
    revision: 2,
    scope
  }),
  kind: 'decision',
  label: 'Approved supplier decision',
  sourceRevision: 2,
  contentHash: 'sha256-procurement-demo'
})

function book() {
  const value = createBook('ledger-001', 'Demo Manufacturing', 'Operating ledger', false)
  value.active = true
  return value
}

describe('Finance ERP read-only adapter', () => {
  it('exports scoped ledger and period references and reads a detached projection', () => {
    const current = book()
    const ledger = toErpLedgerRef(current, scope)
    const period = toErpAccountingPeriodRef(current, current.periods[0], scope)
    const read = readExternalDocument(current, ledger, scope)

    expect(ledger).toMatchObject({ plugin: 'finance', kind: 'ledger', id: current.id, revision: current.revision })
    expect(period.id).toBe('ledger-001:2026-10')
    expect(read?.value).toMatchObject({ kind: 'ledger', currency: 'CNY', revision: current.revision })
  })

  it('reads a voucher by its complete book, period, and voucher reference', () => {
    const current = book()
    const period = current.periods[1]
    period.vouchers.push({
      id: 'voucher-001',
      date: '2026-11-12',
      summary: 'Supplier payable',
      entries: [{ code: '1405', debit: 125000, credit: 0 }],
      evidence: 'fixture-evidence',
      kind: 'regular',
      revision: 2,
      status: 'posted',
      author: 'fixture-user',
      number: '记-001'
    })

    const reference = toErpVoucherRef(current, period, period.vouchers[0], scope)
    const read = readExternalDocument(current, reference, scope)

    expect(read?.value).toMatchObject({
      kind: 'voucher',
      date: '2026-11-12',
      summary: 'Supplier payable',
      status: 'posted'
    })
    expect(read?.source.id).toBe('ledger-001:2026-11:voucher-001')
  })

  it('builds a balanced posting preview without mutating the ledger', () => {
    const current = book()
    const source = createErpEntityRef({
      plugin: 'procurement',
      kind: 'quote-decision',
      id: 'quote-decision-001',
      revision: 2,
      scope
    })

    const preview = buildPostingPreview({
      book: current,
      scope,
      periodId: '2026-10',
      source,
      lines: [
        { lineId: 'line-debit', accountCode: '1405', direction: 'debit', amountFen: 125000, description: 'Inventory' , evidence: [evidence] },
        { lineId: 'line-credit', accountCode: '2202', direction: 'credit', amountFen: 125000, description: 'Supplier payable', evidence: [evidence] }
      ],
      evidence: [evidence],
      createdAt: '2026-01-02T03:04:05.000Z'
    })

    expect(preview.status).toBe('ready')
    expect(isErpPostingPreviewBalanced(preview)).toBe(true)
    expect(preview.debitTotal).toEqual({ amount: '1250.00', currency: 'CNY' })
    expect(current.revision).toBe(0)
    expect(current.periods[0].vouchers).toHaveLength(0)
  })

  it('blocks a closed period, unknown account, and unbalanced lines', () => {
    const current = book()
    current.periods[0].status = 'closed'
    const source = createErpEntityRef({ plugin: 'procurement', kind: 'quote-decision', id: 'quote-decision-002', scope })

    const preview = buildPostingPreview({
      book: current,
      scope,
      periodId: '2026-10',
      source,
      lines: [
        { lineId: 'line-unknown', accountCode: '9999', direction: 'debit', amountFen: 1, description: 'Unknown account' },
        { lineId: 'line-credit', accountCode: '2202', direction: 'credit', amountFen: 200, description: 'Credit' }
      ],
      createdAt: '2026-01-02T03:04:05.000Z'
    })

    expect(preview.status).toBe('blocked')
    expect(preview.issues).toEqual(expect.arrayContaining([
      'Accounting period 2026-10 is not open',
      'Account 9999 was not found',
      'Debit and credit totals do not balance'
    ]))
  })

  it('rechecks the role-bound authorization callback before reading or previewing', () => {
    const current = book()
    const ledger = toErpLedgerRef(current, scope)
    try {
      readExternalDocument(current, ledger, scope, { authorize: () => false })
      throw new Error('expected finance read authorization failure')
    } catch (error) {
      expect(error).toMatchObject({ code: 'not_authorized' })
    }

    const source = createErpEntityRef({ plugin: 'procurement', kind: 'quote-decision', id: 'quote-decision-003', scope })
    try {
      buildPostingPreview({
        book: current,
        scope,
        periodId: '2026-10',
        source,
        lines: [],
        authorize: () => false
      })
      throw new Error('expected finance preview authorization failure')
    } catch (error) {
      expect(error).toMatchObject({ code: 'not_authorized' })
    }
  })
})
