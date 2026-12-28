import 'reflect-metadata'
import { DiscoveryModule, ModulesContainer, Reflector } from '@nestjs/core'
import { Test } from '@nestjs/testing'
import { describe, expect, it, vi } from 'vitest'
import { StrategyBus } from '@xpert-ai/plugin-sdk'
import { ProjectPipelineRuntimeAdapterRegistry } from '@xpert-ai/plugin-sdk'
import { ErpCoreError, erpAdapterDescriptorSchema } from '@xpert-ai/erp-core'
import { ERP_XPERT_PIPELINE_REGISTRY_TOKEN, ErpXpertRuntimeRegistry } from '../src/index.js'

const source = (scopeKey: string, pluginName = 'procurement') => ({
  kind: 'plugin' as const,
  pluginName,
  scopeKey
})

const actor = (organizationId?: string) => ({
  tenantId: 'tenant-a',
  organizationId,
  userId: 'user-a'
})

const operationDescriptor = erpAdapterDescriptorSchema.parse({
  schemaVersion: 'erp.registry.v1',
  adapterRef: 'procurement.review_comparison@1',
  ownerPlugin: 'procurement',
  kind: 'operation',
  contractVersion: 'erp-core.v1',
  title: 'Review comparison',
  description: 'Runs the read-only comparison projection.',
  capabilities: ['execute', 'inspect'],
  scope: 'project',
  readOnly: false
})

function operation() {
  return {
    kind: 'operation' as const,
    ref: operationDescriptor.adapterRef,
    execute: vi.fn(async () => ({ status: 'succeeded' as const, receiptKey: 'receipt-1', outputs: {} })),
    inspect: vi.fn(async () => ({ status: 'succeeded' as const, receiptKey: 'receipt-1', outputs: {} }))
  }
}

describe('ErpXpertRuntimeRegistry', () => {
  async function fixture() {
    const module = await Test.createTestingModule({
      imports: [DiscoveryModule],
      providers: [
        StrategyBus,
        ProjectPipelineRuntimeAdapterRegistry,
        {
          provide: ERP_XPERT_PIPELINE_REGISTRY_TOKEN,
          useExisting: ProjectPipelineRuntimeAdapterRegistry
        },
        ErpXpertRuntimeRegistry
      ]
    }).compile()
    await module.init()
    return {
      module,
      registry: module.get(ErpXpertRuntimeRegistry),
      pipeline: module.get(ProjectPipelineRuntimeAdapterRegistry)
    }
  }

  it('publishes an ERP descriptor snapshot while delegating runtime lookup to the SDK registry', async () => {
    const f = await fixture()
    const adapter = operation()
    f.registry.registerRuntimeAdapter(operationDescriptor, adapter, source('org-a'))

    expect(f.registry.snapshot('2026-12-27T00:00:00.000Z')).toMatchObject({
      schemaVersion: 'erp.registry.v1',
      generatedAt: '2026-12-27T00:00:00.000Z',
      adapters: [operationDescriptor]
    })
    expect(f.registry.resolve(operationDescriptor.adapterRef, actor('org-a'))).toBe(adapter)
    expect(f.registry.isRuntimeAvailable(operationDescriptor.adapterRef, actor('org-b'))).toBe(false)
    expect(adapter.execute).not.toHaveBeenCalled()
    await f.module.close()
  })

  it('keeps descriptor registration idempotent and rejects a conflicting owner contract', async () => {
    const f = await fixture()
    f.registry.registerDescriptor(operationDescriptor, source('org-a'))
    f.registry.registerDescriptor(operationDescriptor, source('org-b'))
    expect(() =>
      f.registry.registerDescriptor(
        erpAdapterDescriptorSchema.parse({ ...operationDescriptor, ownerPlugin: 'finance' }),
        source('org-a', 'finance')
      )
    ).toThrowError(ErpCoreError)
    expect(() => f.registry.require('procurement.missing@1')).toThrowError(ErpCoreError)
    await f.module.close()
  })

  it('rejects a runtime provider whose kind or reference does not match the ERP descriptor', async () => {
    const f = await fixture()
    expect(() =>
      f.registry.registerRuntimeAdapter(operationDescriptor, {
        ...operation(),
        ref: 'procurement.other@1'
      })
    ).toThrowError(/does not match/)
    expect(f.registry.resolveDescriptor(operationDescriptor.adapterRef)).toBeUndefined()
    await f.module.close()
  })

  it('uses the SDK runtime registry scope and source conflict rules for host-created adapters', async () => {
    const f = await fixture()
    const first = operation()
    f.registry.registerRuntimeAdapter(operationDescriptor, first, source('org-a', 'procurement'))
    expect(() =>
      f.registry.registerRuntimeAdapter(operationDescriptor, operation(), source('org-a', 'other-plugin'))
    ).toThrow(/CONFLICT/)
    expect(f.pipeline.resolve('operation', operationDescriptor.adapterRef, actor('org-a'))).toBe(first)
    await f.module.close()
  })

  it('makes repeated runtime registration idempotent within a scope and isolates another scope', async () => {
    const f = await fixture()
    const organizationAdapter = operation()
    const otherOrganizationAdapter = operation()

    f.registry.registerRuntimeAdapter(operationDescriptor, organizationAdapter, source('org-a'))
    expect(() => f.registry.registerRuntimeAdapter(operationDescriptor, organizationAdapter, source('org-a'))).not.toThrow()
    expect(() => f.registry.registerRuntimeAdapter(operationDescriptor, operation(), source('org-a'))).toThrowError(ErpCoreError)

    f.registry.registerRuntimeAdapter(operationDescriptor, otherOrganizationAdapter, source('org-b'))

    expect(f.registry.resolve(operationDescriptor.adapterRef, actor('org-a'))).toBe(organizationAdapter)
    expect(f.registry.resolve(operationDescriptor.adapterRef, actor('org-b'))).toBe(otherOrganizationAdapter)
    await f.module.close()
  })
})
