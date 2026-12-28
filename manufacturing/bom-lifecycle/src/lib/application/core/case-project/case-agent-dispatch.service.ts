import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { AssistantTaskRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type AgentMiddlewareAssistantTaskInput, type AgentMiddlewareAssistantTaskResult,
  type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { createHash, randomUUID } from 'node:crypto'
import { DataSource, In, type EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../../domain/errors'
import type { LifecycleScope } from '../../../domain/types'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../scope'
import { CaseProjectService } from './case-project.service'
import { assertTargetAssistantAppointmentReady } from './assistant-appointment-readiness'
import { appendBomPipelineRefresh } from '../../../integration/project-pipeline/bom-pipeline-refresh'

export type CaseAgentDispatchSeed = Pick<LifecycleAgentExecutionEntity,
  'caseId' | 'workflow' | 'requestId' | 'baselineId' | 'nodeKey' | 'flowTemplateKey' |
  'flowTemplateVersion' | 'executionProfileKey' | 'flowRouteRevision' | 'expectedCaseRevision' | 'operationId'>

/** Owns only the domain intent/correlation. The platform remains the execution authority. */
@Injectable()
export class CaseAgentDispatchService {
  private readonly logger = new Logger(CaseAgentDispatchService.name)
  constructor(@InjectDataSource() private readonly dataSource: DataSource,
    private readonly projects: CaseProjectService,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  assertCaseExecutionAccess(scope: LifecycleScope, caseId: string) { return this.projects.executionProject(scope, caseId) }

  async start(scope: LifecycleScope, seed: CaseAgentDispatchSeed,
    input: Omit<AgentMiddlewareAssistantTaskInput, 'projectId'>,
    beforeReserve?: (manager: EntityManager) => Promise<void>): Promise<AgentMiddlewareAssistantTaskResult> {
    const projectId = await this.projects.executionProject(scope, seed.caseId)
    if (input.target?.kind === 'external_assistant') {
      await assertTargetAssistantAppointmentReady(this.capabilities, {
        scope,
        projectId,
        requesterXpertId: input.target.requesterXpertId,
        requesterAgentKey: input.target.requesterAgentKey,
        targetAgentKey: input.target.expectation.agentKey,
        targetTemplateKey: input.target.expectation.templateKey,
      })
    }
    // A request key binds one exact operation, including its prompt, tool envelope and target.
    const digest = createHash('sha256').update(canonical({ seed, input, projectId })).digest('hex')
    const reservation = await this.dataSource.transaction(async manager => {
      const current = await manager.getRepository(LifecycleCaseEntity).findOne({
        where: scopedWhere<LifecycleCaseEntity>(scope, { id: seed.caseId }), lock: { mode: 'pessimistic_write' }
      })
      if (!current || current.workspaceProjectId !== projectId || current.projectProvisioningStatus !== 'ready')
        throw new DomainRuleViolation('case_project_mismatch', 'Case 项目关联已经变化，请刷新。')
      const repository = manager.getRepository(LifecycleAgentExecutionEntity)
      const existing = await repository.findOne({ where: scopedWhere<LifecycleAgentExecutionEntity>(scope,
        { caseId: seed.caseId, requestId: seed.requestId }) })
      if (existing) {
        if (existing.dispatchInputDigest && existing.dispatchInputDigest !== digest)
          throw new DomainRuleViolation('execution_request_conflict', '同一执行请求不能用于不同的输入。')
        if (existing.workflow !== seed.workflow || existing.nodeKey !== seed.nodeKey)
          throw new DomainRuleViolation('execution_request_conflict', '执行请求已属于其他节点。')
        return { execution: existing, created: false }
      }
      if (seed.expectedCaseRevision !== undefined && current.revision !== seed.expectedCaseRevision)
        throw new DomainRuleViolation('stale_flow_revision', 'Case 修订已变化，请刷新后重新发起执行。')
      const active = await repository.findOne({ where: scopedWhere<LifecycleAgentExecutionEntity>(scope, {
        caseId: seed.caseId, workflow: seed.workflow, ...(seed.nodeKey ? { nodeKey: seed.nodeKey } : {}),
        status: In(['queued', 'running', 'unknown'])
      }) })
      if (active) throw new DomainRuleViolation('execution_confirmation_pending', '该节点仍有执行未结束，请先确认原执行结果。')
      if (beforeReserve) await beforeReserve(manager)
      const execution = await repository.save(repository.create({ ...scopedColumns(scope), ...seed,
        xpertId: input.xpertId, requestingXpertId: input.xpertId, agentKey: input.agentKey,
        ...(input.pipelineSource ? { executionId: input.executionId ?? randomUUID(), conversationId: input.conversationId ?? randomUUID() } : {}),
        dispatchInputDigest: digest, dispatchClientMessageId: input.clientMessageId,
        status: 'unknown', errorMessage: 'dispatch_receipt_pending' }))
      await appendBomPipelineRefresh(manager, scope, seed.caseId, projectId)
      return { execution, created: true }
    })
    if (!reservation.created) return caseExecutionReceipt(reservation.execution)

    // No external I/O runs while holding the Case transaction. A crash after reservation is
    // inspected through runtime correlation; replaying this request never starts another task.
    try { await this.projects.synchronizePipeline(scope, seed.caseId) }
    catch (error) {
      await this.saveReceipt(scope, reservation.execution.id, { status: 'failed', errorMessage: 'pipeline_sync_before_dispatch_failed' }, input)
      throw error
    }
    try {
      await this.assertCaseExecutionAccess(scope, seed.caseId)
      await this.dataSource.transaction(async manager => {
        const current = await manager.getRepository(LifecycleCaseEntity).findOne({
          where: scopedWhere<LifecycleCaseEntity>(scope, { id: seed.caseId }), lock: { mode: 'pessimistic_write' } })
        if (!current || current.workspaceProjectId !== projectId || current.projectProvisioningStatus !== 'ready' ||
          (seed.expectedCaseRevision !== undefined && current.revision !== seed.expectedCaseRevision))
          throw new DomainRuleViolation('stale_flow_revision', 'Case 已在派发准备期间变化，请刷新后重试。')
        const repository = manager.getRepository(LifecycleAgentExecutionEntity)
        const execution = await repository.findOneOrFail({ where: scopedWhere<LifecycleAgentExecutionEntity>(scope, { id: reservation.execution.id }),
          lock: { mode: 'pessimistic_write' } })
        if (execution.status !== 'unknown' || execution.dispatchStartedAt)
          throw new DomainRuleViolation('execution_confirmation_pending', '执行意图已经变化，请刷新原执行。')
        execution.dispatchStartedAt = new Date()
        await repository.save(execution)
      })
    } catch (error) {
      if (error instanceof DomainRuleViolation && error.code === 'execution_confirmation_pending') throw error
      await this.saveReceipt(scope, reservation.execution.id, { status: 'failed', errorMessage: 'dispatch_precondition_changed' }, input)
      throw error
    }
    let receipt: AgentMiddlewareAssistantTaskResult
    try { receipt = await this.capabilities.require(AssistantTaskRuntimeCapability).startTask({ ...input, projectId,
      ...(input.pipelineSource ? { executionId: reservation.execution.executionId, conversationId: reservation.execution.conversationId } : {}) }) }
    catch { receipt = { status: 'unknown', errorMessage: 'dispatch_result_unknown' } }
    const saved = await this.saveReceipt(scope, reservation.execution.id, receipt, input)
    try { await this.projects.synchronizePipeline(scope, seed.caseId) }
    catch { this.logger.warn('Case execution receipt saved; pipeline projection requires reconciliation') }
    return caseExecutionReceipt(saved)
  }

  private saveReceipt(scope: LifecycleScope, id: string, receipt: AgentMiddlewareAssistantTaskResult,
    input: Omit<AgentMiddlewareAssistantTaskInput, 'projectId'>) {
    return this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(LifecycleAgentExecutionEntity)
      const execution = await repository.findOne({ where: scopedWhere<LifecycleAgentExecutionEntity>(scope, { id }),
        lock: { mode: 'pessimistic_write' } })
      if (!execution) throw new DomainRuleViolation('execution_not_found', '执行记录不存在。')
      // A runtime observer may already have recorded its terminal result.
      if (['succeeded', 'failed', 'interrupted'].includes(execution.status)) return execution
      const executorXpertId = receipt.executorXpertId ?? input.xpertId
      Object.assign(execution, { ...receipt, xpertId: executorXpertId, executorXpertId,
        agentKey: receipt.executorAgentKey ?? input.agentKey,
        dispatchMode: executorXpertId === input.xpertId ? 'current_primary' : 'workbench_external',
        runtimeBinding: executorXpertId === input.xpertId ? 'current_primary' : 'external_assistant',
        errorMessage: receipt.errorMessage ?? null,
        completedAt: ['succeeded', 'failed', 'interrupted'].includes(receipt.status) ? new Date() : null })
      const saved = await repository.save(execution)
      const entity = await manager.getRepository(LifecycleCaseEntity).findOneByOrFail(scopedWhere<LifecycleCaseEntity>(scope, { id: execution.caseId }))
      if (entity.workspaceProjectId) await appendBomPipelineRefresh(manager, scope, execution.caseId, entity.workspaceProjectId)
      return saved
    })
  }
}

export function caseExecutionReceipt(entity: LifecycleAgentExecutionEntity): AgentMiddlewareAssistantTaskResult {
  return { status: entity.status, taskId: entity.taskId, executionId: entity.executionId,
    threadId: entity.threadId, conversationId: entity.conversationId, errorMessage: entity.errorMessage ?? undefined,
    executorXpertId: entity.executorXpertId ?? entity.xpertId, executorAgentKey: entity.agentKey,
    executorAssistantTemplateKey: entity.executorAssistantTemplateKey,
    executorAssistantTitle: entity.executorAssistantTitle, executorPublishedVersion: entity.executorPublishedVersion }
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  return `{${Object.entries(value).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`
}
