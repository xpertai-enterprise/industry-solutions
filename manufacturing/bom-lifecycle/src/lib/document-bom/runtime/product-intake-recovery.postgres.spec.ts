jest.mock('@xpert-ai/plugin-sdk', () => ({ GLOBAL_ORGANIZATION_SCOPE: 'global',
  MANAGED_QUEUE_SERVICE_TOKEN: Symbol('queue'), XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('capabilities'),
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { scopedColumns } from '../../application/core/scope'
import { ProductIntakeTaskEntity } from './document-bom.entities'
import { ProductIntakeRecoveryService } from './product-intake-recovery.service'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw new Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('durable product intake notification recovery', () => {
  const schema = `intake_recovery_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID() }
  const plugin = { tenantId: scope.tenantId, organizationId: 'global', scopeKey: `tenant:${scope.tenantId}:global` }
  const enqueue = jest.fn()
  let db: DataSource, subject: LifecycleCaseEntity, task: ProductIntakeTaskEntity
  const service = (installation = plugin) => new ProductIntakeRecoveryService(db, { enqueue } as never, installation as never)
  beforeAll(async () => {
    const entities = [LifecycleCaseEntity, ProductIntakeTaskEntity, LifecycleAgentExecutionEntity]
    db = new DataSource({ type: 'postgres', url, schema, entities })
    await db.initialize()
    const runner = db.createQueryRunner()
    try { await runner.createSchema(schema, true); for (const entity of entities) await runner.createTable(Table.create(db.getMetadata(entity), db.driver), false, false, false) }
    finally { await runner.release() }
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })
  beforeEach(async () => {
    await db.getRepository(LifecycleAgentExecutionEntity).clear(); await db.getRepository(ProductIntakeTaskEntity).clear(); await db.getRepository(LifecycleCaseEntity).clear(); enqueue.mockReset(); enqueue.mockResolvedValue({})
    subject = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(), title: '汽车电动机资料识别',
      flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 1, workspaceProjectId: randomUUID(), projectProvisioningStatus: 'ready' })
    task = await db.getRepository(ProductIntakeTaskEntity).save({ ...scopedColumns(scope), caseId: subject.id, status: 'running', state: {
      userId: scope.userId, rootOperationId: randomUUID(), requesterXpertId: randomUUID(), requesterAgentKey: 'Agent_InquiryEngineer',
      workflowKey: 'bom-extract-contract-products', fingerprint: 'test', executionOperationId: randomUUID(), attempt: 0, maxAttempts: 3,
      lastAssigned: 0, noProgress: 0, startedAt: new Date().toISOString() } })
    await db.getRepository(LifecycleAgentExecutionEntity).save({ ...scopedColumns(scope), caseId: subject.id,
      workflow: 'flow_node', nodeKey: 'document-products', status: 'queued', operationId: task.state.rootOperationId,
      requestId: `document:${task.state.rootOperationId}` })
  })
  it('rebuilds the same scoped notification after broker loss and process reconstruction', async () => {
    enqueue.mockRejectedValueOnce(new Error('broker unavailable'))
    await service().recover(); await service().recover()
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(enqueue).toHaveBeenLastCalledWith(expect.objectContaining({ userId: scope.userId, organizationId: scope.organizationId,
      payload: { caseId: subject.id, generation: task.state.rootOperationId, pass: 0 }, jobId: `intake-recovery-${task.id}`, removeOnComplete: true }))
    expect((await db.getRepository(ProductIntakeTaskEntity).findOneByOrFail({ id: task.id })).state).toEqual(task.state)
  })
  it('excludes other installations, ended tasks and Cases without a ready Project', async () => {
    await service({ ...plugin, tenantId: randomUUID() }).recover()
    await service({ ...plugin, organizationId: randomUUID() }).recover()
    await db.getRepository(LifecycleCaseEntity).update(subject.id, { projectProvisioningStatus: 'pending' }); await service().recover()
    await db.getRepository(LifecycleCaseEntity).update(subject.id, { projectProvisioningStatus: 'ready' })
    await db.getRepository(ProductIntakeTaskEntity).update(task.id, { status: 'ready_for_review' }); await service().recover()
    expect(enqueue).not.toHaveBeenCalled()
  })
  it('refuses an actor mismatch or malformed persisted generation', async () => {
    await db.getRepository(ProductIntakeTaskEntity).update(task.id, { state: { ...task.state, userId: randomUUID() } }); await service().recover()
    await db.getRepository(ProductIntakeTaskEntity).update(task.id, { state: { ...task.state, rootOperationId: '' } }); await service().recover()
    expect(enqueue).not.toHaveBeenCalled()
  })
  it('uses the current generation author when another editor originally created the reusable intake row', async () => {
    await db.getRepository(ProductIntakeTaskEntity).update(task.id, { createdById: randomUUID() })
    await service().recover()
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ userId: scope.userId }))
    enqueue.mockClear()
    await db.getRepository(LifecycleAgentExecutionEntity).clear()
    await service().recover()
    expect(enqueue).not.toHaveBeenCalled()
  })
})
