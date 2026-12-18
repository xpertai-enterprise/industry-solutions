jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { scopedColumns } from '../../application/core/scope'
import { BomPipelineRefreshEntity } from './bom-pipeline.entity'
import { savePipelineExecution } from './bom-pipeline-execution'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw new Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('BOM runtime observation atomic projection', () => {
  const schema = `bom_observation_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  let db: DataSource, caseEntity: LifecycleCaseEntity, execution: LifecycleAgentExecutionEntity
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
  const repository = () => db.getRepository(LifecycleAgentExecutionEntity)
  const load = () => repository().findOneByOrFail({ id: execution.id })
  const refreshes = () => db.getRepository(BomPipelineRefreshEntity).countBy({ caseId: caseEntity.id })
  beforeEach(async () => {
    caseEntity = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(),
      title: 'Automotive motor inspection', flowTemplateKey: 'automotive-acceptance', flowTemplateVersion: 1,
      workspaceProjectId: randomUUID(), projectProvisioningStatus: 'ready' })
    execution = await repository().save({ ...scopedColumns(scope), caseId: caseEntity.id, workflow: 'flow_node',
      requestId: randomUUID(), operationId: randomUUID(), executionId: randomUUID(), status: 'running' })
  })
  it('commits terminal execution with its durable refresh, then ignores repeated and stale observations', async () => {
    const stale = await load(), terminal = await load()
    terminal.status = 'succeeded'; terminal.completedAt = new Date()
    await savePipelineExecution(repository(), terminal)
    expect(await load()).toMatchObject({ status: 'succeeded' })
    expect(await refreshes()).toBe(1)
    expect(await savePipelineExecution(repository(), stale)).toMatchObject({ status: 'succeeded' })
    await savePipelineExecution(repository(), terminal)
    expect(await refreshes()).toBe(1)
  })
  it('rolls back a terminal observation when the refresh insert fails', async () => {
    await db.query(`CREATE FUNCTION "${schema}".reject_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'projection outbox unavailable'; END $$`)
    await db.query(`CREATE TRIGGER reject_refresh BEFORE INSERT ON "${schema}".plugin_bom_lifecycle_pipeline_refresh FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_refresh()`)
    const observed = await load(); observed.status = 'failed'; observed.completedAt = new Date()
    try { await expect(savePipelineExecution(repository(), observed)).rejects.toThrow('projection outbox unavailable') }
    finally { await db.query(`DROP TRIGGER reject_refresh ON "${schema}".plugin_bom_lifecycle_pipeline_refresh`) }
    expect(await load()).toMatchObject({ status: 'running', completedAt: null })
    expect(await refreshes()).toBe(0)
  })
  it('clears a pre-dispatch sentinel with a confirmed receipt in the same projection transaction', async () => {
    await repository().update(execution.id, { status: 'unknown', errorMessage: 'dispatch_receipt_pending' })
    const observed = await load()
    observed.status = 'succeeded'; observed.completedAt = new Date()
    await savePipelineExecution(repository(), observed)
    expect(await load()).toMatchObject({ status: 'succeeded', errorMessage: null })
    expect(await refreshes()).toBe(1)
  })
  it('ignores stale nonterminal observations after a newer receipt and does not enqueue unchanged polls', async () => {
    const stale = await load()
    await savePipelineExecution(repository(), stale)
    expect(await refreshes()).toBe(0)
    await repository().update(execution.id, { taskId: randomUUID(), updatedAt: new Date(stale.updatedAt.getTime() + 1000) })
    stale.status = 'unknown'
    expect(await savePipelineExecution(repository(), stale)).toMatchObject({ status: 'running' })
    expect(await refreshes()).toBe(0)
  })
  it('rejects a different native execution identity without changing the stored receipt', async () => {
    const observed = await load(); observed.executionId = randomUUID(); observed.status = 'succeeded'
    await expect(savePipelineExecution(repository(), observed)).rejects.toThrow('Runtime observation does not match')
    expect((await load()).executionId).toBe(execution.executionId)
    expect(await refreshes()).toBe(0)
  })
  it('refuses cross-organization row adoption', async () => {
    const observed = await load(); observed.organizationId = randomUUID()
    await expect(savePipelineExecution(repository(), observed)).rejects.toThrow()
    expect(await load()).toMatchObject({ organizationId: scope.organizationId, status: 'running' })
  })
  it('atomically imports a correlated execution and deduplicates repeat discovery', async () => {
    const imported = repository().create({ ...scopedColumns(scope), caseId: caseEntity.id, requestId: randomUUID(),
      operationId: randomUUID(), executionId: randomUUID(), workflow: 'flow_node', status: 'succeeded' })
    const saved = await savePipelineExecution(repository(), imported)
    expect(saved.id).toBeDefined()
    expect(await refreshes()).toBe(1)
    await savePipelineExecution(repository(), imported)
    expect(await refreshes()).toBe(1)
  })
  it('keeps legacy unbound Cases compatible', async () => {
    await db.getRepository(LifecycleCaseEntity).update(caseEntity.id, { workspaceProjectId: null, projectProvisioningStatus: 'pending' })
    const observed = await load(); observed.status = 'interrupted'; observed.completedAt = new Date()
    await savePipelineExecution(repository(), observed)
    expect(await refreshes()).toBe(0)
    expect(await load()).toMatchObject({ status: 'interrupted' })
  })
})
