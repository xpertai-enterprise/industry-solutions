// Runtime observations and their projection obligation commit together. A late observation
// must not overwrite a newer receipt or regress a confirmed terminal execution.
import type { Repository } from 'typeorm'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import { DomainRuleViolation } from '../../domain/errors'
import { scopedWhere } from '../../application/core/scope'
import { appendCasePipelineRefresh } from './bom-pipeline-refresh'
import { bomExecutionError } from './bom-native-dispatch-receipt'

export async function savePipelineExecution(
  repository: Repository<LifecycleAgentExecutionEntity>, observed: LifecycleAgentExecutionEntity
): Promise<LifecycleAgentExecutionEntity> {
  const scope = { tenantId: observed.tenantId, organizationId: observed.organizationId,
    userId: observed.createdById, xpertId: observed.requestingXpertId ?? observed.xpertId }
  return repository.manager.transaction(async manager => {
    const caseEntity = await manager.getRepository(LifecycleCaseEntity).findOneOrFail({
      where: scopedWhere<LifecycleCaseEntity>(scope, { id: observed.caseId }), lock: { mode: 'pessimistic_write' }
    })
    const executions = manager.getRepository(LifecycleAgentExecutionEntity)
    const current = await executions.findOne({ where: scopedWhere<LifecycleAgentExecutionEntity>(scope,
      observed.id ? { id: observed.id, caseId: observed.caseId } : { caseId: observed.caseId, requestId: observed.requestId }),
      lock: { mode: 'pessimistic_write' } })
    if (observed.id && !current) throw new DomainRuleViolation('execution_scope_conflict', 'Execution does not belong to this Case')
    observed.errorMessage = bomExecutionError(observed)
    if (current) {
      for (const key of ['caseId', 'requestId', 'operationId', 'executionId', 'executorXpertId'] as const) {
        if (current[key] && observed[key] && current[key] !== observed[key])
          throw new DomainRuleViolation('execution_identity_conflict', 'Runtime observation does not match the stored execution')
      }
      if (['succeeded', 'failed', 'interrupted'].includes(current.status)) return current
      if (observed.updatedAt && current.updatedAt.getTime() !== observed.updatedAt.getTime()) return current
      if (sameObservation(current, observed)) return current
      observed.id = current.id
      observed.createdById = current.createdById
      observed.createdAt = current.createdAt
    }
    const saved = await executions.save(observed)
    await appendCasePipelineRefresh(manager, { ...scope, userId: saved.createdById }, caseEntity)
    return saved
  })
}

function sameObservation(a: LifecycleAgentExecutionEntity, b: LifecycleAgentExecutionEntity) {
  return (['status', 'taskId', 'executionId', 'conversationId', 'threadId', 'executorXpertId',
    'executorAssistantTemplateKey', 'executorAssistantTitle', 'executorPublishedVersion', 'resultCaseRevision',
    'errorMessage', 'completedAt', 'parentExecutionId'] as const)
    .every(key => {
      const left = a[key], right = b[key]
      return (left instanceof Date ? left.getTime() : left ?? null) === (right instanceof Date ? right.getTime() : right ?? null)
    })
}
