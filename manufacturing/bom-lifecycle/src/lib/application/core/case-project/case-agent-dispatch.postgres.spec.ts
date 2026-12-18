jest.mock('@xpert-ai/plugin-sdk', () => ({
  AssistantTaskRuntimeCapability: { key: 'platform.assistant_task' },
  GLOBAL_ORGANIZATION_SCOPE: 'global',
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('capabilities'),
  MANAGED_QUEUE_SERVICE_TOKEN: Symbol('queue'), ProjectPipelinesRuntimeCapability: { key: 'platform.project.pipelines' },
  PluginJobProcessor: () => () => undefined,
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DataSource, Table } from 'typeorm'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../../infrastructure/entities'
import { scopedColumns } from '../scope'
import { CaseAgentDispatchService, type CaseAgentDispatchSeed } from './case-agent-dispatch.service'
import { BomPipelineRefreshEntity } from '../../../integration/project-pipeline/bom-pipeline.entity'
import { BomPipelineRefreshService } from '../../../integration/project-pipeline/bom-pipeline-refresh.service'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw new Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip

suite('Case dispatch with real PostgreSQL', () => {
  const schema = `bom_dispatch_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(), xpertId: randomUUID() }
  const projectId = randomUUID()
  let db: DataSource
  let seed: CaseAgentDispatchSeed
  const input = { xpertId: scope.xpertId, agentKey: 'Agent_Engineer', prompt: 'Inspect the fixed technical evidence.', clientMessageId: 'request-1' }
  const startTask = jest.fn()
  const synchronizePipeline = jest.fn()
  const subject = () => new CaseAgentDispatchService(db, { executionProject: async () => projectId, synchronizePipeline } as never,
    { require: () => ({ startTask }) } as never)

  beforeAll(async () => {
    db = new DataSource({ type: 'postgres', url, schema, entities: [LifecycleCaseEntity, LifecycleAgentExecutionEntity, BomPipelineRefreshEntity], synchronize: false })
    await db.initialize()
    const runner = db.createQueryRunner()
    await runner.connect()
    try {
      await runner.createSchema(schema, true)
      for (const entity of [LifecycleCaseEntity, LifecycleAgentExecutionEntity])
        await runner.createTable(Table.create(db.getMetadata(entity), db.driver), false, false, false)
      await runner.query(`SET search_path TO "${schema}"`)
      const migration = await readFile(resolve(__dirname, '../../../../..', 'migrations/20261018-project-pipeline.sql'), 'utf8')
      await runner.query(migration)
      await runner.query(migration)
    } finally { await runner.query('SET search_path TO public'); await runner.release() }
  })
  afterAll(async () => {
    if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() }
  })
  beforeEach(async () => {
    startTask.mockReset().mockResolvedValue({ status: 'running', taskId: randomUUID(), executionId: randomUUID() })
    synchronizePipeline.mockReset().mockResolvedValue({ projectId })
    const entity = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(),
      title: 'Automotive technical evidence', flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 1,
      workspaceProjectId: randomUUID(), projectProvisioningStatus: 'ready' })
    // A Project is unique per Case, so clear only the previous test's fixture mapping.
    await db.getRepository(LifecycleCaseEntity).createQueryBuilder().update().set({ workspaceProjectId: null }).where('"workspaceProjectId" = :projectId', { projectId }).execute()
    await db.getRepository(LifecycleCaseEntity).update(entity.id, { workspaceProjectId: projectId })
    seed = { caseId: entity.id, workflow: 'flow_node', nodeKey: 'technical-bom-draft', requestId: randomUUID(),
      operationId: randomUUID(), expectedCaseRevision: 1 }
  })

  it('commits an intent before the external call and serializes duplicate requests', async () => {
    let release!: () => void
    let entered!: () => void
    const started = new Promise<void>(resolve => { entered = resolve })
    startTask.mockImplementation(async () => {
      const saved = await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ caseId: seed.caseId })
      expect(saved.status).toBe('unknown')
      expect(saved.dispatchInputDigest).toHaveLength(64)
      entered()
      await new Promise<void>(resolve => { release = resolve })
      return { status: 'running', taskId: 'exact-task' }
    })
    const first = subject().start(scope, seed, input)
    await started
    expect(await subject().start(scope, seed, input)).toMatchObject({ status: 'unknown' })
    release()
    expect(await first).toMatchObject({ status: 'running', taskId: 'exact-task' })
    expect(startTask).toHaveBeenCalledTimes(1)
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ projectId }))
    expect(await db.getRepository(LifecycleAgentExecutionEntity).countBy({ caseId: seed.caseId })).toBe(1)
  })

  it('retains unknown on an ambiguous call and never replays it after service reconstruction', async () => {
    startTask.mockRejectedValue(new Error('transport reset with private detail'))
    expect(await subject().start(scope, seed, input)).toMatchObject({ status: 'unknown', errorMessage: 'dispatch_result_unknown' })
    expect(await subject().start(scope, seed, input)).toMatchObject({ status: 'unknown' })
    expect(startTask).toHaveBeenCalledTimes(1)
  })

  it('does not bypass an unconfirmed node execution with a different request key', async () => {
    startTask.mockRejectedValueOnce(new Error('transport reset'))
    await subject().start(scope, seed, input)
    await expect(subject().start(scope, { ...seed, requestId: randomUUID(), operationId: randomUUID() },
      { ...input, clientMessageId: 'another-request' })).rejects.toMatchObject({ code: 'execution_confirmation_pending' })
    expect(startTask).toHaveBeenCalledTimes(1)
    const current = await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ caseId: seed.caseId })
    await db.getRepository(LifecycleAgentExecutionEntity).update(current.id, { status: 'failed' })
    startTask.mockResolvedValueOnce({ status: 'running', executionId: randomUUID() })
    expect(await subject().start(scope, { ...seed, requestId: randomUUID(), operationId: randomUUID() },
      { ...input, clientMessageId: 'confirmed-retry' })).toMatchObject({ status: 'running' })
  })

  it('does not restart when the runtime accepted but saving its receipt failed', async () => {
    await db.query(`CREATE FUNCTION "${schema}".reject_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status = 'running' THEN RAISE EXCEPTION 'receipt store unavailable'; END IF; RETURN NEW; END $$`)
    await db.query(`CREATE TRIGGER reject_receipt BEFORE UPDATE ON "${schema}".plugin_bom_lifecycle_agent_execution FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_receipt()`)
    try { await expect(subject().start(scope, seed, input)).rejects.toThrow('receipt store unavailable') }
    finally { await db.query(`DROP TRIGGER reject_receipt ON "${schema}".plugin_bom_lifecycle_agent_execution`) }
    expect(await subject().start(scope, seed, input)).toMatchObject({ status: 'unknown' })
    expect(startTask).toHaveBeenCalledTimes(1)
  })

  it('rejects changed request inputs, stale Case revision and cross-organization execution', async () => {
    await subject().start(scope, seed, input)
    await expect(subject().start(scope, seed, { ...input, prompt: 'Different input' })).rejects.toMatchObject({ code: 'execution_request_conflict' })
    await expect(subject().start(scope, { ...seed, requestId: randomUUID(), expectedCaseRevision: 2 }, input)).rejects.toMatchObject({ code: 'stale_flow_revision' })
    await expect(subject().start({ ...scope, organizationId: randomUUID() }, seed, input)).rejects.toMatchObject({ code: 'case_project_mismatch' })
    expect(startTask).toHaveBeenCalledTimes(1)
  })

  it('does not turn a saved runtime receipt into failure when the projection refresh fails', async () => {
    synchronizePipeline.mockResolvedValueOnce({ projectId }).mockRejectedValueOnce(new Error('projection unavailable'))
    expect(await subject().start(scope, seed, input)).toMatchObject({ status: 'running' })
    expect(await subject().start(scope, seed, input)).toMatchObject({ status: 'running' })
    expect(startTask).toHaveBeenCalledTimes(1)
    expect(await db.getRepository(BomPipelineRefreshEntity).countBy({ caseId: seed.caseId, status: 'pending' })).toBe(2)
  })

  it('recovers the committed projection intent after broker and platform failures without re-executing the Agent', async () => {
    await subject().start(scope, seed, input)
    const row = await db.getRepository(BomPipelineRefreshEntity).findOneByOrFail({ caseId: seed.caseId, status: 'pending' })
    const enqueue = jest.fn().mockRejectedValueOnce(new Error('Broker unavailable')).mockResolvedValue({ jobId: 'queued' })
    const refresh = jest.fn().mockRejectedValueOnce(new Error('Platform refresh unavailable')).mockResolvedValue({ status: 'queued' })
    const worker = () => new BomPipelineRefreshService(db, { enqueue } as never, { require: () => ({ refresh }) } as never,
      { tenantId: scope.tenantId, organizationId: 'global', scopeKey: `tenant:${scope.tenantId}:global` } as never)
    await worker().recover()
    expect(await db.getRepository(BomPipelineRefreshEntity).findOneByOrFail({ id: row.id })).toMatchObject({ status: 'pending' })
    await worker().recover()
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ tenantId: scope.tenantId, organizationId: scope.organizationId,
      userId: scope.userId, payload: { outboxId: row.id } }))
    const job = { data: { outboxId: row.id } } as never
    await expect(worker().handle(job, scope)).rejects.toThrow('Platform refresh unavailable')
    await worker().handle(job, scope)
    await worker().handle(job, scope)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(refresh).toHaveBeenCalledWith({ actor: { tenantId: scope.tenantId, organizationId: scope.organizationId, userId: scope.userId }, projectId },
      expect.objectContaining({ sourceKey: seed.caseId }))
    expect(await db.getRepository(BomPipelineRefreshEntity).findOneByOrFail({ id: row.id })).toMatchObject({ status: 'delivered', deliveredAt: expect.any(Date) })
    expect(startTask).toHaveBeenCalledTimes(1)
    await expect(worker().handle(job, { ...scope, tenantId: randomUUID() })).rejects.toThrow('installation scope mismatch')
  })

  it('rolls back the execution intent when its projection outbox cannot commit', async () => {
    await db.query(`CREATE FUNCTION "${schema}".reject_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'outbox unavailable'; END $$`)
    await db.query(`CREATE TRIGGER reject_refresh BEFORE INSERT ON "${schema}".plugin_bom_lifecycle_pipeline_refresh FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_refresh()`)
    try { await expect(subject().start(scope, seed, input)).rejects.toThrow('outbox unavailable') }
    finally { await db.query(`DROP TRIGGER reject_refresh ON "${schema}".plugin_bom_lifecycle_pipeline_refresh`) }
    expect(startTask).not.toHaveBeenCalled()
    expect(await db.getRepository(LifecycleAgentExecutionEntity).countBy({ caseId: seed.caseId })).toBe(0)
  })

  it('records a definite pre-dispatch failure without invoking the runtime', async () => {
    synchronizePipeline.mockRejectedValueOnce(new Error('projection unavailable'))
    await expect(subject().start(scope, seed, input)).rejects.toThrow('projection unavailable')
    expect(await subject().start(scope, seed, input)).toMatchObject({ status: 'failed' })
    expect(startTask).not.toHaveBeenCalled()
  })

  it('rejects a Case version changed during projection synchronization before entering the native runtime', async () => {
    synchronizePipeline.mockImplementationOnce(async () => {
      await db.getRepository(LifecycleCaseEntity).update(seed.caseId, { revision: 2 })
      return { projectId }
    })
    await expect(subject().start(scope, seed, input)).rejects.toMatchObject({ code: 'stale_flow_revision' })
    expect(startTask).not.toHaveBeenCalled()
    expect(await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ caseId: seed.caseId }))
      .toMatchObject({ status: 'failed', dispatchStartedAt: null, errorMessage: 'dispatch_precondition_changed' })
  })
})
