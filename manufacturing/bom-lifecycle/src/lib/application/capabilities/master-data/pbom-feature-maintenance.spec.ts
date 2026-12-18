import { getSuperBomFeatures } from '../../../domain/super-bom-model'
import { superBomFixture } from '../../../../../scripts/super-bom-import/model-fixture'
import { PbomNodeFeatureEntity } from '../../../infrastructure/entities/pbom-document.entities'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { parseSuperBomModel } from '../../../domain/super-bom-model'
import { PbomFeatureCandidateEntity, PbomFeatureValueEntity, PbomImportRunEntity, PbomNodeEntity, PbomRootEntity, SuperBomVersionEntity } from '../../../infrastructure/entities'
import { addPbomFeature, addPbomFeatureSchema, unusedPbomFeatures, validateManualPbomValue } from './pbom-feature-maintenance'

const id = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
const scope = { tenantId: 'test-tenant', organizationId: 'test-org', userId: 'test-reviewer' }
const definition = (key: string, valueType: 'string' | 'enum' | 'multi_enum' | 'number' | 'boolean') => ({ key, name: key, valueType, requirementCategoryCode: 'auto', options: [{ value: 'EV-A', label: '汽车平台 A' }] })
const model = parseSuperBomModel(superBomFixture({ requirementCategories: [{ code: 'auto', name: '汽车电驱' }], features: [definition('platform', 'enum'), definition('cooling', 'enum'), definition('suppliers', 'multi_enum'), { ...definition('power', 'number'), unit: 'kW' }, definition('heater', 'boolean')], nodes: [], rules: [], featureBindings: [] }))

function fixture(status: SuperBomVersionEntity['status'] = 'published') {
  const ds = new DataSource({ type: 'postgres', driver: {} })
  jest.spyOn(ds.getRepository(PbomNodeFeatureEntity), 'findBy').mockResolvedValue([])
  jest.spyOn(ds.getRepository(PbomFeatureCandidateEntity), 'findBy').mockResolvedValue([])
  const root = Object.assign(new PbomRootEntity(), { id: id(1), rootExternalKey: 'AUTO-MOTOR-001:1', itemNumber: 'AUTO-MOTOR-001', revision: 2, status: 'active', contentHash: 'old-hash', superBomVersionId: id(2), sourceType: 'upload', nodeCount: 1, featureCount: 1 })
  const nodes = [Object.assign(new PbomNodeEntity(), { id: id(3), rootId: root.id, nodeKey: 'root', level: 0, sortIndex: 0, quantity: 1, unit: 'EA', attributes: { automotive: true } })]
  const values = [Object.assign(new PbomFeatureValueEntity(), { id: id(4), rootId: root.id, featureKey: 'platform', normalizedValue: 'EV-A', valueSource: 'upload:feature_sheet' })]
  const findRoot = jest.spyOn(ds.getRepository(PbomRootEntity), 'findOne').mockResolvedValue(root)
  jest.spyOn(ds.getRepository(PbomRootEntity), 'find').mockResolvedValue([root])
  jest.spyOn(ds.getRepository(SuperBomVersionEntity), 'findOne').mockResolvedValue(Object.assign(new SuperBomVersionEntity(), { id: id(2), model, contentHash: 'model-hash', status }))
  jest.spyOn(ds.getRepository(PbomNodeEntity), 'find').mockResolvedValue(nodes)
  jest.spyOn(ds.getRepository(PbomFeatureValueEntity), 'find').mockResolvedValue(values)
  const saveRoots = jest.spyOn(ds.getRepository(PbomRootEntity), 'save').mockImplementation(async input => Object.assign(new PbomRootEntity(), input))
  const saveNodes = jest.spyOn(ds.getRepository(PbomNodeEntity), 'save').mockResolvedValue(new PbomNodeEntity())
  const saveValues = jest.spyOn(ds.getRepository(PbomFeatureValueEntity), 'save').mockResolvedValue(new PbomFeatureValueEntity())
  const saveAudit = jest.spyOn(ds.getRepository(PbomImportRunEntity), 'save').mockResolvedValue(new PbomImportRunEntity())
  return { ds, root, nodes, values, findRoot, saveRoots, saveNodes, saveValues, saveAudit }
}

it('only offers unused fields from the associated model and scopes every lookup', async () => {
  const f = fixture()
  const result = await unusedPbomFeatures(f.ds.manager, scope, f.root.id)
  expect(result.items.map(item => item.key)).toEqual(['cooling', 'suppliers', 'power', 'heater'])
  expect(result.items.find(item => item.key === 'power')?.unit).toBe('kW')
  expect(f.findRoot).toHaveBeenCalledWith({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, id: f.root.id } })
})

