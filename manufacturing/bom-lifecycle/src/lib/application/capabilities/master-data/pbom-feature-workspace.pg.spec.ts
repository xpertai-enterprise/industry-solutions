/** Real transactions in an isolated schema; no application library records are modified. */
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PbomClassCandidateEntity, PbomExtractionBatchEntity, PbomRootEntity, PbomNodeEntity, PbomFeatureValueEntity, PbomNodeFeatureEntity, PbomFeatureCandidateEntity, PbomImportRunEntity, PbomExtractionRunEntity, SuperBomVersionEntity, SuperBomFamilyEntity } from '../../../infrastructure/entities'
import { scopedColumns } from '../../core/scope'
import { emptySuperBomModel, parseSuperBomModel } from '../../../domain/super-bom-model'
import { savePbomFeatureWorkspace, pbomFeatureWorkspace } from './pbom-feature-workspace'
import { exportPbomObjectPackage, importPbomObjectPackage, type importPbomObjectPackageSchema } from './pbom-object-exchange'
import { previewPbomObjectMatch } from './pbom-object-matching'
import { reservePbomExtraction, submitPbomExtraction, pbomExtractionContext } from './pbom-extraction'
import type { z } from 'zod/v3'
import { prepareExtractionBatches, readExtractionBatch, submitExtractionBatch, aggregateExtractionRun, retryExtractionBatches, submitExtractionBatchSchema } from './pbom-batch-extraction'
const suite = process.env.PBOM_FEATURE_PG === '1' ? describe : describe.skip
suite('PBOM object feature transactions', () => {
  let ds: DataSource, control: DataSource, version: SuperBomVersionEntity
  const schema = `pbom_features_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(), xpertId: randomUUID() }
  beforeAll(async () => {
    const platform = process.env.PBOM_PLATFORM_DIR!; const require = createRequire(resolve(platform, 'package.json')); const env = require('dotenv').parse(readFileSync(resolve(platform, '.env')))
    const options = { type: 'postgres' as const, driver: require('pg'), host: env.DB_HOST, port: Number(env.DB_PORT), username: env.DB_USER, password: env.DB_PASS, database: env.DB_NAME }
    control = await new DataSource(options).initialize(); await control.query(`CREATE SCHEMA "${schema}"`)
    ds = await new DataSource({ ...options, schema, synchronize: true, entities: [PbomClassCandidateEntity, PbomExtractionBatchEntity, PbomRootEntity, PbomNodeEntity, PbomFeatureValueEntity, PbomNodeFeatureEntity, PbomFeatureCandidateEntity, PbomImportRunEntity, PbomExtractionRunEntity, SuperBomVersionEntity, SuperBomFamilyEntity] }).initialize()
    const family = await ds.getRepository(SuperBomFamilyEntity).save({ ...scopedColumns(scope), code: 'AUTO-TEST', name: '汽车电驱总成', status: 'active' })
    const model = emptySuperBomModel(); model.requirementCategories = [{ code: 'geometry', name: '尺寸参数', position: 0, evidenceIds: [] }]
    model.objectClasses = [{ key: 'bearing', revision: 1, name: '轴承', featureDefinitionRefs: [], evidenceIds: [] }, { key: 'drum', revision: 1, name: '滚筒', featureDefinitionRefs: [], evidenceIds: [] }]
    for (const [key, name, owner, ref, unit] of [['power', '额定功率', 'root', 'root', 'kW'], ['bearing.bore', '轴承内径', 'object_class', 'bearing', 'mm'], ['drum.bore', '滚筒内径', 'object_class', 'drum', 'mm']]) {
      model.featureDefinitions.push({ key, revision: 1, name, categoryKey: 'geometry', requirementCategoryCode: 'geometry', valueType: 'number', unit, purposes: ['selection_constraint'], aliases: [], options: [], optionValidation: 'block', position: 0, evidenceIds: [], valueDomain: { minimum: 0, maximum: 1000, minimumInclusive: true, maximumInclusive: true } })
      model.featureAssignments.push({ key, definitionRef: key, definitionRevision: 1, ownerKind: owner as 'root' | 'object_class', ownerRef: ref, required: false, matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' }, evidenceIds: [] })
    }
    version = await ds.getRepository(SuperBomVersionEntity).save({ ...scopedColumns(scope), familyId: family.id, version: 'TEST-1', status: 'published', revision: 1, model: parseSuperBomModel(model), contentHash: 'model-pinned' })
  }, 30000)
  afterAll(async () => { if (ds?.isInitialized) await ds.destroy(); if (control?.isInitialized) { await control.query(`DROP SCHEMA "${schema}" CASCADE`); await control.destroy() } })
  function pack(): z.infer<typeof importPbomObjectPackageSchema> {
    const node = (key: string, name: string, cls?: string) => ({ nodeKey: key, ...(key !== 'R' ? { parentNodeKey: 'R' } : {}), level: key === 'R' ? 0 : 1, sortIndex: ['R','F','B','D'].indexOf(key), itemNumber: `AUTO-${key}`, name, quantity: 1, unit: 'EA', attributes: cls ? { objectClassRef: cls } : {} })
    return { requestId: randomUUID(), package: { format: 'pbom-object-features', schemaVersion: 2, binding: { versionId: version.id, contentHash: version.contentHash! }, root: { rootExternalKey: `AUTO-${randomUUID()}`, itemNumber: 'AUTO-DRIVE', name: '汽车电驱总成', version: '1', productFamily: 'AUTO-TEST', sourceType: 'upload', sourceSystem: 'test' }, nodes: [node('R','汽车电驱总成'), node('F','前轴承','bearing'), node('B','后轴承','bearing'), node('D','滚筒','drum')], features: [{ featureKey: 'power', featureName: '额定功率', value: 150, unit: 'kW', valueSource: 'imported' }, ...[['F',40],['B',40],['D',100]].map(([nodeKey,value]) => ({ nodeKey: String(nodeKey), featureKey: nodeKey === 'D' ? 'drum.bore' : 'bearing.bore', featureName: nodeKey === 'D' ? '滚筒内径' : '轴承内径', value: Number(value), unit: 'mm', valueSource: 'imported' }))], candidates: [{ nodeKey: 'B', featureKey: 'bearing.bore', value: 45, unit: 'mm', evidence: { quote: '后轴承内径45mm', sourceFileName: '示例汽车装配说明.pdf' }, runId: randomUUID(), status: 'pending' }] } }
  }
  async function fixture() { const input = pack(); const { root } = await ds.transaction(m => importPbomObjectPackage(m, scope, input)); return { input, root } }
  const saveInput = (root: PbomRootEntity) => ({ rootId: root.id, requestId: randomUUID(), expectedRevision: root.revision, expectedContentHash: root.contentHash, changes: [{ nodeKey: 'B', featureKey: 'bearing.bore', value: 45 }], nodeClasses: [], rejectedCandidateIds: [] })
  it('keeps instances separate, reviews one candidate, retains history and handles retries', async () => {
    const { root } = await fixture(); const c = await ds.getRepository(PbomFeatureCandidateEntity).findOneByOrFail({ rootId: root.id })
    const input = { ...saveInput(root), changes: [{ nodeKey: 'B', featureKey: 'bearing.bore', value: 45, candidateId: c.id }] }
    const result = await ds.transaction(m => savePbomFeatureWorkspace(m, scope, input))
    const exported = await exportPbomObjectPackage(ds.manager, scope, result.root.id)
    expect(exported.features.filter(f => f.nodeKey).map(f => [f.nodeKey, f.value]).sort()).toEqual([['B',45],['D',100],['F',40]])
    expect(exported.candidates[0].status).toBe('accepted')
    expect(exported.features.find(f => f.nodeKey === 'B')?.evidence).toMatchObject({ quote: '后轴承内径45mm', candidateId: c.id })
    expect((await exportPbomObjectPackage(ds.manager, scope, root.id)).features.find(f => f.nodeKey === 'B')?.value).toBe(40)
    expect((await ds.transaction(m => savePbomFeatureWorkspace(m, scope, input))).root.id).toBe(result.root.id)
    await expect(ds.transaction(m => savePbomFeatureWorkspace(m, scope, { ...input, changes: [{ ...input.changes[0], value: 46 }] }))).rejects.toThrow('请求标识')
  })
  it.each(['owner','range','candidate','class','revision','hash','scope'] as const)('rejects %s and rolls back the whole edit', async reason => {
    const { root } = await fixture(); const input = saveInput(root)
    if (reason === 'owner') input.changes[0].nodeKey = 'D'
    if (reason === 'range') input.changes[0].value = 1001
    if (reason === 'candidate') Object.assign(input.changes[0], { candidateId: randomUUID() })
    if (reason === 'class') Object.assign(input, { nodeClasses: [{ nodeKey: 'B', objectClassRef: 'drum' }] })
    if (reason === 'revision') input.expectedRevision++
    if (reason === 'hash') input.expectedContentHash = 'changed'
    await expect(ds.transaction(m => savePbomFeatureWorkspace(m, reason === 'scope' ? { ...scope, organizationId: randomUUID() } : scope, input))).rejects.toThrow()
    expect(await ds.getRepository(PbomRootEntity).countBy({ rootExternalKey: root.rootExternalKey })).toBe(1)
    expect((await ds.getRepository(PbomRootEntity).findOneByOrFail({ id: root.id })).status).toBe('active')
  })
  it('round trips all node attributes, facts, candidates and source evidence without loss', async () => {
    const { root } = await fixture(); const exported = await exportPbomObjectPackage(ds.manager, scope, root.id)
    const result = await ds.transaction(m => importPbomObjectPackage(m, scope, { requestId: randomUUID(), package: exported }))
    expect(await exportPbomObjectPackage(ds.manager, scope, result.root.id)).toEqual(exported)
    expect(result.root.revision).toBe(2)
  })
  it('compares components only after explicit one-to-one node mapping', async () => {
    const a = await fixture(), b = await fixture()
    const unmapped = await previewPbomObjectMatch(ds.manager, scope, { rootId: a.root.id, referenceRootId: b.root.id, mappings: [] })
    expect(unmapped.summary.unresolved).toBe(3); expect(unmapped.summary.fullyMatched).toBe(false)
    const matched = await previewPbomObjectMatch(ds.manager, scope, { rootId: a.root.id, referenceRootId: b.root.id, mappings: ['F','B','D'].map(nodeKey => ({ nodeKey, referenceNodeKey: nodeKey })) })
    expect(matched.summary.fullyMatched).toBe(true)
    await expect(previewPbomObjectMatch(ds.manager, scope, { rootId: a.root.id, referenceRootId: b.root.id, mappings: [{ nodeKey: 'F', referenceNodeKey: 'B' }, { nodeKey: 'B', referenceNodeKey: 'B' }] })).rejects.toThrow('一一对应')
  })
  it('extracts node-scoped candidates with exact local evidence and never overwrites a fact', async () => {
    const input = pack(); input.package.features = input.package.features.filter(f => f.nodeKey !== 'F'); input.package.candidates = []
    input.package.nodes.find(n => n.nodeKey === 'F')!.description = '前轴承内径40mm'
    const { root } = await ds.transaction(m => importPbomObjectPackage(m, scope, input))
    const requestId = randomUUID(); await ds.transaction(m => reservePbomExtraction(m, scope, { rootId: root.id, expectedRevision: root.revision, requestId }))
    const context = await pbomExtractionContext(ds.manager, scope, { runId: requestId, page: 1 }); expect(context.sources.some(s => s.nodeKey === 'F' && s.text.includes('40mm'))).toBe(true)
    const submission = { runId: requestId, features: [{ nodeKey: 'F', featureKey: 'bearing.bore', value: 40, sourceId: 'node:F:description', quote: '前轴承内径40mm', rationale: '原文直接描述' }], summary: '提取前轴承内径' }
    await expect(ds.transaction(m => submitPbomExtraction(m, scope, { ...submission, features: [{ ...submission.features[0], nodeKey: 'B' }] }))).rejects.toThrow()
    await ds.transaction(m => submitPbomExtraction(m, scope, submission))
    expect(await ds.getRepository(PbomNodeFeatureEntity).countBy({ rootId: root.id, nodeKey: 'F' })).toBe(0)
    expect((await pbomFeatureWorkspace(ds.manager, scope, root)).candidates).toHaveLength(1)
  })
  async function batchFixture(longSource = false, legacy = false) {
    const input = pack(); input.package.features = []; input.package.candidates = []
    if (longSource) input.package.root.description = '汽车原始资料'.repeat(3000)
    input.package.nodes.forEach(n => { n.description = n.nodeKey === 'R' ? '汽车电驱总成功率150kW' : `${n.name}内径40mm` })
    const { root } = await ds.transaction(m => importPbomObjectPackage(m, scope, input))
    const { run } = await ds.transaction(async m => {
      const result = await reservePbomExtraction(m, scope, { rootId: root.id, expectedRevision: root.revision, requestId: randomUUID() })
      result.run.batchVersion = 1; await m.getRepository(PbomExtractionRunEntity).save(result.run)
      await prepareExtractionBatches(m, scope, result.run); return result
    })
    const batches = await ds.getRepository(PbomExtractionBatchEntity).find({ where: { runId: run.id }, order: { sequence: 'ASC' } })
    if (legacy) for (const persisted of batches.filter(b => b.snapshot.objects[0].owner)) {
      delete persisted.snapshot.classificationPolicy
      persisted.snapshot.objects.forEach(o => { if (o.owner) delete o.owner.objectClassRef })
      await ds.getRepository(PbomExtractionBatchEntity).save(persisted)
    }
    if (legacy) await ds.getRepository(PbomNodeEntity).update({ rootId: root.id, nodeKey: 'F' }, { attributes: {} })
    const batch = batches.find(b => b.snapshot.objects.some(o => o.owner?.nodeKey === 'F'))!
    return { root, run, batch, batches }
  }
  const checkpoint = (batch: PbomExtractionBatchEntity) => submitExtractionBatchSchema.parse({ batchId: batch.id, attempt: batch.attempt })
  it.each([null, '', 'root'])('completes root no-evidence submission with %s without creating facts or changing component ownership', async nodeKey => {
    const { root, run, batches, batch: componentBatch } = await batchFixture()
    const batch = batches.find(b => !b.snapshot.objects[0].owner)!
    const context = await ds.transaction(m => readExtractionBatch(m, scope, { batchId: batch.id, attempt: 1, offset: 0 }))
    expect('objects' in context && context.objects[0]).toMatchObject({ ownerKind: 'root', nodeKey: null, featureKeys: ['power'] })
    const submit = submitExtractionBatchSchema.parse({ ...checkpoint(batch), complete: true, unresolved: [{ nodeKey, featureKey: 'power', status: 'no_evidence', reason: '汽车资料未给出此参数' }] })
    const result = await ds.transaction(m => submitExtractionBatch(m, scope, submit))
    expect(result).toMatchObject({ complete: true, savedCount: 1, missing: [] })
    expect((await ds.transaction(m => submitExtractionBatch(m, scope, { ...submit, unresolved: submit.unresolved.map(({ nodeKey: _, ...item }) => item) }))).savedCount).toBe(1)
    expect((await ds.getRepository(PbomExtractionBatchEntity).findOneByOrFail({ id: batch.id })).outcomes[0]).not.toHaveProperty('nodeKey')
    await expect(ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(componentBatch), unresolved: [{ nodeKey, featureKey: 'bearing.bore', status: 'no_evidence', reason: '无证据' }] }))).rejects.toThrow('PBOM_EXTRACTION_OWNER_MISMATCH')
    expect(await ds.getRepository(PbomFeatureValueEntity).countBy({ rootId: root.id })).toBe(0)
    expect(await ds.getRepository(PbomFeatureCandidateEntity).countBy({ runId: run.id })).toBe(0)
  })
  it('rejects guessed owners and wrong batch keys atomically, then saves a root candidate with null ownership', async () => {
    const { root, run, batches } = await batchFixture(), batch = batches[0]
    await ds.transaction(m => readExtractionBatch(m, scope, { batchId: batch.id, attempt: 1, offset: 0 }))
    const feature = { nodeKey: null, featureKey: 'power', value: 150, sourceId: 'node:R:description', quote: '汽车电驱总成功率150kW', rationale: '原文直接给出功率' }
    for (const nodeKey of ['AUTO-MOTOR-001', '2:AUTO-MOTOR-001']) {
      await expect(ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), unresolved: [{ nodeKey, featureKey: 'power', status: 'no_evidence', reason: '无证据' }] }))).rejects.toThrow('请删除 nodeKey 或填 null')
    }
    await expect(ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), features: [feature], unresolved: [{ nodeKey: null, featureKey: 'wrong-batch-key', status: 'no_evidence', reason: '无证据' }] }))).rejects.toThrow('PBOM_EXTRACTION_FEATURE_MISMATCH')
    expect(await ds.getRepository(PbomFeatureCandidateEntity).countBy({ runId: run.id })).toBe(0)
    expect((await ds.getRepository(PbomExtractionBatchEntity).findOneByOrFail({ id: batch.id })).outcomes).toEqual([])
    expect(await ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), features: [feature], complete: true }))).toMatchObject({ complete: true })
    expect(await ds.getRepository(PbomFeatureCandidateEntity).findOneByOrFail({ runId: run.id })).toMatchObject({ nodeKey: '', featureKey: 'power', value: 150 })
    expect(await ds.getRepository(PbomFeatureValueEntity).countBy({ rootId: root.id })).toBe(0)
  })
  it('resumes legacy classification then feature checkpoints, requires local evidence and human review', async () => {
    const { root, run, batch } = await batchFixture(false, true)
    await ds.transaction(m => readExtractionBatch(m, scope, { batchId: batch.id, attempt: 1, offset: 0 }))
    const classification = { nodeKey: 'F', objectClassRef: 'bearing', sourceId: 'node:F:name', quote: '前轴承', rationale: '原文组件名称明确为轴承' }
    const feature = { nodeKey: 'F', featureKey: 'bearing.bore', value: 40, sourceId: 'node:F:description', quote: '前轴承内径40mm', rationale: '原文直接给出内径与单位' }
    await expect(ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), features: [feature] }))).rejects.toThrow('先提交分类')
    await ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), classifications: [classification] }))
    await expect(ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), features: [{ ...feature, sourceId: 'node:B:description', quote: '后轴承内径40mm' }] }))).rejects.toThrow('原文证据')
    await ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), features: [feature] }))
    await ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), features: [feature] }))
    const candidate = await ds.getRepository(PbomFeatureCandidateEntity).findOneByOrFail({ runId: run.id, nodeKey: 'F' })
    expect(await ds.getRepository(PbomFeatureCandidateEntity).countBy({ runId: run.id, nodeKey: 'F' })).toBe(1)
    expect(await ds.getRepository(PbomNodeFeatureEntity).countBy({ rootId: root.id })).toBe(0)
    expect((await ds.getRepository(PbomNodeEntity).findOneByOrFail({ rootId: root.id, nodeKey: 'F' })).attributes.objectClassRef).toBeUndefined()
    const save = { ...saveInput(root), changes: [{ nodeKey: 'F', featureKey: 'bearing.bore', value: 40, candidateId: candidate.id }] }
    await expect(ds.transaction(m => savePbomFeatureWorkspace(m, scope, save))).rejects.toThrow('对象归属')
    const result = await ds.transaction(m => savePbomFeatureWorkspace(m, scope, { ...save, nodeClasses: [{ nodeKey: 'F', objectClassRef: 'bearing' }] }))
    expect((await ds.getRepository(PbomNodeFeatureEntity).findOneByOrFail({ rootId: result.root.id, nodeKey: 'F' })).normalizedValue).toBe(40)
    expect((await ds.getRepository(PbomClassCandidateEntity).findOneByOrFail({ rootId: result.root.id, nodeKey: 'F' })).status).toBe('accepted')
    await expect(ds.transaction(m => submitExtractionBatch(m, scope, checkpoint(batch)))).rejects.toThrow('修订已变化')
  })
  it('keeps new extraction tasks separate from classification and reuses completed runs', async () => {
    const { root, run, batch } = await batchFixture()
    const context = await ds.transaction(m => readExtractionBatch(m, scope, { batchId: batch.id, attempt: 1, offset: 0 }))
    expect('objects' in context && context.objects.every(o => !o.classificationRequired)).toBe(true)
    await expect(ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), classifications: [{ nodeKey: 'F', objectClassRef: 'bearing', sourceId: 'node:F:name', quote: '前轴承', rationale: '分类' }] }))).rejects.toThrow('补值任务不修改对象分类')
    await ds.getRepository(PbomExtractionBatchEntity).update({ runId: run.id }, { status: 'succeeded' })
    await ds.transaction(m => aggregateExtractionRun(m, scope, run.id))
    expect(await ds.transaction(m => reservePbomExtraction(m, scope, { rootId: root.id, expectedRevision: root.revision, requestId: randomUUID() }))).toMatchObject({ created: false, run: { id: run.id } })
  })
  it('keeps more than twelve root features in one task and completes through multiple checkpoints', async () => {
    const model = structuredClone(version.model)
    model.featureDefinitions = Array.from({ length: 34 }, (_, i) => ({ ...model.featureDefinitions[0], key: `root_${i}` }))
    model.featureAssignments = Array.from({ length: 34 }, (_, i) => ({ ...model.featureAssignments[0], key: `root_${i}`, definitionRef: `root_${i}` }))
    const expanded = await ds.getRepository(SuperBomVersionEntity).save({ ...version, id: randomUUID(), version: 'TEST-MANY', model, contentHash: 'many-root-features' })
    const input = pack(); input.package.binding = { versionId: expanded.id, contentHash: expanded.contentHash! }; input.package.features = []; input.package.candidates = []
    const { root } = await ds.transaction(m => importPbomObjectPackage(m, scope, input))
    const { run } = await ds.transaction(async m => {
      const result = await reservePbomExtraction(m, scope, { rootId: root.id, expectedRevision: root.revision, requestId: randomUUID() })
      result.run.batchVersion = 1; await m.getRepository(PbomExtractionRunEntity).save(result.run)
      await prepareExtractionBatches(m, scope, result.run); return result
    })
    const batches = await ds.getRepository(PbomExtractionBatchEntity).findBy({ runId: run.id })
    expect(batches).toHaveLength(1)
    const batch = batches[0]
    await ds.transaction(m => readExtractionBatch(m, scope, { batchId: batch.id, attempt: 1, offset: 0 }))
    for (let offset = 0; offset < 34; offset += 12) {
      const result = await ds.transaction(m => submitExtractionBatch(m, scope, { ...checkpoint(batch), complete: true,
        unresolved: model.featureAssignments.slice(offset, offset + 12).map(f => ({ featureKey: f.key, status: 'no_evidence' as const, reason: '资料没有该项数值' })) }))
      expect(result.complete).toBe(offset === 24)
    }
    expect((await ds.getRepository(PbomExtractionRunEntity).findOneByOrFail({ id: run.id })).status).toBe('succeeded')
    expect(await ds.getRepository(PbomFeatureValueEntity).countBy({ rootId: root.id })).toBe(0)
  })
  it('requires complete source and feature coverage, distinguishes no evidence, and fences retries', async () => {
    const { run, batches } = await batchFixture(), rootBatch = batches[0]
    const empty = checkpoint(rootBatch)
    const first = await ds.transaction(m => submitExtractionBatch(m, scope, { ...empty, complete: true }))
    expect(first.complete).toBe(false); expect(first.missing.length).toBeGreaterThan(0); expect(first.unreadSources.length).toBeGreaterThan(0)
    expect(first.missing).toContainEqual({ nodeKey: null, featureKey: 'power' })
    expect(first.instructions).toContain('不能用空数组跳过 missing')
    await ds.transaction(m => readExtractionBatch(m, scope, { batchId: rootBatch.id, attempt: 1, offset: 0 }))
    const complete = await ds.transaction(m => submitExtractionBatch(m, scope, { ...empty, unresolved: [{ featureKey: 'power', status: 'conflict', reason: '供人工核实的测试冲突' }], complete: true }))
    expect(complete.complete).toBe(true)
    const incomplete = batches[1]
    await ds.getRepository(PbomExtractionBatchEntity).update({ id: incomplete.id }, { status: 'failed', attempt: 2 })
    await expect(ds.transaction(m => submitExtractionBatch(m, scope, checkpoint(incomplete)))).rejects.toThrow('旧会话')
    await expect(ds.transaction(m => readExtractionBatch(m, { ...scope, organizationId: randomUUID() }, { batchId: rootBatch.id, attempt: 1, offset: 0 }))).rejects.toThrow()
    await ds.getRepository(PbomExtractionBatchEntity).createQueryBuilder().update().set({ status: 'failed' }).where('"runId" = :runId AND "id" <> :id', { runId: run.id, id: rootBatch.id }).execute()
    const aggregate = await ds.transaction(m => aggregateExtractionRun(m, scope, run.id))
    expect(aggregate.status).toBe('failed'); expect(aggregate.extractedCount).toBe(0)
    expect((await ds.getRepository(PbomExtractionBatchEntity).findOneByOrFail({ id: rootBatch.id })).status).toBe('succeeded')
    await ds.getRepository(PbomExtractionBatchEntity).update({ id: incomplete.id }, { task: { status: 'failed', executionId: randomUUID() } })
    const resumed = await ds.transaction(m => retryExtractionBatches(m, scope, run.id))
    expect(resumed.status).toBe('running')
    const retried = await ds.getRepository(PbomExtractionBatchEntity).findOneByOrFail({ id: incomplete.id })
    expect(retried.attempt).toBe(3); expect(retried.attemptHistory[0].task?.executionId).toBeTruthy()
    expect(retried.status).toBe('queued')
    expect((await ds.getRepository(PbomExtractionBatchEntity).findOneByOrFail({ id: rootBatch.id })).attempt).toBe(1)
  })

  it('pages long original evidence and refuses completion before every page was inspected', async () => {
    const { batches } = await batchFixture(true), batch = batches[0]
    const context = await ds.transaction(m => readExtractionBatch(m, scope, { batchId: batch.id, attempt: 1, offset: 0 }))
    expect('sources' in context && context.sources.some(s => s.id === 'root:description' && 'readWithSourceId' in s)).toBe(true)
    const input = { ...checkpoint(batch), unresolved: [{ featureKey: 'power', status: 'no_evidence' as const, reason: '未找到足够信息' }], complete: true }
    const response = await ds.transaction(m => submitExtractionBatch(m, scope, input)); expect(response.complete).toBe(false)
    for (const page of response.unreadSources) await ds.transaction(m => readExtractionBatch(m, scope, { batchId: batch.id, attempt: 1, ...page }))
    expect((await ds.transaction(m => submitExtractionBatch(m, scope, input))).complete).toBe(true)
  })

})
