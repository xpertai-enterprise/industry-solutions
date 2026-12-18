import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { In, LessThanOrEqual, type EntityManager } from 'typeorm'
import { AssistantTaskRuntimeCapability, EvolutionChangeRuntimeCapability, MANAGED_QUEUE_SERVICE_TOKEN, RequestContext, XPERT_RUNTIME_CAPABILITIES_TOKEN, type ManagedQueueService, type PluginContext, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { DomainRuleViolation } from '../../domain/errors'
import { scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { LifecycleAgentExecutionEntity, OutboxEventEntity } from '../../infrastructure/entities'
import { DocumentBomStore } from '../runtime/document-bom.store'
import { LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'
import { FeatureDraftTaskService } from './feature-draft-task.service'
import { FEATURE_DISPATCH_EVENT, FEATURE_DISPATCH_JOB, featureDispatchSchema } from './feature-dispatch-outbox'
import { requirementRoute } from './requirement-route'

const ACTIVE = ['preparing', 'testing', 'publishing']

/** Product writes only stage intents. Dispatch survives restarts and yields to foreground work. */
@Injectable()
export class FeatureDispatchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FeatureDispatchService.name)
  private timer?: ReturnType<typeof setInterval>
  private running = false
  constructor(private readonly store: DocumentBomStore, private readonly tasks: FeatureDraftTaskService,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: ManagedQueueService,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly plugin: PluginContext) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.tick() }, 4000)
    this.timer.unref?.()
    void this.tick()
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer) }
  async tick() {
    if (this.running) return
    this.running = true
    try {
      const pending = await this.store.dataSource.getRepository(OutboxEventEntity).find({ where: { eventType: FEATURE_DISPATCH_EVENT, status: 'pending', availableAt: LessThanOrEqual(new Date()) }, order: { createdAt: 'ASC' }, take: 20 })
      for (const event of pending) await this.enqueueDispatch(event)
    } catch (error) { this.logger.warn(error instanceof Error ? error.message : 'Feature dispatch unavailable') }
    finally { this.running = false }
  }

  /** Timers have no authenticated request. The host worker restores the persisted actor in both contexts. */
  private async enqueueDispatch(event: OutboxEventEntity) {
    const jobId = `bom-feature-dispatch-${event.id}-${event.availableAt.getTime()}-${event.attemptCount}`
    try {
      if (!event.tenantId || !event.organizationId || !event.createdById) throw new DomainRuleViolation('feature_dispatch_scope_missing', 'Feature dispatch requires a tenant, organization and actor')
      const existing = await this.queue.getJob({ jobId })
      if (existing?.state === 'failed') {
        await this.recordQueueFailure(event, existing.failedReason ?? 'Feature dispatch worker failed', 'feature_dispatch_worker_failed', true)
        return
      }
      if (existing) return
      await this.queue.enqueue({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'evolution', jobName: FEATURE_DISPATCH_JOB,
        payload: { eventId: event.id }, tenantId: event.tenantId, organizationId: event.organizationId, userId: event.createdById,
        scopeKey: this.plugin.scopeKey, jobId, attempts: 3, backoffMs: 2000 })
    } catch (error) {
      await this.recordQueueFailure(event, error instanceof Error ? error.message : 'Feature dispatch queue unavailable', error instanceof DomainRuleViolation ? error.code : 'feature_dispatch_queue_failed')
    }
  }

  private async recordQueueFailure(snapshot: OutboxEventEntity, message: string, code: string, terminal = false) {
    await this.store.dataSource.transaction(async manager => {
      const repository = manager.getRepository(OutboxEventEntity)
      const event = await repository.findOne({ where: { id: snapshot.id, eventType: FEATURE_DISPATCH_EVENT, status: 'pending' }, lock: { mode: 'pessimistic_write' } })
      if (!event || event.availableAt.getTime() !== snapshot.availableAt.getTime() || event.attemptCount !== snapshot.attemptCount) return
      event.attemptCount += 1
      event.status = terminal || event.attemptCount >= 3 ? 'failed' : 'pending'
      event.availableAt = new Date(Date.now() + event.attemptCount * 10000)
      event.payload = { ...event.payload, dispatchError: message.slice(0, 1000), dispatchErrorCode: code }
      await repository.save(event)
    })
  }

  async dispatch(id: string) {
    await this.store.dataSource.transaction(async manager => {
      const repository = manager.getRepository(OutboxEventEntity)
      const event = await repository.findOne({ where: { id, eventType: FEATURE_DISPATCH_EVENT, status: 'pending' }, lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' } })
      if (!event || event.availableAt.getTime() > Date.now()) return
      try {
        if (!event.tenantId || !event.organizationId || !event.createdById) throw new DomainRuleViolation('feature_dispatch_scope_missing', 'Feature dispatch requires a tenant, organization and actor')
        if (RequestContext.currentTenantId() !== event.tenantId || RequestContext.getOrganizationId() !== event.organizationId || RequestContext.currentUserId() !== event.createdById)
          throw new DomainRuleViolation('feature_dispatch_identity_mismatch', 'Feature dispatch worker identity does not match the persisted event')
        const input = featureDispatchSchema.parse(event.payload)
        const scope: LifecycleScope = { tenantId: event.tenantId, organizationId: event.organizationId, userId: event.createdById }
        const acquired: { locked: boolean }[] = await manager.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS locked', [`bom-evolution:${event.scopeKey}`])
        if (!acquired[0]?.locked) { event.availableAt = new Date(Date.now() + 8000); await repository.save(event); return }
        const product = await manager.getRepository(LifecycleCaseProductEntity).findOneBy(scopedWhere<LifecycleCaseProductEntity>(scope, { caseId: event.caseId, id: event.aggregateId }))
        if (!product || product.artifacts.context !== input.contextId || ['locked', 'reused'].includes(product.phase)) {
          event.status = 'published'; event.publishedAt = new Date(); await repository.save(event); return
        }
        // Only one active model improvement per organization; never compete with a foreground Assistant.
        const foreground = await this.foregroundActive(manager, scope)
        if (foreground) { event.availableAt = new Date(Date.now() + 8000); await repository.save(event); return }
        const requests = await manager.getRepository(FeatureChangeRequestEntity).find({ where: scopedWhere<FeatureChangeRequestEntity>(scope, { status: In(['pending', 'drafted']) }) })
        const gaps = await manager.getRepository(ProductRequirementGapEntity).find({ where: scopedWhere<ProductRequirementGapEntity>(scope, { caseId: event.caseId, productLineId: product.id, contextArtifactId: input.contextId, ...(input.gapId ? { id: input.gapId } : { status: In(['open', 'proposed']) }) }), order: { createdAt: 'ASC' } })
        const eligible = gaps.filter(gap => !input.completedGapIds.includes(gap.id) && ['open', 'proposed'].includes(gap.status) && requirementRoute(gap.input.category).channel === 'model' &&
          (input.gapId || !gap.requestId || input.pendingGapId === gap.id || requests.some(request => request.id === gap.requestId && !request.platformChangeId)))
        if (!eligible.length) { event.status = 'published'; event.publishedAt = new Date(); await repository.save(event); return }
        let background = false
        for (const request of requests) {
          if (request.submissionError) continue
          if (!request.platformChangeId) { if (request.gapId !== eligible[0]?.id) background = true; continue }
          const change = await this.capabilities.require(EvolutionChangeRuntimeCapability).get({ tenantId: scope.tenantId!, organizationId: scope.organizationId!, changeId: request.platformChangeId })
          if (ACTIVE.includes(change.status)) { background = true; break }
        }
        if (background) { event.availableAt = new Date(Date.now() + 8000); await repository.save(event); return }
        // Queue one gap, then yield. Request identity protects retries and duplicate dispatches.
        if (eligible.length) {
          event.payload = { ...event.payload, pendingGapId: eligible[0].id }
          await this.tasks.queueGap(scope, eligible[0].id, input.automatic)
          event.payload = { ...event.payload, completedGapIds: [...input.completedGapIds, eligible[0].id] }
        }
        if (eligible.length > 1) event.availableAt = new Date(Date.now() + 8000)
        else { event.status = 'published'; event.publishedAt = new Date() }
        event.attemptCount = 0
        await repository.save(event)
      } catch (error) {
        event.attemptCount += 1
        event.status = event.attemptCount >= 3 ? 'failed' : 'pending'
        event.availableAt = new Date(Date.now() + event.attemptCount * 10000)
        event.payload = { ...event.payload, dispatchError: error instanceof Error ? error.message.slice(0, 1000) : 'feature_dispatch_failed', dispatchErrorCode: error instanceof DomainRuleViolation ? error.code : 'feature_dispatch_failed' }
        await repository.save(event)
      }
    })
  }

  private async foregroundActive(manager: EntityManager, scope: LifecycleScope) {
    const repository = manager.getRepository(LifecycleAgentExecutionEntity)
    const where = scopedWhere<LifecycleAgentExecutionEntity>(scope, { workflow: 'flow_node', status: In(['queued', 'running', 'unknown']) })
    if (!(await repository.count({ where }))) return false
    const executions = await repository.find({ where })
    // Reconcile persisted foreground tasks even when no Studio page is open.
    for (const execution of executions) {
      const xpertId = execution.executorXpertId ?? execution.requestingXpertId
      if (!execution.requestId.startsWith('document:') || !xpertId) return true
      try {
        const task = await this.capabilities.require(AssistantTaskRuntimeCapability).getTaskStatus?.({
          clientMessageId: `bom-document:${execution.operationId}`, taskId: execution.taskId,
          executionId: execution.executionId, conversationId: execution.conversationId,
          threadId: execution.threadId, xpertId
        })
        if (!task || ['queued', 'running', 'unknown'].includes(task.status)) return true
        execution.status = task.status
        execution.completedAt = new Date()
        execution.errorMessage = task.errorMessage ?? execution.errorMessage
        await repository.save(execution)
      } catch { return true }
    }
    return false
  }

}
