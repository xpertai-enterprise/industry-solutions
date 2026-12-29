import { describe, expect, it } from 'vitest'
import { ErpCoreError } from '@xpert-ai/erp-core'
import { FINANCE_ERP_ADAPTER_DESCRIPTORS, FinanceErpRegistry } from './erp-registry.js'

describe('Finance ERP adapter registry', () => {
  it('registers Finance-owned references and review-only preview adapters', () => {
    const registry = new FinanceErpRegistry()

    expect(registry.list().map((item) => item.adapterRef)).toEqual([
      'finance.ledger_reference@1',
      'finance.post@1',
      'finance.posting_preview_evidence@1',
      'finance.posting_preview@1',
    ])
    expect(registry.require('finance.ledger_reference@1')).toMatchObject({
      ownerPlugin: 'finance',
      kind: 'reference',
      readOnly: true,
      capabilities: ['resolve', 'read'],
    })
    expect(registry.require('finance.posting_preview@1')).toMatchObject({
      ownerPlugin: 'finance',
      kind: 'operation',
      readOnly: false,
      capabilities: ['execute', 'inspect'],
    })
    expect(registry.require('finance.post@1')).toMatchObject({
      ownerPlugin: 'finance',
      kind: 'operation',
      readOnly: false,
      capabilities: ['execute', 'inspect'],
    })
  })

  it('keeps the exported declarations immutable and snapshot-compatible', () => {
    const registry = new FinanceErpRegistry()
    const snapshot = registry.snapshot('2026-12-27T00:00:00.000Z')

    expect(snapshot.adapters).toEqual(
      [...FINANCE_ERP_ADAPTER_DESCRIPTORS].sort((left, right) => left.adapterRef.localeCompare(right.adapterRef))
    )
    expect(snapshot.generatedAt).toBe('2026-12-27T00:00:00.000Z')
    expect(() => registry.require('finance.missing@1')).toThrowError(ErpCoreError)
  })
})
