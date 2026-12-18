jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource } from 'typeorm'
import { scopedColumns } from '../../core/scope'
import { emptySuperBomModel, parseSuperBomModel } from '../../../domain/super-bom-model'
import { PbomRootEntity, PbomNodeEntity, PbomFeatureValueEntity, PbomNodeFeatureEntity, PbomFeatureCandidateEntity, PbomImportRunEntity, SuperBomVersionEntity, SuperBomFamilyEntity } from '../../../infrastructure/entities'
import { importPbomObjectData, importPbomObjectDataSchema, pbomObjectBatchSchema } from './pbom-object-batch'
import { exportPbomObjectPackage, type pbomObjectPackageSchema } from './pbom-object-exchange'
import type { z } from 'zod/v3'

const binding = { versionId: randomUUID(), contentHash: 'automotive-model' }
function pack(index: number): z.infer<typeof pbomObjectPackageSchema> {
  return { format: 'pbom-object-features', schemaVersion: 2, binding,
    root: { rootExternalKey: `AUTO-MOTOR-${index}`, itemNumber: `AUTO-MOTOR-${index}`, name: `汽车电动机 ${index}`, version: '1', productFamily: 'AUTO', sourceType: 'upload', sourceSystem: 'workbook', sourceFileName: `汽车电动机${index}.xlsx` },
    nodes: [{ nodeKey: 'root', level: 0, sortIndex: 0, itemNumber: `AUTO-MOTOR-${index}`, name: '汽车电动机', quantity: 1, unit: 'EA', attributes: {} },
      { nodeKey: 'shaft', parentNodeKey: 'root', level: 1, sortIndex: 1, itemNumber: 'AUTO-SHAFT', name: '汽车电机轴', quantity: index + 1, unit: 'EA', attributes: {}, material: '钢' }],
    features: [{ featureKey: 'power', featureName: '额定功率', value: index * 10, unit: 'kW', valueSource: 'imported', evidence: { sourceFileName: `汽车电动机${index}.xlsx`, row: 2 } }], candidates: [] }
}
const batch = () => ({ format: 'pbom-object-features-batch' as const, schemaVersion: 1 as const, packages: [1, 2, 3, 4].map(pack) })

