import { savePipelineExecution } from '../../integration/project-pipeline/bom-pipeline-execution'
import { appendCasePipelineRefresh } from '../../integration/project-pipeline/bom-pipeline-refresh'
import { Inject, Injectable } from '@nestjs/common'
import { AssistantTaskRuntimeCapability, ProjectPipelinesRuntimeCapability, ProjectPipelineProviderActionsRuntimeCapability, MANAGED_QUEUE_SERVICE_TOKEN, XPERT_RUNTIME_CAPABILITIES_TOKEN, type ManagedQueueService, type PluginContext, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { parseProjectPipelineParameters, type ProjectPipelineNativeSource } from '@xpert-ai/contracts'
import type { EntityManager } from 'typeorm'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import type { LifecycleScope } from '../../domain/types'
import { DomainRuleViolation } from '../../domain/errors'
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { DocumentBomStore, assertDocumentAuthority, documentHash } from './document-bom.store'
import { DocumentBomCaseEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { loadProductIdentification } from './product-identification-store'
import type { ProductCoverageSummary } from './product-identification-contracts'
import type { DocumentActor } from './contracts'
import type { AgentMiddlewareAssistantTaskInput } from '@xpert-ai/plugin-sdk'
import { dispatchDocumentExecution } from './execution-dispatch'
import { identificationHash } from './product-identification'
import { CaseProjectService } from '../../application/core/case-project/case-project.service'
import { assertTargetAssistantAppointmentReady } from '../../application/core/case-project/assistant-appointment-readiness'
import { BOM_PIPELINE_PROVIDER, BOM_PIPELINE_RUN_NODE } from '../../integration/project-pipeline/constants'

export const PRODUCT_INTAKE_RECONCILE = 'reconcile-product-intake'
const active = (status: string) => ['queued', 'running', 'unknown'].includes(status)
export interface IntakeWatch { caseId: string; generation: string; pass: number }

/** A durable watchdog; short documents still use one ordinary Agent execution. */
@Injectable()
export class ProductIntakeTaskService {
  constructor(private readonly store: DocumentBomStore,
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private readonly queue: ManagedQueueService,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly plugin: PluginContext,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
    private readonly projects: CaseProjectService) {}

  async prepare(manager: EntityManager, actor: DocumentActor, document: DocumentBomCaseEntity, operationId: string, workflowKey: string, summary: ProductCoverageSummary, pipelineSource?: ProjectPipelineNativeSource) {
    if (summary.nextAction !== 'read_next_batch') throw new DomainRuleViolation('product_scope_not_ready', 'Resolve the source inventory and review rows before starting product identification.')
    const repo = manager.getRepository(ProductIntakeTaskEntity)
    const previous = await repo.findOne({ where: scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId: document.caseId }) })
    if (previous?.status === 'paused' && previous.reason === 'product_intake_recovery_failed')
      throw new DomainRuleViolation('product_intake_recovery_required', 'Resume the saved identification request before starting another execution.')
    if (previous?.status === 'running') {
      const freshNativeAction = previous.state.nextInput?.pipelineCommand && pipelineSource?.operationId === operationId &&
        pipelineSource.operationId !== previous.state.dispatch?.input.pipelineSource?.operationId && previous.state.userId === actor.scope.userId
      if (!previous.state.nextInput || previous.state.nextInput.operationId !== operationId && !freshNativeAction)
        throw new DomainRuleViolation('document_task_running', 'Product identification is already active')
      if (summary.fingerprint !== previous.state.fingerprint) throw new DomainRuleViolation('product_scope_stale', 'The source scope changed before continuation')
      for (const row of Object.values(previous.state.rows ?? {})) {
        if (row.status === 'automatic') { row.status = 'pending'; row.revision += 1; delete row.executionOperationId }
      }
      previous.state.executionOperationId = operationId
      previous.state.nextInput = undefined
      await repo.save(previous)
      return previous
    }
    const retainedRows = previous?.state.fingerprint === summary.fingerprint ? previous.state.rows : undefined
    for (const row of Object.values(retainedRows ?? {})) {
      if (row.status === 'automatic') { row.status = 'pending'; row.revision += 1; delete row.executionOperationId }
    }
    return repo.save(repo.create({ ...(previous ?? scopedColumns(actor.scope)), caseId: document.caseId, status: 'running', reason: null,
      state: { fingerprint: summary.fingerprint, workflowKey, requesterXpertId: actor.scope.xpertId!, requesterAgentKey: actor.agentKey,
        userId: actor.scope.userId!, rootOperationId: operationId, executionOperationId: operationId, attempt: 0,
        lastAssigned: summary.assignedRows, lastProgress: summary.assignedRows + (summary.reviewRows ?? 0),
        ...(retainedRows ? { rows: retainedRows } : {}),
        noProgress: 0, startedAt: new Date().toISOString() } }))
  }

  async schedule(scope: LifecycleScope, watch: IntakeWatch) {
    return this.queue.enqueue({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'product-intake', jobName: PRODUCT_INTAKE_RECONCILE,
      payload: watch, tenantId: scope.tenantId!, organizationId: scope.organizationId!, userId: scope.userId, scopeKey: this.plugin.scopeKey,
      jobId: `product-intake-${identificationHash(watch)}`, delayMs: watch.pass ? 10000 : 0, attempts: 5, backoffMs: 2000 })
  }

  async stageDispatch(manager: EntityManager, scope: LifecycleScope, caseId: string, input: AgentMiddlewareAssistantTaskInput) {
    const repo = manager.getRepository(ProductIntakeTaskEntity)
    const task = await repo.findOneByOrFail(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId }))
    if (task.state.dispatch && task.state.dispatch.input.expectedPublishedVersion !== input.expectedPublishedVersion)
      throw new DomainRuleViolation('product_intake_executor_version_changed', 'The published executor version cannot change during product intake')
    const previous = task.state.dispatch
    if (previous && (!previous.claimed || previous.input.executionId && previous.input.executionId === input.executionId)) {
      if (documentHash(previous.input) !== documentHash(input))
        throw new DomainRuleViolation('product_intake_dispatch_conflict', 'The staged intake dispatch cannot be replaced')
      return
    }
    if (previous?.input.pipelineSource && (!input.pipelineSource || input.pipelineSource.operationId === previous.input.pipelineSource.operationId ||
        input.pipelineSource.operationId !== task.state.executionOperationId))
      throw new DomainRuleViolation('product_intake_dispatch_conflict', 'A Pipeline intake must retain its previous native execution identity')
    task.state.dispatch = { input, claimed: false }
    await repo.save(task)
  }

  /** Host preparation follows the domain commit; the watchdog cannot claim an unprepared Pipeline intent. */
  async preparePipelineDispatch(scope: LifecycleScope, caseId: string) {
    const candidate = await this.store.dataSource.getRepository(ProductIntakeTaskEntity).findOneByOrFail(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId }))
    const dispatch = candidate.state.dispatch
    if (!dispatch?.input.pipelineSource || dispatch.claimed || dispatch.pipelinePrepared) return
    const api = this.capabilities.require(AssistantTaskRuntimeCapability)
    if (!api.preparePipelineTask) throw new DomainRuleViolation('pipeline_dispatch_unavailable', 'The host cannot prepare a Pipeline task')
    const prepared = await api.preparePipelineTask(dispatch.input)
    await this.store.dataSource.transaction(async manager => {
      await this.store.requireCase(manager, caseId, scope, true)
      const repo = manager.getRepository(ProductIntakeTaskEntity)
      const current = await repo.findOneByOrFail(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId }))
      if (current.status !== 'running' || !current.state.dispatch || current.state.dispatch.claimed ||
        current.state.executionOperationId !== candidate.state.executionOperationId ||
        documentHash(current.state.dispatch.input) !== documentHash(dispatch.input))
        throw new DomainRuleViolation('product_intake_dispatch_conflict', 'The staged intake dispatch changed during authorization')
      current.state.dispatch = { input: prepared, claimed: false, pipelinePrepared: true }
      await repo.save(current)
    })
  }

  async dispatchPending(scope: LifecycleScope, caseId: string) {
    const candidate = await this.store.dataSource.getRepository(ProductIntakeTaskEntity).findOneBy(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId }))
    if (!candidate || candidate.status !== 'running' || !candidate.state.dispatch || candidate.state.dispatch.claimed) return null
    if (candidate.state.dispatch.input.pipelineSource && !candidate.state.dispatch.pipelinePrepared) return null
    const { projectId } = await this.projects.synchronizePipeline(scope, caseId)
    const pending = await this.store.dataSource.transaction(async manager => {
      const { caseEntity } = await this.store.requireCase(manager, caseId, scope, true)
      const repo = manager.getRepository(ProductIntakeTaskEntity)
      const task = await repo.findOneBy(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId }))
      if (!task || task.status !== 'running' || !task.state.dispatch || task.state.dispatch.claimed) return null
      if (task.state.dispatch.input.pipelineSource && !task.state.dispatch.pipelinePrepared) return null
      if (task.state.executionOperationId !== candidate.state.executionOperationId) return null
      if (task.state.dispatch.input.pipelineSource && task.state.dispatch.input.projectId !== projectId)
        throw new DomainRuleViolation('case_project_mismatch', 'The prepared intake Project changed before dispatch')
      const execution = await manager.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail(scopedWhere<LifecycleAgentExecutionEntity>(scope, { caseId, operationId: task.state.executionOperationId, nodeKey: 'document-products' }))
      task.state.dispatch.claimed = true
      execution.status = 'unknown'
      execution.errorMessage = 'dispatch_receipt_pending'
      await manager.save(execution)
      await repo.save(task)
      await appendCasePipelineRefresh(manager, scope, caseEntity)
      return { execution, input: { ...task.state.dispatch.input, projectId } }
    })
    if (!pending) return null
    return dispatchDocumentExecution({ save: entity => savePipelineExecution(this.store.dataSource.getRepository(LifecycleAgentExecutionEntity), entity) }, this.capabilities.require(AssistantTaskRuntimeCapability), pending.execution, pending.input)
  }

  async watchCase(scope: LifecycleScope, caseId: string) {
    const task = await this.store.dataSource.getRepository(ProductIntakeTaskEntity).findOneBy(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId }))
    if (task?.status === 'running') await this.schedule(scope, { caseId, generation: task.state.rootOperationId, pass: 0 })
  }

  async recoveryFence(scope: LifecycleScope, watch: IntakeWatch) {
    const task = await this.store.dataSource.getRepository(ProductIntakeTaskEntity).findOneBy(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId: watch.caseId }))
    return task?.status === 'running' && task.state.rootOperationId === watch.generation ? task.state.executionOperationId : undefined
  }

  async pauseAfterFailure(scope: LifecycleScope, watch: IntakeWatch, executionOperationId: string) {
    await this.store.dataSource.transaction(async manager => {
      await this.store.requireCase(manager, watch.caseId, scope, true)
      const repo = manager.getRepository(ProductIntakeTaskEntity)
      const task = await repo.findOneBy(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId: watch.caseId }))
      if (!task || task.status !== 'running' || task.state.rootOperationId !== watch.generation ||
        task.state.executionOperationId !== executionOperationId || task.state.userId !== scope.userId) return
      task.status = 'paused'
      task.reason = 'product_intake_recovery_failed'
      await repo.save(task)
    })
  }

  async resumeRecovery(actor: DocumentActor, caseId: string, roundId?: string, request?: { expectedRevision: number; workflowKey?: string }) {
    const repo = this.store.dataSource.getRepository(ProductIntakeTaskEntity)
    const candidate = await repo.findOneBy(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId }))
    if (!candidate || (candidate.status !== 'running' &&
      (candidate.status !== 'paused' || candidate.reason !== 'product_intake_recovery_failed'))) return null
    assertDocumentAuthority(actor, 'upsert_product')
    if (actor.surface !== 'view' || !actor.scope.userId || candidate.state.userId !== actor.scope.userId)
      throw new DomainRuleViolation('product_intake_actor_mismatch', 'Resume identification as its original user.')
    const projectId = await this.projects.executionProject(actor.scope, caseId)
    await assertTargetAssistantAppointmentReady(this.capabilities, {
      documentTask: true,
      scope: actor.scope,
      projectId,
      requesterXpertId: actor.scope.xpertId!,
      requesterAgentKey: actor.agentKey,
      targetAgentKey: 'Agent_InquiryEngineer',
      targetTemplateKey: 'bom-lifecycle-inquiry-engineer',
    })
    if (candidate.state.dispatch?.input.pipelineSource || candidate.state.nextInput?.pipelineCommand) {
      const { projectId, links } = await this.projects.synchronizePipeline(actor.scope, caseId)
      const context = { projectId, actor: { tenantId: actor.scope.tenantId!, organizationId: actor.scope.organizationId, userId: actor.scope.userId } }
      const graph = await this.capabilities.require(ProjectPipelinesRuntimeCapability).graph(context, links.instanceId)
      if (graph.historical || graph.round.state !== 'active' || graph.instance.sourceKey !== caseId ||
        graph.instance.ownerRef !== BOM_PIPELINE_PROVIDER || roundId && roundId !== graph.roundId)
        throw new DomainRuleViolation('pipeline_round_changed', 'Resume identification from the active Case round.')
    }
    // Continue can be clicked again before Studio sees the first execution. A running node has no new action to list.
    if (candidate.status === 'running') {
      if (candidate.state.requesterXpertId !== actor.scope.xpertId || candidate.state.requesterAgentKey !== actor.agentKey)
        throw new DomainRuleViolation('product_intake_actor_mismatch', '请从发起识别的助手查看进度。')
      const { documentCase } = await this.store.requireCase(this.store.dataSource.manager, caseId, actor.scope)
      if (request && request.expectedRevision !== documentCase.revision)
        throw new DomainRuleViolation('document_revision_conflict', '数据已更新，请刷新后重试。')
      if (request?.workflowKey && request.workflowKey !== candidate.state.workflowKey)
        throw new DomainRuleViolation('document_task_running', '正在使用其他提取策略识别，请等待当前任务结束。')
      return { caseId, status: 'running' as const }
    }
    const watch = await this.store.dataSource.transaction(async manager => {
      await this.store.requireCase(manager, caseId, actor.scope, true)
      const rows = manager.getRepository(ProductIntakeTaskEntity)
      const task = await rows.findOneByOrFail(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId }))
      if (task.state.rootOperationId !== candidate.state.rootOperationId || task.state.userId !== actor.scope.userId ||
        task.status !== 'paused' || task.reason !== 'product_intake_recovery_failed') return null
      task.status = 'running'
      task.reason = null
      await rows.save(task)
      return { caseId, generation: task.state.rootOperationId, pass: 0 }
    })
    if (!watch) return null
    await this.schedule(actor.scope, watch)
    return { caseId, status: 'running' as const }
  }

  async reconcile(scope: LifecycleScope, watch: IntakeWatch) {
    const tasks = this.store.dataSource.getRepository(ProductIntakeTaskEntity)
    const before = await tasks.findOneBy(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId: watch.caseId }))
    if (!before || before.status !== 'running' || before.state.rootOperationId !== watch.generation) return null
    if (!scope.userId || before.state.userId !== scope.userId ||
      !await this.store.dataSource.getRepository(LifecycleAgentExecutionEntity).existsBy(scopedWhere<LifecycleAgentExecutionEntity>(scope,
        { caseId: watch.caseId, operationId: before.state.rootOperationId, nodeKey: 'document-products', createdById: scope.userId })))
      throw new DomainRuleViolation('product_intake_actor_mismatch', 'Product intake must resume as its original actor')
    const api = this.capabilities.require(AssistantTaskRuntimeCapability)
    const published = await api.getPublishedContext?.(before.state.requesterXpertId)
    if (!published || published.primaryAgentKey !== before.state.requesterAgentKey || published.templateSource?.pluginName !== BOM_LIFECYCLE_PLUGIN_NAME)
      throw new DomainRuleViolation('product_intake_requester_unavailable', 'The published intake requester is unavailable')
    const actor: DocumentActor = { scope: { ...scope, userId: before.state.userId, xpertId: before.state.requesterXpertId },
      agentKey: before.state.requesterAgentKey, surface: 'view', features: published.features }
    // Restore the same initiating identity and governed Assistant dispatch path; never invent an elevated role.
    assertDocumentAuthority(actor, 'upsert_product')
    await this.projects.executionProject(actor.scope, watch.caseId)
    await this.preparePipelineDispatch(actor.scope, watch.caseId)
    await this.dispatchPending(actor.scope, watch.caseId)
    const executions = this.store.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const execution = await executions.findOneBy(scopedWhere<LifecycleAgentExecutionEntity>(scope, { caseId: watch.caseId, operationId: before.state.executionOperationId, nodeKey: 'document-products' }))
    if (execution && active(execution.status)) {
      const remote = await api.getTaskStatus?.({ xpertId: execution.executorXpertId ?? before.state.requesterXpertId,
        clientMessageId: `bom-document:${execution.operationId}`, taskId: execution.taskId, executionId: execution.executionId,
        conversationId: execution.conversationId, threadId: execution.threadId })
      if (remote) {
        execution.status = remote.status
        execution.errorMessage = remote.errorMessage ?? execution.errorMessage
        if (!active(remote.status)) execution.completedAt = new Date()
        Object.assign(execution, await savePipelineExecution(executions, execution))
      }
      if (!remote || remote.status === 'unknown')
        throw new DomainRuleViolation('product_intake_receipt_pending', 'The identification execution receipt is still unresolved; the saved request must be reconciled before continuing.')
    }
    const decision = await this.store.dataSource.transaction(async manager => {
      const { documentCase } = await this.store.requireCase(manager, watch.caseId, scope, true)
      const repo = manager.getRepository(ProductIntakeTaskEntity)
      const task = await repo.findOneByOrFail(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId: watch.caseId }))
      if (task.status !== 'running' || task.state.rootOperationId !== watch.generation) return null
      if (task.state.executionOperationId !== before.state.executionOperationId) return { waiting: true as const }
      const current = (await loadProductIdentification(manager, scope, documentCase)).summary
      const stop = async (status: ProductIntakeTaskEntity['status'], reason: string | null) => { task.status = status; task.reason = reason; await repo.save(task); return null }
      if (current.fingerprint !== task.state.fingerprint) return stop('paused', 'product_scope_stale')
      if (current.canConfirm || documentCase.productsConfirmed) return stop('ready_for_review', null)
      const previousInput = task.state.dispatch?.input
      const source = previousInput?.pipelineSource
      const continuationOperationId = () => `intake-${documentHash({ root: task.state.rootOperationId, attempt: task.state.attempt })}`
      const continuationOptions = () => ({ expectedPublishedVersion: previousInput?.expectedPublishedVersion })
      // A persisted continuation intent is retried through start's operation id, never as a second task.
      if (task.state.nextInput) {
        // Ids derived from the task id collided across task generations on the same Case; regenerate
        // a stale id so the persisted intent dispatches instead of dying on start's idempotency check.
        if (task.state.nextInput.operationId !== continuationOperationId()) {
          task.state.nextInput = { ...task.state.nextInput, operationId: continuationOperationId() }
          await repo.save(task)
        }
        if (!task.state.nextInput.pipelineCommand) task.state.nextInput.expectedRevision = documentCase.revision
        return { actor, options: continuationOptions(),
          pipeline: Boolean(source),
          input: { caseId: watch.caseId, ...task.state.nextInput, nodeKey: 'document-products' as const, workflowKey: task.state.workflowKey } }
      }
      if (!execution || active(execution.status)) return { waiting: true as const }
      if (execution.status === 'interrupted') return stop('cancelled', 'product_intake_cancelled')
      if (current.nextAction !== 'read_next_batch') return stop('paused', 'product_intake_needs_attention')
      const progress = current.assignedRows + (current.reviewRows ?? 0)
      task.state.noProgress = progress > (task.state.lastProgress ?? task.state.lastAssigned) ? 0 : task.state.noProgress + 1
      task.state.lastProgress = progress
      task.state.lastAssigned = current.assignedRows
      // A completed execution is not a review decision. Leave untouched rows available on resume.
      if (task.state.noProgress >= 2) return stop('paused', 'product_intake_no_progress')
      task.state.attempt += 1
      task.state.nextInput = { operationId: continuationOperationId(), expectedRevision: documentCase.revision }
      await repo.save(task)
      return { actor, options: continuationOptions(),
        pipeline: Boolean(source),
        input: { caseId: watch.caseId, ...task.state.nextInput, nodeKey: 'document-products' as const, workflowKey: task.state.workflowKey } }
    })
    return decision
  }

  async submitPipelineContinuation(actor: DocumentActor, input: { caseId: string; operationId: string; workflowKey: string }) {
    const scope = actor.scope
    const repo = this.store.dataSource.getRepository(ProductIntakeTaskEntity)
    let task = await repo.findOneByOrFail(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId: input.caseId }))
    if (task.status !== 'running' || task.state.nextInput?.operationId !== input.operationId) return
    const { projectId, links } = await this.projects.synchronizePipeline(scope, input.caseId)
    const context = { projectId, actor: { tenantId: scope.tenantId!, organizationId: scope.organizationId, userId: scope.userId! } }
    const actions = this.capabilities.require(ProjectPipelineProviderActionsRuntimeCapability)
    if (!task.state.nextInput.pipelineCommand) {
      const graph = await this.capabilities.require(ProjectPipelinesRuntimeCapability).graph(context, links.instanceId)
      if (graph.historical || graph.round.state !== 'active' || graph.instance.sourceKey !== input.caseId || graph.instance.ownerRef !== BOM_PIPELINE_PROVIDER)
        throw new DomainRuleViolation('pipeline_round_changed', 'The original intake no longer has an active Case pipeline.')
      const node = graph.nodes.find(node => node.projection.nodeKey === 'document-products' && node.projection.expansionKey === input.caseId)
      if (!node) throw new DomainRuleViolation('pipeline_node_missing', 'The product identification node is unavailable.')
      const listing = await actions.list(context, { instanceId: links.instanceId, nodeInstanceId: node.id })
      const action = listing.items.find(item => item.ref === BOM_PIPELINE_RUN_NODE)
      if (!action || listing.dispatchEnabled === false || listing.target.roundId !== graph.roundId)
        throw new DomainRuleViolation('pipeline_action_unavailable', 'The next product identification action is unavailable.')
      const parameters = { ...action.defaults, workflowKey: input.workflowKey }
      parseProjectPipelineParameters(action.parameters, parameters)
      const hash = documentHash({ caseId: input.caseId, operationId: input.operationId })
      const requestId = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`
      const command = { ...listing.target, requestId, actionRef: action.ref, sourceRevision: action.sourceRevision, parameters }
      task = await this.store.dataSource.transaction(async manager => {
        await this.store.requireCase(manager, input.caseId, scope, true)
        const rows = manager.getRepository(ProductIntakeTaskEntity)
        const current = await rows.findOneByOrFail(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId: input.caseId }))
        if (current.status !== 'running' || current.state.nextInput?.operationId !== input.operationId)
          throw new DomainRuleViolation('product_intake_inactive', 'This continuation was cancelled or superseded.')
        current.state.nextInput.pipelineCommand ??= command
        return rows.save(current)
      })
    }
    // Submit the exact saved command again after a lost receipt. The host owns the new grant and deduplication.
    const result = await actions.submit(context, task.state.nextInput!.pipelineCommand!)
    if (result.state === 'failed' || result.state === 'superseded') {
      await this.store.dataSource.transaction(async manager => {
        await this.store.requireCase(manager, input.caseId, scope, true)
        const rows = manager.getRepository(ProductIntakeTaskEntity)
        const current = await rows.findOneByOrFail(scopedWhere<ProductIntakeTaskEntity>(scope, { caseId: input.caseId }))
        if (current.status !== 'running' || current.state.nextInput?.operationId !== input.operationId) return
        current.status = 'paused'
        current.reason = 'product_intake_needs_attention'
        current.state.nextInput = undefined
        await rows.save(current)
      })
      throw new DomainRuleViolation('pipeline_action_unavailable', result.reasonCode ?? 'The next product identification action failed.')
    }
    return result
  }

  async cancel(actor: DocumentActor, caseId: string) {
    assertDocumentAuthority(actor, 'confirm_products')
    const execution = await this.store.dataSource.transaction(async manager => {
      await this.store.requireCase(manager, caseId, actor.scope, true)
      const repo = manager.getRepository(ProductIntakeTaskEntity)
      const task = await repo.findOneByOrFail(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId }))
      task.status = 'cancelled'; task.reason = 'product_intake_cancelled'; task.state.nextInput = undefined
      await repo.save(task)
      return manager.getRepository(LifecycleAgentExecutionEntity).findOneBy(scopedWhere<LifecycleAgentExecutionEntity>(actor.scope, { caseId, operationId: task.state.executionOperationId, nodeKey: 'document-products' }))
    })
    if (execution && active(execution.status)) await this.capabilities.require(AssistantTaskRuntimeCapability).cancelTask?.({
      xpertId: execution.executorXpertId ?? actor.scope.xpertId!, taskId: execution.taskId, executionId: execution.executionId,
      conversationId: execution.conversationId, threadId: execution.threadId }).catch(() => undefined)
    return { caseId, status: 'cancelled' }
  }
}
