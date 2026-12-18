import { Inject, Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, type EntityManager } from 'typeorm'
import { createHash } from 'node:crypto'
import { AssistantTaskRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN, type RuntimeCapabilityRegistry,
  type AgentMiddlewareAssistantTaskResult } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { CaseOperationsEventEntity, CaseOperationsStateEntity } from '../../operations/infrastructure/operations.entities'
import { scopedColumns, scopedWhere } from '../core/scope'
import { CaseAgentDispatchService, caseExecutionReceipt } from '../core/case-project/case-agent-dispatch.service'
import { LifecycleQueryService } from '../core/lifecycle-query.service'
import { FlowExecutionProfileRegistry } from './flow-execution-profile.registry'
import { FlowNodeExecutionService } from './flow-node-execution.service'
import type { OperationsMutationInput } from '../../operations/application/case-operations.service'

export type RetryFlowNodeInput = OperationsMutationInput & { executionId: string }

/** Never reconstructs a loose prompt. The canonical executor supplies the node tools, version envelope and durable intent. */
@Injectable()
export class RetryFlowNodeService {
  constructor(@InjectDataSource() private readonly db: DataSource, private readonly query: LifecycleQueryService,
    private readonly profiles: FlowExecutionProfileRegistry, private readonly flow: FlowNodeExecutionService,
    private readonly dispatch: CaseAgentDispatchService,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  async retry(input: RetryFlowNodeInput): Promise<AgentMiddlewareAssistantTaskResult> {
    const { scope } = input
    await this.dispatch.assertCaseExecutionAccess(scope, input.caseId)
    const original = await this.db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail(scopedWhere<LifecycleAgentExecutionEntity>(scope,
      { id: input.executionId, caseId: input.caseId }))
    if (original.status !== 'failed' || original.workflow !== 'flow_node' || !original.nodeKey || !original.executionProfileKey ||
      !original.executorPublishedVersion || !original.executorXpertId || !original.executionId || !scope.xpertId || !scope.userId) throw new Error('operations_invalid_transition')
    const profile = this.profiles.list().find(item => item.executionProfileKey === original.executionProfileKey)
    const agentKey = profile?.agentKey, templateKey = profile?.standaloneAssistantTemplateKey
    if (!profile || !templateKey || !agentKey || agentKey !== original.agentKey) throw new Error('operations_invalid_transition')
    const nodeKey = original.nodeKey, publishedVersion = original.executorPublishedVersion
    const api = this.capabilities.require(AssistantTaskRuntimeCapability)
    if (!api.withPublishedAgent) throw new Error('executor_unavailable')
    const digest = createHash('sha256').update(JSON.stringify([input.caseId, input.executionId, input.expectedRevision,
      input.idempotencyKey, input.changeSummary, input.reason ?? null, scope.userId, scope.xpertId])).digest('hex')
    const key = createHash('sha256').update(JSON.stringify([scope.tenantId, scope.organizationId, 'operations-retry', input.idempotencyKey])).digest('hex')
    const operationId = `${key.slice(0, 8)}-${key.slice(8, 12)}-8${key.slice(13, 16)}-a${key.slice(17, 20)}-${key.slice(20, 32)}`
    return api.withPublishedAgent<AgentMiddlewareAssistantTaskResult>({ requesterXpertId: scope.xpertId, expectation: { pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
      templateKey, agentKey } }, async target => {
      if (target.xpertId !== original.executorXpertId || target.agentKey !== original.agentKey) throw new Error('operations_invalid_transition')
      const targetScope = { ...scope, xpertId: target.xpertId, agentKey: target.agentKey }
      await this.dispatch.assertCaseExecutionAccess(targetScope, input.caseId)
      const event = await this.event(this.db.manager, input, digest)
      if (event) {
        const retry = await this.db.getRepository(LifecycleAgentExecutionEntity).findOneByOrFail(scopedWhere<LifecycleAgentExecutionEntity>(scope,
          { caseId: input.caseId, requestId: operationId }))
        return caseExecutionReceipt(retry)
      }
      const overview = await this.query.getCaseOverview(input.caseId, scope)
      if (!overview || overview.revision !== original.expectedCaseRevision || overview.flow.routeRevision !== original.flowRouteRevision ||
        overview.flow.templateKey !== original.flowTemplateKey || overview.flow.templateVersion !== original.flowTemplateVersion)
        throw new Error('operations_stale_revision')
      const result = await this.flow.start({ xpertId: target.xpertId, activeAgentKey: target.agentKey,
        availableFeatureKeys: profile.featureKeys, availableAgents: [{ key: target.agentKey }],
        scope: targetScope, caseId: input.caseId, nodeKey,
        expectedCaseRevision: overview.revision, flowRouteRevision: overview.flow.routeRevision, operationId }, {
        expectedPublishedVersion: publishedVersion,
        beforeReserve: async manager => {
          if (await this.event(manager, input, digest)) return
          const failed = await manager.getRepository(LifecycleAgentExecutionEntity).findOneOrFail({
            where: scopedWhere<LifecycleAgentExecutionEntity>(scope, { id: original.id, caseId: input.caseId }),
            lock: { mode: 'pessimistic_write' }
          })
          if (failed.status !== 'failed' || failed.executionId !== original.executionId ||
            failed.executorPublishedVersion !== publishedVersion) throw new Error('operations_invalid_transition')
          const repository = manager.getRepository(CaseOperationsStateEntity)
          const state = await repository.findOneOrFail({ where: scopedWhere<CaseOperationsStateEntity>(scope, { caseId: input.caseId }), lock: { mode: 'pessimistic_write' } })
          if (state.revision !== input.expectedRevision || state.operationalStatus !== 'active') throw new Error('operations_stale_revision')
          const before = state.revision
          state.revision += 1; await repository.save(state)
          await manager.save(CaseOperationsEventEntity, manager.create(CaseOperationsEventEntity, {
            ...scopedColumns(scope), caseId: input.caseId, eventType: 'agent_execution_retry_requested', action: 'retry_case_agent_execution',
            idempotencyKey: input.idempotencyKey, nodeKey: original.nodeKey, changeSummary: input.changeSummary, reason: input.reason,
            actorId: scope.userId, assistantId: scope.xpertId, beforeSnapshot: { revision: before }, afterSnapshot: { revision: state.revision },
            evidence: { retryOfExecutionId: original.id, requestDigest: digest, operationId }
          }))
        }
      })
      if (result.disposition !== 'started') throw new Error('executor_unavailable')
      return result.task
    })
  }

  private async event(manager: EntityManager, input: RetryFlowNodeInput, digest: string) {
    const event = await manager.getRepository(CaseOperationsEventEntity).findOneBy(scopedWhere<CaseOperationsEventEntity>(input.scope,
      { idempotencyKey: input.idempotencyKey }))
    if (event && (event.caseId !== input.caseId || event.action !== 'retry_case_agent_execution' || event.evidence['requestDigest'] !== digest))
      throw new Error('operations_invalid_transition')
    return event
  }
}
