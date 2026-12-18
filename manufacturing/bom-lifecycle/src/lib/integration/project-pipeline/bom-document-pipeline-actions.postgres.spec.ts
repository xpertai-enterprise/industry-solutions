jest.mock('@xpert-ai/plugin-sdk', () => ({ AssistantTaskRuntimeCapability: { key: 'platform.assistant_task' },
  ProjectAccessRuntimeCapability: { key: 'platform.project.access' }, ProjectProvisioningRuntimeCapability: { key: 'project.provision' }, ProjectPipelineProviderActionsRuntimeCapability: { key: 'provider.actions' }, ProjectPipelinesRuntimeCapability: { key: 'platform.project.pipelines' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('capabilities'),
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import type { ProjectPipelineProviderActionContext } from '@xpert-ai/plugin-sdk'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { scopedColumns } from '../../application/core/scope'
import { CaseProjectService } from '../../application/core/case-project/case-project.service'
import { DocumentBomCaseEntity, DocumentBomArtifactEntity, DocumentBomOperationEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from '../../document-bom/runtime/document-bom.entities'
import { ProductIntakeTaskService } from '../../document-bom/runtime/product-intake-task.service'
import { DocumentBomStore } from '../../document-bom/runtime/document-bom.store'
import { DocumentExecutionService, documentExecutionSchema } from '../../document-bom/runtime/document-execution.service'
import { documentExecutionView } from '../../document-bom/runtime/execution-view'
import { PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../../document-bom/workflow-keys'
import { DocumentQueryService } from '../../document-bom/runtime/document-query.service'
import { DocumentSourceService } from '../../document-bom/runtime/document-source.service'
import { studioRuntimeSchema, type StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BomPipelineRefreshEntity } from './bom-pipeline.entity'
import { BomDocumentPipelineActionsService } from './bom-document-pipeline-actions.service'
import { DOCUMENT_BOM_BLUEPRINTS } from '../../document-bom/blueprints'
import { DocumentProductService } from '../../document-bom/runtime/document-product.service'
import { BOM_PIPELINE_PROVIDER, BOM_PIPELINE_RUN_NODE } from './constants'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw new Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip

suite('BOM public document actions + original execution (PostgreSQL)', () => {
  const schema = `bom_document_actions_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const projectId = randomUUID(), requester = randomUUID(), productId = randomUUID()
  let db: DataSource, entity: LifecycleCaseEntity, document: DocumentBomCaseEntity
  let service: BomDocumentPipelineActionsService, context: ProjectPipelineProviderActionContext, state: StudioRuntime
  let executions: DocumentExecutionService
  let intakeService: ProductIntakeTaskService
  const startTask = jest.fn(), getPublishedContext = jest.fn(), listExternalAssistantBindings = jest.fn()
  const preparePipelineTask = jest.fn(), enqueue = jest.fn()
  const assertEdit = jest.fn(), listReadable = jest.fn(), refreshSources = jest.fn()
  const graph = jest.fn(), list = jest.fn(), submit = jest.fn(), instanceId = randomUUID()
  const registry = { require: (capability: { key: string }) => capability.key === 'platform.project.access' ? { assertEdit, listReadable } :
    capability.key === 'project.provision' ? { ensure: async () => undefined } :
    capability.key === 'provider.actions' ? { list, submit } :
    capability.key === 'platform.project.pipelines' ? { graph, refresh: async () => ({ status: 'queued' }), synchronize: async () => ({ instanceId, revision: 1, tasks: [] }) } :
    { startTask, getPublishedContext, listExternalAssistantBindings, preparePipelineTask } }

  beforeAll(async () => {
    const entities = [LifecycleCaseEntity, LifecycleAgentExecutionEntity, DocumentBomCaseEntity,
      DocumentBomArtifactEntity, DocumentBomOperationEntity, LifecycleCaseProductEntity, BomPipelineRefreshEntity, ProductIntakeTaskEntity,
      LifecycleSourceDocumentEntity, DocumentBomSourceSnapshotEntity]
    db = new DataSource({ type: 'postgres', url, schema, entities, synchronize: false })
    await db.initialize(); const runner = db.createQueryRunner()
    try { await runner.createSchema(schema, true)
      for (const target of entities) await runner.createTable(Table.create(db.getMetadata(target), db.driver), false, false, false)
    } finally { await runner.release() }
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })

  beforeEach(async () => {
    for (const target of [ProductIntakeTaskEntity, BomPipelineRefreshEntity, LifecycleAgentExecutionEntity, DocumentBomCaseEntity,
      DocumentBomArtifactEntity, LifecycleCaseProductEntity, LifecycleCaseEntity,
      LifecycleSourceDocumentEntity, DocumentBomSourceSnapshotEntity]) await db.getRepository(target).clear()
    for (const mock of [startTask, preparePipelineTask, enqueue, getPublishedContext, listExternalAssistantBindings, assertEdit, listReadable, refreshSources]) mock.mockReset()
    entity = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(), title: '汽车电动机产品行验收',
      flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 1, projectProvisioningXpertId: requester,
      workspaceProjectId: projectId, projectProvisioningStatus: 'ready' })
    document = await db.getRepository(DocumentBomCaseEntity).save({ ...scopedColumns(scope), caseId: entity.id,
      kind: 'contract', productsConfirmed: true })
    await seedIntakeSource(entity.id, 'contract')
    state = studioRuntimeSchema.parse({ productsConfirmed: true, caseRevision: 1, completed: false,
      products: [{ id: productId, revision: 2, phase: 'features_confirmed', input: { lineNo: '1', name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: '台', sourceReferences: [{ sourceId: randomUUID(), chunkId: 'row-1', quote: '汽车驱动电机', sourceRevision: '1' }] },
        artifacts: { context: randomUUID(), features: randomUUID() }, observations: [], changeIntents: [], extractionComplete: true,
        featureContract: [], terminology: [], materialRequests: [] }],
      sources: [{ id: randomUUID(), name: '汽车产品技术要求', status: 'recognized', revision: '1', chunks: [] }],
      contexts: [], cases: [], permissions: [] })
    getPublishedContext.mockResolvedValue({ primaryAgentKey: 'Agent_LifecycleOrchestrator', publishedVersion: '2',
      templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, templateKey: 'bom-lifecycle-orchestrator' },
      features: ['bom_lifecycle.workbench', 'bom_lifecycle.document_intake', 'bom_lifecycle.document_engineering'] })
    listExternalAssistantBindings.mockResolvedValue([{ status: 'available', primaryAgentKey: 'Agent_BomEngineer', publishedVersion: '3',
      templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, templateKey: 'bom-lifecycle-bom-engineer' } },
      { status: 'available', primaryAgentKey: 'Agent_InquiryEngineer', publishedVersion: '4',
        templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, templateKey: 'bom-lifecycle-inquiry-engineer' } }])
    startTask.mockImplementation(async (input: { conversationId: string; executionId: string }) => ({ status: 'running', taskId: randomUUID(), executionId: input.executionId, conversationId: input.conversationId, threadId: randomUUID(), executorXpertId: randomUUID() }))
    assertEdit.mockResolvedValue(projectId)
    listReadable.mockResolvedValue([{ projectId, role: 'owner', archived: false, assistantIds: [requester] }])
    const projects = new CaseProjectService(db, registry as never)
    const query = Object.assign(Object.create(DocumentQueryService.prototype), { studioStep: async () => ({ runtime: state }) })
    const sources = Object.assign(Object.create(DocumentSourceService.prototype), { refresh: refreshSources })
    const store = new DocumentBomStore(db)
    intakeService = new ProductIntakeTaskService(store, { enqueue } as never, { scopeKey: 'fixture' } as never, registry as never, projects)
    executions = new DocumentExecutionService(store, query, sources, registry as never, projects, intakeService)
    service = new BomDocumentPipelineActionsService(db, registry as never, projects, query, executions)
    context = { actor: scope, projectId, sourceKey: entity.id,
      node: { key: JSON.stringify(['product-pbom-match', productId]), expansionKey: productId, nodeKey: 'product-pbom-match',
        title: '汽车电动机 BOM 匹配', kind: 'human_gate', laneKey: 'bom-engineering', stageKey: 'product-pbom-match', taskKeys: [], evidence: [],
        state: { lifecycle: 'active', readiness: 'ready', applicability: 'selected', freshness: 'current', runtime: 'none' } },
      work: { instanceId: randomUUID(), runId: randomUUID(), roundId: randomUUID(), nodeInstanceId: randomUUID(), generation: 1, inputDigest: 'a'.repeat(64) },
      operationId: randomUUID(), actionRef: BOM_PIPELINE_RUN_NODE, sourceRevision: '', parameters: {} }
    context.sourceRevision = (await service.actions(context))[0].sourceRevision
  })

  async function seedIntakeSource(caseId: string, sourceType: 'contract' | 'sales_order') {
    const source = await db.getRepository(LifecycleSourceDocumentEntity).save({ ...scopedColumns(scope), caseId,
      sourceType, name: '汽车电机订购明细', status: 'recognized', snapshotRevision: '1' })
    await db.getRepository(DocumentBomSourceSnapshotEntity).save({ ...scopedColumns(scope), caseId,
      sourceId: source.id, sourceRevision: '1', snapshot: { sourceId: source.id, knowledgeDocumentId: randomUUID(),
        revision: '1', name: source.name, sourceType, chunks: [{ id: 'row-1',
        text: '| 序号 | 产品名称 | 型号 | 数量(台) |\n| 1 | 汽车驱动电机 | AUTO-MOTOR-001 | 1 |' }] } })
  }

  it.each(DOCUMENT_BOM_BLUEPRINTS)('creates a fresh $kind Case and submits Studio intake to its exact work node and round', async blueprint => {
    const actor = { scope: { ...scope, xpertId: requester, agentKey: 'Agent_LifecycleOrchestrator' }, surface: 'view' as const,
      agentKey: 'Agent_LifecycleOrchestrator', features: ['bom_lifecycle.workbench', 'bom_lifecycle.document_intake', 'bom_lifecycle.document_engineering'] }
    listReadable.mockImplementation(async ({ projectIds }) => projectIds.map((id: string) => ({ projectId: id, role: 'owner', archived: false, assistantIds: [requester] })))
    const creator = new DocumentProductService(new DocumentBomStore(db), {} as never, new CaseProjectService(db, registry as never))
    const input = { kind: blueprint.kind, caseNo: 'AUTO-' + randomUUID(), title: '汽车电动机流水线验证', customerCode: 'AUTO_QA', operationId: randomUUID() }
    const fresh = await creator.create(actor, input)
    await seedIntakeSource(fresh.caseId, blueprint.kind)
    expect((await creator.create(actor, input)).caseId).toBe(fresh.caseId)
    const saved = await db.getRepository(LifecycleCaseEntity).findOneByOrFail({ id: fresh.caseId })
    expect(saved).toMatchObject({ flowTemplateKey: blueprint.templateKey, flowTemplateVersion: blueprint.version, projectProvisioningStatus: 'ready' })
    const roundId = randomUUID(), nodeId = randomUUID()
    const ctx = { ...context, sourceKey: fresh.caseId, projectId: fresh.workspaceProjectId,
      node: { ...context.node, key: 'document-products', nodeKey: 'document-products', expansionKey: fresh.caseId, kind: 'work' as const, stageKey: 'intake' } }
    const target = { instanceId, nodeInstanceId: nodeId, roundId, expectedRevision: 1, generation: 1, inputDigest: 'a'.repeat(64) }
    graph.mockResolvedValue({ historical: false, instance: { ownerRef: BOM_PIPELINE_PROVIDER, sourceKey: fresh.caseId }, round: { state: 'active' }, roundId,
      nodes: [{ id: randomUUID(), projection: { ...ctx.node, kind: 'human_gate' } }, { id: nodeId, projection: ctx.node }] })
    const items = await service.actions(ctx)
    expect(items).toHaveLength(1)
    list.mockResolvedValue({ items, target })
    const raw = { caseId: fresh.caseId, nodeKey: 'document-products', expectedRevision: 1, operationId: randomUUID() }
    await expect(executions.startFromWorkbench(actor, raw, randomUUID())).rejects.toMatchObject({ code: 'pipeline_round_changed' })
    const operationId = randomUUID()
    submit.mockResolvedValue({ id: operationId, state: 'queued' })
    await expect(executions.startFromWorkbench(actor, raw, roundId)).resolves.toMatchObject({ operation: { id: operationId } })
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: fresh.workspaceProjectId }), { ...target, requestId: raw.operationId,
      actionRef: items[0].ref, sourceRevision: items[0].sourceRevision, parameters: items[0].defaults })
    expect(startTask).not.toHaveBeenCalled()
    const worker = { ...ctx, operationId, parameters: items[0].defaults, sourceRevision: items[0].sourceRevision }
    expect(await service.execute(worker)).toMatchObject({ status: 'failed', reasonCode: 'BOM_NATIVE_DISPATCH_REQUIRED' })
    const nativeDispatch = { kind: 'provider_action' as const, operationId, leaseOwner: randomUUID(), leaseFence: 1 }
    preparePipelineTask.mockImplementation(async input => input)
    const receipt = await service.execute({ ...worker, nativeDispatch })
    expect(receipt.status).toBe('succeeded')
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ projectId: fresh.workspaceProjectId, pipelineSource: { ...nativeDispatch, callKey: 'primary' } }))
    expect(await service.inspect(worker)).toEqual(receipt)
    expect(await db.getRepository(LifecycleCaseEntity).findOneByOrFail({ id: entity.id })).toMatchObject({ flowTemplateVersion: 1 })
  })

  it('dispatches the exact product through DocumentExecutionService with a pinned publication and durable receipt', async () => {
    const receipt = await service.execute(context)
    expect(receipt.status).toBe('succeeded')
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ projectId, expectedPublishedVersion: '3',
      clientMessageId: `bom-document:${context.operationId}`, context: expect.objectContaining({
        documentBomExecution: expect.objectContaining({ caseId: entity.id, productLineId: productId, expectedRevision: 2, nodeKey: 'product-pbom-match' }) }) }))
    const row = await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ caseId: entity.id })
    expect(row).toMatchObject({ productLineId: productId, operationId: context.operationId, requestId: `document:${context.operationId}`, status: 'running' })
    expect(await service.execute(context)).toEqual(receipt)
    expect(await service.inspect(context, receipt.receiptKey)).toEqual(receipt)
    expect(startTask).toHaveBeenCalledTimes(1)
    expect(await db.getRepository(BomPipelineRefreshEntity).count()).toBe(2) // intent and native receipt; replays add neither
    expect((await db.getRepository(DocumentBomCaseEntity).findOneByOrFail({ id: document.id })).productsConfirmed).toBe(true)
  })

  it('never treats preallocated native IDs as proof of dispatch or resends an unknown execution', async () => {
    startTask.mockRejectedValueOnce(new Error('response lost'))
    const receipt = await service.execute(context)
    expect(receipt.status).toBe('unknown')
    const saved = await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ caseId: entity.id })
    expect(saved.executionId).toBeTruthy()
    expect(saved.conversationId).toBeTruthy()
    expect(await service.inspect(context, receipt.receiptKey)).toEqual(receipt)
    expect(await service.execute(context)).toEqual(receipt)
    expect(startTask).toHaveBeenCalledTimes(1)
  })

  it('passes only host-issued dispatch provenance to the native Task and never mints it during observation', async () => {
    const nativeDispatch = { kind: 'provider_action' as const, operationId: context.operationId, leaseOwner: randomUUID(), leaseFence: 2 }
    const receipt = await service.execute({ ...context, nativeDispatch })
    expect(receipt.status).toBe('succeeded')
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ pipelineSource: { ...nativeDispatch, callKey: 'primary' } }))
    expect(await service.inspect(context, receipt.receiptKey)).toEqual(receipt)
    expect(startTask).toHaveBeenCalledTimes(1)
  })

  it('selects the same complete product-analysis workflow as Studio without accepting a client workflow override', async () => {
    state.products[0].phase = 'features_draft'
    const selected = { ...context, node: { ...context.node, key: JSON.stringify(['product-features', productId]), nodeKey: 'product-features' } }
    selected.sourceRevision = (await service.actions(selected))[0].sourceRevision
    const start = jest.spyOn(DocumentExecutionService.prototype, 'start').mockImplementationOnce(async (_actor, raw) => {
      const input = documentExecutionSchema.parse(raw)
      return documentExecutionView(await db.getRepository(LifecycleAgentExecutionEntity).save({ ...scopedColumns(scope),
        caseId: entity.id, productLineId: productId, nodeKey: input.nodeKey, requestId: `document:${input.operationId}`,
        operationId: input.operationId, workflow: 'flow_node', status: 'running', executionProfileKey: input.workflowKey }))
    })
    try {
      expect(await service.execute({ ...selected, parameters: { workflowKey: 'caller-override' } })).toMatchObject({ reasonCode: 'BOM_ACTION_PARAMETERS_INVALID' })
      expect(await service.execute(selected)).toMatchObject({ status: 'succeeded' })
      expect(start).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ workflowKey: PRODUCT_ANALYSIS_WORKFLOW_KEY }), { expectedPublishedVersion: '3' })
    } finally { start.mockRestore() }
  })

  it('allows drafting at a human completion gate but excludes control nodes', async () => {
    expect(await service.actions(context)).toHaveLength(1)
    expect(await service.actions({ ...context, node: { ...context.node, kind: 'work' } })).toHaveLength(1)
    for (const kind of ['router', 'terminal', 'fork', 'join', 'external_wait'] as const) {
      expect(await service.actions({ ...context, node: { ...context.node, kind } })).toEqual([])
    }
    expect(startTask).not.toHaveBeenCalled()
    expect((await db.getRepository(DocumentBomCaseEntity).findOneByOrFail({ id: document.id })).productsConfirmed).toBe(true)
  })

  it('rejects caller-supplied product, revision, authority or prompt before dispatch', async () => {
    for (const key of ['productLineId', 'expectedRevision', 'xpertId', 'expectedPublishedVersion', 'userGuidance']) {
      expect(await service.execute({ ...context, parameters: { [key]: 'injected' } })).toMatchObject({ reasonCode: 'BOM_ACTION_PARAMETERS_INVALID' })
    }
    expect(startTask).not.toHaveBeenCalled()
  })

  it('rejects stale product/source/publication facts before reserving an execution', async () => {
    state.products[0].revision++
    expect(await service.execute(context)).toMatchObject({ reasonCode: 'BOM_ACTION_REVISION_CHANGED' })
    state.products[0].revision--; state.sources[0].revision = '2'
    expect(await service.execute(context)).toMatchObject({ reasonCode: 'BOM_ACTION_REVISION_CHANGED' })
    state.sources[0].revision = '1'
    const bindings = await listExternalAssistantBindings(); bindings[0].publishedVersion = '5'
    expect(await service.execute(context)).toMatchObject({ reasonCode: 'BOM_ACTION_REVISION_CHANGED' })
    expect(startTask).not.toHaveBeenCalled()
  })

  it('does not route another product, another Project, or another actor to the receipt', async () => {
    const receipt = await service.execute(context)
    for (const other of [
      { ...context, projectId: randomUUID() },
      { ...context, actor: { ...scope, userId: randomUUID() } },
      { ...context, actor: { ...scope, organizationId: randomUUID() } },
      { ...context, node: { ...context.node, expansionKey: randomUUID() } }
    ]) expect((await service.inspect(other, receipt.receiptKey)).status).toBe('unknown')
    assertEdit.mockRejectedValue(new Error('Project access revoked'))
    await expect(service.inspect(context, receipt.receiptKey)).rejects.toThrow('Project access revoked')
  })

  it('rejects missing/ambiguous role bindings and unavailable document authority', async () => {
    const bindings = await listExternalAssistantBindings()
    listExternalAssistantBindings.mockResolvedValue([...bindings, bindings[0]])
    expect(await service.actions(context)).toEqual([])
    listExternalAssistantBindings.mockResolvedValue([])
    expect(await service.actions(context)).toEqual([])
    listExternalAssistantBindings.mockResolvedValue(bindings)
    getPublishedContext.mockResolvedValue({ ...(await getPublishedContext()), features: ['bom_lifecycle.workbench'] })
    expect(await service.actions(context)).toEqual([])
  })

  it('offers product identification only for the Case node with readable, unconfirmed sources', async () => {
    await db.getRepository(DocumentBomCaseEntity).update(document.id, { productsConfirmed: false })
    const intake = { ...context, node: { ...context.node, key: 'document-products', nodeKey: 'document-products', expansionKey: entity.id } }
    expect(await service.actions(intake)).toHaveLength(1)
    expect(await service.actions({ ...intake, node: { ...intake.node, expansionKey: productId } })).toEqual([])
    state.sources[0].status = 'processing'
    expect(await service.actions(intake)).toEqual([])
    state.sources[0].status = 'recognized'
    await db.getRepository(DocumentBomCaseEntity).update(document.id, { productsConfirmed: true })
    expect(await service.actions(intake)).toEqual([])
  })

  async function intakeAction() {
    await db.getRepository(DocumentBomCaseEntity).update(document.id, { productsConfirmed: false })
    state.productsConfirmed = false
    const selected = { ...context, node: { ...context.node, key: 'document-products', nodeKey: 'document-products', expansionKey: entity.id },
      nativeDispatch: { kind: 'provider_action' as const, operationId: context.operationId, leaseOwner: randomUUID(), leaseFence: 1 } }
    selected.sourceRevision = (await service.actions(selected))[0].sourceRevision
    return selected
  }
  it('commits intake intent before host preparation and persists its exact input before background dispatch', async () => {
    const selected = await intakeAction()
    preparePipelineTask.mockImplementationOnce(async input => {
      const staged = await db.getRepository(ProductIntakeTaskEntity).findOneByOrFail({ caseId: entity.id })
      expect(staged.state.dispatch).toEqual({ input, claimed: false })
      expect(await intakeService.dispatchPending(scope, entity.id)).toBeNull()
      expect(startTask).not.toHaveBeenCalled()
      return input
    })
    expect(await service.execute(selected)).toMatchObject({ status: 'succeeded' })
    const saved = await db.getRepository(ProductIntakeTaskEntity).findOneByOrFail({ caseId: entity.id })
    expect(saved.state.dispatch).toMatchObject({ claimed: true, pipelinePrepared: true })
    expect(startTask).toHaveBeenCalledWith(saved.state.dispatch!.input)
    await intakeService.dispatchPending(scope, entity.id)
    expect(startTask).toHaveBeenCalledTimes(1)
    expect(preparePipelineTask).toHaveBeenCalledTimes(1)
  })
  it('keeps the supported native dispatch schema even when legacy continuation capabilities are advertised', async () => {
    const selected = await intakeAction()
    preparePipelineTask.mockImplementationOnce(async input => input)
    expect(await service.execute({ ...selected, hostCapabilities: { protocols: [1],
      features: { 'pipeline.provider_native_continuation': [1] } } })).toMatchObject({ status: 'succeeded' })
    const saved = await db.getRepository(ProductIntakeTaskEntity).findOneByOrFail({ caseId: entity.id })
    expect(saved.state.dispatch?.input.pipelineSource).toEqual({ ...selected.nativeDispatch, callKey: 'primary' })
    expect(startTask).toHaveBeenCalledWith(saved.state.dispatch!.input)
    for (const injected of [{ pipelineContinuations: true }, { pipelineSource: saved.state.dispatch?.input.pipelineSource }]) {
      expect(documentExecutionSchema.safeParse({ caseId: entity.id, nodeKey: 'document-products',
        expectedRevision: 1, operationId: 'injected', ...injected }).success).toBe(false)
    }
  })
  it('retains a failed preparation without dispatching or minting a new authorization from inspection', async () => {
    const selected = await intakeAction()
    preparePipelineTask.mockRejectedValueOnce(new Error('preparation response lost'))
    await expect(service.execute(selected)).rejects.toThrow('preparation response lost')
    expect((await service.inspect(context)).status).toBe('unknown')
    expect((await service.execute(selected)).status).toBe('unknown')
    expect(await intakeService.dispatchPending(scope, entity.id)).toBeNull()
    expect(startTask).not.toHaveBeenCalled()
    expect(preparePipelineTask).toHaveBeenCalledTimes(1)
    expect((await db.getRepository(ProductIntakeTaskEntity).findOneByOrFail({ caseId: entity.id })).state.dispatch?.claimed).toBe(false)
  })

  it('keeps human actions and completed product results outside the Agent action', async () => {
    for (const nodeKey of ['product-bom-draft', 'product-change-router', 'case-complete']) {
      expect(await service.actions({ ...context, node: { ...context.node, nodeKey } })).toEqual([])
    }
    for (const phase of ['locked', 'reused'] as const) {
      state.products[0].phase = phase
      expect(await service.actions(context)).toEqual([])
    }
    expect(startTask).not.toHaveBeenCalled()
  })
})
