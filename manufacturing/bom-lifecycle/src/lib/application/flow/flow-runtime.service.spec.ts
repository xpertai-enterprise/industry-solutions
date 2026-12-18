jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { ConfigurationProjectionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import { FlowRuntimeService } from './flow-runtime.service'

describe('FlowRuntimeService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }

  it('persists a stable Router decision and advances the route revision only when facts change', async () => {
    const caseEntity = {
      id: '11111111-1111-4111-8111-111111111111',
      flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 3, flowRouteRevision: 0, flowDecisions: {}
    } as LifecycleCaseEntity
    const projection = {
      id: '22222222-2222-4222-8222-222222222222', caseId: caseEntity.id, revision: 1,
      status: 'confirmed', current: true, contentHash: 'projection-hash-1', newMaterialCount: 2
    } as ConfigurationProjectionEntity
    const caseRepository = { findOne: jest.fn(async () => caseEntity), save: jest.fn(async (value) => value) }
    const projectionRepository = { findOne: jest.fn(async () => projection) }
    const manager = {
      getRepository: (entity: Function) => entity === LifecycleCaseEntity ? caseRepository : projectionRepository
    }
    const runtime = new FlowRuntimeService(new FlowTemplateRegistry())

    const [first] = await runtime.reconcile(manager as never, caseEntity.id, scope)
    expect(first).toMatchObject({ routerNodeKey: 'new-material-router', routeRevision: 1, decision: { conditionKey: 'new_material_required' } })
    expect(caseEntity.flowDecisions['new-material-router']?.facts).toMatchObject({ newMaterialCount: 2, projectionContentHash: 'projection-hash-1' })
    expect(await runtime.reconcile(manager as never, caseEntity.id, scope)).toEqual([])

    projection.revision = 2
    projection.contentHash = 'projection-hash-2'
    projection.newMaterialCount = 0
    const [changed] = await runtime.reconcile(manager as never, caseEntity.id, scope)
    expect(changed).toMatchObject({ routeRevision: 2, decision: { conditionKey: 'new_material_not_required' } })
    expect(caseRepository.save).toHaveBeenCalledTimes(2)
  })

  it('invalidates a previously persisted decision when the projection is no longer confirmed', async () => {
    const caseEntity = {
      id: '33333333-3333-4333-8333-333333333333',
      flowTemplateKey: 'technical_notice_bom_change', flowTemplateVersion: 3, flowRouteRevision: 3,
      flowDecisions: { 'new-material-router': {
        routerNodeKey: 'new-material-router', conditionKey: 'new_material_not_required', facts: {}, factsHash: 'old', reason: 'old', decidedAt: '2026-08-25T00:00:00.000Z'
      } }
    } as LifecycleCaseEntity
    const projection = { status: 'draft' } as ConfigurationProjectionEntity
    const caseRepository = { findOne: jest.fn(async () => caseEntity), save: jest.fn(async (value) => value) }
    const manager = { getRepository: (entity: Function) => entity === LifecycleCaseEntity ? caseRepository : { findOne: jest.fn(async () => projection) } }

    await expect(new FlowRuntimeService(new FlowTemplateRegistry()).reconcile(manager as never, caseEntity.id, scope))
      .resolves.toEqual([{ routerNodeKey: 'new-material-router', routeRevision: 4, invalidated: true }])
    expect(caseEntity.flowDecisions).toEqual({})
  })
})
