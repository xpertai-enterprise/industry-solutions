jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { FlowTemplateRegistry } from '../../../domain/flow-template.registry'
import { LifecycleCaseEntity, ProductionReleaseEntity } from '../../../infrastructure/entities'
import { FulfillmentLifecycleService } from './fulfillment-lifecycle.service'

const scope = { tenantId: 'tenant', organizationId: 'org', userId: 'reviewer' }
const command = { caseId: 'case', productionReleaseId: 'release', externalProductionId: 'TEST-ERP-001', expectedRevision: 8, changeSummary: 'Confirm test receipt', idempotencyKey: 'receipt-1', scope }

function setup(version = 4) {
  const entity = Object.assign(new LifecycleCaseEntity(), { id: 'case', caseNo: 'CASE-001', flowTemplateKey: 'full_lifecycle', flowTemplateVersion: version, stage: 'production_release', status: 'draft', revision: 8, productionReleaseId: 'release', blockers: [], versionBundle: {} })
  const release = Object.assign(new ProductionReleaseEntity(), { id: 'release', caseId: 'case', status: 'ready' })
  const save = jest.fn(async (value: unknown) => value)
  const find = jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
    expect(where).toMatchObject({ tenantId: 'tenant', organizationId: 'org', caseId: 'case' })
    return where.id === release.id ? release : null
  })
  const manager = { getRepository: (type: unknown) => ({ save, findOne: type === ProductionReleaseEntity ? find : jest.fn() }) }
  const store = new LifecycleStore({ transaction: (work: (value: unknown) => unknown) => work(manager) } as never, new FlowTemplateRegistry(), {} as never)
  jest.spyOn(store, 'requireCase').mockResolvedValue(entity)
  const replay = jest.spyOn(store, 'replay').mockResolvedValue(undefined)
  const record = jest.spyOn(store, 'record').mockResolvedValue(undefined)
  return { service: new FulfillmentLifecycleService(store), store, entity, release, save, record, replay }
}

it('closes the version 4 Case in the same transaction as the accepted production receipt', async () => {
  const { service, entity, release, record } = setup()
  const receipt = await service.confirmProductionAccepted(command)
  expect(release).toMatchObject({ status: 'accepted', externalProductionId: 'TEST-ERP-001' })
  expect(entity).toMatchObject({ stage: 'closed', status: 'locked', revision: 9, flowTemplateVersion: 4 })
  expect(entity.technicalNoticeId).toBeUndefined()
  expect(receipt).toMatchObject({ aggregateId: 'release', status: 'accepted' })
  expect(record).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ eventType: 'ProductionReleaseAccepted', receipt, idempotencyKey: 'receipt-1', scope }))
})

it('preserves historical version 3 semantics without silently migrating or closing the Case', async () => {
  const { service, entity } = setup(3)
  await service.confirmProductionAccepted(command)
  expect(entity).toMatchObject({ stage: 'production_release', status: 'draft', flowTemplateVersion: 3, revision: 9 })
})

it('returns the original receipt on retry without accepting or closing twice', async () => {
  const { service, entity, replay, record, save } = setup()
  const receipt = await service.confirmProductionAccepted(command)
  replay.mockResolvedValue(receipt)
  save.mockClear(); record.mockClear()
  expect(await service.confirmProductionAccepted(command)).toBe(receipt)
  expect(entity.revision).toBe(9)
  expect(save).not.toHaveBeenCalled()
  expect(record).not.toHaveBeenCalled()
})

it.each([
  ['missing receipt', { externalProductionId: ' ' }],
  ['stale revision', { expectedRevision: 7 }],
  ['wrong release', { productionReleaseId: 'other' }]
])('does not close a Case with %s', async (_reason, input) => {
  const { service, entity, release, save } = setup()
  await expect(service.confirmProductionAccepted({ ...command, ...input })).rejects.toThrow()
  expect(entity.stage).toBe('production_release')
  expect(release.status).toBe('ready')
  expect(save).not.toHaveBeenCalled()
})

it('keeps the historical node read-only while selecting the new production terminal for new Cases', () => {
  const templates = new FlowTemplateRegistry()
  const current = templates.require('full_lifecycle')
  expect(current.version).toBe(4)
  expect(current.nodeKeys).not.toContain('technical-notice')
  expect(current.edges).toContainEqual({ from: 'production-release', to: 'flow-complete' })
  expect(templates.require('full_lifecycle', 3).nodeKeys).toContain('technical-notice')
  expect(templates.node('technical-notice').allowedActionKeys).toEqual([])
})
