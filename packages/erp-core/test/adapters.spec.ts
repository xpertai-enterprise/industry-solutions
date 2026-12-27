import { describe, expect, it } from 'vitest'
import { erpPostingPreviewSchema, isErpPostingPreviewBalanced } from '../src/index.js'
import { entityRef, evidence } from './fixtures.js'

describe('ERP adapter contracts', () => {
  it('validates a balanced posting preview without executing it', () => {
    const preview = erpPostingPreviewSchema.parse({
      previewId: 'posting-preview-001',
      source: entityRef(),
      ledger: entityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-001' }),
      status: 'ready',
      lines: [
        {
          lineId: 'line-debit',
          account: entityRef({ plugin: 'finance', kind: 'account', id: 'account-1001' }),
          direction: 'debit',
          amount: { amount: '100.00', currency: 'CNY' },
          description: 'Fictional debit',
          evidence: [evidence()],
        },
        {
          lineId: 'line-credit',
          account: entityRef({ plugin: 'finance', kind: 'account', id: 'account-2201' }),
          direction: 'credit',
          amount: { amount: '100.00', currency: 'CNY' },
          description: 'Fictional credit',
          evidence: [evidence()],
        },
      ],
      debitTotal: { amount: '100.00', currency: 'CNY' },
      creditTotal: { amount: '100.00', currency: 'CNY' },
      issues: [],
      evidence: [evidence()],
      createdAt: '2026-01-02T03:04:05.000Z',
    })

    expect(isErpPostingPreviewBalanced(preview)).toBe(true)
    expect(preview.status).toBe('ready')
  })

  it('marks currency or total mismatches as unbalanced', () => {
    const preview = erpPostingPreviewSchema.parse({
      previewId: 'posting-preview-002',
      source: entityRef(),
      ledger: entityRef({ plugin: 'finance', kind: 'ledger', id: 'ledger-001' }),
      status: 'blocked',
      lines: [],
      debitTotal: { amount: '100.00', currency: 'CNY' },
      creditTotal: { amount: '90.00', currency: 'CNY' },
      issues: ['Amount mismatch'],
      evidence: [],
      createdAt: '2026-01-02T03:04:05.000Z',
    })

    expect(isErpPostingPreviewBalanced(preview)).toBe(false)
  })
})
