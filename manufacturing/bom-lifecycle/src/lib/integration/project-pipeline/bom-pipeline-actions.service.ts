// The public outbox owns command delivery; the existing Case service owns Agent
// dispatch, domain permissions and receipts. Recovery never starts another Agent.
import { Inject, Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, In } from 'typeorm'
import { z } from 'zod'
import type { ProjectPipelineProviderActionDescriptor, ProjectPipelineProviderActionReceipt, ProjectPipelineNodePresentation } from '@xpert-ai/contracts'
import { AssistantTaskRuntimeCapability, XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type RuntimeCapabilityRegistry, type ProjectPipelineProviderNodeContext, type ProjectPipelineProviderActionContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { LifecycleCaseEntity, LifecycleAgentExecutionEntity, RequirementBaselineEntity } from '../../infrastructure/entities'
import { scopedWhere } from '../../application/core/scope'
import { LifecycleQueryService } from '../../application/core/lifecycle-query.service'
import { CaseAgentDispatchService } from '../../application/core/case-project/case-agent-dispatch.service'
import { FlowAccessPolicyService } from '../../application/flow/flow-access-policy.service'
import { FlowNodeExecutionService } from '../../application/flow/flow-node-execution.service'
import { flowNodeAgentToolNames } from '../../application/flow/flow-node-agent-tool-policy'
import { findCurrentPendingInitialRun, findPendingSupplementRuns } from '../../application/nodes/requirement-baseline/requirement-extraction-run-selection'
import { bomPipelineDigest } from './bom-pipeline.mapping'
import { BOM_PIPELINE_RUN_NODE } from './constants'
import { hasBomNativeDispatchReceipt } from './bom-native-dispatch-receipt'

const parameters = z.object({ userGuidance: z.string().max(2000) }).strict()
const scopeOf = (context: ProjectPipelineProviderNodeContext) => ({ ...context.actor, organizationId: context.actor.organizationId ?? undefined })

@Injectable()
export class BomPipelineActionsService {
  constructor(@InjectDataSource() private readonly db: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry,
    private readonly query: LifecycleQueryService, private readonly access: FlowAccessPolicyService,
    private readonly dispatch: CaseAgentDispatchService, private readonly executions: FlowNodeExecutionService) {}

  async actions(context: ProjectPipelineProviderNodeContext): Promise<ProjectPipelineProviderActionDescriptor[]> {
    const available = await this.available(context)
    return available ? [{ ref: BOM_PIPELINE_RUN_NODE, sourceRevision: available.revision,
      label: available.recovering ? { en_US: 'Reconcile and retry extraction', zh_Hans: '核对终态并重新提取' }
        : { en_US: 'Run node Assistant', zh_Hans: '运行节点助手' },
      description: available.recovering
        ? { en_US: 'The previous Assistant ended without completing extraction. Verify its terminal state, close the unfinished extraction and start a new one. Approval remains manual.',
          zh_Hans: '上次助手已结束但未完成提取。核对原生终态后关闭未完成的提取记录并重新提取；仍需人工确认和锁定。' }
        : { en_US: 'Run the published Assistant for this node. Domain evidence and approval rules still determine completion.',
          zh_Hans: '启动当前节点绑定的已发布助手。业务完成仍由领域证据与审批规则判定。' },
      effects: 'domain_write', idempotency: 'keyed_receipt',
      parameters: [{ key: 'userGuidance', type: 'text', label: { en_US: 'Node instructions', zh_Hans: '节点补充说明' }, minLength: 0, maxLength: 2000 }],
      defaults: { userGuidance: '' } }] : []
  }

  /** Actor-scoped display diagnostics, independent of dispatch and never persisted as permissions. */
  async describeBindings(context: ProjectPipelineProviderNodeContext): Promise<ProjectPipelineNodePresentation | null> {
    const entity = await this.db.getRepository(LifecycleCaseEntity).findOneBy(scopedWhere<LifecycleCaseEntity>(scopeOf(context),
      { id: context.sourceKey, workspaceProjectId: context.projectId, projectProvisioningStatus: 'ready' }))
    if (!entity?.projectProvisioningXpertId) return null
    const runtime = this.capabilities.require(AssistantTaskRuntimeCapability)
    if (!runtime.getPublishedContext || !runtime.listExternalAssistantBindings) return { operationUnavailableReason: '宿主暂不支持读取已发布助手绑定。' }
    const published = await runtime.getPublishedContext(entity.projectProvisioningXpertId)
    if (!published.primaryAgentKey || published.templateSource?.pluginName !== BOM_LIFECYCLE_PLUGIN_NAME) return null
    const assistants = (await runtime.listExternalAssistantBindings({ requesterXpertId: entity.projectProvisioningXpertId, requesterAgentKey: published.primaryAgentKey }))
      .map(({ title, name, templateSource, primaryAgentKey, publishedVersion, status }) => ({ title, name, templateSource, primaryAgentKey, publishedVersion, status }))
    const overview = await this.query.getCaseOverview(entity.id, scopeOf(context))
    if (!overview) return null
    const flow = this.access.apply(overview.flow, { activeAgentKey: published.primaryAgentKey, availableFeatureKeys: published.features,
      availableAgents: published.availableAgents, availableAssistants: assistants })
    const node = flow.nodes.find(node => node.nodeKey === context.node.nodeKey)
    const lane = flow.lanes.find(lane => lane.laneKey === node?.laneKey)
    if (!node || !lane) return null
    const reasons = { assistant_binding_missing: '未绑定角色助手，请检查项目专家及助手授权。', assistant_binding_ambiguous: '存在多个兼容角色助手，请明确绑定。',
      assistant_binding_incompatible: '角色助手与模板或主智能体不匹配。', assistant_unpublished: '角色助手尚未发布。' }
    const access = { manage: '可管理', overview_only: '仅概览', system_readonly: '系统只读' }
    return { roleDetails: [
      { label: '负责角色', value: lane.title.zh_Hans },
      { label: '角色助手', value: lane.assistantTitle || '尚无可用绑定' },
      { label: '已发布版本', value: lane.assistantPublishedVersion || '未记录' },
      { label: '业务工作台权限（编排助手）', value: access[node.accessLevel] },
      { label: '绑定诊断', value: node.executionUnavailableReason ? reasons[node.executionUnavailableReason] : node.runtimeBinding === 'system' ? '系统执行' : '已解析角色绑定' }
    ], ...(node.executionUnavailableReason ? { operationUnavailableReason: reasons[node.executionUnavailableReason] } : {}) }
  }

  async execute(context: ProjectPipelineProviderActionContext): Promise<ProjectPipelineProviderActionReceipt> {
    if (context.actionRef !== BOM_PIPELINE_RUN_NODE) return { status: 'failed', reasonCode: 'BOM_ACTION_NOT_AVAILABLE' }
    const input = parameters.safeParse(context.parameters)
    if (!input.success) return { status: 'failed', reasonCode: 'BOM_ACTION_PARAMETERS_INVALID' }
    const existing = await this.receipt(context)
    if (existing) return this.observation(existing)
    const available = await this.available(context)
    if (!available || available.revision !== context.sourceRevision) return { status: 'failed', reasonCode: 'BOM_ACTION_REVISION_CHANGED' }
    const result = await this.executions.start({ xpertId: available.entity.projectProvisioningXpertId!,
      activeAgentKey: available.published.primaryAgentKey, availableFeatureKeys: available.published.features,
      availableAgents: available.published.availableAgents, availableAssistants: available.assistants,
      caseId: context.sourceKey, nodeKey: context.node.nodeKey, operationId: context.operationId,
      expectedCaseRevision: available.overview.revision, flowRouteRevision: available.overview.flow.routeRevision,
      userGuidance: input.data.userGuidance, scope: { ...scopeOf(context), xpertId: available.entity.projectProvisioningXpertId!,
        agentKey: available.published.primaryAgentKey ?? undefined }
    }, { expectedPublishedVersion: available.executorVersion,
      ...(context.nativeDispatch ? { pipelineSource: { ...context.nativeDispatch, callKey: 'primary' } } : {}) })
    if (result.disposition === 'human_fallback') return { status: 'failed', reasonCode: 'BOM_ASSISTANT_BINDING_UNAVAILABLE' }
    const saved = await this.receipt(context)
    return saved ? this.observation(saved) : { status: 'unknown', reasonCode: 'BOM_DISPATCH_RECEIPT_PENDING' }
  }

  async inspect(context: ProjectPipelineProviderActionContext, receiptKey?: string): Promise<ProjectPipelineProviderActionReceipt> {
    const saved = await this.receipt(context)
    if (context.actionRef !== BOM_PIPELINE_RUN_NODE || !saved || (receiptKey && saved.id !== receiptKey))
      return { status: 'unknown', reasonCode: 'BOM_DISPATCH_RECEIPT_PENDING' }
    return this.observation(saved)
  }

  private observation(row: LifecycleAgentExecutionEntity): ProjectPipelineProviderActionReceipt {
    // Success means the dispatch was accepted, not that the Agent or business node completed.
    if (hasBomNativeDispatchReceipt(row)) return { status: 'succeeded', receiptKey: row.id }
    return { status: row.status === 'failed' ? 'failed' : 'unknown', receiptKey: row.id,
      reasonCode: row.status === 'failed' ? 'BOM_DISPATCH_FAILED' : 'BOM_DISPATCH_RECEIPT_PENDING' }
  }

  private async receipt(context: ProjectPipelineProviderActionContext) {
    if (!await this.requireCase(context)) return null
    return this.db.getRepository(LifecycleAgentExecutionEntity).findOneBy(scopedWhere<LifecycleAgentExecutionEntity>(scopeOf(context), {
      caseId: context.sourceKey, requestId: context.operationId, nodeKey: context.node.nodeKey, createdById: context.actor.userId
    }))
  }

  private async requireCase(context: ProjectPipelineProviderNodeContext) {
    const entity = await this.db.getRepository(LifecycleCaseEntity).findOneBy(scopedWhere<LifecycleCaseEntity>(scopeOf(context),
      { id: context.sourceKey, workspaceProjectId: context.projectId, projectProvisioningStatus: 'ready' }))
    if (!entity?.projectProvisioningXpertId || await this.dispatch.assertCaseExecutionAccess(
      { ...scopeOf(context), xpertId: entity.projectProvisioningXpertId }, entity.id) !== context.projectId) return null
    return entity
  }

  private async available(context: ProjectPipelineProviderNodeContext) {
    // Product-line/document actions retain their dedicated execution envelope until explicitly adapted.
    if (context.node.kind !== 'work' || context.node.expansionKey !== context.sourceKey || context.node.key !== context.node.nodeKey) return null
    const entity = await this.requireCase(context)
    if (!entity?.projectProvisioningXpertId) return null
    const runtime = this.capabilities.require(AssistantTaskRuntimeCapability)
    if (!runtime.getPublishedContext || !runtime.listExternalAssistantBindings) return null
    const published = await runtime.getPublishedContext(entity.projectProvisioningXpertId)
    if (published.templateSource?.pluginName !== BOM_LIFECYCLE_PLUGIN_NAME || !published.primaryAgentKey) return null
    const assistants = (await runtime.listExternalAssistantBindings({ requesterXpertId: entity.projectProvisioningXpertId, requesterAgentKey: published.primaryAgentKey }))
      .map(({ title, name, templateSource, primaryAgentKey, publishedVersion, status }) => ({ title, name, templateSource, primaryAgentKey, publishedVersion, status }))
    const overview = await this.query.getCaseOverview(entity.id, scopeOf(context))
    if (!overview) return null
    const node = this.access.apply(overview.flow, { activeAgentKey: published.primaryAgentKey, availableFeatureKeys: published.features,
      availableAgents: published.availableAgents, availableAssistants: assistants }).nodes.find(item => item.nodeKey === context.node.nodeKey)
    if (!node || !node.visible || node.accessLevel !== 'manage' || !(node.executable || node.status === 'blocked') ||
      node.executionMode !== 'agent_assisted' || !['current_primary', 'external_assistant'].includes(node.runtimeBinding ?? '') ||
      !flowNodeAgentToolNames(node.nodeKey).length) return null
    const isBaseline = ['requirement-baseline', 'technical-notice-baseline'].includes(node.nodeKey)
    const baseline = isBaseline && overview.references.baselineId
      ? await this.db.getRepository(RequirementBaselineEntity).findOneBy(scopedWhere<RequirementBaselineEntity>(scopeOf(context),
        { id: overview.references.baselineId, caseId: entity.id, status: 'draft' })) : null
    if (isBaseline && (!baseline || (await findPendingSupplementRuns(this.db.manager, baseline, scopeOf(context))).length)) return null
    const pendingInitial = baseline ? await findCurrentPendingInitialRun(this.db.manager, baseline, scopeOf(context)) : null
    // The existing Inquiry service reconciles an unfinished initial extraction only
    // after inspecting its terminal native execution. Unknown/unlinked runs stay blocked.
    const terminalInitial = pendingInitial?.executionId && pendingInitial.taskId
      ? await this.db.getRepository(LifecycleAgentExecutionEntity).findOneBy(scopedWhere<LifecycleAgentExecutionEntity>(scopeOf(context), {
        caseId: entity.id, baselineId: baseline!.id, nodeKey: node.nodeKey, requestId: pendingInitial.requestId,
        executionId: pendingInitial.executionId, taskId: pendingInitial.taskId, status: In(['succeeded', 'failed', 'interrupted'])
      })) : null
    if (pendingInitial && (!terminalInitial || !hasBomNativeDispatchReceipt(terminalInitial))) return null
    if (await this.db.getRepository(LifecycleAgentExecutionEntity).countBy(scopedWhere<LifecycleAgentExecutionEntity>(scopeOf(context),
      { caseId: entity.id, nodeKey: node.nodeKey, status: In(['queued', 'running', 'unknown']) }))) return null
    const executorVersion = node.runtimeBinding === 'current_primary' ? published.publishedVersion : assistants.find(item =>
      item.status === 'available' && item.primaryAgentKey === node.executorAgentKey && item.templateSource?.pluginName === BOM_LIFECYCLE_PLUGIN_NAME &&
      item.templateSource.templateKey === node.assistantTemplateKey)?.publishedVersion
    if (!executorVersion) return null
    return { entity, overview, published, assistants, executorVersion, recovering: Boolean(pendingInitial), revision: bomPipelineDigest({
      caseRevision: overview.revision, routeRevision: overview.flow.routeRevision, requesterVersion: published.publishedVersion,
      executorVersion, nodeKey: node.nodeKey, features: published.features, projectId: context.projectId,
      ...(baseline ? { baseline: { id: baseline.id, revision: baseline.revision, activeExtractionRunId: baseline.activeExtractionRunId ?? null } } : {}),
      ...(pendingInitial && terminalInitial ? { recovery: { runId: pendingInitial.id, runStatus: pendingInitial.status,
        receiptId: terminalInitial.id, receiptStatus: terminalInitial.status, executionId: terminalInitial.executionId } } : {})
    }) }
  }
}
