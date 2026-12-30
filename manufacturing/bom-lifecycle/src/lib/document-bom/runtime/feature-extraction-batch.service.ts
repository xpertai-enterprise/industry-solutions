import { Inject, Injectable } from '@nestjs/common'
import { AssistantTaskRuntimeCapability, ProjectPipelineProviderActionsRuntimeCapability, MANAGED_QUEUE_SERVICE_TOKEN, XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type ManagedQueueService, type PluginContext, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import type { LifecycleScope } from '../../domain/types'
import { DomainRuleViolation } from '../../domain/errors'
import { PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../workflow-keys'
import { CaseProjectService } from '../../application/core/case-project/case-project.service'
import { DocumentBomStore, assertDocumentAuthority, documentHash } from './document-bom.store'
import { documentMutationSchema, type DocumentActor } from './contracts'
import { LifecycleCaseProductEntity } from './document-bom.entities'
import { DocumentExecutionService } from './document-execution.service'
import { FeatureExtractionBatchEntity, type FeatureExtractionBatchItem } from './feature-extraction-batch.entity'
import { featureExtractionBatchView, featureExtractionSkipReason } from './feature-extraction-batch'

export const FEATURE_BATCH_RECONCILE = 'reconcile-feature-batch'
export const featureExtractionBatchStartSchema = documentMutationSchema.omit({ productLineId: true, expectedRowRevision: true }).extend({ pipelineRoundId: z.string().uuid().optional() }).strict()
export interface FeatureBatchWatch { caseId: string; generation: string; pass: number }
const active = (status: string) => ['queued', 'running', 'unknown'].includes(status)

@Injectable()
export class FeatureExtractionBatchService {
  constructor(@Inject(DocumentBomStore) private readonly store: Pick<DocumentBomStore, 'dataSource' | 'requireCase'>,
    @Inject(DocumentExecutionService) private readonly executions: Pick<DocumentExecutionService, 'refresh' | 'prepareWorkbenchStart' | 'dispatchWorkbenchStart'>,
    @Inject(CaseProjectService) private readonly projects: Pick<CaseProjectService, 'executionProject'>,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: Pick<ManagedQueueService, 'enqueue'>,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly plugin: Pick<PluginContext, 'scopeKey'>,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  async status(actor: DocumentActor, caseId: string, page = 1) {
    assertDocumentAuthority(actor, 'confirm_features')
    const { documentCase } = await this.store.requireCase(this.store.dataSource.manager, caseId, actor.scope)
    const batch = await this.store.dataSource.getRepository(FeatureExtractionBatchEntity).findOneBy(scopedWhere<FeatureExtractionBatchEntity>(actor.scope, { caseId }))
    if (!batch) return featureExtractionBatchView(null, 0, page)
    const products = this.store.dataSource.getRepository(LifecycleCaseProductEntity)
    const eligible = documentCase.productsConfirmed ? await products.createQueryBuilder('product')
        .where(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId, phase: 'features_draft', extractionComplete: false }))
        .andWhere(`NULLIF(product.artifacts->>'context', '') IS NOT NULL`)
        .andWhere(`NOT EXISTS (SELECT 1 FROM jsonb_array_elements(product.observations) observation WHERE observation->'humanReview' IS NOT NULL AND observation->'humanReview' <> 'null'::jsonb)`)
        .getCount() : 0
    const view = featureExtractionBatchView(batch, eligible, page)
    const labels = view.items.length ? await products.createQueryBuilder('product')
      .select('product.id', 'id').addSelect('product.lineNo', 'lineNo').addSelect(`product.input->>'name'`, 'name')
      .where(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId }))
      .andWhere('product.id IN (:...ids)', { ids: view.items.map(item => item.productLineId) })
      .getRawMany<{ id: string; lineNo: string; name: string | null }>() : []
    const labelsById = new Map(labels.map(label => [label.id, label]))
    return { ...view, ...(batch.status === 'paused' && batch.state.userId === actor.scope.userId ? { resumeOperationId: batch.state.operationId } : {}),
      items: view.items.map(item => ({ ...item, lineNo: labelsById.get(item.productLineId)?.lineNo, name: labelsById.get(item.productLineId)?.name ?? undefined })) }
  }

  start(actor: DocumentActor, raw: unknown) {
    return this.submit(actor, raw, 'start')
  }

  resume(actor: DocumentActor, raw: unknown) {
    return this.submit(actor, raw, 'resume')
  }

  private async submit(actor: DocumentActor, raw: unknown, mode: 'start' | 'resume') {
    assertDocumentAuthority(actor, 'confirm_features')
    const input = featureExtractionBatchStartSchema.parse(raw)
    if (!actor.scope.xpertId) throw new DomainRuleViolation('view_execution_required', 'Open the BOM workbench to start extraction')
    await this.projects.executionProject(actor.scope, input.caseId)
    const batch = await this.store.dataSource.transaction(async manager => {
      const { documentCase } = await this.store.requireCase(manager, input.caseId, actor.scope, true)
      const repository = manager.getRepository(FeatureExtractionBatchEntity)
      const previous = await repository.findOneBy(scopedWhere<FeatureExtractionBatchEntity>(actor.scope, { caseId: input.caseId }))
      if (mode === 'resume' && (!previous || previous.state.operationId !== input.operationId ||
        previous.state.userId !== actor.scope.userId || !['paused', 'running'].includes(previous.status))) {
        throw new DomainRuleViolation('feature_batch_resume_only', '只能恢复本人已暂停的批量任务。新提取请打开对应产品。')
      }
      if (previous?.status === 'paused' && previous.state.userId === actor.scope.userId) {
        previous.status = 'running'; previous.reason = null
        return repository.save(previous)
      }
      if (previous?.state.operationId === input.operationId || previous?.status === 'running') return previous
      if (previous?.state.items.some(item => item.status === 'running'))
        throw new DomainRuleViolation('document_task_running', 'Wait for the current product task to finish before starting another batch')
      if (documentCase.revision !== input.expectedRevision) throw new DomainRuleViolation('document_revision_conflict', 'Refresh the product list before extracting all')
      if (!documentCase.productsConfirmed) throw new DomainRuleViolation('confirmed_product_required', 'Confirm the product list before extracting features')
      const products = await manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId: input.caseId }), order: { lineNo: 'ASC', id: 'ASC' } })
      const items: FeatureExtractionBatchItem[] = products.map(product => {
        const reason = featureExtractionSkipReason(product)
        return { productLineId: product.id, revision: product.revision, status: reason ? 'skipped' : 'pending', reason,
          operationId: documentHash({ featureBatch: input.operationId, caseId: input.caseId, productLineId: product.id }) }
      })
      return repository.save(repository.create({ ...(previous ?? scopedColumns(actor.scope)), createdById: actor.scope.userId,
        caseId: input.caseId, status: items.some(item => item.status === 'pending') ? 'running' : 'completed', reason: null,
        state: { operationId: input.operationId, userId: actor.scope.userId!, requesterXpertId: actor.scope.xpertId!,
          requesterAgentKey: actor.agentKey, pipelineRoundId: input.pipelineRoundId, items } }))
    })
    if (batch.status === 'running' && batch.state.userId === actor.scope.userId)
      await this.schedule(actor.scope, { caseId: input.caseId, generation: batch.state.operationId, pass: 0 })
    return featureExtractionBatchView(batch, batch.state.items.filter(item => item.status === 'pending').length)
  }

  async cancel(actor: DocumentActor, caseId: string) {
    assertDocumentAuthority(actor, 'confirm_features')
    const batch = await this.store.dataSource.transaction(async manager => {
      await this.store.requireCase(manager, caseId, actor.scope, true)
      const repository = manager.getRepository(FeatureExtractionBatchEntity)
      const task = await repository.findOneBy(scopedWhere<FeatureExtractionBatchEntity>(actor.scope, { caseId }))
      if (!task) return null
      task.status = 'cancelled'
      task.reason = 'remaining_products_cancelled'
      for (const item of task.state.items) if (item.status === 'pending') { item.status = 'skipped'; item.reason = 'cancelled' }
      return repository.save(task)
    })
    // Already dispatched work may finish. Its receipt is still reconciled; no successor is started.
    if (batch && batch.state.userId === actor.scope.userId && batch.state.items.some(item => item.status === 'running'))
      await this.schedule(actor.scope, { caseId, generation: batch.state.operationId, pass: 0 })
    return featureExtractionBatchView(batch, 0)
  }

  schedule(scope: LifecycleScope, watch: FeatureBatchWatch) {
    return this.queue.enqueue({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'feature-extraction-batch', jobName: FEATURE_BATCH_RECONCILE,
      tenantId: scope.tenantId!, organizationId: scope.organizationId!, userId: scope.userId, scopeKey: this.plugin.scopeKey,
      payload: watch, jobId: `feature-batch-${documentHash(watch)}`, delayMs: watch.pass ? 10000 : 0, attempts: 5, backoffMs: 2000 })
  }

  async recoveryFence(scope: LifecycleScope, watch: FeatureBatchWatch) {
    const task = await this.store.dataSource.getRepository(FeatureExtractionBatchEntity).findOneBy(scopedWhere<FeatureExtractionBatchEntity>(scope, { caseId: watch.caseId }))
    return task?.state.operationId === watch.generation ? batchProgressFence(task) : undefined
  }

  async reconcile(scope: LifecycleScope, watch: FeatureBatchWatch): Promise<boolean> {
    const repository = this.store.dataSource.getRepository(FeatureExtractionBatchEntity)
    const before = await repository.findOneBy(scopedWhere<FeatureExtractionBatchEntity>(scope, { caseId: watch.caseId }))
    if (!before || before.state.operationId !== watch.generation || !['running', 'cancelled'].includes(before.status)) return false
    if (!scope.userId || before.state.userId !== scope.userId || before.createdById !== scope.userId)
      throw new DomainRuleViolation('feature_batch_actor_mismatch', 'Feature extraction must resume as its original user')
    const published = await this.capabilities.require(AssistantTaskRuntimeCapability).getPublishedContext?.(before.state.requesterXpertId)
    if (!published || published.templateSource?.pluginName !== BOM_LIFECYCLE_PLUGIN_NAME || published.primaryAgentKey !== before.state.requesterAgentKey) {
      await this.pause(scope, watch, 'feature_batch_requester_unavailable'); return false
    }
    const actor: DocumentActor = { scope: { ...scope, xpertId: before.state.requesterXpertId }, agentKey: before.state.requesterAgentKey, features: published.features, surface: 'view' }
    assertDocumentAuthority(actor, 'confirm_features')
    await this.projects.executionProject(actor.scope, watch.caseId)
    await this.executions.refresh(actor, watch.caseId)
    const observed = before.state.items.find(item => item.status === 'running')
    let failedDispatch: string | undefined
    let dispatchUnresolved = false
    if (observed?.executionOperationId && observed.prepared?.kind === 'pipeline') {
      const { context, command } = observed.prepared
      const listing = await this.capabilities.require(ProjectPipelineProviderActionsRuntimeCapability).list(context,
        { instanceId: command.instanceId, nodeInstanceId: command.nodeInstanceId })
      const operation = listing.operations.find(item => item.id === observed.executionOperationId)
      if (operation && ['failed', 'superseded'].includes(operation.state)) failedDispatch = operation.reasonCode ?? 'feature_dispatch_failed'
      dispatchUnresolved = !operation || ['unknown', 'succeeded'].includes(operation.state)
    }
    const selected = await this.store.dataSource.transaction(async manager => {
      await this.store.requireCase(manager, watch.caseId, scope, true)
      const tasks = manager.getRepository(FeatureExtractionBatchEntity)
      const task = await tasks.findOneByOrFail(scopedWhere<FeatureExtractionBatchEntity>(scope, { caseId: watch.caseId }))
      if (task.state.operationId !== watch.generation || !['running', 'cancelled'].includes(task.status)) return null
      let current = task.state.items.find(item => item.status === 'running')
      if (current?.executionOperationId) {
        const execution = await manager.getRepository(LifecycleAgentExecutionEntity).findOneBy(scopedWhere<LifecycleAgentExecutionEntity>(scope,
          { caseId: watch.caseId, productLineId: current.productLineId, operationId: current.executionOperationId, nodeKey: 'product-features' }))
        if (!execution && failedDispatch) {
          current.status = 'failed'; current.reason = failedDispatch; current = undefined
        } else if (execution?.status === 'unknown' || (!execution && (dispatchUnresolved || current.prepared?.kind !== 'pipeline'))) {
          throw new Error('Feature extraction receipt is unresolved; retain the original request for recovery')
        } else if (!execution || active(execution.status)) return { waiting: true as const }
        if (current && execution) {
          const product = await manager.getRepository(LifecycleCaseProductEntity).findOneBy(scopedWhere<LifecycleCaseProductEntity>(scope, { caseId: watch.caseId, id: current.productLineId }))
          current.status = execution.status === 'succeeded' && product?.extractionComplete ? 'completed' : 'failed'
          current.reason = current.status === 'failed' ? execution.errorMessage ?? 'feature_extraction_incomplete' : undefined
          current = undefined
        }
      }
      if (!current && task.status === 'running') {
        const next = task.state.items.find(item => item.status === 'pending')
        if (next) {
          const product = await manager.getRepository(LifecycleCaseProductEntity).findOneBy(scopedWhere<LifecycleCaseProductEntity>(scope, { caseId: watch.caseId, id: next.productLineId }))
          const reason = product ? featureExtractionSkipReason(product) ?? (product.revision !== next.revision ? 'product_changed' : undefined) : 'product_missing'
          if (reason) { next.status = 'skipped'; next.reason = reason }
          else { next.status = 'running'; current = next }
        }
      }
      if (!task.state.items.some(item => ['pending', 'running'].includes(item.status)) && task.status === 'running') task.status = 'completed'
      await tasks.save(task)
      if (!current) return task.status === 'running' ? { waiting: true as const } : null
      if (task.status === 'cancelled' && !current.prepared) {
        current.status = 'skipped'; current.reason = 'cancelled'; await tasks.save(task); return null
      }
      return { item: current }
    })
    if (!selected) return false
    if (!('item' in selected)) return true
    const item = selected.item
    if (!item) return true
    try {
      if (!item.prepared) {
        const prepared = await this.executions.prepareWorkbenchStart(actor, { caseId: watch.caseId, productLineId: item.productLineId,
          expectedRevision: item.revision, operationId: item.operationId, nodeKey: 'product-features', workflowKey: PRODUCT_ANALYSIS_WORKFLOW_KEY }, before.state.pipelineRoundId)
        item.prepared = await this.store.dataSource.transaction(async manager => {
          await this.store.requireCase(manager, watch.caseId, scope, true)
          const tasks = manager.getRepository(FeatureExtractionBatchEntity)
          const task = await tasks.findOneByOrFail(scopedWhere<FeatureExtractionBatchEntity>(scope, { caseId: watch.caseId }))
          const row = task.state.items.find(row => row.operationId === item.operationId)
          if (task.status !== 'running' || task.state.operationId !== watch.generation || row?.status !== 'running') return undefined
          row.prepared ??= prepared
          await tasks.save(task)
          return row.prepared
        })
      }
      if (!item.prepared) return false
      const result = await this.executions.dispatchWorkbenchStart(actor, item.prepared)
      const operationId = result.operation?.id ?? result.execution?.operationId
      if (!operationId) throw new Error('Feature extraction dispatch has no durable operation identity')
      await this.updateItem(scope, watch, item.operationId, row => { row.executionOperationId = operationId; row.reason = undefined })
      return true
    } catch (error) {
      if (!(error instanceof DomainRuleViolation)) throw error
      await this.updateItem(scope, watch, item.operationId, row => { row.status = 'failed'; row.reason = error.code })
      return true
    }
  }

  private async updateItem(scope: LifecycleScope, watch: FeatureBatchWatch, operationId: string, update: (item: FeatureExtractionBatchItem) => void) {
    await this.store.dataSource.transaction(async manager => {
      await this.store.requireCase(manager, watch.caseId, scope, true)
      const tasks = manager.getRepository(FeatureExtractionBatchEntity)
      const task = await tasks.findOneByOrFail(scopedWhere<FeatureExtractionBatchEntity>(scope, { caseId: watch.caseId }))
      if (task.state.operationId !== watch.generation) return
      const item = task.state.items.find(row => row.operationId === operationId)
      if (item?.status === 'running') { update(item); await tasks.save(task) }
    })
  }

  async pause(scope: LifecycleScope, watch: FeatureBatchWatch, reason: string, progressFence?: string) {
    await this.store.dataSource.transaction(async manager => {
      await this.store.requireCase(manager, watch.caseId, scope, true)
      const repo = manager.getRepository(FeatureExtractionBatchEntity)
      const task = await repo.findOneByOrFail(scopedWhere<FeatureExtractionBatchEntity>(scope, { caseId: watch.caseId }))
      if (task.state.operationId === watch.generation && ['running', 'cancelled'].includes(task.status) &&
        (!progressFence || batchProgressFence(task) === progressFence)) { task.status = 'paused'; task.reason = reason; await repo.save(task) }
    })
  }
}

function batchProgressFence(task: FeatureExtractionBatchEntity) {
  return documentHash(task.state.items.map(({ operationId, status, executionOperationId }) => ({ operationId, status, executionOperationId })))
}
