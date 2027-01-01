import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import type { DataSource } from 'typeorm'
import { Like, Not } from 'typeorm'
import { flowNodeAgentToolNames } from '../../application/flow/flow-node-agent-tool-policy'
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { DOCUMENT_STAGE_ACTIONS, documentStageToolNames } from './capability-contracts'

/** Resolve immutable node configuration before tools are constructed; never infer it from model input. */
export async function documentMiddlewarePolicy(dataSource: DataSource, context: IAgentMiddlewareContext) {
  if (!context.conversationId) return null
  const execution = await dataSource.getRepository(LifecycleAgentExecutionEntity).findOne({
    where: scopedWhere<LifecycleAgentExecutionEntity>({ tenantId: context.tenantId, organizationId: context.organizationId ?? undefined, userId: context.userId }, { conversationId: context.conversationId, requestId: Like('document:%') })
  })
  if (!execution) return null
  if (!execution.nodeKey || !DOCUMENT_STAGE_ACTIONS[execution.nodeKey] || !execution.operationId ||
    (context.xpertId && execution.executorXpertId && context.xpertId !== execution.executorXpertId)) {
    throw new DomainRuleViolation('document_middleware_scope_invalid', 'The execution does not belong to this Agent or document node')
  }
  return { caseId: execution.caseId, productLineId: execution.productLineId, nodeKey: execution.nodeKey,
    workflowName: execution.executionProfileKey ?? undefined,
    operationId: execution.operationId!, allowedAgentToolNames: execution.agentKey === context.agentKey &&
      activeExecutionForMiddleware(execution, context) ? documentStageToolNames(execution.nodeKey, execution.executionProfileKey) : [] }
}

function activeExecutionForMiddleware(execution: LifecycleAgentExecutionEntity, context: IAgentMiddlewareContext) {
  if (['queued', 'running'].includes(execution.status)) return true
  return execution.status === 'unknown' && execution.errorMessage === 'dispatch_receipt_pending' &&
    !!context.executionId && context.executionId === execution.executionId
}

export async function legacyNodeMiddlewareToolNames(dataSource: DataSource, context: IAgentMiddlewareContext): Promise<readonly string[] | null> {
  if (!context.conversationId) return null
  const execution = await dataSource.getRepository(LifecycleAgentExecutionEntity).findOne({
    where: scopedWhere<LifecycleAgentExecutionEntity>({ tenantId: context.tenantId, organizationId: context.organizationId ?? undefined, userId: context.userId },
      { conversationId: context.conversationId, workflow: 'flow_node', requestId: Not(Like('document:%')) })
  })
  if (!execution) return null
  if (execution.agentKey !== context.agentKey || !['queued', 'running'].includes(execution.status) ||
    context.xpertId && execution.executorXpertId && context.xpertId !== execution.executorXpertId) return []
  return execution.nodeKey ? flowNodeAgentToolNames(execution.nodeKey) : []
}
