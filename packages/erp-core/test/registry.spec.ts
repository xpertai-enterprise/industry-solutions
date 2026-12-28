import { describe, expect, it } from 'vitest'
import { ErpCoreError, InMemoryErpAdapterRegistry, erpAdapterDescriptorSchema } from '../src/index.js'

const descriptor = (overrides: Record<string, unknown> = {}) =>
  erpAdapterDescriptorSchema.parse({
    schemaVersion: 'erp.registry.v1',
    adapterRef: 'procurement.quote_projection@1',
    ownerPlugin: 'procurement',
    kind: 'operation',
    contractVersion: 'erp-core.v1',
    title: 'Procurement quote projection',
    description: 'Read a scoped comparison projection.',
    capabilities: ['read', 'inspect'],
    scope: 'project',
    readOnly: true,
    ...overrides,
  })

describe('ERP adapter registry contracts', () => {
  it('registers idempotently and returns a sorted scoped snapshot', () => {
    const registry = new InMemoryErpAdapterRegistry()
    const first = registry.register(descriptor())
    expect(registry.register(descriptor())).toEqual(first)
    registry.register(descriptor({ adapterRef: 'finance.ledger_reference@1', ownerPlugin: 'finance', kind: 'reference' }))

    expect(registry.list({ ownerPlugin: 'procurement' }).map((item) => item.adapterRef)).toEqual([
      'procurement.quote_projection@1',
    ])
    expect(registry.snapshot('2026-01-02T03:04:05.000Z').adapters).toHaveLength(2)
  })

  it('rejects conflicting descriptors and unknown adapters', () => {
    const registry = new InMemoryErpAdapterRegistry([descriptor()])
    expect(() => registry.register(descriptor({ title: 'Changed title' }))).toThrowError(ErpCoreError)
    expect(() => registry.require('procurement.missing@1')).toThrowError(ErpCoreError)
  })

  it('keeps read-only declarations free from execution capabilities', () => {
    expect(() => descriptor({ capabilities: ['execute'] })).toThrow()
  })
})
