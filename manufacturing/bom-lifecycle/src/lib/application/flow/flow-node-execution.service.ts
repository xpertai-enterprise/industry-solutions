import { savePipelineExecution } from '../../integration/project-pipeline/bom-pipeline-execution'
import type { ProjectPipelineNativeSource } from '@xpert-ai/contracts'
import { CaseAgentDispatchService } from '../core/case-project/case-agent-dispatch.service'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import {
  AssistantTaskRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import { DataSource, type Repository, type EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import type { FlowExecutionProfileKey } from '../../domain/flow-template.registry'
import type { LifecycleScope } from '../../domain/types'
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { LifecycleQueryService } from '../core/lifecycle-query.service'
import type {
  AgentMiddlewareCorrelatedExecution,
  AgentMiddlewareAssistantTaskResult,
  AgentMiddlewareAssistantTaskApi,
  AgentMiddlewareAssistantTaskTarget,
  AgentMiddlewareExecutionCorrelation
} from '@xpert-ai/plugin-sdk'
import { scopedColumns, scopedWhere } from '../core/scope'
import { InquiryWorkbenchService, type FlowNodeExecutionRecordContext } from '../nodes/requirement-baseline/inquiry-workbench.service'
import { FlowExecutionProfileRegistry } from './flow-execution-profile.registry'
import { FlowAccessPolicyService } from './flow-access-policy.service'
import type {
  FlowExecutionUnavailableReason,
  SafeAvailableAgent,
  SafeAvailableAssistant
} from './flow-access-policy.service'
import { flowNodeAgentToolNames } from './flow-node-agent-tool-policy'

export interface RunFlowNodeAgentInput {
  xpertId: string
  activeAgentKey?: string | null
  availableFeatureKeys: readonly string[]
  availableAgents?: readonly SafeAvailableAgent[]
  availableAssistants?: readonly SafeAvailableAssistant[]
  caseId: string
  nodeKey: string
  expectedCaseRevision: number
  flowRouteRevision: number
  operationId: string
  artifactIds?: string[]
  targetRequirementKeys?: string[]
  userGuidance?: string
  scope: LifecycleScope
}

export type FlowNodeExecutionFallbackReason =
  | FlowExecutionUnavailableReason
  | 'assistant_does_not_include_target_agent'

export type FlowNodeExecutionStartResult =
  | { disposition: 'started'; task: AgentMiddlewareAssistantTaskResult; nodeKey: string; executionProfileKey: string; executorAgentKey: string }
  | { disposition: 'human_fallback'; nodeKey: string; executionProfileKey: string; executorAgentKey?: string; reason: FlowNodeExecutionFallbackReason }

export interface FlowNodeDispatchOptions {
  beforeReserve?: (manager: EntityManager) => Promise<void>
  expectedPublishedVersion?: string
  pipelineSource?: ProjectPipelineNativeSource
}

export type FlowNodeExecutionReplacementReason =
  | 'notice_review_retry_requested'
  | 'notice_review_reparse_requested'

export type FlowNodeExecutionInterruptionResult = {
  disposition: 'interrupted' | 'already_terminal' | 'confirmation_pending'
  reason: FlowNodeExecutionReplacementReason
  platformCancellation: 'succeeded' | 'unavailable' | 'failed' | 'not_required'
  errorCode?: 'assistant_task_cancellation_unavailable' | 'assistant_task_cancellation_failed'
  execution: ReturnType<typeof executionView>
}

@Injectable()
export class FlowNodeExecutionService {
  constructor(
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
    private readonly query: LifecycleQueryService,
    private readonly executionProfiles: FlowExecutionProfileRegistry,
    private readonly accessPolicy: FlowAccessPolicyService,
    private readonly inquiryWorkbench: InquiryWorkbenchService,
    private readonly caseDispatch: CaseAgentDispatchService,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource
  ) {}

  async start(input: RunFlowNodeAgentInput, options: FlowNodeDispatchOptions = {}): Promise<FlowNodeExecutionStartResult> {
    const overview = await this.query.getCaseOverview(input.caseId, input.scope)
    if (!overview) throw new DomainRuleViolation('flow_node_not_available', 'Lifecycle Case was not found')
    if (overview.revision !== input.expectedCaseRevision || overview.flow.routeRevision !== input.flowRouteRevision) {
      throw new DomainRuleViolation(
        'stale_flow_revision',
        `Expected Case/route revision ${input.expectedCaseRevision}/${input.flowRouteRevision}, current revision is ${overview.revision}/${overview.flow.routeRevision}`
      )
    }
    const viewer = {
      activeAgentKey: input.activeAgentKey,
      availableFeatureKeys: input.availableFeatureKeys,
      availableAgents: input.availableAgents,
      availableAssistants: input.availableAssistants
    }
    const authorizedFlow = this.accessPolicy.apply(overview.flow, viewer)
    const node = authorizedFlow.nodes.find((candidate) => candidate.nodeKey === input.nodeKey && candidate.visible)
    const allowedAgentToolNames = flowNodeAgentToolNames(input.nodeKey)
    const agentRemediationAllowed = node?.executable || node?.status === 'blocked'
    if (!node || node.accessLevel !== 'manage' || !agentRemediationAllowed || node.executionMode !== 'agent_assisted' || !allowedAgentToolNames.length) {
      throw new DomainRuleViolation('flow_action_not_available', `Flow node '${input.nodeKey}' is not available for Agent execution`)
    }
    const executionProfileKey = node.executionProfileKey as FlowExecutionProfileKey
    const profile = this.executionProfiles.require(executionProfileKey)
    if (!profile.agentKey || !this.executionProfiles.canLaunch(executionProfileKey, input.activeAgentKey)) {
      return {
        disposition: 'human_fallback',
        nodeKey: node.nodeKey,
        executionProfileKey: node.executionProfileKey,
        executorAgentKey: profile.agentKey,
        reason: 'assistant_does_not_include_target_agent'
      }
    }
    if (node.runtimeBinding === 'unavailable') {
      return {
        disposition: 'human_fallback',
        nodeKey: node.nodeKey,
        executionProfileKey: node.executionProfileKey,
        executorAgentKey: profile.agentKey,
        reason: node.executionUnavailableReason ?? 'assistant_binding_missing'
      }
    }

    const assistantTarget: AgentMiddlewareAssistantTaskTarget | undefined = node.runtimeBinding === 'external_assistant'
      && profile.standaloneAssistantTemplateKey
      ? {
          kind: 'external_assistant',
          requesterXpertId: input.xpertId,
          requesterAgentKey: input.activeAgentKey ?? '',
          expectation: {
            pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
            templateKey: profile.standaloneAssistantTemplateKey,
            agentKey: profile.agentKey
          }
        }
      : undefined

    const recordContext: FlowNodeExecutionRecordContext = {
      flowTemplateKey: overview.flow.templateKey,
      flowTemplateVersion: overview.flow.templateVersion,
      nodeKey: node.nodeKey,
      executionProfileKey: node.executionProfileKey,
      flowRouteRevision: overview.flow.routeRevision,
      expectedCaseRevision: overview.revision,
      operationId: input.operationId
    }
    const artifactIds = [...new Set([
      // Node-owned artifacts are ordered first because Agent prompts treat the
      // first entry as the primary governed target. Case-level references are
      // still included for audit and downstream context.
      ...nodeArtifactIds(overview, node.nodeKey),
      ...(input.artifactIds ?? []),
      ...Object.values(overview.references).filter((value): value is string => typeof value === 'string' && Boolean(value)),
    ])]

    try {
      const task = await this.startForNode({
        input,
        options,
        overview,
        node,
        executorAgentKey: profile.agentKey,
        recordContext,
        artifactIds,
        assistantTarget
      })
      return {
        disposition: 'started',
        task,
        nodeKey: node.nodeKey,
        executionProfileKey: node.executionProfileKey,
        executorAgentKey: profile.agentKey
      }
    } catch (error) {
      const bindingReason = externalAssistantBindingError(error)
      if (bindingReason) {
        return {
          disposition: 'human_fallback',
          reason: bindingReason,
          nodeKey: node.nodeKey,
          executionProfileKey: node.executionProfileKey,
          executorAgentKey: profile.agentKey
        }
      }
      if (error instanceof DomainRuleViolation) throw error
      throw new DomainRuleViolation('executor_unavailable', errorMessage(error))
    }
  }

  async listLatest(input: { caseId: string; xpertId?: string; requesterAgentKey?: string; scope: LifecycleScope }) {
    const executions = await this.listCaseExecutions(input)
    const nodeKeys = new Set<string>()
    return executions.filter((execution) => {
      if (!execution.nodeKey || nodeKeys.has(execution.nodeKey)) return false
      nodeKeys.add(execution.nodeKey)
      return true
    })
  }

  async listCaseExecutions(input: { caseId: string; xpertId?: string; requesterAgentKey?: string; scope: LifecycleScope }) {
    if (!this.dataSource) return []
    if (input.xpertId && input.requesterAgentKey) {
      await this.reconcileCorrelatedExecutions({
        caseId: input.caseId,
        xpertId: input.xpertId,
        requesterAgentKey: input.requesterAgentKey,
        scope: input.scope
      }).catch(() => undefined)
    }
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const entities = await repository.find({
      where: scopedWhere<LifecycleAgentExecutionEntity>(input.scope, { caseId: input.caseId }),
      order: { createdAt: 'DESC', id: 'DESC' }
    })
    const synchronized = input.xpertId
      ? await Promise.all(entities.map((entity) => this.synchronize(repository, entity, input.xpertId!).catch(() => entity)))
      : entities
    return synchronized.map(executionView)
  }

  /**
   * Returns the execution history for one concrete template node. This is the
   * canonical query used by node workbenches; it includes canonical flow-node
   * records, reconciles external Assistant executions, and refreshes nonterminal
   * platform task states before projecting the result.
   */
  async listNodeExecutions(input: {
    caseId: string
    nodeKey: string
    xpertId?: string
    requesterAgentKey?: string
    page: number
    pageSize: number
    scope: LifecycleScope
  }) {
    if (!this.dataSource) return { items: [], total: 0, page: input.page, pageSize: input.pageSize }
    if (input.xpertId && input.requesterAgentKey) {
      await this.reconcileCorrelatedExecutions({
        caseId: input.caseId,
        xpertId: input.xpertId,
        requesterAgentKey: input.requesterAgentKey,
        scope: input.scope
      }).catch(() => undefined)
    }
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const entities = await repository.find({
      where: scopedWhere<LifecycleAgentExecutionEntity>(input.scope, { caseId: input.caseId }),
      order: { createdAt: 'DESC', id: 'DESC' }
    })
    const matching = entities.filter((entity) => executionBelongsToNode(entity, input.nodeKey))
    const page = Math.max(1, input.page)
    const pageSize = Math.max(1, input.pageSize)
    const selected = matching.slice((page - 1) * pageSize, page * pageSize)
    const synchronized = input.xpertId
      ? await Promise.all(selected.map((entity) => this.synchronize(repository, entity, input.xpertId!).catch(() => entity)))
      : selected
    return {
      items: synchronized.map(executionView),
      total: matching.length,
      page,
      pageSize
    }
  }

  async getLatestNodeExecution(input: {
    caseId: string
    nodeKey: string
    xpertId?: string
    requesterAgentKey?: string
    scope: LifecycleScope
  }) {
    const result = await this.listNodeExecutions({ ...input, page: 1, pageSize: 1 })
    return result.items[0]
  }

  async refresh(input: {
    caseId: string
    nodeKey: string
    xpertId: string
    requesterAgentKey?: string
    scope: LifecycleScope
  }) {
    return this.getLatestNodeExecution(input)
  }

  /** Reconcile one persisted receipt under its original actor and current Project access. */
  async observeExecution(input: { executionRecordId: string; scope: LifecycleScope }) {
    if (!this.dataSource || !input.scope.userId) throw new DomainRuleViolation('executor_unavailable', 'Agent execution observer is unavailable')
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const entity = await repository.findOneBy(scopedWhere<LifecycleAgentExecutionEntity>(input.scope,
      { id: input.executionRecordId, createdById: input.scope.userId }))
    if (!entity || !['queued', 'running', 'unknown'].includes(entity.status)) return
    const xpertId = entity.requestingXpertId ?? entity.xpertId
    if (!xpertId) return
    await this.caseDispatch.assertCaseExecutionAccess({ ...input.scope, xpertId }, entity.caseId)
    await this.synchronize(repository, entity, xpertId)
  }

  async cancel(input: { executionId: string; xpertId: string; scope: LifecycleScope }) {
    if (!this.dataSource) throw new DomainRuleViolation('executor_unavailable', 'Agent execution store is unavailable')
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const entity = await repository.findOne({ where: scopedWhere<LifecycleAgentExecutionEntity>(input.scope, { id: input.executionId }) })
    if (!entity) throw new DomainRuleViolation('flow_node_not_available', 'Agent execution was not found')
    await this.caseDispatch.assertCaseExecutionAccess(input.scope, entity.caseId)
    const api = this.assistantTaskApi()
    if (!api.cancelTask) throw new DomainRuleViolation('executor_unavailable', 'Assistant task cancellation is unavailable')
    const cancellation = await api.cancelTask({
      taskId: entity.taskId,
      executionId: entity.executionId,
      conversationId: entity.conversationId,
      threadId: entity.threadId,
      xpertId: entity.executorXpertId ?? entity.xpertId ?? input.xpertId
    })
    if (!entity.executionId || !cancellation.canceledExecutionIds.includes(entity.executionId))
      throw new DomainRuleViolation('execution_confirmation_pending', '平台尚未确认原执行已停止，请刷新执行状态后重试。')
    entity.status = 'interrupted'
    entity.errorMessage = 'Canceled from the flow node workbench'
    entity.completedAt = new Date()
    return executionView(await savePipelineExecution(repository, entity))
  }

  /**
   * Terminates one durable flow-node execution before an explicit replacement
   * run. A lost handle or transport response cannot prove that the executor stopped.
   * Unconfirmed cancellation remains unknown and blocks replacement until reconciled.
   */
  async interruptForReplacement(input: {
    executionRecordId: string
    xpertId: string
    reason: FlowNodeExecutionReplacementReason
    scope: LifecycleScope
  }): Promise<FlowNodeExecutionInterruptionResult> {
    if (!this.dataSource) throw new DomainRuleViolation('executor_unavailable', 'Agent execution store is unavailable')
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const entity = await repository.findOne({
      where: scopedWhere<LifecycleAgentExecutionEntity>(input.scope, { id: input.executionRecordId })
    })
    if (!entity) throw new DomainRuleViolation('flow_node_not_available', 'Agent execution was not found')
    await this.caseDispatch.assertCaseExecutionAccess(input.scope, entity.caseId)
    if (terminalStatus(entity.status)) {
      return {
        disposition: 'already_terminal',
        reason: input.reason,
        platformCancellation: 'not_required',
        execution: executionView(entity)
      }
    }

    let platformCancellation: FlowNodeExecutionInterruptionResult['platformCancellation'] = 'unavailable'
    let cancellationErrorCode: FlowNodeExecutionInterruptionResult['errorCode'] = 'assistant_task_cancellation_unavailable'
    let cancellationDetail = 'Assistant task cancellation is unavailable'
    try {
      const api = this.assistantTaskApi()
      if (api.cancelTask) {
        try {
          const cancellation = await api.cancelTask({
            taskId: entity.taskId,
            executionId: entity.executionId,
            conversationId: entity.conversationId,
            threadId: entity.threadId,
            xpertId: entity.executorXpertId ?? entity.xpertId ?? input.xpertId
          })
          const cancellationConfirmed = Boolean(entity.executionId && cancellation.canceledExecutionIds.includes(entity.executionId))
          if (cancellationConfirmed) {
            platformCancellation = 'succeeded'
            cancellationErrorCode = undefined
            cancellationDetail = 'Assistant task cancellation succeeded'
          } else {
            platformCancellation = 'failed'
            cancellationErrorCode = 'assistant_task_cancellation_failed'
            cancellationDetail = 'Assistant task cancellation did not confirm the stored execution'
          }
        } catch (error) {
          platformCancellation = 'failed'
          cancellationErrorCode = 'assistant_task_cancellation_failed'
          cancellationDetail = boundedErrorMessage(error)
        }
      }
    } catch (error) {
      platformCancellation = 'failed'
      cancellationErrorCode = 'assistant_task_cancellation_failed'
      cancellationDetail = boundedErrorMessage(error)
    }

    const confirmed = platformCancellation === 'succeeded'
    entity.status = confirmed ? 'interrupted' : 'unknown'
    entity.errorMessage = [
      input.reason,
      `platform_cancellation_${platformCancellation}`,
      ...(cancellationErrorCode ? [cancellationErrorCode] : []),
      cancellationDetail
    ].join(': ')
    entity.completedAt = confirmed ? new Date() : undefined
    const saved = await savePipelineExecution(repository, entity)
    return {
      disposition: confirmed ? 'interrupted' : 'confirmation_pending',
      reason: input.reason,
      platformCancellation,
      ...(cancellationErrorCode ? { errorCode: cancellationErrorCode } : {}),
      execution: executionView(saved)
    }
  }

  private async startForNode(args: {
    input: RunFlowNodeAgentInput
    options: FlowNodeDispatchOptions
    overview: Awaited<ReturnType<LifecycleQueryService['getCaseOverview']>> & {}
    node: NonNullable<Awaited<ReturnType<LifecycleQueryService['getCaseOverview']>>>['flow']['nodes'][number]
    executorAgentKey: string
    recordContext: FlowNodeExecutionRecordContext
    artifactIds: string[]
    assistantTarget?: AgentMiddlewareAssistantTaskTarget
  }) {
    const { input, options, overview, node, executorAgentKey, recordContext, artifactIds, assistantTarget } = args
    const allowedAgentToolNames = flowNodeAgentToolNames(node.nodeKey)
    const correlation = executionCorrelation(recordContext, input.caseId)
    const flowExecutionEnvelope = flowNodeExecutionEnvelope(recordContext, input.caseId, artifactIds)
    if (['requirement-baseline', 'technical-notice-baseline'].includes(node.nodeKey)) {
      if (options.beforeReserve) throw new DomainRuleViolation('flow_action_not_available', '请在需求提取工作台重试此执行。')
      if (!overview.references.baselineId) throw new DomainRuleViolation('flow_action_not_available', 'Start a draft requirement baseline before Agent extraction')
      return this.inquiryWorkbench.startAgentExtraction({
        xpertId: input.xpertId,
        agentKey: executorAgentKey,
        caseId: overview.id,
        caseNo: overview.caseNo,
        baselineId: overview.references.baselineId,
        requestId: input.operationId,
        targetRequirementKeys: input.targetRequirementKeys,
        userGuidance: input.userGuidance,
        flowExecution: recordContext,
        flowExecutionEnvelope,
        assistantTarget,
        expectedPublishedVersion: options.expectedPublishedVersion,
        pipelineSource: options.pipelineSource,
        correlation,
        agentToolNames: allowedAgentToolNames,
        scope: input.scope
      })
    }

    return this.caseDispatch.start(input.scope, {
      caseId: input.caseId, workflow: 'flow_node', requestId: input.operationId, ...recordContext
    }, {
      xpertId: input.xpertId,
      agentKey: executorAgentKey,
      target: assistantTarget,
      expectedPublishedVersion: options.expectedPublishedVersion,
      pipelineSource: options.pipelineSource,
      clientMessageId: `bom-lifecycle-flow-node:${input.operationId}`,
      prompt: [
        `执行固定流程模板 ${overview.flow.templateKey}@${overview.flow.templateVersion} 的节点 ${node.nodeKey}。`,
        `受控执行参数：caseId=${overview.id}，caseNo=${overview.caseNo}，expectedCaseRevision=${overview.revision}，flowRouteRevision=${overview.flow.routeRevision}，operationId=${input.operationId}。`,
        `调用任何 Case 相关工具时必须显式传入 caseId=${overview.id}；写操作必须从服务端最新读模型取得并使用当前 Case 修订号，禁止猜测或留空。`,
        ...nodeExecutionProtocol(node.nodeKey),
        `只能执行该节点允许的操作：${node.allowedActions.join(', ')}。不得处理其他节点。`,
        '先读取服务端 Case 与流程投影，遵守制品门禁；完成后返回 status、resultCaseRevision、changedArtifactRefs、blockers、nextAction。',
        ...(input.userGuidance?.trim() ? [`用户补充说明仅用于本节点：${input.userGuidance.trim().slice(0, 2000)}`] : [])
      ].join('\n'),
      humanInput: {
        flowExecution: flowExecutionEnvelope,
        executionCorrelation: correlation
      },
      context: {
        workflow: 'bom_lifecycle_flow_node',
        caseId: overview.id,
        flowTemplateKey: overview.flow.templateKey,
        flowTemplateVersion: overview.flow.templateVersion,
        nodeKey: node.nodeKey,
        expectedCaseRevision: overview.revision,
        flowRouteRevision: overview.flow.routeRevision,
        operationId: input.operationId,
        allowedAgentToolNames,
        artifactIds,
        // Middleware reads the governed runtime selection contract rather than
        // relying on top-level task metadata. Keep the flat fields above for
        // execution/audit compatibility and also project the active Case into
        // every supported runtime-context namespace.
        bomLifecycleFlow: {
          currentCase: {
            caseId: overview.id,
            caseNo: overview.caseNo,
            revision: overview.revision
          },
          currentView: {
            selectedNodeId: node.nodeKey,
            activeWorkspaceId: node.workspaceKey
          }
        },
        env: {
          bomLifecycleCaseId: overview.id,
          bomLifecycleCaseNo: overview.caseNo
        },
        bomLifecycle: {
          caseId: overview.id
        }
      },
      correlation
    }, options.beforeReserve)
  }

  private async synchronize(repository: Repository<LifecycleAgentExecutionEntity>, entity: LifecycleAgentExecutionEntity, xpertId: string) {
    if (!['queued', 'running', 'unknown'].includes(entity.status)) return entity
    const api = this.assistantTaskApi()
    if (!api.getTaskStatus || !(entity.taskId || entity.executionId || entity.threadId || entity.dispatchClientMessageId)) return entity
    const task = await api.getTaskStatus({
      clientMessageId: entity.dispatchClientMessageId,
      taskId: entity.taskId,
      executionId: entity.executionId,
      conversationId: entity.conversationId,
      threadId: entity.threadId,
      xpertId: entity.executorXpertId ?? entity.xpertId ?? xpertId
    })
    if (!task) return entity
    entity = { ...entity }
    entity.status = task.status
    entity.taskId = task.taskId ?? entity.taskId
    entity.executionId = task.executionId ?? entity.executionId
    entity.conversationId = task.conversationId ?? entity.conversationId
    entity.threadId = task.threadId ?? entity.threadId
    entity.errorMessage = task.errorMessage
    entity.completedAt = terminalStatus(task.status) ? new Date() : undefined
    if (terminalStatus(task.status)) {
      const summary = await this.query.getCaseSummary(entity.caseId, {
        tenantId: entity.tenantId,
        organizationId: entity.organizationId,
        xpertId: entity.xpertId
      })
      entity.resultCaseRevision = summary?.revision
    }
    const saved = await savePipelineExecution(repository, entity)
    await this.inquiryWorkbench.linkRequirementExtractionExecution(saved, task, {
      tenantId: entity.tenantId,
      organizationId: entity.organizationId,
      userId: entity.createdById,
      xpertId: entity.requestingXpertId ?? xpertId
    })
    return saved
  }

  private assistantTaskApi() {
    return this.capabilities.require(AssistantTaskRuntimeCapability) as AgentMiddlewareAssistantTaskApi
  }

  private async reconcileCorrelatedExecutions(input: {
    caseId: string
    xpertId: string
    requesterAgentKey: string
    scope: LifecycleScope
  }) {
    if (!this.dataSource) return
    const api = this.assistantTaskApi()
    if (!api.listCorrelatedExecutions) return
    const executions = await api.listCorrelatedExecutions({
      requesterXpertId: input.xpertId,
      requesterAgentKey: input.requesterAgentKey,
      namespace: 'bom_lifecycle.flow_node',
      subjectId: input.caseId,
      limit: 200
    })
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    for (const execution of executions) {
      await this.importCorrelatedExecution(repository, execution, input.scope)
    }
  }

  private async importCorrelatedExecution(
    repository: Repository<LifecycleAgentExecutionEntity>,
    execution: AgentMiddlewareCorrelatedExecution,
    scope: LifecycleScope
  ) {
    const attributes = execution.attributes ?? {}
    const nodeKey = recordString(attributes, 'nodeKey')
    const flowTemplateKey = recordString(attributes, 'flowTemplateKey')
    const flowTemplateVersion = recordNumber(attributes, 'flowTemplateVersion')
    const flowRouteRevision = recordNumber(attributes, 'flowRouteRevision')
    const expectedCaseRevision = recordNumber(attributes, 'expectedCaseRevision')
    if (!nodeKey || !flowTemplateKey || flowTemplateVersion == null || flowRouteRevision == null || expectedCaseRevision == null) return
    const profile = this.executionProfiles.list().find((candidate) => candidate.agentKey === execution.executorAgentKey)
    if (!profile || profile.executionMode !== 'agent_assisted') return
    const resultCaseRevision = terminalStatus(execution.status)
      ? (await this.query.getCaseSummary(execution.subjectId, scope))?.revision
      : undefined
    const existing = await repository.findOne({
      where: scopedWhere<LifecycleAgentExecutionEntity>(scope, {
        operationId: execution.operationId,
        caseId: execution.subjectId,
        workflow: 'flow_node'
      })
    })
    const replacementInterruption = existing && isReplacementInterruption(existing)
      ? existing
      : undefined
    const startedAt = parseDate(execution.startedAt)
    const values = {
      ...scopedColumns(scope),
      caseId: execution.subjectId,
      workflow: 'flow_node' as const,
      flowTemplateKey,
      flowTemplateVersion,
      nodeKey,
      executionProfileKey: profile.executionProfileKey,
      flowRouteRevision,
      expectedCaseRevision,
      operationId: execution.operationId,
      requestId: execution.operationId,
      xpertId: execution.executorXpertId,
      requestingXpertId: scope.xpertId,
      executorXpertId: execution.executorXpertId,
      executorAssistantTemplateKey: execution.executorAssistantTemplateKey,
      executorAssistantTitle: execution.executorAssistantTitle,
      executorPublishedVersion: execution.executorPublishedVersion,
      dispatchMode: 'chat_external' as const,
      runtimeBinding: 'external_assistant' as const,
      parentExecutionId: execution.parentExecutionId,
      agentKey: execution.executorAgentKey,
      executionId: execution.executionId,
      threadId: execution.threadId,
      status: replacementInterruption?.status ?? execution.status,
      resultCaseRevision: replacementInterruption?.resultCaseRevision ?? resultCaseRevision,
      completedAt: replacementInterruption
        ? replacementInterruption.completedAt
        : terminalStatus(execution.status) ? parseDate(execution.updatedAt) ?? new Date() : undefined,
      ...(startedAt ? { createdAt: startedAt } : {})
    }
    const saved = await savePipelineExecution(repository, existing ? Object.assign(existing, values) : repository.create(values))
    await this.inquiryWorkbench.linkRequirementExtractionExecution(saved, execution, scope)
  }


}

function projectedNodeKey(entity: LifecycleAgentExecutionEntity) {
  if (entity.nodeKey) return entity.nodeKey
  if (entity.workflow === 'requirement_extraction') return 'requirement-baseline'
  return undefined
}

function executionBelongsToNode(entity: LifecycleAgentExecutionEntity, nodeKey: string) {
  if (entity.nodeKey) return entity.nodeKey === nodeKey
  if (entity.workflow === 'requirement_extraction') {
    return ['requirement-baseline', 'technical-notice-baseline'].includes(nodeKey)
  }
  return projectedNodeKey(entity) === nodeKey
}

function projectedExecutionProfile(entity: LifecycleAgentExecutionEntity) {
  if (entity.executionProfileKey) return entity.executionProfileKey
  if (entity.workflow === 'requirement_extraction') return 'inquiry_engineering'
  return undefined
}

function executionView(entity: LifecycleAgentExecutionEntity) {
  return {
    id: entity.id,
    caseId: entity.caseId,
    workflow: entity.workflow,
    flowTemplateKey: entity.flowTemplateKey ?? null,
    flowTemplateVersion: entity.flowTemplateVersion ?? null,
    nodeKey: projectedNodeKey(entity) ?? null,
    executionProfileKey: projectedExecutionProfile(entity) ?? null,
    flowRouteRevision: entity.flowRouteRevision ?? null,
    expectedCaseRevision: entity.expectedCaseRevision ?? null,
    resultCaseRevision: entity.resultCaseRevision ?? null,
    operationId: entity.operationId ?? entity.requestId,
    agentKey: entity.agentKey ?? null,
    executorAssistantTemplateKey: entity.executorAssistantTemplateKey ?? null,
    executorAssistantTitle: entity.executorAssistantTitle ?? null,
    executorPublishedVersion: entity.executorPublishedVersion ?? null,
    dispatchMode: entity.dispatchMode ?? null,
    runtimeBinding: entity.runtimeBinding ?? null,
    parentExecutionId: entity.parentExecutionId ?? null,
    taskId: entity.taskId ?? null,
    executionId: entity.executionId ?? null,
    conversationId: entity.conversationId ?? null,
    threadId: entity.threadId ?? null,
    status: entity.status,
    errorMessage: entity.errorMessage ?? null,
    startedAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
    completedAt: entity.completedAt?.toISOString() ?? null
  }
}

function terminalStatus(status: string) {
  return ['succeeded', 'failed', 'interrupted'].includes(status)
}

function isReplacementInterruption(entity: LifecycleAgentExecutionEntity) {
  return entity.status === 'interrupted'
    && (entity.errorMessage?.startsWith('notice_review_retry_requested:')
      || entity.errorMessage?.startsWith('notice_review_reparse_requested:'))
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function boundedErrorMessage(error: unknown) {
  return errorMessage(error).slice(0, 300)
}

const EXTERNAL_ASSISTANT_BINDING_REASONS = [
  'assistant_binding_missing',
  'assistant_binding_ambiguous',
  'assistant_binding_incompatible',
  'assistant_unpublished'
] as const satisfies readonly FlowExecutionUnavailableReason[]

function externalAssistantBindingError(error: unknown): FlowExecutionUnavailableReason | undefined {
  const message = errorMessage(error)
  return EXTERNAL_ASSISTANT_BINDING_REASONS.find((code) => message.includes(code))
}

function recordString(record: Record<string, unknown>, key: string) {
  const value = record[key]
  return typeof value === 'string' ? value.trim() : ''
}

function recordNumber(record: Record<string, unknown>, key: string) {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function parseDate(value?: string) {
  if (!value) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

function executionCorrelation(context: FlowNodeExecutionRecordContext, caseId: string): AgentMiddlewareExecutionCorrelation {
  return {
    namespace: 'bom_lifecycle.flow_node',
    operationId: context.operationId,
    subjectId: caseId,
    attributes: {
      nodeKey: context.nodeKey,
      flowTemplateKey: context.flowTemplateKey,
      flowTemplateVersion: context.flowTemplateVersion,
      flowRouteRevision: context.flowRouteRevision,
      expectedCaseRevision: context.expectedCaseRevision
    }
  }
}

function flowNodeExecutionEnvelope(
  context: FlowNodeExecutionRecordContext,
  caseId: string,
  artifactIds: string[]
) {
  return {
    contractVersion: 'flow-node-execution@1',
    caseId,
    flowTemplateKey: context.flowTemplateKey,
    flowTemplateVersion: context.flowTemplateVersion,
    nodeKey: context.nodeKey,
    expectedCaseRevision: context.expectedCaseRevision,
    flowRouteRevision: context.flowRouteRevision,
    operationId: context.operationId,
    ...(artifactIds.length ? { artifactIds } : {})
  }
}

function nodeArtifactIds(
  overview: NonNullable<Awaited<ReturnType<LifecycleQueryService['getCaseOverview']>>>,
  nodeKey: string
) {
  switch (nodeKey) {
    case 'technical-notice-interpretation':
    case 'technical-notice-bom-review':
      return overview.technicalNoticeInterpretation?.id ? [overview.technicalNoticeInterpretation.id] : []
    case 'bom-change-plan':
      return overview.bomChangePlan?.id ? [overview.bomChangePlan.id] : []
    default:
      return []
  }
}

function nodeExecutionProtocol(nodeKey: string) {
  if (nodeKey === 'pbom-selection') {
    return [
      '本节点是有限、单次的 PBOM 候选生成任务：读取 Case 摘要、PBOM 当前记录和必要筛选信息后，run_pbom_match 最多调用一次。',
      '调用 run_pbom_match 时 developmentOverride 必须为 false。不得由 Agent 自行启用开发覆盖，不得用相同或变体参数重试；工具失败或没有合格候选时立即停止并返回明确 blocker 和人工维护建议。',
      'PBOM 候选的最终选择属于人工确认。本次 Agent 执行只生成候选并返回 nextAction=human_confirm；禁止调用 select_pbom_candidate。'
    ]
  }
  return []
}
