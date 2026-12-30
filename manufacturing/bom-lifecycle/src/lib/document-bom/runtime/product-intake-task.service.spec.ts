jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  PluginJobProcessor: () => () => undefined }))
jest.mock('./product-identification-store', () => ({ loadProductIdentification: jest.fn(async () => ({ summary: { fingerprint: 'fingerprint-1', assignedRows: 40, nextAction: 'read_next_batch', canConfirm: false } })) }))
jest.mock('../../integration/project-pipeline/bom-pipeline-execution', () => ({ savePipelineExecution: (repository: { save(value: unknown): unknown }, value: unknown) => repository.save(value) }))

import { DocumentBomStore, documentHash } from './document-bom.store'
import { ProductIntakeTaskService } from './product-intake-task.service'
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import type { DocumentActor } from './contracts'
import { ProductIntakeProcessor } from './product-intake.processor'
import { DocumentExecutionService } from './document-execution.service'
import { BOM_PIPELINE_PROVIDER, BOM_PIPELINE_RUN_NODE } from '../../integration/project-pipeline/constants'
import { loadProductIdentification } from './product-identification-store'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import type { AgentMiddlewareAssistantTaskInput } from '@xpert-ai/plugin-sdk'

const scope = { tenantId: 'tenant', organizationId: 'org', userId: 'user-1' }
const caseId = '11111111-1111-4111-8111-111111111111'

function fixture(taskState: Record<string, unknown>, executionStatus = 'succeeded') {
  const task = { id: 'task-1', caseId, createdById: scope.userId, status: 'running', reason: null, state: taskState, save: jest.fn(async (value) => value) }
  const execution = { operationId: taskState.executionOperationId, status: executionStatus, nodeKey: 'document-products' }
  const manager = {
    getRepository: (entity: unknown) => {
      if (entity === LifecycleAgentExecutionEntity) return { findOneBy: jest.fn(async () => execution), existsBy: jest.fn(async () => true), save: jest.fn(async (value) => value) }
      return { findOne: jest.fn(async () => task), findOneBy: jest.fn(async () => task), findOneByOrFail: jest.fn(async () => task), create: (value: unknown) => value, save: task.save }
    }
  }
  const store = { dataSource: { transaction: jest.fn(async (work: (manager: unknown) => unknown) => work(manager)), getRepository: manager.getRepository }, requireCase: jest.fn(async () => ({ documentCase: { caseId, revision: taskState.expectedRevision ?? 5 } })) }
  const getPublishedContext = jest.fn(async () => ({ primaryAgentKey: 'Agent_InquiryEngineer',
    templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME }, features: ['bom_lifecycle.workbench', 'bom_lifecycle.document_intake'] }))
  const executionProject = jest.fn(async () => 'case-project')
  const preparePipelineTask = jest.fn(async (input: AgentMiddlewareAssistantTaskInput) => ({ ...input, expectedPublishedVersion: 'published-auto-v1' }))
  const synchronizePipeline = jest.fn(async () => ({ projectId: 'case-project', links: { instanceId: 'instance' } }))
  const graph = jest.fn(async () => ({ historical: false, round: { state: 'active' }, roundId: 'round', instance: { sourceKey: caseId, ownerRef: BOM_PIPELINE_PROVIDER }, nodes: [{ id: 'node', projection: { nodeKey: 'document-products', expansionKey: caseId } }] }))
  const list = jest.fn(async () => ({ dispatchEnabled: true, target: { instanceId: 'instance', nodeInstanceId: 'node', roundId: 'round' }, items: [{ ref: BOM_PIPELINE_RUN_NODE, sourceRevision: 'revision', defaults: {}, parameters: [{ key: 'workflowKey', type: 'text', label: { en_US: 'Workflow' }, minLength: 1, maxLength: 200 }] }] }))
  const submit = jest.fn(async () => ({ state: 'queued', id: 'fresh-action' }))
  const getTaskStatus = jest.fn(async () => ({ status: executionStatus }))
  const service = new ProductIntakeTaskService(store as never, {} as never, {} as never, { require: () => ({ getPublishedContext, getTaskStatus, preparePipelineTask, graph, list, submit }) } as never,
    { executionProject, synchronizePipeline } as never)
  return { service, task, execution, store, manager, getPublishedContext, getTaskStatus, executionProject, preparePipelineTask, synchronizePipeline, graph, list, submit }
}

