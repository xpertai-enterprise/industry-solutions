import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { SuperBomFamilyEntity, SuperBomVersionEntity } from '../../infrastructure/entities'
import { MaterialCatalogSnapshotEntity } from '../../infrastructure/entities/material-catalog.entities'
jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import type { EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import type { LifecycleScope } from '../../domain/types'
import { PbomNodeEntity, PbomRootEntity, TechnicalBomLineEntity } from '../../infrastructure/entities'
import { ComponentSubstitutionPolicyEntity } from '../infrastructure/technical-notice.entities'
import { ComponentSubstitutionPolicyService } from './component-substitution-policy.service'

const scope: LifecycleScope = { tenantId: 'tenant-neutral', organizationId: 'org-neutral', userId: 'master-admin' }
const draft = {
  productFamilyKey: 'AUTO_DRIVE_UNIT',
  sourceMaterialNo: 'AUTO-BEARING-001',
  componentRole: 'bearing',
  targetMaterialNo: 'AUTO-BEARING-009',
  targetMaterialName: 'Drive bearing',
  priority: 200,
  autoBindAllowed: true,
  evidence: []
}

describe('ComponentSubstitutionPolicyService', () => {
  it('preflights and publishes a draft, keeps it immutable, then derives a new editable revision', async () => {
    const fixture = createFixture(['AUTO-BEARING-009'])
    const service = fixture.service
    const created = await service.createDraft({ ...draft, scope })
    const preflight = await service.preflight({ id: String(created['id']), scope })
    const published = await service.publish({ id: String(created['id']), expectedRevision: 1, scope })

    expect(preflight).toEqual(expect.objectContaining({ valid: true, blockers: [] }))
    expect(published).toEqual(expect.objectContaining({ status: 'published', publishedById: 'master-admin' }))
    await expect(service.updateDraft({ ...draft, id: String(created['id']), expectedRevision: 1, targetMaterialName: 'Mutated name', scope }))
      .rejects.toEqual(expect.objectContaining({ code: 'substitution_policy_immutable' }))

    const derived = await service.deriveDraft({ id: String(created['id']), scope })
    expect(derived).toEqual(expect.objectContaining({ status: 'draft', revision: 2, derivedFromPolicyId: created['id'] }))
    expect(fixture.policies.find((item) => item.id === created['id'])?.current).toBe(false)
  })

  it('blocks publication when the target is not an active formal material', async () => {
    const materialNos = ['AUTO-BEARING-009']
    const fixture = createFixture(materialNos)
    const created = await fixture.service.createDraft({ ...draft, scope })
    materialNos.splice(0)
    await expect(fixture.service.publish({ id: String(created['id']), expectedRevision: 1, scope }))
      .rejects.toEqual(expect.objectContaining({ code: 'substitution_policy_publish_blocked' }))
  })

  it('blocks same-priority overlapping published rules', async () => {
    const fixture = createFixture(['AUTO-BEARING-009', 'AUTO-BEARING-010'])
    const first = await fixture.service.createDraft({ ...draft, scope, policyKey: 'AUTO-BEARING-RULE-A' })
    await fixture.service.publish({ id: String(first['id']), expectedRevision: 1, scope })
    const second = await fixture.service.createDraft({ ...draft, targetMaterialNo: 'AUTO-BEARING-010', scope, policyKey: 'AUTO-BEARING-RULE-B' })

    await expect(fixture.service.publish({ id: String(second['id']), expectedRevision: 1, scope }))
      .rejects.toEqual(expect.objectContaining({ code: 'substitution_policy_publish_blocked' }))
  })

  it('rejects invalid targets, reversed version ranges and unknown family definitions before saving', async () => {
    const f = createFixture(['AUTO-BEARING-009'])
    await expect(f.service.createDraft({ ...draft, targetMaterialNo: 'MISSING', scope })).rejects.toMatchObject({ code: 'substitution_policy_target_invalid' })
    await expect(f.service.createDraft({ ...draft, superBomVersionFrom: '2.10', superBomVersionTo: '2.0', scope })).rejects.toThrow('起始版本不能大于结束版本')
    await expect(f.service.createDraft({ ...draft, componentRole: 'unlisted', scope })).rejects.toThrow('组件角色')
    expect(f.policies).toHaveLength(0)
  })

  it('uses the formal target name, retains zero priority and clears removed conditions', async () => {
    const f = createFixture(['AUTO-BEARING-009'])
    const created = await f.service.createDraft({ ...draft, priority: 0, scope })
    expect(created).toMatchObject({ targetMaterialName: '正式轴承', priority: 0 })
    const updated = await f.service.updateDraft({ ...draft, sourceMaterialNo: undefined, id: String(created['id']), expectedRevision: 1, scope })
    expect(updated['sourceMaterialNo']).toBeNull()
  })

  it('allows equal-priority rules with disjoint version ranges', async () => {
    const f = createFixture(['AUTO-BEARING-009'])
    for (const version of ['1.0', '2.0']) {
      const created = await f.service.createDraft({ ...draft, superBomVersionFrom: version, superBomVersionTo: version, scope })
      await expect(f.service.publish({ id: String(created['id']), expectedRevision: 1, scope })).resolves.toMatchObject({ status: 'published' })
    }
  })

  it('requires at least one governed source condition', async () => {
    const fixture = createFixture(['AUTO-BEARING-009'])
    await expect(fixture.service.createDraft({
      productFamilyKey: draft.productFamilyKey,
      targetMaterialNo: draft.targetMaterialNo,
      scope
    })).rejects.toBeInstanceOf(DomainRuleViolation)
  })
})

function createFixture(formalMaterialNos: string[]) {
  const policies: ComponentSubstitutionPolicyEntity[] = []
  const policyRepository = {
    create: (value: Partial<ComponentSubstitutionPolicyEntity>) => Object.assign(new ComponentSubstitutionPolicyEntity(), value),
    save: async (value: ComponentSubstitutionPolicyEntity) => {
      if (!value.id) value.id = `policy-${policies.length + 1}`
      const index = policies.findIndex((item) => item.id === value.id)
      if (index >= 0) policies[index] = value
      else policies.push(value)
      return value
    },
    findOne: async ({ where }: { where: Record<string, unknown> }) => policies.find((item) => matches(item, where)) ?? null,
    find: async ({ where }: { where: Record<string, unknown> }) => policies.filter((item) => matches(item, where))
  }
  const manager = {
    getRepository(entity: unknown) {
      if (entity === SuperBomFamilyEntity) return { findOne: async () => ({ id: 'auto-family', code: 'AUTO_DRIVE_UNIT' }) }
      if (entity === SuperBomVersionEntity) return { find: async () => ['1.0', '2.0', '2.10'].map(version => ({ version, model: superBomFixture({ features: [], componentRoles: [{ key: 'bearing', name: '轴承', allowedClassRefs: [] }] }) })) }
      if (entity === MaterialCatalogSnapshotEntity) return { find: async () => [] }
      if (entity === ComponentSubstitutionPolicyEntity) return policyRepository
      if (entity === PbomRootEntity) return {
        find: async () => [{ id: 'active-pbom-root', status: 'active', productFamily: 'AUTO_DRIVE_UNIT' }]
      }
      if (entity === PbomNodeEntity) return {
        find: async ({ where }: { where: Record<string, unknown> }) => (where['itemNumber'] === draft.sourceMaterialNo || formalMaterialNos.includes(String(where['itemNumber'])))
          ? [{ itemNumber: where['itemNumber'], name: '正式轴承', attributes: { role: 'bearing' } }]
          : []
      }
      if (entity === TechnicalBomLineEntity) return { find: async () => [] }
      throw new Error('Unexpected repository')
    }
  } as unknown as EntityManager
  const store = { transaction: async <T>(work: (entityManager: EntityManager) => Promise<T>) => work(manager) }
  return { service: new ComponentSubstitutionPolicyService(store as never), policies }
}

function matches(item: Record<string, unknown>, where: Record<string, unknown>) {
  return Object.entries(where).every(([key, value]) => value === undefined || item[key] === value)
}
