jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  PluginJobProcessor: () => () => undefined }))

import { DataSource } from 'typeorm'
import type { RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { FeatureExtractionBatchService } from './feature-extraction-batch.service'
import { FeatureExtractionBatchEntity } from './feature-extraction-batch.entity'
import { DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import type { DocumentActor } from './contracts'
import type { PreparedWorkbenchStart } from './document-execution.service'
import { PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../workflow-keys'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor: DocumentActor = { scope: { tenantId: id(1), organizationId: id(2), userId: id(3), xpertId: id(4) },
  surface: 'view', agentKey: 'Agent_BomEngineer', features: ['bom_lifecycle.document_engineering'] }
const input = { caseId: id(5), expectedRevision: 2, operationId: 'batch-request-1' }
const watch = { caseId: input.caseId, generation: input.operationId, pass: 0 }

function fixture() {
  const db = new DataSource({ type: 'postgres' })
  const document = Object.assign(new DocumentBomCaseEntity(), { caseId: input.caseId, revision: 2, productsConfirmed: true })
  const products = [6, 7].map(n => Object.assign(new LifecycleCaseProductEntity(), { id: id(n), caseId: input.caseId,
    revision: 1, phase: 'features_draft' as const, artifacts: { context: id(8) }, observations: [], extractionComplete: false }))
  let batch: FeatureExtractionBatchEntity | null = null
  let execution: LifecycleAgentExecutionEntity | null = null
  const batches = db.getRepository(FeatureExtractionBatchEntity)
  const productRepo = db.getRepository(LifecycleCaseProductEntity)
  const executionRepo = db.getRepository(LifecycleAgentExecutionEntity)
  jest.spyOn(batches, 'findOneBy').mockImplementation(async () => batch)
  jest.spyOn(batches, 'findOneByOrFail').mockImplementation(async () => { if (!batch) throw new Error('no batch'); return batch })
  jest.spyOn(batches, 'create').mockImplementation(value => Object.assign(new FeatureExtractionBatchEntity(), value))
  jest.spyOn(batches, 'save').mockImplementation(async value => { batch = Object.assign(new FeatureExtractionBatchEntity(), value); return batch })
  jest.spyOn(productRepo, 'find').mockImplementation(async () => products)
  jest.spyOn(productRepo, 'findBy').mockImplementation(async () => products)
  jest.spyOn(productRepo, 'findOneBy').mockImplementation(async where => products.find(p => p.id === where.id) ?? null)
  jest.spyOn(executionRepo, 'findOneBy').mockImplementation(async () => execution)
  let lock = Promise.resolve<unknown>(undefined)
  jest.spyOn(db, 'transaction').mockImplementation(async (...args) => {
    const work = args.find(value => typeof value === 'function')
    if (typeof work !== 'function') throw new Error('transaction callback missing')
    const result = lock.then(() => work(db.manager)); lock = result.catch(() => undefined); return result
  })
  const store = { dataSource: db, requireCase: jest.fn(async () => ({ documentCase: document, caseEntity: new LifecycleCaseEntity() })) }
  const prepareWorkbenchStart = jest.fn(async (_actor: DocumentActor, raw: unknown): Promise<PreparedWorkbenchStart> => ({ kind: 'legacy', input: raw as Extract<PreparedWorkbenchStart, { kind: 'legacy' }>['input'] }))
  const dispatchWorkbenchStart = jest.fn(async (_actor: DocumentActor, prepared: PreparedWorkbenchStart) => {
    const operationId = prepared.kind === 'legacy' ? prepared.input.operationId : prepared.command.requestId
    execution = Object.assign(new LifecycleAgentExecutionEntity(), { operationId, status: 'running' as const })
    return { execution }
  })
  const enqueue = jest.fn(async () => ({ jobId: 'notification-1' }))
  const list = jest.fn(async () => ({ operations: [] as { id: string; state: string; reasonCode?: string }[] }))
  const capabilities = { require: jest.fn(() => ({ getPublishedContext: async () => ({ primaryAgentKey: actor.agentKey,
    templateSource: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME }, features: actor.features }), list })) } as RuntimeCapabilityRegistry
  const service = new FeatureExtractionBatchService(store, { refresh: jest.fn(async () => []), prepareWorkbenchStart, dispatchWorkbenchStart },
    { executionProject: jest.fn(async () => id(10)) }, { enqueue }, { scopeKey: 'scope' }, capabilities)
  return { service, products, document, prepareWorkbenchStart, dispatchWorkbenchStart, enqueue, list,
    batch: () => batch!, execution: () => execution! }
}

it('refuses new batches and stale or foreign resume requests from the workbench', async () => {
  const f = fixture()
  await expect(f.service.resume(actor, input)).rejects.toMatchObject({ code: 'feature_batch_resume_only' })
  expect(f.batch()).toBeNull()
  expect(f.enqueue).not.toHaveBeenCalled()
  await f.service.start(actor, input)
  const batch = f.batch()
  batch.status = 'paused'
  f.enqueue.mockClear()
  await expect(f.service.resume(actor, { ...input, operationId: 'fresh-request' })).rejects.toMatchObject({ code: 'feature_batch_resume_only' })
  await expect(f.service.resume({ ...actor, scope: { ...actor.scope, userId: id(99) } }, input)).rejects.toMatchObject({ code: 'feature_batch_resume_only' })
  expect(batch.status).toBe('paused')
  expect(f.enqueue).not.toHaveBeenCalled()
  await expect(f.service.resume(actor, input)).resolves.toMatchObject({ status: 'running' })
  expect(f.batch().state).toEqual(batch.state)
  expect(f.enqueue).toHaveBeenCalledWith(expect.objectContaining({ payload: watch }))
  await f.service.cancel(actor, input.caseId)
  await expect(f.service.resume(actor, input)).rejects.toMatchObject({ code: 'feature_batch_resume_only' })
})

it('dispatches complete product analysis including source coverage before advancing to the next product', async () => {
  const f = fixture()
  await f.service.start(actor, input)
  await f.service.reconcile(actor.scope, watch)
  expect(f.prepareWorkbenchStart).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    productLineId: f.products[0].id, workflowKey: PRODUCT_ANALYSIS_WORKFLOW_KEY
  }), undefined)
  f.execution().status = 'succeeded'; f.products[0].extractionComplete = true
  await f.service.reconcile(actor.scope, watch)
  expect(f.batch().state.items.map(item => item.status)).toEqual(['completed', 'running'])
  expect(f.prepareWorkbenchStart).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
    productLineId: f.products[1].id, workflowKey: PRODUCT_ANALYSIS_WORKFLOW_KEY
  }), undefined)
  f.execution().status = 'succeeded'; f.products[1].extractionComplete = true
  expect(await f.service.reconcile(actor.scope, watch)).toBe(false)
  expect(f.batch().state.items.map(item => item.status)).toEqual(['completed', 'completed'])
})