it('adds a custom value in a new revision, copies structure and provenance, and preserves the old facts', async () => {
  const f = fixture(), old = JSON.stringify({ nodes: f.nodes, values: f.values })
  const result = await addPbomFeature(f.ds.manager, scope, { rootId: f.root.id, expectedRevision: 2, featureKey: 'cooling', value: 'CUSTOM-COOLING' })
  expect(result.root).toMatchObject({ revision: 3, status: 'active', featureCount: 2, createdById: scope.userId })
  expect(result.root.id).not.toBe(f.root.id)
  expect(result.root.contentHash).not.toBe('old-hash')
  expect(f.root).toMatchObject({ revision: 2, status: 'inactive', contentHash: 'old-hash' })
  expect(JSON.stringify({ nodes: f.nodes, values: f.values })).toBe(old)
  expect(f.saveNodes).toHaveBeenCalledWith([expect.objectContaining({ rootId: result.root.id, nodeKey: 'root', quantity: 1 })])
  expect(f.saveValues).toHaveBeenCalledWith([
    expect.objectContaining({ rootId: result.root.id, featureKey: 'platform', valueSource: 'upload:feature_sheet' }),
    expect.objectContaining({ rootId: result.root.id, featureKey: 'cooling', normalizedValue: 'CUSTOM-COOLING', valueSource: 'manual' })
  ])
  expect(f.saveAudit).toHaveBeenCalledWith(expect.objectContaining({ rootId: result.root.id, sourceSystem: 'manual-feature', sourceRevision: f.root.id, createdById: scope.userId }))
  expect(result.customOption).toBe(true)
  expect(f.findRoot.mock.calls[0][0]?.lock).toEqual({ mode: 'pessimistic_write' })
})

it('allows a bound historical published model after it is superseded, without rebinding the PBOM', async () => {
  const f = fixture('superseded')
  const options = await unusedPbomFeatures(f.ds.manager, scope, f.root.id)
  expect(options.items.map(item => item.key)).toContain('cooling')
  const result = await addPbomFeature(f.ds.manager, scope, { rootId: f.root.id, expectedRevision: 2, featureKey: 'cooling', value: 'EV-A' })
  expect(result.root.superBomVersionId).toBe(id(2))
})

it('rejects a draft model for both available options and writes', async () => {
  const f = fixture('draft')
  await expect(unusedPbomFeatures(f.ds.manager, scope, f.root.id)).rejects.toThrow('不可用')
  await expect(addPbomFeature(f.ds.manager, scope, { rootId: f.root.id, expectedRevision: 2, featureKey: 'cooling', value: 'EV-A' })).rejects.toThrow('不可用')
  expect(f.saveRoots).not.toHaveBeenCalled()
})

it.each([
  { featureKey: 'platform', value: 'EV-A', expectedRevision: 2 },
  { featureKey: 'undefined-field', value: 'x', expectedRevision: 2 },
  { featureKey: 'cooling', value: 'x', expectedRevision: 1 },
  { featureKey: 'suppliers', value: 'EV-A', expectedRevision: 2 }
])('rejects duplicate/undefined/stale/invalid writes before persistence: %j', async input => {
  const f = fixture()
  await expect(addPbomFeature(f.ds.manager, scope, { rootId: f.root.id, ...input })).rejects.toThrow()
  expect(f.saveRoots).not.toHaveBeenCalled(); expect(f.saveValues).not.toHaveBeenCalled()
})

it('rejects an old revision after another addition, and a root outside this scope', async () => {
  const f = fixture(), input = { rootId: f.root.id, expectedRevision: 2, featureKey: 'cooling', value: 'x' }
  await addPbomFeature(f.ds.manager, scope, input)
  await expect(addPbomFeature(f.ds.manager, scope, input)).rejects.toThrow('已变化或已停用')
  f.findRoot.mockResolvedValue(null)
  await expect(addPbomFeature(f.ds.manager, scope, input)).rejects.toThrow('不存在')
})

it('preserves false and zero, canonicalizes options, and stores multi-selects as arrays', () => {
  expect(validateManualPbomValue(getSuperBomFeatures(model)[1], '汽车平台 A')).toEqual({ value: 'EV-A', customOption: false })
  expect(validateManualPbomValue(getSuperBomFeatures(model)[2], ['EV-A', 'CUSTOM', 'EV-A'])).toEqual({ value: ['EV-A', 'CUSTOM'], customOption: true })
  expect(validateManualPbomValue(getSuperBomFeatures(model)[3], 0).value).toBe(0)
  expect(validateManualPbomValue(getSuperBomFeatures(model)[4], false).value).toBe(false)
  expect(addPbomFeatureSchema.safeParse({ rootId: id(1), expectedRevision: 2, featureKey: 'cooling', value: ' ' }).success).toBe(false)
  expect(addPbomFeatureSchema.safeParse({ rootId: id(1), expectedRevision: 2, featureKey: 'power', value: Number.NaN }).success).toBe(false)
})
