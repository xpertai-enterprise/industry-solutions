jest.mock('@xpert-ai/plugin-sdk', () => ({
  AssistantTaskRuntimeCapability: { key: 'platform.assistant_task' },
  GLOBAL_ORGANIZATION_SCOPE: 'global',
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('capabilities'), MANAGED_QUEUE_SERVICE_TOKEN: Symbol('queue'),
  PluginJobProcessor: () => () => undefined,
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { scopedColumns } from '../../application/core/scope'
import { FlowNodeExecutionService } from '../../application/flow/flow-node-execution.service'
import { BomPipelineRefreshEntity } from './bom-pipeline.entity'
import { BomExecutionObserverService } from './bom-execution-observer.service'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw new Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('BOM durable execution observer', () => {
  const schema = `bom_observer_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(), xpertId: randomUUID() }
  const plugin = { tenantId: scope.tenantId, organizationId: 'global', scopeKey: `tenant:${scope.tenantId}:global` }
  const getTaskStatus = jest.fn(), startTask = jest.fn(), access = jest.fn(), enqueue = jest.fn(), link = jest.fn()
  let db: DataSource, subject: LifecycleCaseEntity, execution: LifecycleAgentExecutionEntity
  const flow = () => new FlowNodeExecutionService({ require: () => ({ getTaskStatus, startTask }) } as never,
    { getCaseSummary: async () => ({ revision: subject.revision }) } as never,
    {} as never, {} as never, { linkRequirementExtractionExecution: link } as never,
    { assertCaseExecutionAccess: access } as never, db)
  const observer = () => new BomExecutionObserverService(db, { enqueue } as never, flow(), plugin as never)
  const handle = (context = scope) => observer().handle({ data: { executionRecordId: execution.id } } as never, context as never)
  const load = () => db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ id: execution.id })
  const refreshes = () => db.getRepository(BomPipelineRefreshEntity).count()
  beforeAll(async () => {
    const entities = [LifecycleCaseEntity, LifecycleAgentExecutionEntity, BomPipelineRefreshEntity]
    db = new DataSource({ type: 'postgres', url, schema, entities, synchronize: false })
    await db.initialize()
    const runner = db.createQueryRunner()
    try {
      await runner.createSchema(schema, true)
      for (const entity of entities) await runner.createTable(Table.create(db.getMetadata(entity), db.driver), false, false, false)
    } finally { await runner.release() }
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })
  beforeEach(async () => {
    for (const entity of [BomPipelineRefreshEntity, LifecycleAgentExecutionEntity, LifecycleCaseEntity]) await db.getRepository(entity).clear()
    for (const mock of [getTaskStatus, startTask, access, enqueue, link]) mock.mockReset()
    access.mockResolvedValue(randomUUID()); enqueue.mockResolvedValue({ jobId: 'accepted' })
    subject = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(),
      title: 'Automotive motor source inspection', flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 4,
      workspaceProjectId: randomUUID(), projectProvisioningStatus: 'ready' })
    execution = await db.getRepository(LifecycleAgentExecutionEntity).save({ ...scopedColumns(scope),
      caseId: subject.id, workflow: 'flow_node', nodeKey: 'source-package', requestId: randomUUID(),
      operationId: randomUUID(), requestingXpertId: scope.xpertId, executorXpertId: randomUUID(),
      executionId: randomUUID(), status: 'running' })
    getTaskStatus.mockResolvedValue({ status: 'succeeded', executionId: execution.executionId })
  })
  it('recovers SQL receipts after broker failure and service reconstruction without dispatching again', async () => {
    enqueue.mockRejectedValueOnce(new Error('broker unavailable'))
    await observer().recover()
    await observer().recover()
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(enqueue).toHaveBeenLastCalledWith(expect.objectContaining({
      tenantId: scope.tenantId, organizationId: scope.organizationId, userId: scope.userId,
      payload: { executionRecordId: execution.id }, jobId: `bom-inspect-${execution.id}`
    }))
    expect(startTask).not.toHaveBeenCalled()
  })
  it('persists the native terminal receipt and projection obligation without completing business work', async () => {
    await handle(); await handle()
    expect(getTaskStatus).toHaveBeenCalledTimes(1)
    expect(getTaskStatus).toHaveBeenCalledWith(expect.objectContaining({ executionId: execution.executionId, xpertId: execution.executorXpertId }))
    expect(await load()).toMatchObject({ status: 'succeeded', resultCaseRevision: subject.revision })
    expect(await refreshes()).toBe(1)
    expect(await db.getRepository(LifecycleCaseEntity).findOneByOrFail({ id: subject.id })).toMatchObject({ revision: subject.revision, stage: subject.stage })
    expect(link).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({ userId: scope.userId }))
    expect(startTask).not.toHaveBeenCalled()
  })
  it('keeps missing and unknown native results recoverable', async () => {
    getTaskStatus.mockResolvedValueOnce(null).mockResolvedValueOnce({ status: 'unknown', executionId: execution.executionId })
    await handle(); expect((await load()).status).toBe('running')
    await handle(); expect((await load()).status).toBe('unknown')
    await observer().recover(); expect(enqueue).toHaveBeenCalledTimes(1)
    expect(startTask).not.toHaveBeenCalled()
  })
  it('rechecks current Project access before observing a receipt', async () => {
    access.mockRejectedValue(new Error('Project access revoked'))
    await expect(handle()).rejects.toThrow('Project access revoked')
    expect(getTaskStatus).not.toHaveBeenCalled()
    expect((await load()).status).toBe('running'); expect(await refreshes()).toBe(0)
  })
  it('rejects another installation and cannot adopt another actor or organization receipt', async () => {
    await expect(handle({ ...scope, tenantId: randomUUID() })).rejects.toThrow('installation scope mismatch')
    await handle({ ...scope, userId: randomUUID() }); await handle({ ...scope, organizationId: randomUUID() })
    expect(access).not.toHaveBeenCalled(); expect(getTaskStatus).not.toHaveBeenCalled()
    expect((await load()).status).toBe('running')
  })
  it('rolls back the observation if durable projection delivery cannot be recorded', async () => {
    await db.query(`CREATE FUNCTION "${schema}".reject_observation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'projection unavailable'; END $$`)
    await db.query(`CREATE TRIGGER reject_observation BEFORE INSERT ON "${schema}".plugin_bom_lifecycle_pipeline_refresh FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_observation()`)
    try { await expect(handle()).rejects.toThrow('projection unavailable') }
    finally { await db.query(`DROP TRIGGER reject_observation ON "${schema}".plugin_bom_lifecycle_pipeline_refresh`) }
    expect((await load()).status).toBe('running'); expect(await refreshes()).toBe(0)
    await handle(); expect((await load()).status).toBe('succeeded')
  })
  it('rejects a different native identity and never substitutes a new execution', async () => {
    getTaskStatus.mockResolvedValue({ status: 'succeeded', executionId: randomUUID() })
    await expect(handle()).rejects.toThrow('Runtime observation does not match')
    expect((await load()).executionId).toBe(execution.executionId); expect(await refreshes()).toBe(0)
    expect(startTask).not.toHaveBeenCalled()
  })
  it('rotates bounded recovery pages and excludes unbound or terminal Cases', async () => {
    const repository = db.getRepository(LifecycleAgentExecutionEntity)
    for (let i = 0; i < 51; i++) await repository.save({ ...scopedColumns(scope), caseId: subject.id,
      workflow: 'flow_node', requestId: randomUUID(), status: 'unknown' })
    const worker = observer(); await worker.recover(); await worker.recover()
    expect(enqueue).toHaveBeenCalledTimes(52)
    expect(new Set(enqueue.mock.calls.map(([input]) => input.payload.executionRecordId)).size).toBe(52)
    enqueue.mockClear()
    await repository.update(execution.id, { status: 'succeeded' })
    await worker.recover(); await worker.recover(); expect(enqueue).toHaveBeenCalledTimes(51)
    enqueue.mockClear()
    await db.getRepository(LifecycleCaseEntity).update(subject.id, { projectProvisioningStatus: 'pending' })
    await observer().recover(); expect(enqueue).not.toHaveBeenCalled()
  })
})
