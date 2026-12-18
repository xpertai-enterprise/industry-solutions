jest.mock('@xpert-ai/plugin-sdk', () => ({
  AssistantTaskRuntimeCapability: { key: 'platform.assistant_task' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('capabilities'),
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))
import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { DataSource, Table } from 'typeorm'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import { BomPipelineRefreshEntity } from '../../integration/project-pipeline/bom-pipeline.entity'
import { CaseOperationsEventEntity, CaseOperationsStateEntity } from '../../operations/infrastructure/operations.entities'
import { scopedColumns } from '../core/scope'
import { CaseAgentDispatchService } from '../core/case-project/case-agent-dispatch.service'
import { FlowExecutionProfileRegistry } from './flow-execution-profile.registry'
import { FlowAccessPolicyService } from './flow-access-policy.service'
import { FlowNodeExecutionService } from './flow-node-execution.service'
import { RetryFlowNodeService, type RetryFlowNodeInput } from './retry-flow-node.service'

const url = process.env.XPERT_PIPELINE_TEST_DATABASE_URL
if (url && !/^\/xpert_pipeline_test_[a-z0-9_]+$/.test(new URL(url).pathname)) throw new Error('Dedicated pipeline test database required')
const suite = url ? describe : describe.skip
suite('BOM governed retry with PostgreSQL', () => {
  const schema = `bom_retry_${randomUUID().replaceAll('-', '')}`
  const scope = { tenantId: randomUUID(), organizationId: randomUUID(), userId: randomUUID(), xpertId: randomUUID() }
  const projectId = randomUUID(), executorId = randomUUID()
  const entities = [LifecycleAgentExecutionEntity, LifecycleCaseEntity, BomPipelineRefreshEntity, CaseOperationsEventEntity, CaseOperationsStateEntity]
  const profiles = new FlowExecutionProfileRegistry()
  let db: DataSource, input: RetryFlowNodeInput, original: LifecycleAgentExecutionEntity
  const startTask = jest.fn(), executionProject = jest.fn(), getCaseOverview = jest.fn(), withPublishedAgent = jest.fn()
  const capability = { require: () => ({ startTask, withPublishedAgent }) }
  const query = { getCaseOverview }
  function subject() {
    const dispatch = new CaseAgentDispatchService(db, { executionProject, synchronizePipeline: async () => ({ projectId }) } as never, capability as never)
    const flow = new FlowNodeExecutionService(capability as never, query as never, profiles, new FlowAccessPolicyService(),
      {} as never, dispatch, db)
    return new RetryFlowNodeService(db, query as never, profiles, flow, dispatch, capability as never)
  }
  beforeAll(async () => {
    db = new DataSource({ type: 'postgres', url, schema, entities, synchronize: false })
    await db.initialize()
    const runner = db.createQueryRunner()
    try {
      await runner.connect(); await runner.createSchema(schema, true)
      for (const entity of entities) await runner.createTable(Table.create(db.getMetadata(entity), db.driver), false, false, false)
    } finally { await runner.release() }
  })
  afterAll(async () => { if (db?.isInitialized) { await db.query(`DROP SCHEMA "${schema}" CASCADE`); await db.destroy() } })
  beforeEach(async () => {
    startTask.mockReset().mockResolvedValue({ status: 'running', taskId: randomUUID(), executionId: randomUUID(), executorPublishedVersion: '7' })
    executionProject.mockReset().mockResolvedValue(projectId)
    withPublishedAgent.mockReset().mockImplementation(async (_request, run) => run({ xpertId: executorId, agentKey: 'Agent_CommercialEngineer' }))
    const entity = await db.getRepository(LifecycleCaseEntity).save({ ...scopedColumns(scope), caseNo: randomUUID(), title: 'Automotive quotation',
      flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 1, workspaceProjectId: projectId, projectProvisioningStatus: 'ready' })
    original = await db.getRepository(LifecycleAgentExecutionEntity).save({ ...scopedColumns(scope), caseId: entity.id, workflow: 'flow_node',
      nodeKey: 'quotation', requestId: randomUUID(), operationId: randomUUID(), expectedCaseRevision: 1, flowRouteRevision: 2,
      flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 1, executionProfileKey: 'commercial_engineering', status: 'failed',
      executorXpertId: executorId, executorPublishedVersion: '7', agentKey: 'Agent_CommercialEngineer', executionId: randomUUID() })
    await db.getRepository(CaseOperationsStateEntity).save({ ...scopedColumns(scope), caseId: entity.id, calendarKey: 'automotive', slaPolicyKey: 'standard' })
    input = { scope, caseId: entity.id, executionId: original.id, expectedRevision: 1, idempotencyKey: randomUUID(), changeSummary: 'Retry automotive quotation' }
    getCaseOverview.mockReset().mockResolvedValue({ id: entity.id, caseNo: 'AUTO-CASE-001', revision: 1, references: {}, flow: {
      templateKey: 'full_lifecycle', templateVersion: 1, routeRevision: 2, lanes: [], executableNodes: [], nodes: [{
        nodeKey: 'quotation', executionProfileKey: 'commercial_engineering', executorAgentKey: 'Agent_CommercialEngineer',
        assistantTemplateKey: 'bom-lifecycle-commercial-engineer', allowedActions: ['create_costing', 'create_quotation'],
        visible: true, executable: true, executionMode: 'agent_assisted', requiredFeatureKeys: []
      }]
    } })
  })

  it('commits audit, outbox and native intent atomically and supplies canonical node tools and pinned version', async () => {
    startTask.mockImplementationOnce(async () => {
      expect(await db.getRepository(CaseOperationsEventEntity).countBy({ caseId: input.caseId })).toBe(1)
      expect(await db.getRepository(BomPipelineRefreshEntity).countBy({ caseId: input.caseId })).toBe(1)
      expect(await db.getRepository(LifecycleAgentExecutionEntity).countBy({ caseId: input.caseId, status: 'unknown' })).toBe(1)
      return { status: 'running', executionId: randomUUID() }
    })
    expect(await subject().retry(input)).toMatchObject({ status: 'running' })
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({ xpertId: executorId, projectId, expectedPublishedVersion: '7',
      context: expect.objectContaining({ nodeKey: 'quotation', allowedAgentToolNames: expect.arrayContaining(['bom_lifecycle_create_quotation']) }),
      humanInput: expect.objectContaining({ flowExecution: expect.objectContaining({ caseId: input.caseId, nodeKey: 'quotation', expectedCaseRevision: 1 }) }) }))
    expect(await db.getRepository(CaseOperationsStateEntity).findOneByOrFail({ caseId: input.caseId })).toMatchObject({ revision: 2 })
    expect(await db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail({ id: original.id })).toMatchObject({ status: 'failed' })
  })

  it('returns the existing receipt on duplicate requests without another task or audit', async () => {
    const first = await subject().retry(input)
    expect(await subject().retry(input)).toEqual(first)
    expect(startTask).toHaveBeenCalledTimes(1)
    expect(await db.getRepository(CaseOperationsEventEntity).countBy({ caseId: input.caseId })).toBe(1)
    await expect(subject().retry({ ...input, reason: 'Changed reason' })).rejects.toThrow('operations_invalid_transition')
  })

  it('serializes concurrent retry requests and never replays an ambiguous native call', async () => {
    startTask.mockRejectedValue(new Error('Transport lost after acceptance'))
    const results = await Promise.all([subject().retry(input), subject().retry(input)])
    expect(results.map(result => result.status)).toEqual(['unknown', 'unknown'])
    expect(await subject().retry(input)).toMatchObject({ status: 'unknown' })
    expect(startTask).toHaveBeenCalledTimes(1)
    expect(await db.getRepository(CaseOperationsEventEntity).countBy({ caseId: input.caseId })).toBe(1)
    expect(await db.getRepository(LifecycleAgentExecutionEntity).countBy({ caseId: input.caseId })).toBe(2)
  })

  it('rolls back audit revision and execution intent if the outbox insert fails', async () => {
    await db.query(`CREATE FUNCTION "${schema}".reject_retry_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refresh unavailable'; END $$`)
    await db.query(`CREATE TRIGGER reject_retry_refresh BEFORE INSERT ON "${schema}".plugin_bom_lifecycle_pipeline_refresh FOR EACH ROW EXECUTE FUNCTION "${schema}".reject_retry_refresh()`)
    try { await expect(subject().retry(input)).rejects.toThrow('refresh unavailable') }
    finally { await db.query(`DROP TRIGGER reject_retry_refresh ON "${schema}".plugin_bom_lifecycle_pipeline_refresh`) }
    expect(startTask).not.toHaveBeenCalled()
    expect(await db.getRepository(CaseOperationsEventEntity).countBy({ caseId: input.caseId })).toBe(0)
    expect(await db.getRepository(CaseOperationsStateEntity).findOneByOrFail({ caseId: input.caseId })).toMatchObject({ revision: 1 })
    expect(await db.getRepository(LifecycleAgentExecutionEntity).countBy({ caseId: input.caseId })).toBe(1)
  })

  it('refuses stale operations or Case revision without side effects', async () => {
    await expect(subject().retry({ ...input, expectedRevision: 2 })).rejects.toThrow('operations_stale_revision')
    const overview = await getCaseOverview()
    getCaseOverview.mockResolvedValue({ ...overview, revision: 2 })
    await expect(subject().retry(input)).rejects.toThrow('operations_stale_revision')
    expect(startTask).not.toHaveBeenCalled()
    expect(await db.getRepository(CaseOperationsEventEntity).countBy({ caseId: input.caseId })).toBe(0)
  })

  it('rechecks live access on replay and refuses another published Assistant', async () => {
    await subject().retry(input)
    executionProject.mockRejectedValueOnce(new Error('Project access revoked'))
    await expect(subject().retry(input)).rejects.toThrow('Project access revoked')
    withPublishedAgent.mockImplementationOnce(async (_request, run) => run({ xpertId: randomUUID(), agentKey: 'Agent_CommercialEngineer' }))
    await expect(subject().retry(input)).rejects.toThrow('operations_invalid_transition')
    expect(startTask).toHaveBeenCalledTimes(1)
  })

  it('refuses unknown execution, missing native identity and completed nodes', async () => {
    await db.getRepository(LifecycleAgentExecutionEntity).update(original.id, { status: 'unknown' })
    await expect(subject().retry(input)).rejects.toThrow('operations_invalid_transition')
    await db.getRepository(LifecycleAgentExecutionEntity).update(original.id, { status: 'failed', executorPublishedVersion: null })
    await expect(subject().retry(input)).rejects.toThrow('operations_invalid_transition')
    await db.getRepository(LifecycleAgentExecutionEntity).update(original.id, { executorPublishedVersion: '7' })
    const overview = await getCaseOverview()
    getCaseOverview.mockResolvedValue({ ...overview, flow: { ...overview.flow, nodes: overview.flow.nodes.map(node => ({ ...node, executable: false, status: 'completed' })) } })
    await expect(subject().retry(input)).rejects.toMatchObject({ code: 'flow_action_not_available' })
    expect(startTask).not.toHaveBeenCalled()
  })
})