describe('PBOM package batch contract', () => {
  it('accepts the existing single-product contract and the four-product wrapper', () => {
    expect(importPbomObjectDataSchema.parse({ requestId: randomUUID(), package: pack(1) }).package.format).toBe('pbom-object-features')
    expect(pbomObjectBatchSchema.parse(batch()).packages).toHaveLength(4)
  })
  it('rejects empty, duplicate-identity and unsupported packages', () => {
    expect(() => pbomObjectBatchSchema.parse({ ...batch(), packages: [] })).toThrow()
    expect(() => pbomObjectBatchSchema.parse({ ...batch(), packages: [pack(1), pack(1)] })).toThrow('重复 PBOM')
    expect(() => pbomObjectBatchSchema.parse({ ...batch(), schemaVersion: 2 })).toThrow()
    expect(() => pbomObjectBatchSchema.parse({ ...batch(), packages: [{ ...pack(1), schemaVersion: 1 }] })).toThrow()
  })
  it('applies the node budget to the whole batch', () => {
    const a = pack(1), b = pack(2)
    a.nodes = Array.from({ length: 20000 }, (_, i) => ({ ...a.nodes[0], nodeKey: `a${i}` }))
    b.nodes = Array.from({ length: 20001 }, (_, i) => ({ ...b.nodes[0], nodeKey: `b${i}` }))
    expect(() => pbomObjectBatchSchema.parse({ ...batch(), packages: [a, b] })).toThrow('nodes 总数不能超过 40000')
  })
})

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('PBOM package batch PostgreSQL transactions', () => {
  const schema = `pbom_batch_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(), xpertId: randomUUID() }
  const entities = [PbomRootEntity, PbomNodeEntity, PbomFeatureValueEntity, PbomNodeFeatureEntity, PbomFeatureCandidateEntity, PbomImportRunEntity, SuperBomVersionEntity, SuperBomFamilyEntity]
  let db: DataSource, control: DataSource
  beforeAll(async () => {
    control = await new DataSource({ type: 'postgres', url }).initialize()
    await control.query(`CREATE SCHEMA "${schema}"`)
    db = await new DataSource({ type: 'postgres', url, schema, entities, synchronize: true }).initialize()
    const family = await db.getRepository(SuperBomFamilyEntity).save({ ...scopedColumns(scope), code: 'AUTO', name: '汽车电机', status: 'active' })
    const model = emptySuperBomModel()
    model.requirementCategories = [{ code: 'motor', name: '汽车电机', position: 0, evidenceIds: [] }]
    model.featureDefinitions = [{ key: 'power', revision: 1, name: '额定功率', categoryKey: 'motor', requirementCategoryCode: 'motor', valueType: 'number', unit: 'kW', purposes: ['selection_constraint'], aliases: [], options: [], optionValidation: 'block', position: 0, evidenceIds: [] }]
    model.featureAssignments = [{ key: 'power', definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: false, evidenceIds: [], matchPolicy: { mode: 'exact', weight: 1, requiredForMatch: false, missingPolicy: 'ignore' } }]
    await db.getRepository(SuperBomVersionEntity).save({ ...scopedColumns(scope), id: binding.versionId, familyId: family.id, version: '1', status: 'published', revision: 1, model: parseSuperBomModel(model), contentHash: binding.contentHash })
  }, 30000)
  afterAll(async () => {
    if (db?.isInitialized) await db.destroy()
    if (control?.isInitialized) { await control.query(`DROP SCHEMA "${schema}" CASCADE`); await control.destroy() }
  })
  beforeEach(async () => { for (const entity of entities.slice(0, 6)) await db.getRepository(entity).clear() })
  const submit = (input: z.infer<typeof importPbomObjectDataSchema>) => db.transaction(m => importPbomObjectData(m, scope, input))
  const newBatch = () => ({ requestId: randomUUID(), package: batch() })
  const roots = () => db.getRepository(PbomRootEntity).find({ order: { rootExternalKey: 'ASC', revision: 'ASC' } })

  it('imports four independent products and round-trips structure, values and provenance', async () => {
    const input = newBatch(), result = await submit(input)
    expect(result.replayed).toBe(false)
    if (!('roots' in result)) throw Error('Batch result required')
    expect(result.roots).toHaveLength(4)
    expect(await db.getRepository(PbomNodeEntity).count()).toBe(8)
    expect(await db.getRepository(PbomFeatureValueEntity).count()).toBe(4)
    for (const [index, root] of result.roots.entries()) {
      expect(root).toMatchObject({ rootExternalKey: input.package.packages[index].root.rootExternalKey, revision: 1, importBatchId: input.requestId })
      const exported = await exportPbomObjectPackage(db.manager, scope, root.id)
      expect(exported.binding).toEqual(binding)
      expect(exported.root).toMatchObject(input.package.packages[index].root)
      expect(exported.nodes).toEqual(input.package.packages[index].nodes)
      expect(exported.features).toEqual(input.package.packages[index].features)
    }
  })
  it('replays concurrent identical submissions and rejects changes under the same request ID', async () => {
    const input = newBatch()
    const results = await Promise.all([submit(input), submit(input)])
    expect(results.map(r => r.replayed).sort()).toEqual([false, true])
    expect(results[0]).toMatchObject({ roots: (results[1] as { roots: PbomRootEntity[] }).roots.map(root => ({ id: root.id })) })
    expect(await roots()).toHaveLength(4)
    for (const change of [(p: typeof input.package) => { p.packages[0].features[0].value = 99 }, (p: typeof input.package) => { p.packages.push(pack(5)) }]) {
      const modified = structuredClone(input); change(modified.package)
      await expect(submit(modified)).rejects.toThrow('请求标识已被使用')
    }
    expect(await roots()).toHaveLength(4)
  })
  it('rolls back earlier products and history changes when a later product is invalid', async () => {
    const initial = await submit({ requestId: randomUUID(), package: pack(1) })
    if (!('root' in initial)) throw Error('Single result required')
    const input = newBatch(); input.package.packages[1].features[0].unit = 'W'
    await expect(submit(input)).rejects.toThrow('第 2 个产品')
    expect(await roots()).toEqual([initial.root])
    expect(await db.getRepository(PbomNodeEntity).count()).toBe(2)
    expect(await db.getRepository(PbomImportRunEntity).count()).toBe(1)
  })
  it('rolls back all product rows if saving the final receipt fails', async () => {
    await db.query(`CREATE FUNCTION "${schema}".reject_batch_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."sourceSystem" = 'object-feature-batch' THEN RAISE EXCEPTION 'batch receipt failed'; END IF; RETURN NEW; END $$`)
    await db.query(`CREATE TRIGGER reject_batch_receipt BEFORE INSERT ON "${schema}".plugin_bom_lifecycle_pbom_import_run FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_batch_receipt()`)
    try { await expect(submit(newBatch())).rejects.toThrow('batch receipt failed') }
    finally { await db.query(`DROP TRIGGER reject_batch_receipt ON "${schema}".plugin_bom_lifecycle_pbom_import_run`) }
    expect(await roots()).toHaveLength(0)
    expect(await db.getRepository(PbomNodeEntity).count()).toBe(0)
    expect(await db.getRepository(PbomImportRunEntity).count()).toBe(0)
  })
  it('rejects model hash drift and cross-organization bindings without saving', async () => {
    const input = newBatch(); input.package.packages[3].binding = { ...binding, contentHash: 'changed' }
    await expect(submit(input)).rejects.toThrow('第 4 个产品')
    expect(await roots()).toHaveLength(0)
    await expect(db.transaction(m => importPbomObjectData(m, { ...scope, organizationId: randomUUID() }, newBatch()))).rejects.toThrow('版本或哈希不一致')
    expect(await roots()).toHaveLength(0)
  })
  it('serializes overlapping batches in opposite orders and retains one current revision per product', async () => {
    const a = newBatch(), b = newBatch(); b.package.packages.reverse()
    await Promise.all([submit(a), submit(b)])
    const saved = await roots()
    expect(saved).toHaveLength(8)
    expect(saved.filter(root => root.status === 'active')).toHaveLength(4)
    for (const index of [1, 2, 3, 4]) expect(saved.filter(root => root.rootExternalKey === `AUTO-MOTOR-${index}`).map(root => root.revision)).toEqual([1, 2])
  })
  it('preserves single-package responses and retry behavior', async () => {
    const input = { requestId: randomUUID(), package: pack(1) }
    const first = await submit(input), again = await submit(input)
    expect(first).toMatchObject({ root: { id: input.requestId, revision: 1 }, replayed: false })
    expect(again).toMatchObject({ root: { id: input.requestId }, replayed: true })
    expect(await roots()).toHaveLength(1)
    await expect(submit({ requestId: input.requestId, package: batch() })).rejects.toThrow('请求标识已被使用')
  })
})
