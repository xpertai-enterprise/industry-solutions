import { describe, expect, it } from 'vitest'
import {
  createErpEntityRef,
  erpEvidenceRefSchema,
  erpScopeSchema,
  ErpCoreError,
  isErpPostingPreviewBalanced,
} from '@xpert-ai/erp-core'
import { createBook } from '../simulation/fixtures.js'
import {
  buildPostingPreview,
  readExternalDocument,
  toErpLedgerRef,
} from './erp-adapter.js'

const scope = erpScopeSchema.parse({
  tenantId: 'tenant-demo',
  organizationId: 'org-demo',
  workspaceId: 'workspace-demo',
  projectId: 'project-demo'
})

const source = createErpEntityRef({
  plugin: 'procurement',
  kind: 'comparison-case',
  id: 'case-001',
  revision: 3,
  scope
})

function book() {
  const value = createBook('ledger-001', 'Demo Manufacturing', 'Operating ledger', false)
  value.active = true
  return value
}

function blockedPreview(overrides: Partial<Parameters<typeof buildPostingPreview>[0]> = {}) {
  return buildPostingPreview({
    book: book(),
    scope,
    periodId: '2026-10',
    source,
    lines: [
      { lineId: 'debit', accountCode: '1405', direction: 'debit', amountFen: 100, description: 'Inventory' },
      { lineId: 'credit', accountCode: '2202', direction: 'credit', amountFen: 200, description: 'Payable' }
    ],
    ...overrides
  })
}

describe('Finance ERP adapter failure matrix', () => {
  it('reads a scoped reference successfully and keeps the detached book unchanged', () => {
    const current = book()
    const before = structuredClone(current)
    const reference = toErpLedgerRef(current, scope)

    const result = readExternalDocument(current, reference, scope)

    expect(result?.value).toMatchObject({ kind: 'ledger', revision: current.revision })
    expect(current).toEqual(before)
  })

  it('fails closed for scope mismatch and authorization denial', () => {
    const current = book()
    const reference = toErpLedgerRef(current, scope)
    const foreignScope = erpScopeSchema.parse({
      tenantId: scope.tenantId,
      organizationId: 'org-other',
      projectId: scope.projectId
    })

    expect(() => readExternalDocument(current, reference, foreignScope)).toThrowError(
      expect.objectContaining<Partial<ErpCoreError>>({ code: 'scope_mismatch' })
    )
    expect(() => readExternalDocument(current, reference, scope, { authorize: () => false })).toThrowError(
      expect.objectContaining<Partial<ErpCoreError>>({ code: 'not_authorized' })
    )
  })

  it('reports revision conflict and a missing source without probing another aggregate', () => {
    const current = book()
    const stale = toErpLedgerRef(current, scope)
    current.revision += 1

    expect(() => readExternalDocument(current, stale, scope)).toThrowError(
      expect.objectContaining<Partial<ErpCoreError>>({ code: 'revision_conflict' })
    )

    const missing = createErpEntityRef({
      plugin: 'finance',
      kind: 'voucher',
      id: 'ledger-001:2026-10:missing',
      revision: current.revision,
      scope
    })
    expect(readExternalDocument(current, missing, scope)).toBeUndefined()
  })

  it('blocks closed periods, unknown accounts, and unbalanced previews', () => {
    const closed = book()
    closed.periods[0].status = 'closed'
    const closedPreview = buildPostingPreview({
      book: closed,
      scope,
      periodId: '2026-10',
      source,
      lines: [
        { lineId: 'debit', accountCode: '1405', direction: 'debit', amountFen: 100, description: 'Inventory' },
        { lineId: 'credit', accountCode: '2202', direction: 'credit', amountFen: 100, description: 'Payable' }
      ]
    })
    const invalidAccount = blockedPreview({
      lines: [
        { lineId: 'unknown', accountCode: '9999', direction: 'debit', amountFen: 100, description: 'Unknown' },
        { lineId: 'credit', accountCode: '2202', direction: 'credit', amountFen: 200, description: 'Payable' }
      ]
    })
    const unbalanced = blockedPreview()

    expect(closedPreview).toMatchObject({ status: 'blocked' })
    expect(closedPreview.issues).toContain('Accounting period 2026-10 is not open')
    expect(invalidAccount.issues).toContain('Account 9999 was not found')
    expect(unbalanced.issues).toContain('Debit and credit totals do not balance')
    expect(isErpPostingPreviewBalanced(closedPreview)).toBe(true)
  })

  it('keeps preview generation read-only and rejects malformed evidence at the Core boundary', () => {
    const current = book()
    const before = structuredClone(current)
    const evidence = erpEvidenceRefSchema.parse({
      schemaVersion: 'erp.evidence.v1',
      evidenceId: 'evidence-001',
      source,
      kind: 'decision',
      sourceRevision: 3
    })

    const preview = buildPostingPreview({
      book: current,
      scope,
      periodId: '2026-10',
      source,
      lines: [
        { lineId: 'debit', accountCode: '1405', direction: 'debit', amountFen: 100, description: 'Inventory', evidence: [evidence] },
        { lineId: 'credit', accountCode: '2202', direction: 'credit', amountFen: 100, description: 'Payable', evidence: [evidence] }
      ],
      evidence: [evidence]
    })

    expect(preview.status).toBe('ready')
    expect(current).toEqual(before)
    expect(() =>
      buildPostingPreview({
        book: current,
        scope,
        periodId: '2026-10',
        source,
        lines: [
          { lineId: 'debit', accountCode: '1405', direction: 'debit', amountFen: 100, description: 'Inventory' },
          { lineId: 'credit', accountCode: '2202', direction: 'credit', amountFen: 100, description: 'Payable' }
        ],
        evidence: [{ evidenceId: 'bad-evidence' } as never]
      })
    ).toThrow()
  })
})
