jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import type { EntityManager } from 'typeorm'
import type { ProductMasterPort } from '../../domain/ports'
import type { LifecycleScope } from '../../domain/types'
import { PbomNodeEntity, TechnicalBomLineEntity } from '../../infrastructure/entities'
import { ComponentSubstitutionPolicyEntity } from '../infrastructure/technical-notice.entities'
import { NoticeComponentResolutionService } from './notice-component-resolution.service'

const scope: LifecycleScope = { tenantId: 'tenant-neutral', organizationId: 'org-neutral', userId: 'user-neutral' }
const baseInput = {
  caseId: '11111111-1111-4111-8111-111111111111',
  interpretationId: '22222222-2222-4222-8222-222222222222',
  clauseId: 'change-drive-unit',
  productFamilyKey: 'AUTO_DRIVE_UNIT',
  superBomVersion: '2.0.0',
  pbomRootId: '33333333-3333-4333-8333-333333333333',
  pbomContentHash: 'pbom-neutral-hash',
  evidence: [],
  scope
}

describe('NoticeComponentResolutionService', () => {
  it('binds an exact active formal material number', async () => {
    const service = new NoticeComponentResolutionService(productMaster([
      { materialNo: 'AUTO-FAN-002', materialName: 'High efficiency fan', active: true }
    ]))

    const result = await service.resolveReplacement(manager(), {
      ...baseInput,
      intent: { materialNumber: 'AUTO-FAN-002' }
    })

    expect(result).toEqual(expect.objectContaining({
      status: 'resolved',
      matchMethod: 'formal_material_number_exact',
      material: expect.objectContaining({ materialNo: 'AUTO-FAN-002' })
    }))
  })

  it('binds one exact controlled alias but never semantic suggestions', async () => {
    const service = new NoticeComponentResolutionService(productMaster([
      { materialNo: 'AUTO-SEAL-020', materialName: 'Drive shaft seal', aliases: ['SHAFT-SEAL-B'], active: true },
      { materialNo: 'AUTO-SEAL-021', materialName: 'Drive shaft seal premium', active: true }
    ]))
    const alias = await service.resolveReplacement(manager(), {
      ...baseInput,
      intent: { materialName: 'SHAFT-SEAL-B' }
    })
    const suggestion = await service.resolveReplacement(manager(), {
      ...baseInput,
      intent: { materialName: 'Drive shaft seal' }
    })

    expect(alias).toEqual(expect.objectContaining({ status: 'resolved', matchMethod: 'controlled_alias_exact' }))
    expect(suggestion.status).toBe('not_found')
    expect(suggestion.material).toBeUndefined()
    expect(suggestion.candidates.length).toBeGreaterThan(0)
  })

  it('uses a unique published auto-bind rule and blocks a same-priority tie', async () => {
    const target = { materialNo: 'AUTO-BEARING-009', materialName: 'Drive bearing', active: true }
    const one = policy('policy-one', 200, 'AUTO-BEARING-009')
    const unique = await new NoticeComponentResolutionService(productMaster([target])).resolveReplacement(manager([one]), {
      ...baseInput,
      intent: { materialName: 'governed bearing replacement' },
      sourceMaterialNo: 'AUTO-BEARING-001',
      componentRole: 'bearing'
    })
    const tied = await new NoticeComponentResolutionService(productMaster([target, { materialNo: 'AUTO-BEARING-010', active: true }])).resolveReplacement(
      manager([one, policy('policy-two', 200, 'AUTO-BEARING-010')]),
      {
        ...baseInput,
        intent: { materialName: 'governed bearing replacement' },
        sourceMaterialNo: 'AUTO-BEARING-001',
        componentRole: 'bearing'
      }
    )

    expect(unique).toEqual(expect.objectContaining({ status: 'resolved', matchMethod: 'published_substitution_policy', selectedPolicyId: 'policy-one' }))
    expect(tied).toEqual(expect.objectContaining({ status: 'ambiguous', conflictCode: 'substitution_policy_tie' }))
  })

  it('blocks when the formal material master is unavailable and no governed exact target exists', async () => {
    const unavailable: ProductMasterPort = {
      ...productMaster([]),
      findMaterial: jest.fn(async () => { throw new Error('material service unavailable') })
    }
    const result = await new NoticeComponentResolutionService(unavailable).resolveReplacement(manager(), {
      ...baseInput,
      intent: { materialNumber: 'AUTO-UNKNOWN-999' }
    })

    expect(result).toEqual(expect.objectContaining({ status: 'master_data_unavailable', conflictCode: 'material_master_unavailable' }))
  })
})

function productMaster(materials: Record<string, unknown>[]): ProductMasterPort {
  return {
    configuration: () => ({ configured: true, mode: 'external' }),
    findMaterial: jest.fn(async () => materials),
    submitMaterialRequest: jest.fn(),
    getMaterialRequest: jest.fn()
  } as ProductMasterPort
}

function manager(policies: ComponentSubstitutionPolicyEntity[] = []) {
  return {
    getRepository(entity: unknown) {
      if (entity === PbomNodeEntity) return { find: jest.fn(async () => []) }
      if (entity === TechnicalBomLineEntity) return { find: jest.fn(async () => []) }
      if (entity === ComponentSubstitutionPolicyEntity) return { find: jest.fn(async () => policies) }
      throw new Error('Unexpected repository')
    }
  } as unknown as EntityManager
}

function policy(id: string, priority: number, targetMaterialNo: string) {
  return Object.assign(new ComponentSubstitutionPolicyEntity(), {
    id,
    status: 'published',
    current: true,
    productFamilyKey: 'AUTO_DRIVE_UNIT',
    sourceMaterialNo: 'AUTO-BEARING-001',
    componentRole: 'bearing',
    targetMaterialNo,
    priority,
    autoBindAllowed: true,
    featureConditions: {},
    revision: 1,
    contentHash: `hash-${id}`
  })
}
