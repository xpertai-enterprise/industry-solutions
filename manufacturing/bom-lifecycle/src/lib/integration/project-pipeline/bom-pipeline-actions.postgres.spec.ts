jest.mock('@xpert-ai/plugin-sdk', () => ({ AssistantTaskRuntimeCapability: { key: 'platform.assistant_task' },
  ProjectAccessRuntimeCapability: { key: 'platform.project.access' }, ProjectPipelinesRuntimeCapability: { key: 'platform.project.pipelines' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('capabilities'),
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import type { ProjectPipelineProviderActionContext } from '@xpert-ai/plugin-sdk'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity, RequirementBaselineEntity, RequirementExtractionRunEntity } from '../../infrastructure/entities'
import { scopedColumns } from '../../application/core/scope'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { FlowCaseProjectionService } from '../../application/flow/flow-case-projection.service'
import { FlowAccessPolicyService } from '../../application/flow/flow-access-policy.service'
import { FlowExecutionProfileRegistry } from '../../application/flow/flow-execution-profile.registry'
import { FlowNodeExecutionService } from '../../application/flow/flow-node-execution.service'
import { CaseAgentDispatchService } from '../../application/core/case-project/case-agent-dispatch.service'
import { CaseProjectService } from '../../application/core/case-project/case-project.service'
import { InquiryWorkbenchService } from '../../application/nodes/requirement-baseline/inquiry-workbench.service'
import { BOM_LIFECYCLE_AGENT_KEYS, BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from '../../assistant/assistant-role.constants'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BomPipelineRefreshEntity } from './bom-pipeline.entity'
import { BomPipelineActionsService } from './bom-pipeline-actions.service'
import { bomPipelineDefinition, bomPipelineSnapshot } from './bom-pipeline.mapping'
import { BOM_PIPELINE_RUN_NODE } from './constants'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw new Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('BOM public action adapter + original dispatch on PostgreSQL', () => {
  const schema = `bom_actions_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }, projectId = randomUUID(), requester = randomUUID()
  const templates = new FlowTemplateRegistry(), projector = new FlowCaseProjectionService(templates), policy = new FlowAccessPolicyService()
  let db: DataSource, entity: LifecycleCaseEntity, service: BomPipelineActionsService, context: ProjectPipelineProviderActionContext
  let overview: ReturnType<typeof makeOverview>
  let baseline: RequirementBaselineEntity | null
  const startTask = jest.fn(), getPublishedContext = jest.fn(), listExternalAssistantBindings = jest.fn(), executionProject = jest.fn(), listReadable = jest.fn()
  const beginExtraction = jest.fn(), linkAssistantExecution = jest.fn(), failRun = jest.fn(), getTaskStatus = jest.fn()
  const runtime = { require: (capability: { key: string }) => capability.key === 'platform.project.access' ? { assertEdit: executionProject, listReadable } :
    capability.key === 'platform.project.pipelines' ? { synchronize: async () => ({ instanceId: randomUUID(), revision: 1, tasks: [] }) } :
    { startTask, getPublishedContext, listExternalAssistantBindings, getTaskStatus } }
  const makeOverview = () => {
    const summary = { id: entity.id, caseNo: entity.caseNo, title: entity.title, caseType: entity.caseType,
      stage: entity.stage, revision: entity.revision, flowTemplateKey: entity.flowTemplateKey, flowTemplateVersion: entity.flowTemplateVersion,
      counts: { sourceCount: baseline ? 1 : 0, technicalNoticeSourceCount: baseline ? 1 : 0, requirementCount: 0, bomLineCount: 0, openMaterialRequestCount: 0 },
      references: { baselineId: entity.baselineId }, baseline,
      ...(baseline ? { masterDataContext: { superBom: { familyCode: 'AUTO-MOTOR-001', version: '1' } } } : {}), artifacts: {} }
    return { ...summary, flow: projector.project(summary) }
  }
  beforeAll(async () => {
    const entities = [LifecycleCaseEntity, LifecycleAgentExecutionEntity, BomPipelineRefreshEntity, RequirementBaselineEntity, RequirementExtractionRunEntity]
    db = new DataSource({ type: 'postgres', url, schema, entities, synchronize: false })
    await db.initialize(); const runner = db.createQueryRunner()
    try { await runner.createSchema(schema, true)
      for (const target of entities) await runner.createTable(Table.create(db.getMetadata(target), db.driver), false, false, false)
    } finally { await runner.release() }
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })
  beforeEach(async () => {
    for (const target of [RequirementExtractionRunEntity, RequirementBaselineEntity, BomPipelineRefreshEntity, LifecycleAgentExecutionEntity, LifecycleCaseEntity]) await db.getRepository(target).clear()
    for (const mock of [startTask, getPublishedContext, listExternalAssistantBindings, executionProject, listReadable, beginExtraction, linkAssistantExecution, failRun, getTaskStatus]) mock.mockReset()
    baseline = null
    beginExtraction.mockResolvedValue({ disposition: 'created', run: { id: randomUUID(), contractId: randomUUID(), status: 'collecting', targetRequirementKeys: [] } })
    entity = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(), title: '汽车制动总成资料检查',
      flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 4, projectProvisioningXpertId: requester,
      workspaceProjectId: projectId, projectProvisioningStatus: 'ready' })
    overview = makeOverview()
    const source = overview.flow.nodes.find(node => node.nodeKey === 'source-package')!
    getPublishedContext.mockResolvedValue({ primaryAgentKey: BOM_LIFECYCLE_AGENT_KEYS.orchestrator, publishedVersion: '2',
      templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, templateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.orchestrator },
      features: source.requiredFeatureKeys, availableAgents: [] })
    listExternalAssistantBindings.mockResolvedValue([{ title: '技术征询助手', name: '技术征询助手', status: 'available',
      primaryAgentKey: source.executorAgentKey, publishedVersion: '3',
      templateSource: { templateId: 'inquiry', templateKey: source.assistantTemplateKey, pluginName: BOM_LIFECYCLE_PLUGIN_NAME } }])
    startTask.mockResolvedValue({ status: 'running', executionId: randomUUID(), threadId: randomUUID(), executorXpertId: randomUUID() })
    executionProject.mockResolvedValue(projectId)
    listReadable.mockResolvedValue([{ projectId, role: 'owner', archived: false, assistantIds: [requester] }])
    const dispatch = new CaseAgentDispatchService(db, new CaseProjectService(db, runtime as never), runtime as never)
    const query = { getCaseOverview: async () => overview }
    const workbench = new InquiryWorkbenchService(runtime as never,
      { knowledgeFoldersForRetrieval: async () => ({}) } as never, dispatch, db,
      { beginExtraction, linkAssistantExecution, failRun } as never)
    const executions = new FlowNodeExecutionService(runtime as never, query as never, new FlowExecutionProfileRegistry(), policy,
      workbench, dispatch, db)
    service = new BomPipelineActionsService(db, runtime as never, query as never, policy, dispatch, executions)
    const snapshot = bomPipelineSnapshot({ caseId: entity.id, title: entity.title, definition: bomPipelineDefinition(templates, overview.flow),
      inputDigest: 'a'.repeat(64), flow: overview.flow, executions: [] })
    context = { actor: scope, projectId, sourceKey: entity.id, node: snapshot.nodes.find(node => node.nodeKey === 'source-package')!,
      work: { instanceId: randomUUID(), runId: randomUUID(), roundId: randomUUID(), nodeInstanceId: randomUUID(), generation: 1, inputDigest: 'a'.repeat(64) },
      operationId: randomUUID(), actionRef: BOM_PIPELINE_RUN_NODE, sourceRevision: '', parameters: { userGuidance: '仅检查已有资料与缺失项。' } }
    context.sourceRevision = (await service.actions(context))[0].sourceRevision
  })
  async function prepareBaseline(nodeKey: 'requirement-baseline' | 'technical-notice-baseline') {
    baseline = await db.getRepository(RequirementBaselineEntity).save({ ...scopedColumns(scope), caseId: entity.id,
      revision: 1, status: 'draft', changeSummary: '汽车电动机合成基线' })
    entity.baselineId = baseline.id
    if (nodeKey === 'technical-notice-baseline') { entity.flowTemplateKey = 'technical_notice_bom_change'; entity.flowTemplateVersion = 3 }
    await db.getRepository(LifecycleCaseEntity).save(entity)
    overview = makeOverview()
    const node = overview.flow.nodes.find(node => node.nodeKey === nodeKey)!
    getPublishedContext.mockResolvedValue({ ...(await getPublishedContext()), features: node.requiredFeatureKeys })
    listExternalAssistantBindings.mockResolvedValue([{ title: '汽车工程助手', name: '汽车工程助手', status: 'available',
      primaryAgentKey: node.executorAgentKey, publishedVersion: 'baseline-3',
      templateSource: { templateId: 'baseline', templateKey: node.assistantTemplateKey, pluginName: BOM_LIFECYCLE_PLUGIN_NAME } }])
    context.node = bomPipelineSnapshot({ caseId: entity.id, title: entity.title, definition: bomPipelineDefinition(templates, overview.flow),
      inputDigest: 'a'.repeat(64), flow: overview.flow, executions: [] }).nodes.find(node => node.nodeKey === nodeKey)!
    const actions = await service.actions(context)
    context.sourceRevision = actions[0]?.sourceRevision ?? ''
    return actions
  }
  it('preserves a historical notice baseline without exposing a dispatch action', async () => {
    expect(await prepareBaseline('technical-notice-baseline')).toEqual([])
    expect((await service.execute(context)).status).toBe('failed')
    expect(startTask).not.toHaveBeenCalled()
    expect(beginExtraction).not.toHaveBeenCalled()
    const stored = await db.getRepository(RequirementBaselineEntity).findOneByOrFail({ id: baseline!.id })
    expect(stored.status).toBe('draft')
    expect(stored.revision).toBe(1)
  })
  it('uses the governed extraction envelope and pinned publication for requirement-baseline', async () => {
    const nodeKey = 'requirement-baseline'
    expect(await prepareBaseline(nodeKey)).toHaveLength(1)
    const result = await service.execute(context)
    expect(result.status).toBe('succeeded')
    expect(beginExtraction).toHaveBeenCalledWith(expect.objectContaining({ baselineId: baseline!.id, requestId: context.operationId }))
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ expectedPublishedVersion: 'baseline-3', projectId,
      clientMessageId: `bom-lifecycle-inquiry:${context.operationId}`, context: expect.objectContaining({ nodeKey, baselineId: baseline!.id }) }))
    expect(await service.execute(context)).toEqual(result)
    expect(await service.inspect(context, result.receiptKey)).toEqual(result)
    expect(startTask).toHaveBeenCalledTimes(1); expect(beginExtraction).toHaveBeenCalledTimes(1)
    expect((await db.getRepository(RequirementBaselineEntity).findOneByOrFail({ id: baseline!.id })).status).toBe('draft')
  })
  it('requires a current draft baseline and rejects baseline revision drift before extraction', async () => {
    await prepareBaseline('requirement-baseline')
    await db.getRepository(RequirementBaselineEntity).update({ id: baseline!.id }, { revision: 2 })
    expect(await service.execute(context)).toMatchObject({ status: 'failed', reasonCode: 'BOM_ACTION_REVISION_CHANGED' })
    await db.getRepository(RequirementBaselineEntity).update({ id: baseline!.id }, { status: 'locked' })
    expect(await service.actions(context)).toEqual([])
    await db.getRepository(RequirementBaselineEntity).update({ id: baseline!.id }, { status: 'draft', caseId: randomUUID() })
    expect(await service.actions(context)).toEqual([])
    expect(beginExtraction).not.toHaveBeenCalled(); expect(startTask).not.toHaveBeenCalled()
  })
  it('pins native identities and passes host provenance through baseline extraction without changing its completion gate', async () => {
    await prepareBaseline('requirement-baseline')
    const nativeDispatch = { kind: 'provider_action' as const, operationId: context.operationId, leaseOwner: randomUUID(), leaseFence: 1 }
    const receipt = await service.execute({ ...context, nativeDispatch })
    expect(receipt.status).toBe('succeeded')
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ executionId: expect.any(String), conversationId: expect.any(String),
      pipelineSource: { ...nativeDispatch, callKey: 'primary' }, expectedPublishedVersion: 'baseline-3' }))
    expect(await service.inspect(context, receipt.receiptKey)).toEqual(receipt)
    expect(startTask).toHaveBeenCalledTimes(1)
    expect((await db.getRepository(RequirementBaselineEntity).findOneByOrFail({ id: baseline!.id })).status).toBe('draft')
  })
  it.each(['initial', 'supplemental'] as const)('does not overlap an unfinished %s extraction run', async kind => {
    await prepareBaseline('requirement-baseline')
    await db.getRepository(RequirementExtractionRunEntity).save({ ...scopedColumns(scope), caseId: entity.id, baselineId: baseline!.id,
      contractId: randomUUID(), requestId: randomUUID(), status: 'collecting', kind, mode: 'production' })
    expect(await service.actions(context)).toEqual([])
    expect(await service.execute(context)).toMatchObject({ status: 'failed', reasonCode: 'BOM_ACTION_REVISION_CHANGED' })
    expect(beginExtraction).not.toHaveBeenCalled(); expect(startTask).not.toHaveBeenCalled()
  })
  it('keeps a lost baseline dispatch receipt unknown and inspects without restarting extraction', async () => {
    await prepareBaseline('requirement-baseline'); startTask.mockRejectedValueOnce(new Error('response lost'))
    const first = await service.execute(context)
    expect(first.status).toBe('unknown')
    expect(await service.execute(context)).toEqual(first); expect(await service.inspect(context, first.receiptKey)).toEqual(first)
    expect(startTask).toHaveBeenCalledTimes(1); expect(beginExtraction).toHaveBeenCalledTimes(1)
  })
  it('allows an explicit new action to reconcile a terminal initial task, while retaining its original receipt', async () => {
    await prepareBaseline('requirement-baseline')
    const first = await service.execute(context)
    const previous = await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ id: first.receiptKey })
    previous.status = 'succeeded'; previous.taskId = randomUUID()
    await db.getRepository(LifecycleAgentExecutionEntity).save(previous)
    const run = await db.getRepository(RequirementExtractionRunEntity).save({ ...scopedColumns(scope), caseId: entity.id,
      baselineId: baseline!.id, contractId: randomUUID(), requestId: previous.requestId, taskId: previous.taskId,
      executionId: previous.executionId, status: 'collecting', kind: 'initial', mode: 'production' })
    beginExtraction.mockReset().mockResolvedValueOnce({ disposition: 'existing_active', run })
      .mockResolvedValueOnce({ disposition: 'created', run: { ...run, id: randomUUID(), requestId: randomUUID() } })
    getTaskStatus.mockResolvedValue({ status: 'succeeded', executionId: previous.executionId, taskId: previous.taskId })
    const actions = await service.actions(context)
    expect(actions).toHaveLength(1)
    expect(actions[0].sourceRevision).not.toBe(context.sourceRevision)
    const next = { ...context, operationId: randomUUID(), sourceRevision: actions[0].sourceRevision }
    expect(await service.execute(next)).toMatchObject({ status: 'succeeded' })
    expect(failRun).toHaveBeenCalledWith(expect.objectContaining({ runId: run.id }))
    expect(startTask).toHaveBeenCalledTimes(2)
    expect(await service.execute(context)).toEqual(first)
    expect(startTask).toHaveBeenCalledTimes(2)
  })
  it.each(['running', 'unknown', 'foreign-receipt', 'unlinked'])(
    'keeps an unfinished initial extraction unavailable for %s', async reason => {
      await prepareBaseline('requirement-baseline')
      const first = await service.execute(context)
      const previous = await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ id: first.receiptKey })
      previous.status = reason === 'running' || reason === 'unknown' ? reason : 'succeeded'
      previous.taskId = randomUUID()
      if (reason === 'foreign-receipt') previous.caseId = randomUUID()
      await db.getRepository(LifecycleAgentExecutionEntity).save(previous)
      await db.getRepository(RequirementExtractionRunEntity).save({ ...scopedColumns(scope), caseId: entity.id,
        baselineId: baseline!.id, contractId: randomUUID(), requestId: previous.requestId,
        taskId: reason === 'unlinked' ? null : previous.taskId, executionId: previous.executionId,
        status: 'collecting', kind: 'initial', mode: 'production' })
      expect(await service.actions(context)).toEqual([])
    }
  )
  it('does not replace a terminal receipt when its current native status cannot be confirmed', async () => {
    await prepareBaseline('requirement-baseline')
    const first = await service.execute(context)
    const previous = await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ id: first.receiptKey })
    previous.status = 'succeeded'; previous.taskId = randomUUID()
    await db.getRepository(LifecycleAgentExecutionEntity).save(previous)
    const run = await db.getRepository(RequirementExtractionRunEntity).save({ ...scopedColumns(scope), caseId: entity.id,
      baselineId: baseline!.id, contractId: randomUUID(), requestId: previous.requestId, taskId: previous.taskId,
      executionId: previous.executionId, status: 'collecting', kind: 'initial', mode: 'production' })
    beginExtraction.mockResolvedValueOnce({ disposition: 'existing_active', run })
    getTaskStatus.mockResolvedValueOnce({ status: 'unknown' })
    const actions = await service.actions(context)
    expect(await service.execute({ ...context, operationId: randomUUID(), sourceRevision: actions[0].sourceRevision }))
      .toMatchObject({ status: 'unknown', reasonCode: 'BOM_DISPATCH_RECEIPT_PENDING' })
    expect(failRun).not.toHaveBeenCalled(); expect(startTask).toHaveBeenCalledTimes(1)
  })
  it('uses published capabilities, the original domain dispatch and a stable operation receipt', async () => {
    const result = await service.execute(context)
    expect(result).toMatchObject({ status: 'succeeded', receiptKey: expect.any(String) })
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ projectId, expectedPublishedVersion: '3',
      clientMessageId: `bom-lifecycle-flow-node:${context.operationId}`, target: expect.objectContaining({ requesterXpertId: requester }) }))
    expect(await service.execute(context)).toEqual(result)
    expect(await service.inspect(context, result.receiptKey)).toEqual(result)
    expect(startTask).toHaveBeenCalledTimes(1)
    const saved = await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ caseId: entity.id })
    expect(saved).toMatchObject({ requestId: context.operationId, createdById: scope.userId, status: 'running' })
    expect((await db.getRepository(LifecycleCaseEntity).findOneByOrFail({ id: entity.id })).revision).toBe(entity.revision)
    expect(await service.actions(context)).toEqual([])
  })
  it('revalidates domain and publication revisions before dispatch', async () => {
    overview.revision++
    expect(await service.execute(context)).toMatchObject({ status: 'failed', reasonCode: 'BOM_ACTION_REVISION_CHANGED' })
    overview.revision--; getPublishedContext.mockResolvedValue({ ...(await getPublishedContext()), publishedVersion: '4' })
    expect(await service.execute(context)).toMatchObject({ status: 'failed', reasonCode: 'BOM_ACTION_REVISION_CHANGED' })
    expect(startTask).not.toHaveBeenCalled()
  })
  it('does not invent missing features or accept a product-line execution envelope', async () => {
    getPublishedContext.mockResolvedValue({ ...(await getPublishedContext()), features: [] })
    expect(await service.actions(context)).toEqual([])
    expect(await service.actions({ ...context, node: { ...context.node, expansionKey: randomUUID() } })).toEqual([])
    expect(startTask).not.toHaveBeenCalled()
  })
  it('rejects caller authority parameters, revoked Project access and cross-Project receipts', async () => {
    expect(await service.execute({ ...context, parameters: { userGuidance: '', activeAgentKey: 'owner' } })).toMatchObject({ status: 'failed' })
    const result = await service.execute(context)
    expect(await service.inspect({ ...context, projectId: randomUUID() }, result.receiptKey)).toMatchObject({ status: 'unknown' })
    expect(await service.inspect({ ...context, actor: { ...scope, userId: randomUUID() } }, result.receiptKey)).toMatchObject({ status: 'unknown' })
    executionProject.mockRejectedValue(new Error('Project access revoked'))
    await expect(service.inspect(context, result.receiptKey)).rejects.toThrow('Project access revoked')
    expect(startTask).toHaveBeenCalledTimes(1)
  })
  it('does not resend when the native dispatch response or domain receipt is missing', async () => {
    startTask.mockRejectedValueOnce(new Error('response lost'))
    const first = await service.execute(context)
    expect(first.status).toBe('unknown')
    expect(await service.inspect(context, first.receiptKey)).toEqual(first)
    expect(await service.execute(context)).toEqual(first)
    expect(await service.inspect({ ...context, operationId: randomUUID() })).toMatchObject({ status: 'unknown' })
    expect(startTask).toHaveBeenCalledTimes(1)
  })
  it('checks the persisted Assistant binding through the original Case Project service', async () => {
    listReadable.mockResolvedValue([{ projectId, role: 'owner', archived: false, assistantIds: [] }])
    await expect(service.actions(context)).rejects.toMatchObject({ code: 'case_project_assistant_unavailable' })
    expect(startTask).not.toHaveBeenCalled()
  })
})
