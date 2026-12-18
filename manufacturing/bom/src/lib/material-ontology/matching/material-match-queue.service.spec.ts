jest.mock('@xpert-ai/plugin-sdk', () => ({
  __esModule: true,
  MANAGED_QUEUE_SERVICE_TOKEN: 'MANAGED_QUEUE_SERVICE',
  resolveTenantGlobalScopeKey: jest.fn((tenantId?: string) => `tenant:${tenantId}:global`),
  RequestContext: {
    currentTenantId: jest.fn(() => 'tenant-1'),
    getOrganizationId: jest.fn(() => 'org-1'),
    currentUserId: jest.fn(() => 'user-1')
  }
}))

import { MaterialMatchQueueService } from './material-match-queue.service'

describe('MaterialMatchQueueService', () => {
  it('splits a batch into portable idempotent Managed Queue jobs', async () => {
    const queue = {
      getJob: jest.fn(async () => null),
      enqueue: jest.fn(async () => undefined)
    }
    const service = new MaterialMatchQueueService({} as never, queue as never)

    const result = await service.enqueueBatch({ tenantId: 'tenant-1', organizationId: 'org-1' }, [
      {
        purpose: 'technical_substitution',
        queryMaterialId: 'canonical-1',
        technicalBomLineId: 'line-1',
        quantity: 10,
        unitCode: 'PC',
        currency: 'CNY',
        topK: 5
      },
      {
        purpose: 'price_estimation',
        normalizedDraft: { canonicalName: '深沟球轴承 6002ZZ', baseUnitCode: 'PC' },
        technicalBomLineId: 'line-2',
        quantity: 20,
        unitCode: 'PC',
        currency: 'CNY',
        topK: 5
      }
    ])

    expect(result.queuedCount).toBe(2)
    expect(queue.enqueue).toHaveBeenCalledTimes(2)
    expect(queue.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      pluginName: '@xpert-ai/plugin-bom',
      queueName: 'material-ontology',
      jobName: 'match-material-for-quotation',
      scopeKey: 'tenant:tenant-1:global',
      attempts: 3
    }))
    for (const [job] of queue.enqueue.mock.calls) {
      expect(JSON.stringify(job.payload)).not.toMatch(/buffer|base64|filePath|workspacePath/i)
    }
  })

  it('rejects ambiguous selectors and unbounded requests before enqueueing', async () => {
    const queue = { getJob: jest.fn(), enqueue: jest.fn() }
    const service = new MaterialMatchQueueService({} as never, queue as never)

    await expect(service.enqueue({}, {
      purpose: 'material_resolution',
      queryMaterialId: 'canonical-1',
      sourceRecordId: 'source-1'
    })).rejects.toThrow('exactly one query selector')
    await expect(service.enqueue({}, {
      purpose: 'price_estimation',
      normalizedDraft: { canonicalName: 'X', attributes: Array.from({ length: 201 }, (_, index) => ({
        attributeCode: `attribute_${index}`,
        value: { kind: 'text' as const, value: 'x' }
      })) }
    })).rejects.toThrow('attribute count exceeds 200')
    expect(queue.enqueue).not.toHaveBeenCalled()
  })
})