const actor: DocumentActor = { scope: { ...scope, xpertId: 'xpert-1' }, agentKey: 'Agent_InquiryEngineer', surface: 'view', features: ['bom_lifecycle.workbench', 'bom_lifecycle.document_intake'] }
const watch = { caseId, generation: 'root-1', pass: 1 }

describe('product intake continuation ids', () => {
  const pipelineInput: AgentMiddlewareAssistantTaskInput = { xpertId: 'xpert-1', projectId: 'case-project',
    executionId: 'execution-1', conversationId: 'conversation-1', prompt: '提取汽车电动机产品清单', expectedPublishedVersion: 'published-auto-v1',
    pipelineSource: { kind: 'provider_action', operationId: caseId, leaseOwner: caseId, leaseFence: 1, callKey: 'primary' } }
  it('keeps a staged Pipeline intent unavailable to the watchdog until host preparation commits', async () => {
    const f = fixture({ executionOperationId: 'operation-1' })
    await f.service.stageDispatch(f.manager as never, scope, caseId, pipelineInput)
    expect(await f.service.dispatchPending(scope, caseId)).toBeNull()
    expect(f.preparePipelineTask).not.toHaveBeenCalled()
    expect(f.synchronizePipeline).not.toHaveBeenCalled()
    f.preparePipelineTask.mockRejectedValueOnce(new Error('lease expired'))
    await expect(f.service.preparePipelineDispatch(scope, caseId)).rejects.toThrow('lease expired')
    expect(await f.service.dispatchPending(scope, caseId)).toBeNull()
    await f.service.preparePipelineDispatch(scope, caseId)
    expect(f.task.state.dispatch).toEqual({ input: pipelineInput, claimed: false, pipelinePrepared: true })
    f.synchronizePipeline.mockResolvedValueOnce({ projectId: 'changed-project' })
    await expect(f.service.dispatchPending(scope, caseId)).rejects.toMatchObject({ code: 'case_project_mismatch' })
  })
  it('never resets a claimed intent or replaces an unclaimed input while staging', async () => {
    const f = fixture({ dispatch: { input: pipelineInput, claimed: true, pipelinePrepared: true } })
    await f.service.stageDispatch(f.manager as never, scope, caseId, pipelineInput)
    expect(f.task.save).not.toHaveBeenCalled()
    await expect(f.service.stageDispatch(f.manager as never, scope, caseId, { ...pipelineInput, prompt: 'changed' }))
      .rejects.toMatchObject({ code: 'product_intake_dispatch_conflict' })
    f.task.state.dispatch = { input: pipelineInput, claimed: false }
    await expect(f.service.stageDispatch(f.manager as never, scope, caseId, { ...pipelineInput, executionId: 'another' }))
      .rejects.toMatchObject({ code: 'product_intake_dispatch_conflict' })
  })
  it('does not reopen a domain intent cancelled while host preparation was in flight', async () => {
    const f = fixture({ executionOperationId: 'operation-1', dispatch: { input: pipelineInput, claimed: false } })
    f.preparePipelineTask.mockImplementationOnce(async input => { f.task.status = 'cancelled'; return { ...input, expectedPublishedVersion: 'published-auto-v1' } })
    await expect(f.service.preparePipelineDispatch(scope, caseId)).rejects.toMatchObject({ code: 'product_intake_dispatch_conflict' })
    expect(f.task.save).not.toHaveBeenCalled()
    expect(await f.service.dispatchPending(scope, caseId)).toBeNull()
  })
  it('revalidates the original actor, published capability and current Project access before recovery', async () => {
    const f = fixture({ rootOperationId: 'root-1', userId: 'user-1', requesterXpertId: 'xpert-1', requesterAgentKey: 'Agent_InquiryEngineer' })
    await expect(f.service.reconcile({ ...scope, userId: 'another-user' }, watch)).rejects.toMatchObject({ code: 'product_intake_actor_mismatch' })
    expect(f.getPublishedContext).not.toHaveBeenCalled()
    f.getPublishedContext.mockResolvedValueOnce({ primaryAgentKey: 'Agent_InquiryEngineer', templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME }, features: [] })
    await expect(f.service.reconcile(scope, watch)).rejects.toThrow()
    expect(f.executionProject).not.toHaveBeenCalled()
    f.executionProject.mockRejectedValueOnce(new Error('Project access revoked'))
    await expect(f.service.reconcile(scope, watch)).rejects.toThrow('Project access revoked')
    expect(f.task.save).not.toHaveBeenCalled()
  })
  it('retains the persisted published-version fence through recovered continuation and its worker', async () => {
    const { service } = fixture({ fingerprint: 'fingerprint-1', workflowKey: 'bom-extract-contract-products', rootOperationId: 'root-1',
      executionOperationId: 'root-1', userId: 'user-1', requesterXpertId: 'xpert-1', requesterAgentKey: 'Agent_InquiryEngineer',
      attempt: 0, maxAttempts: 10, lastAssigned: 40, noProgress: 0, startedAt: new Date().toISOString(),
      dispatch: { claimed: true, input: { expectedPublishedVersion: 'published-auto-v1' } } })
    const decision = await service.reconcile(scope, watch)
    expect(decision?.['options']).toEqual({ expectedPublishedVersion: 'published-auto-v1' })
    jest.spyOn(service, 'schedule').mockResolvedValue({} as never)
    const start = jest.fn(async () => undefined)
    await new ProductIntakeProcessor(service, { start } as never).handle({ data: watch } as never, scope as never)
    expect(start).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ nodeKey: 'document-products' }),
      { expectedPublishedVersion: 'published-auto-v1' })
  })

  function pipelineContinuation(input = pipelineInput, executionStatus = 'succeeded') {
    return fixture({ fingerprint: 'fingerprint-1', workflowKey: 'bom-extract-contract-products', rootOperationId: 'root-1',
      executionOperationId: 'root-1', userId: 'user-1', requesterXpertId: 'xpert-1', requesterAgentKey: 'Agent_InquiryEngineer',
      attempt: 0, maxAttempts: 10, lastAssigned: 20, noProgress: 0, startedAt: new Date().toISOString(),
      dispatch: { claimed: true, pipelinePrepared: true, input } }, executionStatus)
  }
  it('persists and retries an identical fresh host command after a lost submission receipt', async () => {
    const f = pipelineContinuation()
    const decision = await f.service.reconcile(scope, watch)
    if (!decision?.input) throw new Error('Expected continuation')
    f.submit.mockRejectedValueOnce(new Error('response lost'))
    await expect(f.service.submitPipelineContinuation(actor, decision.input)).rejects.toThrow('response lost')
    const command = f.submit.mock.calls[0][1]
    expect(command).toMatchObject({ actionRef: BOM_PIPELINE_RUN_NODE, sourceRevision: 'revision' })
    expect(command).not.toHaveProperty('pipelineSource')
    await f.service.submitPipelineContinuation(actor, decision.input)
    expect(f.submit.mock.calls[1][1]).toEqual(command)
    expect(f.list).toHaveBeenCalledTimes(1)
    expect(f.preparePipelineTask).not.toHaveBeenCalled()
  })
  it('accepts a new granted host operation only for the pending continuation and preserves the executor fence', async () => {
    const f = pipelineContinuation()
    const decision = await f.service.reconcile(scope, watch)
    if (!decision?.input) throw new Error('Expected continuation')
    await f.service.submitPipelineContinuation(actor, decision.input)
    await f.service.prepare(f.manager as never, actor, { caseId } as never, 'fresh-action', 'bom-extract-contract-products',
      { fingerprint: 'fingerprint-1', nextAction: 'read_next_batch' } as never, { ...pipelineInput.pipelineSource!, operationId: 'fresh-action' })
    expect(f.task.state.executionOperationId).toBe('fresh-action')
    await f.service.stageDispatch(f.manager as never, scope, caseId,
      { ...pipelineInput, executionId: 'execution-2', pipelineSource: { ...pipelineInput.pipelineSource!, operationId: 'fresh-action' } })
    expect(f.task.state.dispatch).toMatchObject({ claimed: false, input: { pipelineSource: { operationId: 'fresh-action' }, expectedPublishedVersion: 'published-auto-v1' } })
  })
  it('continues with progress beyond the former elapsed-time and total-attempt budgets', async () => {
    const f = pipelineContinuation({ ...pipelineInput, pipelineSource: undefined })
    Object.assign(f.task.state, { startedAt: '2000-01-01T00:00:00Z', attempt: 200, maxAttempts: 3 })
    expect(await f.service.reconcile(scope, watch)).toMatchObject({ input: { nodeKey: 'document-products' } })
    expect(f.task.state.attempt).toBe(201)
    expect(f.task.status).toBe('running')
  })
  it('retries four unresolved rows and pauses without assigning unchecked rows to a human', async () => {
    const f = pipelineContinuation({ ...pipelineInput, pipelineSource: undefined })
    const rows = [1, 2, 3, 4].map(() => ({ sourceRevision: 'r1', status: 'automatic', revision: 2, executionOperationId: 'root-1' }))
    const protectedRows = {
      saved: { status: 'resolved', productLineId: 'saved-product', revision: 2 },
      manual: { status: 'review', reason: '已交人工', revision: 3 }
    }
    const initial = structuredClone(protectedRows)
    Object.assign(f.task.state, { rows: { ...rows, ...protectedRows }, lastAssigned: 1, lastProgress: 2 })
    const summary = { fingerprint: 'fingerprint-1', nextAction: 'read_next_batch', assignedRows: 1, reviewRows: 1, canConfirm: false }
    jest.mocked(loadProductIdentification).mockResolvedValueOnce({ summary } as never)
    const decision = await f.service.reconcile(scope, watch)
    expect(rows.map(row => row.status)).toEqual(['automatic', 'automatic', 'automatic', 'automatic'])
    if (!decision?.input) throw new Error('Expected another automatic pass')
    const next = decision.input.operationId
    await f.service.prepare(f.manager as never, actor, { caseId } as never, next, 'bom-extract-contract-products', summary as never)
    for (const row of rows) {
      expect(row.status).toBe('pending')
      Object.assign(row, { status: 'automatic', executionOperationId: next })
    }
    f.execution.operationId = next
    jest.mocked(loadProductIdentification).mockResolvedValueOnce({ summary } as never)
    expect(await f.service.reconcile(scope, watch)).toBeNull()
    expect(f.task).toMatchObject({ status: 'paused', reason: 'product_intake_no_progress' })
    const resumed = await f.service.prepare(f.manager as never, actor, { caseId } as never, 'resume-1', 'bom-extract-contract-products', summary as never)
    expect(resumed).toMatchObject({ status: 'running', state: { noProgress: 0 } })
    for (const row of rows) {
      expect(row.status).toBe('pending')
      expect(row).not.toHaveProperty('executionOperationId')
    }
    expect(protectedRows).toEqual(initial)
  })
  it('does not turn a host failure into a manual interpretation of an owned source row', async () => {
    const f = pipelineContinuation({ ...pipelineInput, pipelineSource: undefined })
    f.execution.status = 'failed'
    const row = { sourceRevision: 'r1', status: 'automatic', revision: 2, executionOperationId: 'root-1' }
    Object.assign(f.task.state, { rows: { only: row }, lastAssigned: 0, lastProgress: 0, noProgress: 1 })
    jest.mocked(loadProductIdentification).mockResolvedValueOnce({ summary: {
      fingerprint: 'fingerprint-1', nextAction: 'read_next_batch', assignedRows: 0, reviewRows: 0, canConfirm: false
    } } as never)
    expect(await f.service.reconcile(scope, watch)).toBeNull()
    expect(f.task).toMatchObject({ status: 'paused', reason: 'product_intake_no_progress' })
    expect(row).toMatchObject({ status: 'automatic', revision: 2 })
  })
  it('pauses after two completed executions without newly resolved or handed-off rows', async () => {
    const f = pipelineContinuation({ ...pipelineInput, pipelineSource: undefined })
    Object.assign(f.task.state, { lastAssigned: 40, lastProgress: 40, noProgress: 0 })
    expect(await f.service.reconcile(scope, watch)).toMatchObject({ input: { nodeKey: 'document-products' } })
    f.task.state.nextInput = undefined
    expect(await f.service.reconcile(scope, watch)).toBeNull()
    expect(f.task).toMatchObject({ status: 'paused', reason: 'product_intake_no_progress' })
  })
  it.each(['paused', 'cancelled'])('releases stale automatic row ownership when restarting a %s generation', async status => {
    const rows = {
      automatic: { sourceRevision: 1, status: 'automatic', revision: 2, executionOperationId: 'root-1' },
      review: { sourceRevision: 1, status: 'review', revision: 3, reason: '型号待确认' },
      resolved: { sourceRevision: 1, status: 'resolved', revision: 4, productLineId: 'AUTO-MOTOR-001' }
    }
    const f = pipelineContinuation()
    f.task.status = status
    f.task.state.rows = rows
    const result = await f.service.prepare(f.manager as never, actor, { caseId } as never, 'new-root', 'bom-extract-contract-products',
      { fingerprint: 'fingerprint-1', nextAction: 'read_next_batch', assignedRows: 1, reviewRows: 1 } as never)
    expect(result.state).toMatchObject({ rootOperationId: 'new-root', executionOperationId: 'new-root', rows: {
      automatic: { status: 'pending', revision: 3 }, review: rows.review, resolved: rows.resolved
    } })
    expect(result.state.rows.automatic).not.toHaveProperty('executionOperationId')
  })
  it('pauses at the configured queue retry limit and resumes the identical saved host command', async () => {
    const f = pipelineContinuation()
    const decision = await f.service.reconcile(scope, watch)
    if (!decision?.input) throw new Error('Expected continuation')
    await f.service.submitPipelineContinuation(actor, decision.input)
    const command = f.task.state.nextInput.pipelineCommand
    const start = jest.fn(async () => undefined)
    const processor = new ProductIntakeProcessor(f.service, { start } as never)
    f.submit.mockRejectedValue(new Error('response lost'))
    await expect(processor.handle({ data: watch, attemptsMade: 3, opts: { attempts: 5 } } as never, scope as never)).rejects.toThrow('response lost')
    expect(f.task.status).toBe('running')
    await expect(processor.handle({ data: watch, attemptsMade: 4, opts: { attempts: 5 } } as never, scope as never)).rejects.toThrow('response lost')
    expect(f.task).toMatchObject({ status: 'paused', reason: 'product_intake_recovery_failed' })
    expect(f.task.state.nextInput.pipelineCommand).toEqual(command)
    await expect(f.service.prepare(f.manager as never, actor, { caseId } as never, 'replacement', 'bom-extract-contract-products',
      { fingerprint: 'fingerprint-1', nextAction: 'read_next_batch' } as never)).rejects.toMatchObject({ code: 'product_intake_recovery_required' })
    jest.spyOn(f.service, 'schedule').mockResolvedValue({} as never)
    await expect(f.service.resumeRecovery(actor, caseId, 'round')).resolves.toEqual({ caseId, status: 'running' })
    f.submit.mockResolvedValue({ state: 'queued', id: 'fresh-action' })
    await processor.handle({ data: watch, attemptsMade: 0, opts: { attempts: 5 } } as never, scope as never)
    expect(f.submit.mock.calls.at(-1)?.[1]).toEqual(command)
    expect(f.list).toHaveBeenCalledTimes(1)
    expect(start).not.toHaveBeenCalled()
    expect(f.task.state.rootOperationId).toBe('root-1')
  })
  it('does not let an exhausted old watch pause a newer execution', async () => {
    const f = pipelineContinuation()
    f.task.state.executionOperationId = 'new-execution'
    await f.service.pauseAfterFailure(scope, watch, 'root-1')
    expect(f.task.status).toBe('running')
    expect(f.task.save).not.toHaveBeenCalled()
  })
  it('returns the running intake on a second Continue without submitting or scheduling another task', async () => {
    const f = pipelineContinuation(pipelineInput, 'running')
    const schedule = jest.spyOn(f.service, 'schedule')
    const executions = new DocumentExecutionService({} as never, {} as never, {} as never, {} as never, {} as never, f.service)
    const prepare = jest.spyOn(executions, 'prepareWorkbenchStart')
    const input = { caseId, expectedRevision: 5, operationId: 'second-click', nodeKey: 'document-products', workflowKey: 'bom-extract-contract-products' }
    await expect(executions.startFromWorkbench(actor, input, 'round')).resolves.toEqual({ intakeTask: { caseId, status: 'running' } })
    await expect(executions.startFromWorkbench(actor, input, 'old-round')).rejects.toMatchObject({ code: 'pipeline_round_changed' })
    await expect(executions.startFromWorkbench(actor, { ...input, expectedRevision: 4 }, 'round')).rejects.toMatchObject({ code: 'document_revision_conflict' })
    await expect(executions.startFromWorkbench(actor, { ...input, workflowKey: 'another' }, 'round')).rejects.toMatchObject({ code: 'document_task_running' })
    await expect(executions.startFromWorkbench({ ...actor, scope: { ...actor.scope, userId: 'other' } }, input, 'round'))
      .rejects.toMatchObject({ code: 'product_intake_actor_mismatch' })
    expect(prepare).not.toHaveBeenCalled()
    expect(f.task.save).not.toHaveBeenCalled()
    expect(schedule).not.toHaveBeenCalled()
  })
  it('resumes a paused request from the workbench without preparing another native action', async () => {
    const f = pipelineContinuation()
    f.task.status = 'paused'
    f.task.reason = 'product_intake_recovery_failed'
    jest.spyOn(f.service, 'schedule').mockResolvedValue({} as never)
    const executions = new DocumentExecutionService({} as never, {} as never, {} as never, {} as never, {} as never, f.service)
    const prepare = jest.spyOn(executions, 'prepareWorkbenchStart')
    await expect(executions.startFromWorkbench(actor, { caseId, expectedRevision: 5, operationId: 'resume-click', nodeKey: 'document-products' }, 'round'))
      .resolves.toEqual({ intakeTask: { caseId, status: 'running' } })
    expect(prepare).not.toHaveBeenCalled()
    expect(f.service.schedule).toHaveBeenCalledWith(actor.scope, { caseId, generation: 'root-1', pass: 0 })
    expect(f.task.state.executionOperationId).toBe('root-1')
  })
  it('pauses unresolved status lookups using the recovery job retry budget', async () => {
    const f = pipelineContinuation(pipelineInput, 'unknown')
    f.getTaskStatus.mockResolvedValue(null as never)
    const processor = new ProductIntakeProcessor(f.service, { start: jest.fn() } as never)
    await expect(processor.handle({ data: watch, attemptsMade: 0, opts: { attempts: 3 } } as never, scope as never))
      .rejects.toMatchObject({ code: 'product_intake_receipt_pending' })
    expect(f.task.status).toBe('running')
    await expect(processor.handle({ data: watch, attemptsMade: 2, opts: { attempts: 3 } } as never, scope as never))
      .rejects.toMatchObject({ code: 'product_intake_receipt_pending' })
    expect(f.task).toMatchObject({ status: 'paused', reason: 'product_intake_recovery_failed' })
    expect(f.task.state.executionOperationId).toBe('root-1')
    expect(f.task.state.nextInput).toBeUndefined()
  })
  it('allows a new request only after the saved native command is confirmed terminal', async () => {
    const f = pipelineContinuation()
    const decision = await f.service.reconcile(scope, watch)
    if (!decision?.input) throw new Error('Expected continuation')
    f.submit.mockResolvedValue({ state: 'failed', id: 'fresh-action' })
    await expect(f.service.submitPipelineContinuation(actor, decision.input)).rejects.toMatchObject({ code: 'pipeline_action_unavailable' })
    expect(f.task).toMatchObject({ status: 'paused', reason: 'product_intake_needs_attention' })
    expect(f.task.state.nextInput).toBeUndefined()
    expect(await f.service.resumeRecovery(actor, caseId, 'round')).toBeNull()
    expect(await f.service.prepare(f.manager as never, actor, { caseId } as never, 'new-root', 'bom-extract-contract-products',
      { fingerprint: 'fingerprint-1', nextAction: 'read_next_batch' } as never)).toMatchObject({ state: { rootOperationId: 'new-root' } })
  })
  it('rejects replacing a claimed Pipeline execution even when its native source is retained', async () => {
    const f = pipelineContinuation()
    for (const pipelineSource of [undefined, pipelineInput.pipelineSource]) {
      await expect(f.service.stageDispatch(f.manager as never, scope, caseId,
        { ...pipelineInput, executionId: 'execution-2', pipelineSource }))
        .rejects.toMatchObject({ code: 'product_intake_dispatch_conflict' })
    }
    expect(f.task.save).not.toHaveBeenCalled()
  })
  it('routes recovered Pipeline continuation through a fresh host action instead of direct dispatch', async () => {
    const f = pipelineContinuation()
    f.task.state.nextInput = { operationId: 'legacy-next', expectedRevision: 5 }
    jest.spyOn(f.service, 'schedule').mockResolvedValue({} as never)
    const start = jest.fn(async () => undefined)
    const submit = jest.spyOn(f.service, 'submitPipelineContinuation').mockResolvedValue({ state: 'queued' } as never)
    await new ProductIntakeProcessor(f.service, { start } as never).handle({ data: watch } as never, scope as never)
    expect(start).not.toHaveBeenCalled()
    expect(submit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ nodeKey: 'document-products' }))
    expect(f.task.status).toBe('running')
  })
  it('returns a fresh Pipeline submission intent while an active parent remains observed', async () => {
    const f = pipelineContinuation()
    expect(await f.service.reconcile(scope, watch)).toMatchObject({ pipeline: true, input: { nodeKey: 'document-products' } })
    expect(f.task.status).toBe('running')
    const active = pipelineContinuation(pipelineInput, 'running')
    expect(await active.service.reconcile(scope, watch)).toEqual({ waiting: true })
    expect(active.task.status).toBe('running')
    expect(active.task.state.nextInput).toBeUndefined()
  })

  it('rejects changing or dropping a pinned executor version when staging the next batch', async () => {
    const { service, manager, task } = fixture({ dispatch: { claimed: true, input: { expectedPublishedVersion: 'published-auto-v1' } } })
    for (const expectedPublishedVersion of ['published-auto-v2', undefined]) {
      await expect(service.stageDispatch(manager as never, scope, caseId, { xpertId: 'xpert-1', expectedPublishedVersion } as never))
        .rejects.toMatchObject({ code: 'product_intake_executor_version_changed' })
    }
    expect(task.save).not.toHaveBeenCalled()
    await service.stageDispatch(manager as never, scope, caseId, { xpertId: 'xpert-1', expectedPublishedVersion: 'published-auto-v1' } as never)
    expect(task.state.dispatch).toMatchObject({ claimed: false, input: { expectedPublishedVersion: 'published-auto-v1' } })
  })
  it('regenerates a stale legacy continuation id instead of replaying a colliding operation', async () => {
    const { service, task } = fixture({ fingerprint: 'fingerprint-1', workflowKey: 'bom-extract-contract-products', rootOperationId: 'root-1', executionOperationId: 'root-1', userId: 'user-1', requesterXpertId: 'xpert-1', requesterAgentKey: 'Agent_InquiryEngineer', attempt: 1, maxAttempts: 10, lastAssigned: 40, noProgress: 0, startedAt: new Date().toISOString(), nextInput: { operationId: `intake-task-1-1`, expectedRevision: 5 } })
    const decision = await service.reconcile(scope, watch)
    const expected = `intake-${documentHash({ root: 'root-1', attempt: 1 })}`
    expect(task.save).toHaveBeenCalled()
    expect(task.state.nextInput).toMatchObject({ operationId: expected, expectedRevision: 5 })
    expect(decision?.['input']).toMatchObject({ caseId, operationId: expected, nodeKey: 'document-products' })
  })

  it('keeps a current continuation id stable across retries of the same intent', async () => {
    const operationId = `intake-${documentHash({ root: 'root-1', attempt: 1 })}`
    const { service, task } = fixture({ fingerprint: 'fingerprint-1', workflowKey: 'bom-extract-contract-products', rootOperationId: 'root-1', executionOperationId: 'root-1', userId: 'user-1', requesterXpertId: 'xpert-1', requesterAgentKey: 'Agent_InquiryEngineer', attempt: 1, maxAttempts: 10, lastAssigned: 40, noProgress: 0, startedAt: new Date().toISOString(), nextInput: { operationId, expectedRevision: 5 } })
    const decision = await service.reconcile(scope, watch)
    expect(task.save).not.toHaveBeenCalled()
    expect(decision?.['input']).toMatchObject({ operationId })
  })

  it('derives a fresh attempt id from the current generation root', async () => {
    const { service, task } = fixture({ fingerprint: 'fingerprint-1', workflowKey: 'bom-extract-contract-products', rootOperationId: 'root-1', executionOperationId: 'root-1', userId: 'user-1', requesterXpertId: 'xpert-1', requesterAgentKey: 'Agent_InquiryEngineer', attempt: 0, maxAttempts: 10, lastAssigned: 40, noProgress: 0, startedAt: new Date().toISOString() })
    const decision = await service.reconcile(scope, watch)
    const expected = `intake-${documentHash({ root: 'root-1', attempt: 1 })}`
    expect(task.state.attempt).toBe(1)
    expect(task.state.nextInput).toMatchObject({ operationId: expected })
    expect(decision?.['input']).toMatchObject({ operationId: expected })
  })
})
