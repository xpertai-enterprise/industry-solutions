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
  it('accepts the existing single-product contract, targetSuperBomVersionId, and the four-product wrapper', () => {
    const targetSuperBomVersionId = randomUUID()
    expect(importPbomObjectDataSchema.parse({ requestId: randomUUID(), package: pack(1) }).package.format).toBe('pbom-object-features')
    expect(importPbomObjectDataSchema.parse({ requestId: randomUUID(), targetSuperBomVersionId, package: batch() }).targetSuperBomVersionId).toBe(targetSuperBomVersionId)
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

describe('PBOM package target Super BOM rebinding (unit)', () => {
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(), xpertId: randomUUID() }

  function createTargetVersion(status: 'published' | 'draft' = 'published') {
    const model = emptySuperBomModel()
    model.requirementCategories = [{ code: 'motor', name: '汽车电机', position: 0, evidenceIds: [] }]
    model.featureDefinitions = [
      { key: 'power', revision: 1, name: '额定功率', categoryKey: 'motor', requirementCategoryCode: 'motor', valueType: 'number', unit: 'kW', purposes: ['selection_constraint'], aliases: [], options: [], optionValidation: 'block', position: 0, evidenceIds: [] },
      { key: 'extra_note', revision: 1, name: '补充说明', categoryKey: 'motor', requirementCategoryCode: 'motor', valueType: 'string', purposes: ['display'], aliases: [], options: [], optionValidation: 'warn', position: 1, evidenceIds: [] }
    ]
    model.featureAssignments = [
      { key: 'power', definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: false, evidenceIds: [], matchPolicy: { mode: 'exact', weight: 1, requiredForMatch: false, missingPolicy: 'ignore' } },
      { key: 'extra_note', definitionRef: 'extra_note', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: false, evidenceIds: [], matchPolicy: { mode: 'exact', weight: 1, requiredForMatch: false, missingPolicy: 'ignore' } }
    ]
    return {
      ...scopedColumns(scope),
      id: randomUUID(),
      familyId: randomUUID(),
      version: '2.0',
      status,
      revision: 1,
      model: parseSuperBomModel(model),
      contentHash: 'evolved-super-bom-hash'
    }
  }

  function createMockManager(versions: Array<ReturnType<typeof createTargetVersion>>) {
    const savedRoots: Record<string, unknown>[] = []
    const savedRuns: Record<string, unknown>[] = []
    const repoMap = new Map<unknown, unknown>([
      [SuperBomVersionEntity, {
        findOneBy: jest.fn(async (where: Record<string, unknown>) =>
          versions.find((v) => v.id === where['id'] && v.tenantId === where['tenantId'] && v.organizationId === where['organizationId']) ?? null)
      }],
      [PbomRootEntity, {
        findOneBy: jest.fn(async () => null),
        find: jest.fn(async () => []),
        save: jest.fn(async (row: Record<string, unknown>) => {
          savedRoots.push(row)
          return row
        })
      }],
      [PbomNodeEntity, { save: jest.fn(async (rows: unknown[]) => rows) }],
      [PbomFeatureValueEntity, { save: jest.fn(async (rows: unknown[]) => rows) }],
      [PbomNodeFeatureEntity, { save: jest.fn(async (rows: unknown[]) => rows) }],
      [PbomFeatureCandidateEntity, { save: jest.fn(async (rows: unknown[]) => rows) }],
      [PbomImportRunEntity, {
        findOneBy: jest.fn(async () => null),
        findOneByOrFail: jest.fn(async (where: Record<string, unknown>) =>
          savedRuns.find((run) => run['id'] === where['id']) ?? { replacedCount: 0 }),
        save: jest.fn(async (row: Record<string, unknown>) => {
          savedRuns.push(row)
          return row
        })
      }]
    ])
    const manager = {
      query: jest.fn(async () => []),
      getRepository: jest.fn((entity: unknown) => repoMap.get(entity))
    }
    return { manager, savedRoots, savedRuns }
  }

  it('rebinds a cross-environment batch onto a compatible evolved published Super BOM version', async () => {
    const targetVersion = createTargetVersion('published')
    const { manager, savedRoots } = createMockManager([targetVersion])
    const input = { requestId: randomUUID(), targetSuperBomVersionId: targetVersion.id, package: batch() }

    const result = await importPbomObjectData(manager as never, scope, input)
    expect(result.replayed).toBe(false)
    if (!('roots' in result)) throw new Error('Expected batch result')
    expect(result.roots).toHaveLength(4)
    for (const root of result.roots) {
      expect(root).toMatchObject({
        superBomFamilyId: targetVersion.familyId,
        superBomVersionId: targetVersion.id,
        superBomVersion: targetVersion.version,
        superBomContentHash: targetVersion.contentHash
      })
    }
    expect(savedRoots.length).toBeGreaterThanOrEqual(4)
  })

  it('rejects semantically incompatible units and reports product index and featureKey without saving', async () => {
    const targetVersion = createTargetVersion('published')
    const { manager, savedRoots } = createMockManager([targetVersion])
    const incompatible = batch()
    incompatible.packages[1].features[0].unit = 'W'

    await expect(
      importPbomObjectData(manager as never, scope, {
        requestId: randomUUID(),
        targetSuperBomVersionId: targetVersion.id,
        package: incompatible
      })
    ).rejects.toThrow(/第 2 个产品.*特征单位与模型不一致：power/)
    expect(savedRoots.filter((row) => row['rootExternalKey'] === incompatible.packages[1].root.rootExternalKey)).toHaveLength(0)
  })

  it('rejects missing foreign binding when no target is selected and rejects draft target versions', async () => {
    const draftVersion = createTargetVersion('draft')
    const { manager, savedRoots } = createMockManager([draftVersion])

    await expect(
      importPbomObjectData(manager as never, scope, { requestId: randomUUID(), package: pack(1) })
    ).rejects.toThrow('当前组织未找到导入包原绑定的超级 BOM 版本')

    await expect(
      importPbomObjectData(manager as never, scope, {
        requestId: randomUUID(),
        targetSuperBomVersionId: draftVersion.id,
        package: pack(1)
      })
    ).rejects.toThrow('所选超级 BOM 版本不存在或未发布')
    expect(savedRoots).toHaveLength(0)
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
  it('rejects missing/cross-organization bindings and incompatible features without saving', async () => {
    const rebindBatch = newBatch(); rebindBatch.package.packages[3].binding = { ...binding, contentHash: 'changed' }
    const rebound = await submit(rebindBatch)
    if (!('roots' in rebound)) throw Error('Batch result required')
    expect(rebound.roots[3]).toMatchObject({ superBomVersionId: binding.versionId, superBomContentHash: binding.contentHash })
    await db.getRepository(PbomRootEntity).clear()
    await db.getRepository(PbomNodeEntity).clear()
    await db.getRepository(PbomFeatureValueEntity).clear()
    await db.getRepository(PbomImportRunEntity).clear()
    const bad = newBatch(); bad.package.packages[3].features[0].unit = 'W'
    await expect(submit(bad)).rejects.toThrow('第 4 个产品')
    expect(await roots()).toHaveLength(0)
    await expect(db.transaction(m => importPbomObjectData(m, { ...scope, organizationId: randomUUID() }, newBatch()))).rejects.toThrow('当前组织未找到导入包原绑定的超级 BOM 版本')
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
