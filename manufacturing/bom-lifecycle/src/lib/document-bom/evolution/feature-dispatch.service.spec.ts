jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', MANAGED_QUEUE_SERVICE_TOKEN: 'queue', EvolutionChangeRuntimeCapability: 'evolution', AssistantTaskRuntimeCapability: 'assistant', RequestContext: { currentTenantId: jest.fn(), getOrganizationId: jest.fn(), currentUserId: jest.fn() } }))
import { DataSource, type EntityManager } from 'typeorm'
import { RequestContext, type ManagedQueueService, type PluginContext, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { DocumentBomStore } from '../runtime/document-bom.store'
import { LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { LifecycleAgentExecutionEntity, OutboxEventEntity } from '../../infrastructure/entities'
import { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'
import { FeatureDispatchService } from './feature-dispatch.service'
import { FeatureDraftTaskService } from './feature-draft-task.service'
import { FEATURE_DISPATCH_EVENT, stageFeatureDispatch } from './feature-dispatch-outbox'
import { featureGapSchema } from './contracts'
import type { DocumentTransaction } from '../runtime/document-bom.store'

const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'reviewer-auto' }
const requirement = featureGapSchema.parse({ category: 'new_feature', label: '汽车电机涂装颜色', value: 'blue', explanation: '当前模型缺少颜色字段', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: '1', chunkId: 'paint', quote: '汽车电机涂装颜色为蓝色' }] })
function harness() {
  jest.mocked(RequestContext.currentTenantId).mockReturnValue(scope.tenantId)
  jest.mocked(RequestContext.getOrganizationId).mockReturnValue(scope.organizationId)
  jest.mocked(RequestContext.currentUserId).mockReturnValue(scope.userId)
  const ds = new DataSource({ type: 'postgres', driver: {} })
  jest.spyOn(ds, 'transaction').mockImplementation(async (work: unknown) => (work as (manager: EntityManager) => Promise<void>)(ds.manager))
  jest.spyOn(ds.manager, 'query').mockResolvedValue([{ locked: true }])
  const event = Object.assign(new OutboxEventEntity(), scope, { id: 'event-auto', scopeKey: 'tenant-auto:org-auto', createdById: scope.userId, caseId: 'case-auto', aggregateId: 'product-auto', eventType: FEATURE_DISPATCH_EVENT, status: 'pending', availableAt: new Date(0), attemptCount: 0, payload: { contextId: 'context-auto', automatic: true } })
  const events = ds.getRepository(OutboxEventEntity)
  jest.spyOn(events, 'find').mockResolvedValue([event])
  jest.spyOn(events, 'findOne').mockResolvedValue(event)
  const save = jest.spyOn(events, 'save').mockImplementation(async value => value as OutboxEventEntity)
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: 'product-auto', artifacts: { context: 'context-auto' }, phase: 'features_draft' })
  jest.spyOn(ds.getRepository(LifecycleCaseProductEntity), 'findOneBy').mockResolvedValue(product)
  const foreground = jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'count').mockResolvedValue(0)
  const running = Object.assign(new LifecycleAgentExecutionEntity(), { requestId: 'document:analysis', operationId: 'analysis', requestingXpertId: 'xpert-auto', status: 'running' })
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'find').mockResolvedValue([running])
  jest.spyOn(ds.getRepository(LifecycleAgentExecutionEntity), 'save').mockImplementation(async value => value as LifecycleAgentExecutionEntity)
  const getTaskStatus = jest.fn(async () => ({ status: 'running' }))
  const requests = jest.spyOn(ds.getRepository(FeatureChangeRequestEntity), 'find').mockResolvedValue([])
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: 'gap-auto', status: 'open', input: structuredClone(requirement) })
  const gaps = jest.spyOn(ds.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([gap])
  const tasks = Object.create(FeatureDraftTaskService.prototype) as FeatureDraftTaskService
  const queue = jest.spyOn(tasks, 'queueGap').mockResolvedValue(undefined)
  const get = jest.fn(async () => ({ status: 'testing' }))
  const capabilities = { require: () => ({ get, getTaskStatus }) } as unknown as RuntimeCapabilityRegistry
  const enqueue = jest.fn(async () => ({ jobId: 'dispatch-job' }))
  const getJob = jest.fn<ReturnType<ManagedQueueService['getJob']>, Parameters<ManagedQueueService['getJob']>>().mockResolvedValue(null)
  const managedQueue = { enqueue, getJob } as unknown as ManagedQueueService
  return { enqueue, getJob, getTaskStatus, running, ds, event, save, product, foreground, requests, gaps, gap, queue, get, service: new FeatureDispatchService(new DocumentBomStore(ds), tasks, capabilities, managedQueue, { scopeKey: 'system:global' } as PluginContext) }
}
it('only enqueues from the context-free timer and delegates identity restoration to the managed worker', async () => {
  const h = harness()
  jest.mocked(RequestContext.currentTenantId).mockReturnValue(undefined)
  jest.mocked(RequestContext.getOrganizationId).mockReturnValue(undefined)
  jest.mocked(RequestContext.currentUserId).mockReturnValue(undefined)
  await h.service.tick()
  expect(h.enqueue).toHaveBeenCalledWith(expect.objectContaining({ jobName: 'dispatch-feature-evolution', payload: { eventId: h.event.id }, ...scope, scopeKey: 'system:global' }))
  expect(h.get).not.toHaveBeenCalled()
  expect(h.queue).not.toHaveBeenCalled()
})
it('rejects missing or mismatched worker identity before reading another organization or calling the platform', async () => {
  const h = harness()
  jest.mocked(RequestContext.getOrganizationId).mockReturnValue('another-organization')
  await h.service.dispatch(h.event.id)
  expect(h.queue).not.toHaveBeenCalled()
  expect(h.get).not.toHaveBeenCalled()
  expect(h.foreground).not.toHaveBeenCalled()
  expect(h.event.payload['dispatchErrorCode']).toBe('feature_dispatch_identity_mismatch')
})
it('surfaces a worker failure before the handler starts instead of remaining queued forever', async () => {
  const h = harness()
  h.getJob.mockResolvedValue({ name: 'dispatch-feature-evolution', data: {}, attemptsMade: 3, state: 'failed', failedReason: 'Actor no longer available' })
  await h.service.tick()
  expect(h.enqueue).not.toHaveBeenCalled()
  expect(h.event).toMatchObject({ status: 'failed', payload: { dispatchError: 'Actor no longer available', dispatchErrorCode: 'feature_dispatch_worker_failed' } })
})
it('defers background work while foreground analysis is active in the same organization', async () => {
  const h = harness(); h.foreground.mockResolvedValue(1)
  await h.service.dispatch(h.event.id)
  expect(h.queue).not.toHaveBeenCalled()
  expect(h.event.status).toBe('pending')
  expect(h.event.attemptCount).toBe(0)
  expect(h.foreground).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: scope.tenantId, organizationId: scope.organizationId, workflow: 'flow_node' }) }))
})
it('serializes model improvements and sends at most one eligible gap per pass', async () => {
  const h = harness()
  h.gaps.mockResolvedValue([h.gap, Object.assign(new ProductRequirementGapEntity(), h.gap, { id: 'gap-two' })])
  await h.service.dispatch(h.event.id)
  expect(h.queue).toHaveBeenCalledTimes(1)
  expect(h.event.payload['completedGapIds']).toEqual(['gap-auto'])
  expect(h.event.status).toBe('pending')
  h.event.availableAt = new Date(0)
  h.requests.mockResolvedValue([Object.assign(new FeatureChangeRequestEntity(), { id: 'request-auto', gapId: h.gap.id, platformChangeId: 'change-auto' })])
  await h.service.dispatch(h.event.id)
  expect(h.queue).toHaveBeenCalledTimes(1)
  h.get.mockResolvedValue({ status: 'pending_approval' }); h.event.availableAt = new Date(0)
  await h.service.dispatch(h.event.id)
  expect(h.queue).toHaveBeenLastCalledWith(scope, 'gap-two', true)
  expect(h.event.status).toBe('published')
})
it('bounds queue failures without writing a failure into the product mainline', async () => {
  const h = harness(); h.queue.mockRejectedValue(new Error('Queue unavailable'))
  for (let pass = 0; pass < 3; pass++) { h.event.availableAt = new Date(0); await h.service.dispatch(h.event.id) }
  expect(h.event).toMatchObject({ status: 'failed', attemptCount: 3, payload: { dispatchError: 'Queue unavailable', pendingGapId: h.gap.id } })
  expect(h.product).toMatchObject({ phase: 'features_draft', artifacts: { context: 'context-auto' } })
})
it('recovers a reserved request before its queue acknowledgement and skips already processed gaps', async () => {
  const h = harness(); h.gap.requestId = 'request-auto'
  h.requests.mockResolvedValue([Object.assign(new FeatureChangeRequestEntity(), { id: 'request-auto', gapId: h.gap.id })])
  await h.service.dispatch(h.event.id)
  expect(h.queue).toHaveBeenCalledTimes(1)
  h.event.status = 'pending'; h.event.availableAt = new Date(0)
  await h.service.dispatch(h.event.id)
  expect(h.queue).toHaveBeenCalledTimes(1)
  expect(h.event.status).toBe('published')
})
it('does not dispatch from stale product contexts or business-only requirements', async () => {
  const h = harness(); h.product.artifacts.context = 'new-context'
  await h.service.dispatch(h.event.id)
  expect(h.queue).not.toHaveBeenCalled()
  expect(h.event.status).toBe('published')
  h.event.status = 'pending'; h.product.artifacts.context = 'context-auto'; h.gap.input.category = 'business_info'
  await h.service.dispatch(h.event.id)
  expect(h.queue).not.toHaveBeenCalled()
})
it('stages a durable intent in the same product transaction and leaves unrelated actions alone', async () => {
  const h = harness()
  jest.spyOn(h.ds.getRepository(OutboxEventEntity), 'create').mockImplementation(value => Object.assign(new OutboxEventEntity(), value))
  const tx = { manager: h.ds.manager, product: Object.assign(h.product, { caseId: h.event.caseId }), actor: { scope } } as DocumentTransaction
  const input = { caseId: h.event.caseId, productLineId: h.product.id, expectedRevision: 1, operationId: 'analysis-finish' }
  await stageFeatureDispatch(tx, 'finish_extraction', input)
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ eventType: FEATURE_DISPATCH_EVENT, idempotencyKey: 'feature-dispatch:product-auto:analysis-finish', payload: { contextId: 'context-auto', automatic: true } }))
  h.save.mockClear(); await stageFeatureDispatch(tx, 'confirm_features', input)
  expect(h.save).not.toHaveBeenCalled()
  await stageFeatureDispatch(tx, 'retry_feature_draft', input, 'gap-auto')
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ payload: { contextId: 'context-auto', automatic: false, gapId: 'gap-auto' } }))
})

it('reconciles completed foreground work without depending on an open browser', async () => {
  const h = harness(); h.foreground.mockResolvedValue(1); h.getTaskStatus.mockResolvedValue({ status: 'succeeded' })
  await h.service.dispatch(h.event.id)
  expect(h.running.status).toBe('succeeded')
  expect(h.queue).toHaveBeenCalledTimes(1)
})