it('does not count conversation success as complete analysis when source coverage still blocks confirmation', async () => {
  const f = fixture()
  await f.service.start(actor, input); await f.service.reconcile(actor.scope, watch)
  f.execution().status = 'succeeded'
  const reason = 'source_scan_partial: reviewed=6/7, pending=1, unavailable=0'
  f.execution().errorMessage = reason
  await f.service.reconcile(actor.scope, watch)
  expect(f.batch().state.items[0]).toMatchObject({ status: 'failed', reason })
  expect(f.products[0].extractionComplete).toBe(false)
})

it('coalesces duplicate starts and waits for the first product before dispatching another', async () => {
  const f = fixture()
  await f.service.start(actor, input)
  await f.service.start(actor, { ...input, operationId: 'another-click' })
  expect(f.batch().state.operationId).toBe(input.operationId)
  await Promise.all([f.service.reconcile(actor.scope, watch), f.service.reconcile(actor.scope, watch)])
  expect(f.batch().state.items.map(item => item.status)).toEqual(['running', 'pending'])
  const dispatches = f.dispatchWorkbenchStart.mock.calls.map(call => call[1])
  expect(new Set(dispatches.map(value => JSON.stringify(value))).size).toBe(1)
  const before = f.dispatchWorkbenchStart.mock.calls.length
  await f.service.reconcile(actor.scope, watch)
  expect(f.dispatchWorkbenchStart).toHaveBeenCalledTimes(before)
})

it('replays an identical public Pipeline command after a lost receipt', async () => {
  const f = fixture()
  const prepared: PreparedWorkbenchStart = { kind: 'pipeline', context: { projectId: id(10), actor: { tenantId: id(1), organizationId: id(2), userId: id(3) } },
    command: { instanceId: id(11), nodeInstanceId: id(12), roundId: id(13), expectedRevision: 4, generation: 2,
      inputDigest: 'a'.repeat(64), requestId: id(14), actionRef: 'bom.run-node', sourceRevision: 'product-v1', parameters: {} } }
  f.prepareWorkbenchStart.mockResolvedValueOnce(prepared)
  f.dispatchWorkbenchStart.mockRejectedValueOnce(new Error('native response lost'))
  await f.service.start(actor, input)
  await expect(f.service.reconcile(actor.scope, watch)).rejects.toThrow('native response lost')
  await f.service.reconcile(actor.scope, watch)
  expect(f.prepareWorkbenchStart).toHaveBeenCalledTimes(1)
  expect(f.dispatchWorkbenchStart.mock.calls.map(call => call[1])).toEqual([prepared, prepared])
  expect(JSON.stringify(prepared)).not.toContain('leaseFence')
})

