import { superBomFixture } from '../../../../../../scripts/super-bom-import/model-fixture'
/** Opt-in, isolated PostgreSQL schema; never touches existing library data. */
jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`
}))
import { DataSource } from 'typeorm'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { parse } from 'dotenv'
import { PbomDocumentImportService } from './import.service'
import { PbomDocumentAgentAdapter } from './agent-adapter'
import { parseDraftRef } from './agent-evidence'
import {
  PbomDocumentImportEntity,
  PbomDocumentDraftEntity,
  PbomNodeFeatureEntity
} from '../../../../infrastructure/entities/pbom-document.entities'
import {
  PbomRootEntity,
  PbomNodeEntity,
  PbomFeatureValueEntity,
  SuperBomVersionEntity,
  SuperBomFamilyEntity
} from '../../../../infrastructure/entities'
import { scopedColumns } from '../../../core/scope'
import { digest } from './source'
const suite = process.env.PBOM_DOCUMENT_PG === '1' ? describe : describe.skip
suite('PBOM document import PostgreSQL transactions', () => {
  let ds: DataSource, control: DataSource, service: PbomDocumentImportService, version: SuperBomVersionEntity
  const schema = `pbom_doc_test_${randomUUID().replaceAll('-', '')}`,
    scope = {
      tenantId: randomUUID(),
      organizationId: randomUUID(),
      userId: randomUUID(),
      xpertId: randomUUID(),
      conversationId: randomUUID()
    }
  beforeAll(async () => {
    const platform = process.env.PBOM_PLATFORM_DIR
    if (!platform) throw new Error('PBOM_PLATFORM_DIR is required for PostgreSQL acceptance')
    const env = parse(readFileSync(resolve(platform, '.env'))),
      options = {
        type: 'postgres' as const,
        driver: createRequire(resolve(platform, 'package.json'))('pg'),
        host: env.DB_HOST || 'localhost',
        port: Number(env.DB_PORT || 5432),
        username: env.DB_USER,
        password: env.DB_PASS,
        database: env.DB_NAME
      }
    control = await new DataSource(options).initialize()
    await control.query(`CREATE SCHEMA "${schema}"`)
    ds = await new DataSource({
      ...options,
      schema,
      synchronize: true,
      entities: [
        PbomDocumentImportEntity,
        PbomDocumentDraftEntity,
        PbomNodeFeatureEntity,
        PbomRootEntity,
        PbomNodeEntity,
        PbomFeatureValueEntity,
        SuperBomVersionEntity,
        SuperBomFamilyEntity
      ]
    }).initialize()
    service = new PbomDocumentImportService(ds)
    const family = await ds
      .getRepository(SuperBomFamilyEntity)
      .save({ ...scopedColumns(scope), code: 'AUTO-TEST', name: '汽车电驱测试', status: 'active' })
    version = await ds.getRepository(SuperBomVersionEntity).save({
      ...scopedColumns(scope),
      familyId: family.id,
      version: 'TEST-1',
      status: 'published',
      contentHash: 'model-v1',
      model: superBomFixture({
        requirementCategories: [{ code: 'auto', name: '电驱' }],
        features: [
          {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
            key: 'power',
            name: '功率',
            required: true,
            unit: 'kW',
            valueType: 'number',
            requirementCategoryCode: 'auto'
          },
          {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'grade', definitionRevision: 1,
            key: 'grade',
            name: '电机等级',
            required: true,
            valueType: 'string',
            ownerKind: 'component_role',
            ownerRef: 'motor',
            requirementCategoryCode: 'auto'
          }
        ],
        nodes: [
          { nodeKey: 'motor', nodeType: 'material', description: '汽车电机', componentRoleRef: 'motor', metadata: {} }
        ],
        rules: []
      })
    })
  }, 30000)
  it('imports and increments through simple Agent DTOs with idempotent retries and stale-reference protection', async () => {
    const { run } = await task()
    const adapter = new PbomDocumentAgentAdapter(service, scope, {} as never)
    const evidence = { ref: run.sources[0].chunks[0].id, quote: '汽车总成额定功率为 75 千瓦' }
    const input = { importId: run.id, mode: 'new' as const, itemNumber: `AUTO-DTO-${randomUUID().slice(0, 8)}`, name: '汽车电驱简化参数测试', superBomVersionId: version.id, sourceRevision: 'DOC-1', evidence }
    const prepared = await adapter.prepare(input)
    expect((await adapter.prepare(input)).draft).toBe(prepared.draft)
    expect(prepared.componentMappings[0].key).toBe('motor')
    const nodes = { draft: prepared.draft, root: { nodeKey: 'R', quantity: 1, unit: 'SET', evidence }, components: [{ nodeKey: 'R/M1', parentNodeKey: 'R', itemNumber: 'AUTO-MOTOR-001', name: '电机', quantity: 1, unit: 'EA', mapping: 'motor', evidence: { quote: '电机组件 AUTO-MOTOR-001 数量 1 EA，等级 A。' } }] }
    const structure = await adapter.nodes(nodes)
    expect((await adapter.nodes(nodes)).draft).toBe(structure.draft)
    await expect(adapter.nodes({ ...nodes, root: { ...nodes.root, quantity: 2 } })).rejects.toThrow()
    const facts = await adapter.features({ draft: structure.draft, root: [{ key: 'power', value: 75, evidence }], components: [{ nodeKey: 'R/M1', values: [{ key: 'grade', value: 'A', evidence: { quote: '等级 A' } }] }] })
    const changed = await adapter.nodes({ draft: facts.draft, root: { ...nodes.root, description: '汽车测试总成' } })
    // Retrying the original business call after another write returns its original receipt.
    expect((await adapter.nodes(nodes)).draft).toBe(structure.draft)
    const checked = await adapter.validate({ draft: changed.draft })
    expect(checked.status).toBe('ready')
    const done = await adapter.finalize({ draft: checked.draft })
    expect(done.status).toBe('completed')
    expect((await adapter.finalize({ draft: checked.draft })).resultRootId).toBe(done.resultRootId)
    const root = await ds.getRepository(PbomRootEntity).findOneByOrFail({ id: done.resultRootId })
    const savedNodes = await ds.getRepository(PbomNodeEntity).findBy({ rootId: root.id })
    expect(savedNodes.find(n => n.nodeKey === 'R')?.attributes['componentRole']).toBeUndefined()
    expect(savedNodes.find(n => n.nodeKey === 'R/M1')?.attributes['componentRole']).toBe('motor')
    const page = await adapter.get({ importId: run.id, draft: done.draft, offset: 0, limit: 1 })
    expect(page.drafts[0].nodes).toHaveLength(1)
    expect(page.drafts[0].nodeCount).toBe(2)
    expect(page.drafts[0].featureCount).toBe(2)
    expect(page.drafts[0].status).toBe('completed')
    const compact = await adapter.get({ importId: run.id, offset: 0, limit: 1 })
    expect(compact.drafts[0]).not.toHaveProperty('nodes')
    expect(compact.drafts[0]).not.toHaveProperty('componentMappings')
    expect(prepared.componentMappings[0]).not.toHaveProperty('componentRole')
    expect(prepared).not.toHaveProperty('product')
    const second = await task()
    const delta = await adapter.prepare({ importId: second.run.id, mode: 'delta', baseRootId: root.id, sourceRevision: 'DOC-2', evidence })
    const draftId = parseDraftRef(delta.draft).draftId
    const draft = await ds.getRepository(PbomDocumentDraftEntity).findOneByOrFail({ id: draftId })
    draft.nodes[0].material = 'aluminium'
    await ds.getRepository(PbomDocumentDraftEntity).save(draft)
    const revised = await adapter.nodes({ draft: delta.draft, root: { nodeKey: 'R', quantity: 1, unit: 'SET', evidence } })
    expect((await ds.getRepository(PbomDocumentDraftEntity).findOneByOrFail({ id: draftId })).nodes[0].material).toBe('aluminium')
    const updated = await adapter.finalize({ draft: revised.draft })
    const next = await ds.getRepository(PbomRootEntity).findOneByOrFail({ id: updated.resultRootId })
    expect(next.rootExternalKey).toBe(root.rootExternalKey)
    expect(next.revision).toBe(root.revision + 1)
    expect((await ds.getRepository(PbomRootEntity).findOneByOrFail({ id: root.id })).status).toBe('inactive')
    await expect(new PbomDocumentAgentAdapter(service, { ...scope, organizationId: randomUUID() }, {} as never).get({ importId: run.id, offset: 0, limit: 1 })).rejects.toThrow()
  })
  it('preserves drafts while supplementary sources retry a parser on the same unread document', async()=>{
    const t=await target()
    const api={
      readRuntimeBuffer:jest.fn(async()=>({name:'supplement.png',buffer:Buffer.from('automotive supplement'),size:21})),
      getProcessingOptions:jest.fn(async(input:{processor?:string})=>({processor:input.processor??'default',defaultProcessor:'default',providers:[{name:'default'},{name:'baidu-document',integrationProvider:'baidu-ocr'}],integrations:[],integrationRequired:false,parserConfig:{transformerType:input.processor??'default'}})),
      createFolder:jest.fn(async()=>({folder:{id:randomUUID()}})),
      uploadFile:jest.fn(async()=>({filePath:'scoped/test/supplement.png'})),
      createDocuments:jest.fn(async(input:{documents:Array<{id:string}>})=>({documents:input.documents})),
      reprocessDocuments:jest.fn(async()=>({documents:[]}))
    }
    const context={runtime:{capabilities:{get:()=>api}}} as unknown as import('@xpert-ai/plugin-sdk').IAgentMiddlewareContext
    const first=await service.begin(scope,context,t.run.knowledgebaseId,{importId:t.run.id,requestId:randomUUID(),files:[{path:'supplement.png',processor:'default'}],confirmed:true,changeSummary:'补充附件，保留草稿'})
    if(!('drafts' in first))throw new Error('Expected import receipt')
    expect(first.drafts[0].revision).toBe(2)
    const source=first.sources.find(s=>s.name==='supplement.png')!
    const input={importId:t.run.id,requestId:randomUUID(),files:[{path:'supplement.png',processor:'baidu-document'}],confirmed:true as const,changeSummary:'修复未读取图片的解析器'}
    const next=await service.begin(scope,context,t.run.knowledgebaseId,input)
    if(!('drafts' in next))throw new Error('Expected import receipt')
    expect(next.drafts[0].revision).toBe(3);expect(next.sources).toHaveLength(2)
    expect(next.sources.find(s=>s.name==='supplement.png')?.documentId).toBe(source.documentId)
    expect(api.reprocessDocuments).toHaveBeenCalledTimes(1)
    await service.begin(scope,context,t.run.knowledgebaseId,input)
    expect(api.reprocessDocuments).toHaveBeenCalledTimes(1)
  })
  it('reprocesses image-only PDF pages before pinning evidence and rejects unrelated source IDs', async () => {
    const { run } = await task()
    run.sources[0].readChunks = []
    run.sources[0].chunks = []
    run.sources[0].version = undefined
    run.sources[0].total = undefined
    await ds.getRepository(PbomDocumentImportEntity).save(run)
    const api = {
      readText: jest.fn(async () => ({ version: 1, total: 1, chunks: [{ id: 'visual', text: '![Page 1](https://example.test/scan.png)' }] })),
      getDocumentStatus: jest.fn(async () => ({ documents: [{ status: 'finish' }] })),
      getProcessingOptions: jest.fn(async () => ({ processor: 'baidu-paddleocr-vl', parserConfig: { transformerType: 'baidu-paddleocr-vl' }, selectedIntegrationId: randomUUID(), providers: [{ name: 'baidu-paddleocr-vl', integrationProvider: 'baidu-ocr' }] })),
      reprocessDocuments: jest.fn(async () => ({ documents: [] }))
    }
    const context = { runtime: { capabilities: { get: () => api } } } as unknown as import('@xpert-ai/plugin-sdk').IAgentMiddlewareContext
    await expect(service.read(scope, context, { importId: run.id, sourceId: randomUUID(), offset: 0, limit: 50 })).rejects.toThrow('不属于')
    const result = await service.read(scope, context, { importId: run.id, offset: 0, limit: 50 })
    expect(result.status).toBe('processing')
    expect(api.reprocessDocuments).toHaveBeenCalledTimes(1)
    const saved = await ds.getRepository(PbomDocumentImportEntity).findOneByOrFail({ id: run.id })
    expect(saved.sources[0].readChunks).toEqual([])
    expect(saved.sources[0].version).toBeUndefined()
  })
  it('applies the additive migration twice without changing existing data', async () => {
    const runner = ds.createQueryRunner()
    await runner.connect()
    try {
      await runner.query(`SET search_path TO "${schema}", public`)
      const migration = readFileSync(resolve(process.cwd(), 'migrations/0.9.36-pbom-document-import.sql'), 'utf8')
      const before = await ds.getRepository(SuperBomVersionEntity).count()
      await runner.query(migration)
      await runner.query(migration)
      expect(await ds.getRepository(SuperBomVersionEntity).count()).toBe(before)
      const columns = await runner.query(
        'SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2',
        [schema, 'plugin_bom_lifecycle_pbom_document_import']
      )
      expect(columns.some((column: { column_name: string }) => column.column_name === 'sourceRequests')).toBe(true)
    } finally {
      await runner.release()
    }
  })
  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy()
    if (control?.isInitialized) {
      await control.query(`DROP SCHEMA "${schema}" CASCADE`)
      await control.destroy()
    }
  }, 30000)
  async function task() {
    const sourceId = randomUUID()
    const run = await ds.getRepository(PbomDocumentImportEntity).save({
      ...scopedColumns(scope),
      inputHash: 'fixture',
      knowledgebaseId: randomUUID(),
      authorization: '用户授权导入并启用独立测试 PBOM',
      status: 'draft',
      stage: '结构',
      sources: [
        {
          id: sourceId,
          name: '汽车电机测试.pdf',
          path: 'fixture.pdf',
          hash: 'fixture',
          documentId: sourceId,
          version: 1,
          total: 1,
          readChunks: ['c1'],
          chunks: [
            {
              id: 'c1',
              text: '汽车总成 AUTO-001，功率 75 kW。电机组件 AUTO-MOTOR-001 数量 1 EA，等级 A。变更为 90 kW，删除电机后替换新增电机。'
            }
          ]
        }
      ]
    })
    return { run, evidence: { sourceId, chunkId: 'c1', quote: '功率 75 kW', rationale: '测试原文直接提供' } }
  }
  async function target(mode: 'new' | 'replace' | 'delta' = 'new', base?: PbomRootEntity) {
    const t = await task(),
      itemNumber = base?.itemNumber ?? `AUTO-${randomUUID().slice(0, 8)}`
    const d = await service.prepare(scope, {
      importId: t.run.id,
      requestId: randomUUID(),
      mode,
      superBomVersionId: version.id,
      itemNumber,
      name: '汽车动力总成测试',
      sourceRevision: mode === 'new' ? 'TEST-1' : 'TEST-2',
      evidence: t.evidence,
      changeSummary: '创建独立测试草稿',
      ...(base ? { baseRootId: base.id, expectedBaseRevision: base.revision } : {})
    })
    return { ...t, d, itemNumber }
  }
  async function fill(t: Awaited<ReturnType<typeof target>>) {
    const n = await service.nodes(scope, {
      draftId: t.d.draftId,
      expectedRevision: t.d.revision,
      idempotencyKey: randomUUID(),
      changeSummary: '导入总成和组件结构',
      operations: [
        {
          op: 'upsert',
          node: {
            nodeKey: 'root',
            itemNumber: t.itemNumber,
            name: '汽车总成',
            quantity: 1,
            unit: 'SET',
            evidence: t.evidence
          }
        },
        {
          op: 'upsert',
          node: {
            nodeKey: 'motor',
            parentNodeKey: 'root',
            itemNumber: 'AUTO-MOTOR-001',
            name: '汽车电机',
            quantity: 1,
            unit: 'EA',
            superBomNodeKey: 'motor',
            componentRole: 'motor',
            structureNodeType: 'material',
            evidence: t.evidence
          }
        }
      ]
    })
    return service.features(scope, {
      draftId: t.d.draftId,
      expectedRevision: n.revision,
      idempotencyKey: randomUUID(),
      changeSummary: '识别整机与组件特征',
      features: [
        { featureKey: 'power', value: 75, evidence: t.evidence },
        { nodeKey: 'motor', featureKey: 'grade', value: 'A', evidence: t.evidence }
      ]
    })
  }
  it('creates root and component facts atomically; retries do not create another revision', async () => {
    const t = await target(),
      f = await fill(t)
    expect((await service.validate(scope, f.draftId)).status).toBe('ready')
    const input = {
      draftId: f.draftId,
      expectedRevision: f.revision,
      idempotencyKey: randomUUID(),
      changeSummary: '校验通过自动启用'
    }
    const done = await service.finalize(scope, input)
    expect(done.status).toBe('completed')
    expect((await service.finalize(scope, input)).resultRootId).toBe(done.resultRootId)
    expect(await ds.getRepository(PbomRootEntity).countBy({ itemNumber: t.itemNumber })).toBe(1)
    expect(await ds.getRepository(PbomNodeFeatureEntity).countBy({ rootId: done.resultRootId })).toBe(1)
    expect(await ds.getRepository(PbomFeatureValueEntity).countBy({ rootId: done.resultRootId })).toBe(1)
  })
  it('blocks missing required values, scope bypass, stale drafts and invalid evidence', async () => {
    const t = await target()
    await expect(
      service.prepare(
        { ...scope, organizationId: randomUUID() },
        {
          importId: t.run.id,
          requestId: randomUUID(),
          mode: 'new',
          superBomVersionId: version.id,
          itemNumber: 'AUTO-FOREIGN',
          name: '汽车',
          sourceRevision: '1',
          evidence: t.evidence,
          changeSummary: '测试跨组织拒绝'
        }
      )
    ).rejects.toThrow()
    expect((await service.validate(scope, t.d.draftId)).status).toBe('blocked')
    await expect(
      service.finalize(scope, {
        draftId: t.d.draftId,
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        changeSummary: '不完整提交应失败'
      })
    ).rejects.toThrow('不能启用')
    await expect(
      service.nodes(scope, {
        draftId: t.d.draftId,
        expectedRevision: 99,
        idempotencyKey: randomUUID(),
        changeSummary: '过期草稿写入',
        operations: [{ op: 'delete', nodeKey: 'root', subtree: true, evidence: t.evidence }]
      })
    ).rejects.toThrow('草稿修订')
    await expect(
      service.features(scope, {
        draftId: t.d.draftId,
        expectedRevision: 1,
        idempotencyKey: randomUUID(),
        changeSummary: '伪造引用拒绝',
        features: [{ featureKey: 'power', value: 75, evidence: { ...t.evidence, quote: '不存在的值' } }]
      })
    ).rejects.toThrow('证据')
    expect(await ds.getRepository(PbomRootEntity).countBy({ itemNumber: t.itemNumber })).toBe(0)
  })
  it('delta preserves component facts and changes source version inside the same lineage; concurrent stale base rolls back', async () => {
    const t = await target(),
      f = await fill(t),
      first = await service.finalize(scope, {
        draftId: f.draftId,
        expectedRevision: f.revision,
        idempotencyKey: randomUUID(),
        changeSummary: '创建基线'
      })
    const base = await ds.getRepository(PbomRootEntity).findOneByOrFail({ id: first.resultRootId })
    const a = await target('delta', base),
      b = await target('replace', base)
    const update = await service.features(scope, {
      draftId: a.d.draftId,
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
      changeSummary: '功率更新为 90 kW',
      features: [{ featureKey: 'power', value: 90, evidence: { ...a.evidence, quote: '变更为 90 kW' } }]
    })
    const newer = await service.finalize(scope, {
      draftId: update.draftId,
      expectedRevision: update.revision,
      idempotencyKey: randomUUID(),
      changeSummary: '启用增量修订'
    })
    const root = await ds.getRepository(PbomRootEntity).findOneByOrFail({ id: newer.resultRootId })
    expect(root.rootExternalKey).toBe(base.rootExternalKey)
    expect(root.revision).toBe(2)
    expect(await ds.getRepository(PbomNodeFeatureEntity).countBy({ rootId: root.id })).toBe(1)
    expect((await ds.getRepository(PbomRootEntity).findOneByOrFail({ id: base.id })).status).toBe('inactive')
    const bf = await fill(b)
    await expect(
      service.finalize(scope, {
        draftId: bf.draftId,
        expectedRevision: bf.revision,
        idempotencyKey: randomUUID(),
        changeSummary: '过期替换必须拒绝'
      })
    ).rejects.toThrow('基础 PBOM')
    expect(await ds.getRepository(PbomRootEntity).countBy({ itemNumber: base.itemNumber })).toBe(2)
  })
  it('deleting a parent requires explicit subtree intent and clears its component facts', async () => {
    const t = await target(),
      f = await fill(t)
    await expect(
      service.nodes(scope, {
        draftId: f.draftId,
        expectedRevision: f.revision,
        idempotencyKey: randomUUID(),
        changeSummary: '不允许隐式删除子树',
        operations: [{ op: 'delete', nodeKey: 'root', subtree: false, evidence: t.evidence }]
      })
    ).rejects.toThrow('subtree')
    const next = await service.nodes(scope, {
      draftId: f.draftId,
      expectedRevision: f.revision,
      idempotencyKey: randomUUID(),
      changeSummary: '明确删除整棵测试子树',
      operations: [{ op: 'delete', nodeKey: 'root', subtree: true, evidence: t.evidence }]
    })
    expect(next.nodeCount).toBe(0)
    expect(next.featureCount).toBe(1)
    expect((await service.validate(scope, next.draftId)).status).toBe('blocked')
  })
  it('rejects wrong ownership and keeps conflicting evidence blocked until an explicit resolution', async () => {
    const t = await target(),
      f = await fill(t)
    await expect(
      service.features(scope, {
        draftId: f.draftId,
        expectedRevision: f.revision,
        idempotencyKey: randomUUID(),
        changeSummary: '错误归属',
        features: [{ featureKey: 'grade', value: 'A', evidence: t.evidence }]
      })
    ).rejects.toThrow('归属')
    const conflict = await service.features(scope, {
      draftId: f.draftId,
      expectedRevision: f.revision,
      idempotencyKey: randomUUID(),
      changeSummary: '检测证据冲突',
      features: [{ featureKey: 'power', value: 90, evidence: { ...t.evidence, quote: '变更为 90 kW' } }]
    })
    expect(conflict.status).toBe('blocked')
    expect((await service.validate(scope, f.draftId)).issues.some((i) => i.code === 'evidence_conflict')).toBe(true)
    await expect(
      service.finalize(scope, {
        draftId: f.draftId,
        expectedRevision: conflict.revision,
        idempotencyKey: randomUUID(),
        changeSummary: '冲突禁止启用'
      })
    ).rejects.toThrow('不能启用')
    const resolved = await service.features(scope, {
      draftId: f.draftId,
      expectedRevision: conflict.revision,
      idempotencyKey: randomUUID(),
      changeSummary: '以明确变更记录裁决',
      features: [
        {
          featureKey: 'power',
          value: 90,
          evidence: { ...t.evidence, quote: '变更为 90 kW' },
          resolutionEvidence: { ...t.evidence, quote: '变更为 90 kW' }
        }
      ]
    })
    expect((await service.validate(scope, resolved.draftId)).status).toBe('ready')
  })
  it('serializes competing complete replacements and keeps exactly one active revision', async () => {
    const t = await target(),
      f = await fill(t),
      first = await service.finalize(scope, {
        draftId: f.draftId,
        expectedRevision: f.revision,
        idempotencyKey: randomUUID(),
        changeSummary: '创建并发测试基线'
      })
    const base = await ds.getRepository(PbomRootEntity).findOneByOrFail({ id: first.resultRootId })
    const a = await target('replace', base),
      b = await target('replace', base),
      af = await fill(a),
      bf = await fill(b)
    const results = await Promise.allSettled(
      [af, bf].map((d) =>
        service.finalize(scope, {
          draftId: d.draftId,
          expectedRevision: d.revision,
          idempotencyKey: randomUUID(),
          changeSummary: '完整替换竞争提交'
        })
      )
    )
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)
    expect(await ds.getRepository(PbomRootEntity).countBy({ itemNumber: t.itemNumber, status: 'active' })).toBe(1)
    expect(await ds.getRepository(PbomRootEntity).countBy({ itemNumber: t.itemNumber })).toBe(2)
  })
})
