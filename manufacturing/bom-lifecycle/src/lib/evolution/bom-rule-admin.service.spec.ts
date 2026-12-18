jest.mock('@xpert-ai/plugin-sdk', () => ({
  EvolutionBaselineRuntimeCapability: { key: 'evolution-baseline' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: 'runtime-capabilities'
}))
import { BomRuleAdminService } from './bom-rule-admin.service'

const scope = { tenantId: 'tenant-auto', organizationId: 'organization-auto', userId: 'user-auto' }
const hash = 'a'.repeat(64)
const baseline = { version: { versionId: 'version-auto', sequence: 1, artifact: { hash } },
  pointer: { revision: 1, updatedAt: '2026-12-03T00:00:00Z' }, contentJson: '{}' }

function fixture(initial: Record<string, string> = {}, failedTarget?: string) {
  const states = new Map(Object.entries(initial))
  const api = {
    inspect: jest.fn(async ({ targetId }: { targetId: string }) => {
      const status = states.get(targetId) ?? 'missing'
      return { targetId, status, canManage: status !== 'denied', preview: { hash, contentJson: '{}', ready: status !== 'blocked', issues: [] },
        current: ['current', 'update_available', 'managed_release'].includes(status) ? baseline : null }
    }),
    publish: jest.fn(async ({ targetId }: { targetId: string }) => {
      if (targetId === failedTarget) throw new Error('Publish unavailable')
      states.set(targetId, 'current')
      return { targetId, revision: 1, activeVersionId: 'version-auto' }
    })
  }
  return { service: new BomRuleAdminService({ require: () => api } as never), api, states }
}

it('initializes only requested missing rules once, retaining manual updates and evolution versions', async () => {
  const { service, api } = fixture({ 'bom.normalization_policy': 'update_available', 'bom.feature_binding': 'managed_release' })
  await service.ensureMissing(scope)
  await service.ensureMissing(scope)
  expect(api.publish.mock.calls.map(([input]) => input.targetId)).toEqual(['bom.pbom_matching_policy', 'bom.ocr_routing_policy'])
  expect(api.publish).toHaveBeenCalledWith(expect.objectContaining({ mode: 'initialize', expectedRevision: 0, expectedHash: hash }))
})

it('reports partial failure and continues independent rules without fabricating feature bindings', async () => {
  const { service, api } = fixture({ 'bom.feature_binding': 'blocked' }, 'bom.normalization_policy')
  const statuses = await service.ensureMissing(scope)
  expect(statuses.find(item => item.targetId === 'bom.feature_binding')).toMatchObject({ status: 'blocked', current: null })
  expect(statuses.find(item => item.targetId === 'bom.normalization_policy')?.initializationError).toBe('Publish unavailable')
  expect(statuses.find(item => item.targetId === 'bom.pbom_matching_policy')?.status).toBe('current')
  expect(api.publish.mock.calls.map(([input]) => input.targetId)).not.toContain('bom.feature_binding')
})

it('never publishes without management permission or for an unrelated target', async () => {
  const { service, api } = fixture({ 'bom.normalization_policy': 'denied' })
  await service.ensureMissing(scope, ['bom.normalization_policy', 'unrelated.target'])
  expect(api.publish).not.toHaveBeenCalled()
  expect(api.inspect).toHaveBeenCalledTimes(1)
})

it('treats another successful initializer as ready after a publication conflict', async () => {
  const { service, api, states } = fixture()
  api.publish.mockImplementation(async ({ targetId }) => {
    states.set(targetId, 'current')
    throw new Error('Revision conflict')
  })
  expect(await service.ensureMissing(scope, ['bom.pbom_matching_policy'])).toEqual([
    expect.objectContaining({ status: 'current', current: expect.objectContaining({ revision: 1 }) })
  ])
})

it('reports an unavailable initialization capability without failing a completed master-data publication', async () => {
  const service = new BomRuleAdminService({ require: () => { throw new Error('Capability unavailable') } } as never)
  expect(await service.ensureMissing(scope, ['bom.feature_binding'])).toEqual([
    expect.objectContaining({ targetId: 'bom.feature_binding', status: 'blocked', current: null, initializationError: 'Capability unavailable' })
  ])
})