it('does not wait forever when Pipeline rejects dispatch before creating an execution', async () => {
  const f = fixture(); await f.service.start(actor, input)
  const first = f.batch().state.items[0]
  first.status = 'running'; first.executionOperationId = id(14)
  first.prepared = { kind: 'pipeline', context: { projectId: id(10), actor: { tenantId: id(1), organizationId: id(2), userId: id(3) } },
    command: { instanceId: id(11), nodeInstanceId: id(12), roundId: id(13), expectedRevision: 4, generation: 2,
      inputDigest: 'a'.repeat(64), requestId: id(14), actionRef: 'bom.run-node', sourceRevision: 'product-v1', parameters: {} } }
  f.list.mockResolvedValueOnce({ operations: [{ id: id(14), state: 'superseded', reasonCode: 'PROVIDER_ACTION_NOT_ALLOWED' }] })
  await f.service.reconcile(actor.scope, watch)
  expect(f.batch().state.items.map(item => item.status)).toEqual(['failed', 'running'])
  expect(f.batch().state.items[0].reason).toBe('PROVIDER_ACTION_NOT_ALLOWED')
})

it('continues the next product after one fails and preserves successful results', async () => {
  const f = fixture(); await f.service.start(actor, input); await f.service.reconcile(actor.scope, watch)
  f.execution().status = 'failed'; f.execution().errorMessage = 'source_unavailable'
  await f.service.reconcile(actor.scope, watch)
  expect(f.batch().state.items.map(item => item.status)).toEqual(['failed', 'running'])
  f.execution().status = 'succeeded'; f.products[1].extractionComplete = true
  expect(await f.service.reconcile(actor.scope, watch)).toBe(false)
  expect(f.batch().status).toBe('completed')
  expect(f.batch().state.items.map(item => item.status)).toEqual(['failed', 'completed'])
})

it('retries the persisted dispatch after a lost response without preparing a different task', async () => {
  const f = fixture(); await f.service.start(actor, input)
  f.dispatchWorkbenchStart.mockRejectedValueOnce(new Error('response lost'))
  await expect(f.service.reconcile(actor.scope, watch)).rejects.toThrow('response lost')
  const saved = structuredClone(f.batch().state.items[0].prepared)
  await f.service.reconcile(actor.scope, watch)
  expect(f.prepareWorkbenchStart).toHaveBeenCalledTimes(1)
  expect(f.dispatchWorkbenchStart.mock.calls[1][1]).toEqual(saved)
})

it('skips a product changed by a person before its turn and ignores old generation notifications', async () => {
  const f = fixture(); await f.service.start(actor, input)
  f.products[0].revision += 1
  await f.service.reconcile(actor.scope, watch)
  expect(f.batch().state.items[0]).toMatchObject({ status: 'skipped', reason: 'product_changed' })
  expect(f.dispatchWorkbenchStart).not.toHaveBeenCalled()
  expect(await f.service.reconcile(actor.scope, { ...watch, generation: 'old-batch' })).toBe(false)
  expect(f.dispatchWorkbenchStart).not.toHaveBeenCalled()
})

it('stops remaining products while allowing the in-flight product receipt to finish', async () => {
  const f = fixture(); await f.service.start(actor, input); await f.service.reconcile(actor.scope, watch)
  await f.service.cancel(actor, input.caseId)
  f.execution().status = 'succeeded'; f.products[0].extractionComplete = true
  expect(await f.service.reconcile(actor.scope, watch)).toBe(false)
  expect(f.batch().state.items.map(item => item.status)).toEqual(['completed', 'skipped'])
  expect(f.dispatchWorkbenchStart).toHaveBeenCalledTimes(1)
})

it('pauses an unresolved receipt and resumes its existing dispatch identity', async () => {
  const f = fixture(); await f.service.start(actor, input); await f.service.reconcile(actor.scope, watch)
  const prepared = structuredClone(f.batch().state.items[0].prepared)
  f.execution().status = 'unknown'
  await expect(f.service.reconcile(actor.scope, watch)).rejects.toThrow('receipt is unresolved')
  const fence = await f.service.recoveryFence(actor.scope, watch)
  await f.service.pause(actor.scope, watch, 'feature_batch_recovery_failed', fence)
  expect(f.batch().status).toBe('paused')
  await f.service.start(actor, { ...input, operationId: 'resume-click' })
  expect(f.batch().state.operationId).toBe(input.operationId)
  expect(f.batch().state.items[0].prepared).toEqual(prepared)
  expect(f.dispatchWorkbenchStart).toHaveBeenCalledTimes(1)
})

it('does not let an exhausted stale notification pause a batch that made progress', async () => {
  const f = fixture(); await f.service.start(actor, input); await f.service.reconcile(actor.scope, watch)
  const fence = await f.service.recoveryFence(actor.scope, watch)
  f.execution().status = 'succeeded'; f.products[0].extractionComplete = true
  await f.service.reconcile(actor.scope, watch)
  await f.service.pause(actor.scope, watch, 'feature_batch_recovery_failed', fence)
  expect(f.batch().status).toBe('running')
  expect(f.batch().state.items.map(item => item.status)).toEqual(['completed', 'running'])
})
