import { superBomFixture } from '../../../../../scripts/super-bom-import/model-fixture'
import { SuperBomFamilyEntity } from '../../../infrastructure/entities/master-data.entities'
jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { SuperBomService } from './super-bom.service'

const familyId = '11111111-1111-4111-8111-111111111111'
const versionId = '22222222-2222-4222-8222-222222222222'

describe('SuperBomService incremental draft maintenance', () => {
  function fixture(model: Record<string, unknown> = emptyModel(), history: Array<{ id: string; version: string; status: string }> = []) {
    const family = { id: familyId, code: 'MOTOR_PLATFORM', name: '通用电机平台', status: 'active' }
    const version = { id: versionId, familyId, version: '1.0.0', status: 'draft', revision: 1, model }
    const familyRepository = {
      findOne: jest.fn(async () => family),
      save: jest.fn(async (value) => value),
      update: jest.fn(async () => undefined)
    }
    const versionRepository = {
      findOne: jest.fn(async () => version),
      save: jest.fn(async (value) => value),
      delete: jest.fn(async () => undefined),
      manager: {
        transaction: jest.fn(async (handler: (manager: { getRepository: () => unknown }) => Promise<unknown>) => handler({
          getRepository: (target: unknown) => ({ find: jest.fn(async () => [version, ...history]), findOne: jest.fn(async () => target === SuperBomFamilyEntity ? family : version), findOneByOrFail: jest.fn(async () => version), findOneOrFail: jest.fn(async () => target === SuperBomFamilyEntity ? family : version), update: jest.fn(async () => undefined), save: jest.fn(async (value) => value) })
        }))
      }
    }
    return { service: new SuperBomService(familyRepository as never, versionRepository as never), version }
  }

  it('blocks the legacy publication tool for an Evolution-owned draft', async () => {
    const { service, version } = fixture()
    Object.assign(version, { evolutionRequestId: 'request-001' })
    await expect(service.publish({}, versionId, 1)).rejects.toThrow('reviewed resource')
    expect(version.status).toBe('draft')
  })

  it('rechecks the highest released version before changing the active version', async () => {
    const evidence = { id: 'ev-auto', sourceType: 'human', evidenceText: '汽车驱动总成定义', sourceBlockIds: [] }
    const { service, version } = fixture(superBomFixture({
      requirementCategories: [{ code: 'configuration', name: '配置', position: 0, evidenceIds: [] }],
      features: [{ revision: 1, categoryKey: 'configuration', purposes: ['display'], definitionRef: 'platform', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', key: 'platform', name: '平台', requirementCategoryCode: 'configuration', valueType: 'string', required: true, options: [], position: 0, evidenceIds: [evidence.id] }], sourceEvidence: [evidence],
      nodes: [{ nodeKey: 'ROOT', nodeType: 'assembly', description: '驱动总成', quantity: 1, unit: 'PC', baseIncluded: true, position: 0, metadata: {}, evidenceIds: [evidence.id] }]
    }), [{ id: 'released', version: '2.2', status: 'superseded' }])
    version.version = '2.1'
    await expect(service.publish({}, versionId, 1)).rejects.toThrow('历史最高已发布版本 2.2')
    expect(version.status).toBe('draft')
  })

  it('upserts one category idempotently and increments the optimistic revision', async () => {
    const { service, version } = fixture()
    const first = await service.upsertCategory({}, {
      versionId, expectedRevision: 1, changeSummary: '新增产品分类',
      category: { code: 'product_configuration', name: '产品与配置', position: 100, evidenceIds: [] }
    })
    const second = await service.upsertCategory({}, {
      versionId, expectedRevision: 2, changeSummary: '修订产品分类名称',
      category: { code: 'product_configuration', name: '产品配置', position: 100, evidenceIds: [] }
    })
    expect(first.revision).toBe(2)
    expect(second.revision).toBe(3)
    expect((version.model as { requirementCategories: unknown[] }).requirementCategories).toHaveLength(1)
  })

  it('rejects stale revisions and writes to published versions', async () => {
    const { service, version } = fixture()
    version.revision = 3
    await expect(service.upsertCategory({}, {
      versionId, expectedRevision: 2, changeSummary: '过期修改',
      category: { code: 'configuration', name: '配置', position: 0, evidenceIds: [] }
    })).rejects.toThrow('版本冲突')
    version.status = 'published'
    await expect(service.upsertCategory({}, {
      versionId, expectedRevision: 3, changeSummary: '修改已发布版本',
      category: { code: 'configuration', name: '配置', position: 0, evidenceIds: [] }
    })).rejects.toThrow('仅草稿版本允许修改')
  })

  it('blocks publication when a critical Feature or node lacks evidence', async () => {
    const { service } = fixture(superBomFixture({
      sourceEvidence: [],
      requirementCategories: [{ code: 'configuration', name: '产品配置', position: 0, evidenceIds: [] }],
      features: [{revision: 1, categoryKey: 'configuration', purposes: ['display'], definitionRef: 'platform', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'platform', name: '平台', requirementCategoryCode: 'configuration', valueType: 'string', required: true, options: [], position: 0, evidenceIds: [] }],
      featureBindings: [],
      nodes: [{ nodeKey: 'ROOT', nodeType: 'assembly', description: '总成', quantity: 1, unit: 'PC', baseIncluded: true, position: 0, metadata: {}, evidenceIds: [] }],
      rules: []
    }))
    await expect(service.publish({}, versionId, 1)).rejects.toThrow('缺少有效来源证据')
  })

  it('publishes a fully evidenced draft while leaving category evidence as a warning', async () => {
    const evidence = { id: 'evidence-1', sourceType: 'human', evidenceText: '经产品工程师确认的平台定义', sourceBlockIds: [] }
    const { service, version } = fixture(superBomFixture({
      sourceEvidence: [evidence],
      requirementCategories: [{ code: 'configuration', name: '产品配置', position: 0, evidenceIds: [] }],
      features: [{revision: 1, categoryKey: 'configuration', purposes: ['display'], definitionRef: 'platform', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'platform', name: '平台', requirementCategoryCode: 'configuration', valueType: 'string', required: true, options: [], position: 0, evidenceIds: [evidence.id] }],
      featureBindings: [],
      nodes: [{ nodeKey: 'ROOT', nodeType: 'assembly', description: '总成', quantity: 1, unit: 'PC', baseIncluded: true, position: 0, metadata: {}, evidenceIds: [evidence.id] }],
      rules: []
    }))
    const result = await service.publish({}, versionId, 1)
    expect(version.status).toBe('published')
    expect(result.version.contentHash).toMatch(/^[a-f0-9]{64}$/)
  })
})

function emptyModel() {
  return superBomFixture({ sourceEvidence: [], requirementCategories: [], features: [], featureBindings: [], nodes: [], rules: [] })
}

describe('Super BOM cascader management',()=>{
  function fixture(){
    const family={id:familyId,code:'AUTO',name:'汽车驱动电机',status:'active'},version={id:versionId,familyId,version:'2.0',status:'draft',revision:4,model:emptyModel()}
    const versions={find:jest.fn(async()=>[version]),findOneOrFail:jest.fn(async()=>version),findOne:jest.fn(async(args:{where:{id?:string;version?:string}})=>args.where.id===versionId||args.where.version===version.version?version:null),save:jest.fn(async(v:unknown)=>v),count:jest.fn(async()=>0),delete:jest.fn(async()=>({affected:1}))}
    const families={findOneOrFail:jest.fn(async()=>family),findOne:jest.fn(async()=>family),delete:jest.fn(async()=>({affected:1}))}
    const referenced={count:jest.fn(async()=>0)}
    const manager={transaction:async(fn:(manager:unknown)=>unknown)=>fn(manager),getRepository:(entity:unknown)=>entity===SuperBomFamilyEntity?families:entity===require('../../../infrastructure/entities/master-data.entities').SuperBomVersionEntity?versions:referenced}
    const service=new SuperBomService({...families,manager} as never,{...versions,manager} as never)
    return {service,family,version,versions,families,referenced}
  }
  it('renames a draft with optimistic revision and scoped locked lookup',async()=>{const f=fixture();await f.service.renameDraft({tenantId:'tenant',organizationId:'org'},versionId,'2.1',4);expect(f.version.version).toBe('2.1');expect(f.version.revision).toBe(5);expect(f.versions.findOneOrFail).toHaveBeenCalledWith(expect.objectContaining({where:{tenantId:'tenant',organizationId:'org',id:versionId},lock:{mode:'pessimistic_write'}}));await expect(f.service.renameDraft({},versionId,'2.2',4)).rejects.toThrow('版本冲突')})
  it('protects published versions and referenced drafts from rename/delete',async()=>{const f=fixture();f.version.status='published';await expect(f.service.renameDraft({},versionId,'2.1',4)).rejects.toThrow('仅草稿');await expect(f.service.deleteDraft({},versionId,4)).rejects.toThrow('仅草稿');f.version.status='draft';f.versions.count.mockResolvedValue(1);await expect(f.service.deleteDraft({},versionId,4)).rejects.toThrow('修订引用');expect(f.versions.delete).not.toHaveBeenCalled()})
  it('deletes only unreferenced empty families and independent drafts',async()=>{const f=fixture();await f.service.deleteFamily({},familyId);expect(f.families.delete).toHaveBeenCalled();await f.service.deleteDraft({},versionId,4);expect(f.versions.delete).toHaveBeenCalled();f.versions.count.mockResolvedValue(1);await expect(f.service.deleteFamily({},familyId)).rejects.toThrow('仅空产品族');f.versions.count.mockResolvedValue(0);f.referenced.count.mockResolvedValue(1);await expect(f.service.deleteFamily({},familyId)).rejects.toThrow('仅空产品族')})
})


describe('evolution draft review origin', () => {
  it('resolves a linked request only within the version family, draft and tenant scope', async () => {
    const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto' }
    const version = { id: versionId, familyId, model: emptyModel(), evolutionRequestId: 'request-auto' }
    const findOneBy = jest.fn(async () => ({ platformChangeId: 'change-auto' }))
    const getRepository = jest.fn(() => ({ findOneBy }))
    const service = new SuperBomService({ findOne: async () => ({ id: familyId }) } as never,
      { findOne: async () => version, manager: { getRepository } } as never)
    const result = await service.getVersion(scope, versionId)
    expect(findOneBy).toHaveBeenCalledWith({ ...scope, id: 'request-auto', familyId, draftVersionId: versionId })
    expect(result.version).toMatchObject({ evolutionRequestId: 'request-auto', evolutionChangeId: 'change-auto' })
  })
  it('keeps normal versions independent of the evolution request store', async () => {
    const getRepository = jest.fn()
    const service = new SuperBomService({ findOne: async () => ({ id: familyId }) } as never,
      { findOne: async () => ({ id: versionId, familyId, model: emptyModel() }), manager: { getRepository } } as never)
    expect((await service.getVersion({}, versionId)).version.evolutionChangeId).toBeNull()
    expect(getRepository).not.toHaveBeenCalled()
  })
})

describe('Super BOM allocated draft creation', () => {
  it('allocates under the family lock and skips numbers taken by earlier drafts', async () => {
    const family = { id: familyId, code: 'AUTO', name: '汽车驱动总成', status: 'active' }
    const rows: Array<Record<string, any>> = [{ id: 'published', familyId, version: '2.2', status: 'published' }]
    const families = { findOne: jest.fn(async () => family), findOneOrFail: jest.fn(async () => family) }
    const versions = { find: jest.fn(async () => rows), findOne: jest.fn(async ({ where }) => rows.find(r => r.id === where.id)),
      create: (value: unknown) => value, save: jest.fn(async (value) => { const row = { ...value, id: `draft-${rows.length}` }; rows.push(row); return row }) }
    const manager = { transaction: async (fn: (m: unknown) => unknown) => fn(manager), getRepository: (entity: unknown) => entity === SuperBomFamilyEntity ? families : versions }
    const service = new SuperBomService({ ...families, manager } as never, { ...versions, manager } as never)
    await service.createDraft({}, { familyId, upgrade: 'minor' })
    await service.createDraft({}, { familyId, upgrade: 'minor' })
    expect(rows.slice(1).map(r => r.version)).toEqual(['2.3', '2.4'])
    expect(families.findOneOrFail).toHaveBeenCalledWith(expect.objectContaining({ lock: { mode: 'pessimistic_write' } }))
    expect(families.findOneOrFail.mock.invocationCallOrder[0]).toBeLessThan(versions.find.mock.invocationCallOrder[0])
  })
})
