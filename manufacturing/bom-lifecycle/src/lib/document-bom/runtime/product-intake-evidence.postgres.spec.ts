jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: Function) => target, PluginJobProcessor: () => () => undefined,
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined },
  createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))
jest.mock('@langchain/core/callbacks/dispatch', () => ({ dispatchCustomEvent: jest.fn() }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import { WorkflowNodeTypeEnum } from '@xpert-ai/contracts'
import { scopedColumns } from '../../application/core/scope'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity, LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { BomPipelineRefreshEntity } from '../../integration/project-pipeline/bom-pipeline.entity'
import { createDocumentBomPreview } from '../preview'
import { documentBomBlueprint } from '../blueprints'
import { DocumentBomStore } from './document-bom.store'
import { DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, DocumentBomSourceReadEntity,
  LifecycleCaseProductEntity, ProductIntakeTaskEntity, DocumentBomOperationEntity } from './document-bom.entities'
import { DocumentProductService } from './document-product.service'
import { DocumentSourceService } from './document-source.service'
import { DocumentRuntimeService } from './document-runtime.service'
import { DocumentMiddlewareTools } from './document.middleware'
import { loadProductIdentification } from './product-identification-store'
import { studioRuntimeSchema } from './ui-contracts'

const url = process.env['XPERT_PIPELINE_TEST_DATABASE_URL']
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('product intake with an ambiguous source table', () => {
  const schema = `intake_evidence_${randomUUID().replace(/-/g, '')}`
  const entities = [LifecycleCaseEntity, LifecycleSourceDocumentEntity, LifecycleAgentExecutionEntity, DocumentBomCaseEntity,
    DocumentBomSourceSnapshotEntity, DocumentBomSourceReadEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity,
    DocumentBomOperationEntity, BomPipelineRefreshEntity]
  let db: DataSource
  beforeAll(async () => {
    db = new DataSource({ type: 'postgres', url, schema, entities })
    await db.initialize()
    const runner = db.createQueryRunner()
    try { await runner.createSchema(schema, true); for (const target of entities) await runner.createTable(Table.create(db.getMetadata(target), db.driver), false, false, false) }
    finally { await runner.release() }
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })

  async function intake(kind: 'contract' | 'sales_order', terms: string) {
    const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(), xpertId: randomUUID() }
    const columns = scopedColumns(scope), blueprint = documentBomBlueprint(kind)
    const agentKey = 'Agent_InquiryEngineer', operationId = randomUUID(), conversationId = randomUUID()
    const { id: caseId } = await db.getRepository(LifecycleCaseEntity).save({ ...columns, title: '产品明细', caseNo: randomUUID(),
      flowTemplateKey: blueprint.templateKey, flowTemplateVersion: blueprint.version, workspaceProjectId: randomUUID(), projectProvisioningStatus: 'ready' })
    const document = await db.getRepository(DocumentBomCaseEntity).save({ ...columns, caseId, kind, productsConfirmed: false })
    const chunks = [{ id: 'rows', page: 1, text: '| 序号 | 型号 | 订货数量 |\n| 1 | A-1 | 3 |\n| 2 | A-2 | 2 |\n| 3 | A-3 | 5 |\n| 4 | A-4 | 1 |' },
      { id: 'terms', page: 2, text: terms }]
    const { id: sourceId } = await db.getRepository(LifecycleSourceDocumentEntity).save({ ...columns, caseId,
      sourceType: kind, name: '明细', status: 'recognized', snapshotRevision: 'r1' })
    await db.getRepository(DocumentBomSourceSnapshotEntity).save({ ...columns, caseId, sourceId, sourceRevision: 'r1',
      snapshot: { sourceId, knowledgeDocumentId: randomUUID(), revision: 'r1', name: '明细', sourceType: kind, chunks } })
    const current = () => loadProductIdentification(db.manager, scope, document)
    const { summary } = await current()
    await db.getRepository(ProductIntakeTaskEntity).save({ ...columns, caseId, status: 'running', state: {
      userId: scope.userId, requesterXpertId: scope.xpertId, requesterAgentKey: agentKey, rootOperationId: operationId, executionOperationId: operationId,
      workflowKey: 'bom-extract-contract-products', fingerprint: summary.fingerprint, attempt: 0, lastAssigned: 0, noProgress: 0, startedAt: new Date().toISOString() } })
    await db.getRepository(LifecycleAgentExecutionEntity).save({ ...columns, caseId, operationId, conversationId, agentKey, executorXpertId: scope.xpertId,
      workflow: 'flow_node', nodeKey: 'document-products', status: 'running', requestId: `document:${operationId}` })
    const store = new DocumentBomStore(db), sources = new DocumentSourceService(store, undefined!, undefined!)
    jest.spyOn(sources, 'refresh').mockResolvedValue([])
    const products = new DocumentProductService(store, undefined!, undefined!)
    const service = new DocumentRuntimeService(products, undefined!, sources, undefined!, undefined!, undefined!, undefined!, undefined!, undefined!)
    const runtime = studioRuntimeSchema.parse({ productsConfirmed: false, caseRevision: document.revision, completed: false,
      products: [], sources: [{ id: sourceId, revision: 'r1', name: '明细', status: 'recognized', chunks }], contexts: [], cases: [], permissions: [] })
    const middleware = await new DocumentMiddlewareTools(service, { get: jest.fn(async () => ({ item: createDocumentBomPreview(kind), runtime })) },
      sources, store, { list: jest.fn() }, undefined!).build({ ...scope, agentKey, conversationId,
        tools: new Map(), runtime: { createModelClient: jest.fn(), wrapWorkflowNodeExecution: jest.fn() },
        node: { id: 'intake', key: 'intake', type: WorkflowNodeTypeEnum.MIDDLEWARE, provider: 'intake' }
      }, 'intake', { nodeKey: 'document-products' })
    const config = { configurable: { context: { documentBomExecution: { caseId, operationId, nodeKey: 'document-products' } } } }
    async function invoke(name: string, args: object) {
      const tool = middleware.tools!.find(t => t.name === 'bom_lifecycle_' + name)!
      const result = await tool.invoke({ type: 'tool_call', name: tool.name, id: randomUUID(), args }, config)
      return JSON.parse(result.content)
    }
    const { productBatch } = await invoke('document_context', { caseId })
    const rowIds = (await current()).rows.map(r => r.rowId)
    expect(rowIds).toHaveLength(4)
    const save = (ids: string[], reviewRows?: object[]) => invoke('document_save_product_rows', { batchRef: productBatch.batchRef, rowIds: ids, reviewRows })
    expect(await save(rowIds)).toMatchObject({ reviewRows: 0, automaticRows: 4, nextAction: 'read_next_batch' })
    return { current, rowIds, save, caseId, scope, agentKey, products, invoke,
      read: (view: 'rows' | 'text', offset = 0) => invoke('document_read_source', { caseId, sourceId, view, offset }) }
  }

  it.each(['contract', 'sales_order'] as const)('persists all four %s drafts using their rows and a separate page of terms', async kind => {
    const f = await intake(kind, '本表产品均为驱动电机，订货数量单位为台。')
    const table = await f.read('rows'), text = await f.read('text')
    const evidenceIds = [table.chunks[0].evidenceId, text.chunks[1].evidenceId]
    const products = f.rowIds.map((rowId, i) => ({ lineNo: String(i + 1), model: 'A-' + (i + 1), rowIds: [rowId],
      name: '驱动电机', unit: '台', orderQuantity: [3, 2, 5, 1][i], evidenceIds }))
    const saved = await f.invoke('upsert_case_products', { caseId: f.caseId, products, changeSummary: '按明细和补充条款保存产品' })
    expect(saved.items).toEqual(products.map(() => expect.objectContaining({ status: 'saved' })))
    const persisted = await f.current()
    expect(persisted.summary).toMatchObject({ productCount: 4, assignedRows: 4, reviewRows: 0, nextAction: 'human_confirmation' })
    expect(persisted.products.map(p => p.input.rawExtraction?.rows[0].rowId)).toEqual(f.rowIds)
    for (const p of persisted.products) expect(p.input.sourceReferences).toMatchObject([{ chunkId: 'rows' }, { chunkId: 'terms' }])
    expect(await db.getRepository(DocumentBomCaseEntity).findOneByOrFail({ caseId: f.caseId })).toMatchObject({ productsConfirmed: false })
  })

  it('requires reading the current source before releasing unresolved rows to an operator', async () => {
    const f = await intake('contract', '产品名称为驱动电机。')
    const review = f.rowIds.map(rowId => ({ rowId, reason: '明细和条款均缺少订货单位' }))
    await f.read('text', 1)
    const terms = await db.getRepository(DocumentBomSourceReadEntity).findOneByOrFail({ caseId: f.caseId, chunkId: 'terms' })
    const read = { ...scopedColumns(f.scope), caseId: f.caseId, productScope: 'case', sourceId: terms.sourceId, chunkId: 'rows' }
    await db.getRepository(DocumentBomSourceReadEntity).save([
      { ...read, operationId: randomUUID(), sourceRevision: terms.sourceRevision },
      { ...read, operationId: terms.operationId, sourceRevision: 'outdated' }
    ])
    expect(await f.save([], review)).toMatchObject({ reviewRows: 0, automaticRows: 4,
      items: review.map(() => ({ status: 'failed', code: 'product_source_check_required' })) })
    await f.read('rows')
    await f.read('text')
    expect(await f.save([], review)).toMatchObject({ reviewRows: 4, automaticRows: 0 })
    expect((await f.current()).summary).toMatchObject({ productCount: 0, canConfirm: false, nextAction: 'resolve_issues' })
    const caseId = f.caseId
    await db.getRepository(LifecycleAgentExecutionEntity).update({ caseId }, { status: 'succeeded' })
    await db.getRepository(ProductIntakeTaskEntity).update({ caseId }, { status: 'paused' })
    const actor = { surface: 'view' as const, agentKey: f.agentKey, scope: f.scope, features: ['bom_lifecycle.document_intake'] }
    await f.products.resetProducts(actor, { caseId, expectedRevision: 1, operationId: randomUUID() })
    const retried = await f.current()
    expect(retried.summary).toMatchObject({ productCount: 0, reviewRows: 0, automaticRows: 4, nextAction: 'read_next_batch' })
    expect(retried.pending.map(row => row.rowId)).toEqual(f.rowIds)
  })
})
