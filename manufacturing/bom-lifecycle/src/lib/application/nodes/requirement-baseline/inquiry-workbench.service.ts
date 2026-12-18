import { savePipelineExecution } from '../../../integration/project-pipeline/bom-pipeline-execution'
import { CaseAgentDispatchService } from '../../core/case-project/case-agent-dispatch.service'
import type { JSONValue } from '@xpert-ai/contracts'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import {
  AssistantTaskRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type AgentMiddlewareAssistantTaskStatusInput,
  type KnowledgebaseDocumentRecord,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import { DataSource, type Repository } from 'typeorm'
import { lifecycleArtifactName } from '../../../constants'
import type { LifecycleScope } from '../../../domain/types'
import { LifecycleAgentExecutionEntity, type LifecycleAgentWorkflow } from '../../../infrastructure/entities'
import { CaseKnowledgeScopeService } from '../source-package/case-knowledge-scope.service'
import type { KnowledgeDocumentReference } from '../source-package/knowledge-document-reference'
import { RequirementExtractionService } from './requirement-extraction.service'
import { RequirementExtractionSupplementService } from './requirement-extraction-supplement.service'
import { scopedColumns, scopedWhere } from '../../core/scope'
import type {
  AgentMiddlewareAssistantTaskResult,
  AgentMiddlewareAssistantTaskApi,
  AgentMiddlewareAssistantTaskTarget,
  AgentMiddlewareExecutionCorrelation
} from '@xpert-ai/plugin-sdk'

export interface SourceDocumentCatalog {
  knowledgebaseId: string
  documents: KnowledgebaseDocumentRecord[]
  total: number
  page: number
  pageSize: number
}

export type AgentExtractionTaskResult = AgentMiddlewareAssistantTaskResult & {
  disposition?: 'created' | 'replayed' | 'existing_active'
  extractionRunId?: string
  warnings?: string[]
}

type ExtractionTaskRun = {
  id: string
  contractId: string
  status: string
  mode?: 'production' | 'test'
  sequence?: number
  baseRunId?: string | null
  targetRequirementKeys: string[]
  taskId?: string | null
  executionId?: string | null
  conversationId?: string | null
  threadId?: string | null
  requestId?: string
}

type SupplementPreparationResult = {
  disposition: NonNullable<AgentExtractionTaskResult['disposition']>
  run: ExtractionTaskRun
  existingTask?: AgentExtractionTaskResult
}

export interface FlowNodeExecutionRecordContext {
  flowTemplateKey: string
  flowTemplateVersion: number
  nodeKey: string
  executionProfileKey: string
  flowRouteRevision: number
  expectedCaseRevision: number
  operationId: string
}

@Injectable()
export class InquiryWorkbenchService {
  constructor(
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly capabilities: RuntimeCapabilityRegistry,
    private readonly caseKnowledgeScope: CaseKnowledgeScopeService,
    private readonly caseDispatch: CaseAgentDispatchService,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly requirementExtraction?: RequirementExtractionService,
    @Optional() private readonly requirementSupplement?: RequirementExtractionSupplementService
  ) {}

  async listSourceDocuments(input: {
    caseId: string
    scope: LifecycleScope
    page?: number
    pageSize?: number
    search?: string
  }): Promise<SourceDocumentCatalog> {
    const result = await this.caseKnowledgeScope.listEffectiveSourceDocuments(input)
    return {
      knowledgebaseId: result.knowledgebaseId,
      documents: result.documents,
      total: result.total,
      page: result.page,
      pageSize: result.pageSize
    }
  }

  async requireDocumentReference(input: {
    caseId: string
    scope: LifecycleScope
    knowledgebaseId?: string
    knowledgeDocumentId: string
  }): Promise<KnowledgeDocumentReference> {
    return this.caseKnowledgeScope.requireSourceDocumentReference(input)
  }

  async startAgentExtraction(input: {
    xpertId: string
    agentKey?: string
    caseId: string
    caseNo: string
    baselineId: string
    requestId: string
    mode?: 'production' | 'test'
    targetRequirementKeys?: string[]
    userGuidance?: string
    flowExecution?: FlowNodeExecutionRecordContext
    flowExecutionEnvelope?: Record<string, JSONValue>
    assistantTarget?: AgentMiddlewareAssistantTaskTarget
    expectedPublishedVersion?: string
    pipelineSource?: import('@xpert-ai/contracts').ProjectPipelineNativeSource
    correlation?: AgentMiddlewareExecutionCorrelation
    agentToolNames?: readonly string[]
    scope: LifecycleScope
  }): Promise<AgentExtractionTaskResult> {
    const activeExtraction = typeof this.requirementExtraction?.getLatestDiagnostics === 'function'
      ? await this.requirementExtraction.getLatestDiagnostics({ caseId: input.caseId, scope: input.scope })
      : undefined
    const isSupplement = Boolean(input.targetRequirementKeys?.length)
      && activeExtraction?.run.status === 'completed'
      && Boolean(this.requirementSupplement)
    let extractionDisposition: AgentExtractionTaskResult['disposition'] = 'created'
    let extractionRun: ExtractionTaskRun | undefined
    if (isSupplement) {
      const preparation = await this.prepareSupplementExtraction({
        xpertId: input.xpertId,
        caseId: input.caseId,
        baselineId: input.baselineId,
        baseRunId: activeExtraction!.run.id,
        requestId: input.requestId,
        targetRequirementKeys: input.targetRequirementKeys!,
        scope: input.scope
      })
      if (preparation.existingTask) return preparation.existingTask
      extractionDisposition = preparation.disposition
      extractionRun = preparation.run
    }
    if (!isSupplement && this.requirementExtraction) {
      let start = normalizeExtractionStart(await this.requirementExtraction.beginExtraction({
          caseId: input.caseId,
          baselineId: input.baselineId,
          requestId: input.requestId,
          mode: input.mode ?? 'production',
          changeSummary: input.mode === 'test'
            ? 'Start isolated requirement extraction test run from Document Center'
            : 'Start governed production requirement extraction run',
          scope: input.scope
        }))
      extractionDisposition = start.disposition
      extractionRun = start.run

      if (start.disposition !== 'created') {
        const existingTask = await this.statusForRun(start.run, input.xpertId)
        const domainPending = ['collecting', 'resolving', 'review_ready'].includes(start.run.status)
        if (start.disposition === 'replayed' || !domainPending || ['queued', 'running', 'unknown'].includes(existingTask.status)) {
          return {
            ...existingTask,
            disposition: start.disposition,
            extractionRunId: start.run.id
          }
        }

        await this.requirementExtraction.failRun({
          runId: start.run.id,
          message: existingTask.status === 'succeeded'
            ? 'Assistant task succeeded without finalizing its governed extraction Run.'
            : existingTask.errorMessage ?? `Assistant task ended with ${existingTask.status}.`,
          scope: input.scope
        })
        start = normalizeExtractionStart(await this.requirementExtraction.beginExtraction({
          caseId: input.caseId,
          baselineId: input.baselineId,
          requestId: input.requestId,
          mode: input.mode ?? 'production',
          changeSummary: 'Restart after reconciling a terminal platform task with its unfinished domain Run',
          scope: input.scope
        }))
        extractionDisposition = start.disposition
        extractionRun = start.run
      }
    }
    const knowledgeFolders = await this.caseKnowledgeScope.knowledgeFoldersForRetrieval(input.caseId, input.scope)
    let task: AgentMiddlewareAssistantTaskResult
    try {
      task = await this.caseDispatch.start(input.scope, {
        caseId: input.caseId, baselineId: input.baselineId, requestId: input.requestId,
        workflow: input.flowExecution ? 'flow_node' : 'requirement_extraction', ...input.flowExecution
      }, {
        xpertId: input.xpertId,
        agentKey: input.agentKey,
        target: input.assistantTarget,
        expectedPublishedVersion: input.expectedPublishedVersion,
        pipelineSource: input.pipelineSource,
        clientMessageId: `bom-lifecycle-inquiry:${input.requestId}`,
        prompt: extractionRun ? [
          `请为技术征询 Case ${input.caseNo}（caseId=${input.caseId}）执行${isSupplement ? '增量补充' : '受治理的'}需求提取。`,
          `baselineId=${input.baselineId}，extractionRunId=${extractionRun.id}。`,
          `runMode=${extractionRun.mode ?? input.mode ?? 'production'}。${(extractionRun.mode ?? input.mode) === 'test' ? '这是隔离测试 Run：完成后不得自动采纳结果、不得覆盖当前有效需求、不得推进 Case 阶段，也不得锁定基线；等待用户在资料中心显式采纳或丢弃。' : '这是生产 Run：完成后服务端将其设为当前有效提取快照，但仍不得自动确认需求或锁定基线。'}`,
          ...(input.userGuidance?.trim() ? [
            `用户提供了以下补提线索，仅可用于改进检索词和定位来源，不得直接作为 Case 事实：<user-guidance>${input.userGuidance.trim().slice(0, 2000)}</user-guidance>`
          ] : []),
          ...(isSupplement ? [
            `这是 supplemental Run R${extractionRun.sequence}，基于不可变的 completed Run ${extractionRun.baseRunId}；目标字段为 ${extractionRun.targetRequirementKeys.join(', ')}。不得重新打开、覆盖或追加写入基础 Run。`,
            `先调用 ${lifecycleArtifactName('resolve_requirement_candidates')} 获取该 supplemental Run 的确定性委派组；把每组字段、来源、原因和预算原样交给 Agent_RequirementEvidenceSpecialist，不得自行扩大目标或来源。`,
            `子智能体只处理服务端委派组并返回结构化摘要。它写回逐条 Observation 后，主智能体再次调用 resolve_requirement_candidates；覆盖完整后再调用 get_requirement_supplement_diff、get_requirement_extraction_diagnostics 和 finalize_requirement_extraction。补提成功前，页面和下游继续使用基础 Run。`
          ] : [
            `这是首次受治理提取。主智能体不得直接调用底层证据检索、看图或 Observation 写入工具；服务端负责规划字段和来源覆盖，证据子智能体负责执行。`,
            `若契约版本为 technical-notice-change-v1，必须要求证据子智能体把 PBOM 身份保存在 case 作用域，并将通知单中每个可独立执行的 add/remove/replace/update 条目拆成 change-001、change-002 等独立稳定 scopeId；禁止把多条生产资料更改压成一个 case 级变更。`,
            `先调用 ${lifecycleArtifactName('resolve_requirement_candidates')} 获取服务端生成的结构化委派组；必须把每组 targetRequirementKeys、sourceDocumentIds、reason、maxSearchCalls、maxVisualCalls 和 maxSourceDocuments 原样交给 Agent_RequirementEvidenceSpecialist，不得自行拼装、删减或扩大。每组最多 8 个字段、2 份来源；视觉规则字段由服务端单独分组。完成所有组后再次 resolve，直到不再返回 delegation_required，再执行诊断和 finalize。`
          ]),
          `先分页调用 ${lifecycleArtifactName('get_requirement_extraction_contract')} 读取只读契约，只能使用契约内的 Feature Key、类型、单位和枚举。`,
          `调用 ${lifecycleArtifactName('list_sources')} 核对资料包、处理状态和可委派的 sourceDocumentIds；需要注册或同步文档时，主智能体只调用 ${lifecycleArtifactName('register_source')} / ${lifecycleArtifactName('sync_source_status')}，不能宣称提取完整。`,
          `以下底层能力只允许 Agent_RequirementEvidenceSpecialist 使用，主智能体不得直接调用：${lifecycleArtifactName('search_requirement_scope_evidence')}、${lifecycleArtifactName('search_requirement_source_evidence')}、knowledge_document_view_images、${lifecycleArtifactName('upsert_requirement_observation')}、${lifecycleArtifactName('finalize_requirement_source')}、${lifecycleArtifactName('report_requirement_source_failure')}。`,
          `子智能体应先做受控范围路由再做精确来源检索；文件夹命中只是覆盖与路由信息，不能作为 Observation 证据。精确检索返回 0 个命中时不得推断字段值，也不得改用全库无边界检索。`,
          `精确来源检索会同时返回文本 hits、受控 visualCandidates 和冻结的 visualExtractionRules。只要目标字段存在适用 visualExtractionRules，OCR/文本命中也只能用于定位，不能直接证明取值；子智能体必须在服务端委派组给出的 maxVisualCalls 预算内调用 knowledge_document_view_images，并按 scope → reference → target → measurement 检查图纸。视觉查看只允许调用 knowledge_document_view_images，且只能使用当前检索返回的受控相对 filePath；没有可看图片时必须返回 no_result，禁止保存 OCR-only 结果。`,
          `当委派组 maxVisualCalls=0 时，即使检索返回 visualCandidates 也禁止看图；只有预算大于 0 且目标字段存在适用视觉规则时才调用 knowledge_document_view_images。`,
          `子智能体每次 ${lifecycleArtifactName('upsert_requirement_observation')} 只保存一条有原文或可见图纸锚点的 Observation，严禁批量提交；图纸规则指导命中时必须回传精确的 visualExtractionRuleId，并在 evidence.locator 中携带实际看过的 visualAssetId。中间件会校验当前执行确实调用过 knowledge_document_view_images，未通过视觉回执校验的写入会被拒绝。所有写入保持 finalizeSource=false；单个委派组不得终结整份来源，服务端会在全部字段 × 来源覆盖完成后自动终结。`,
          `精确检索无命中或某字段缺失是 no_result，不是来源失败。只有文档级处理/读取失败且该来源尚无任何成功精确检索时，才允许调用 ${lifecycleArtifactName('report_requirement_source_failure')}；不得因覆盖未完成、单次空结果或 Observation 写入失败而淘汰整份来源。`,
          `no_result 只通过成功检索覆盖和缺失诊断表达；禁止调用 ${lifecycleArtifactName('upsert_requirement_observation')} 写入 rawValue=null 的空 Observation。`,
          `调用 ${lifecycleArtifactName('resolve_requirement_candidates')} 时，若返回 delegation_required，必须逐组委派证据子 Agent，并在完成后再次调用 resolve；主智能体不得自行执行知识检索，也不会从该工具获得原始 hits。只有字段 × 来源精确检索覆盖完整后，服务端才会解析候选。随后调用 ${lifecycleArtifactName('get_requirement_extraction_diagnostics')}${isSupplement ? ` 和 ${lifecycleArtifactName('get_requirement_supplement_diff')}` : ''}，最后调用 ${lifecycleArtifactName('finalize_requirement_extraction')}。`,
          '契约、Domain KB、Experience KB 和 BOM 画像只是语义背景，不是当前 Case 的事实证据。禁止自动确认或锁定基线。',
          '文档处理只复用 Xpert KnowledgeDocument 与已配置的百度 OCR，不得自行重新执行 OCR 或创建旁路文档库。'
        ].join('\n') : [
          `请为技术征询 Case ${input.caseNo}（caseId=${input.caseId}）执行需求候选提取。`,
          `当前草稿基线 baselineId=${input.baselineId}。`,
          '必须使用已关联的 Xpert KnowledgeDocument；不得自行重新执行 OCR 或创建旁路文档库。'
        ].join('\n'),
        context: {
          workflow: 'bom_lifecycle_inquiry_extraction',
          caseId: input.caseId,
          ...(input.flowExecution ? {
            nodeKey: input.flowExecution.nodeKey,
            operationId: input.flowExecution.operationId,
            allowedAgentToolNames: input.agentToolNames ?? []
          } : {}),
          baselineId: input.baselineId,
          ...(extractionRun ? { extractionRunId: extractionRun.id, extractionContractId: extractionRun.contractId } : {})
        },
        humanInput: {
          ...knowledgeFolders,
          ...(input.flowExecutionEnvelope ? { flowExecution: input.flowExecutionEnvelope } : {}),
          ...(input.correlation ? { executionCorrelation: input.correlation } : {})
        },
        correlation: input.correlation
      })
    } catch (error) {
      if (extractionRun && this.requirementExtraction) {
        await this.requirementExtraction.failRun({
          runId: extractionRun.id,
          message: error instanceof Error ? error.message : 'Assistant task failed to start',
          scope: input.scope
        })
      }
      throw error
    }
    if (extractionRun && this.requirementExtraction) {
      await this.requirementExtraction.linkAssistantExecution({
        runId: extractionRun.id,
        taskId: task.taskId,
        executionId: task.executionId,
        conversationId: task.conversationId,
        threadId: task.threadId,
        scope: input.scope
      })
    }
    return {
      ...task,
      disposition: extractionDisposition,
      extractionRunId: extractionRun?.id
    }
  }

  /**
   * Performs the explicit destructive restart sequence. Domain supersede is
   * committed before best-effort platform cancellation, so a late task can no
   * longer write even when cancellation is unavailable or fails.
   */
  async restartAgentExtraction(input: {
    xpertId: string
    agentKey?: string
    caseId: string
    caseNo: string
    baselineId: string
    runId: string
    requestId: string
    scope: LifecycleScope
  }) {
    if (!this.requirementExtraction) throw new Error('Requirement extraction capability is not available')
    const superseded = await this.requirementExtraction.supersedeRun({
      caseId: input.caseId,
      baselineId: input.baselineId,
      runId: input.runId,
      changeSummary: 'User confirmed termination and restart of requirement extraction',
      scope: input.scope
    })
    const warnings: string[] = []
    let canceledExecutionIds: string[] = []
    if (superseded.run) {
      const api = this.assistantTaskApi()
      if (api.cancelTask) {
        try {
          const canceled = await api.cancelTask({
            taskId: superseded.run.taskId ?? undefined,
            executionId: superseded.run.executionId ?? undefined,
            conversationId: superseded.run.conversationId ?? undefined,
            threadId: superseded.run.threadId ?? undefined,
            xpertId: input.xpertId
          })
          canceledExecutionIds = canceled.canceledExecutionIds
        } catch (error) {
          warnings.push(error instanceof Error ? error.message : 'The platform task could not be canceled')
        }
      } else {
        warnings.push('The platform task cancellation capability is unavailable')
      }
      await this.markAgentExecutionInterrupted({
        canceledExecutionIds,
        requestId: superseded.run.requestId,
        message: warnings[0] ?? 'Superseded by explicit user restart',
        scope: input.scope
      })
    }
    const task = await this.startAgentExtraction({
      xpertId: input.xpertId,
      agentKey: input.agentKey,
      caseId: input.caseId,
      caseNo: input.caseNo,
      baselineId: input.baselineId,
      requestId: input.requestId,
      mode: superseded.run.mode,
      ...(superseded.run.kind === 'supplemental'
        ? { targetRequirementKeys: superseded.run.targetRequirementKeys }
        : {}),
      scope: input.scope
    })
    return {
      task: { ...task, warnings },
      supersededRunId: superseded.run.id,
      restartedRunKind: superseded.run.kind,
      restartedRunMode: superseded.run.mode,
      canceledExecutionIds,
      warnings
    }
  }

  async getLatestAgentExecution(input: {
    caseId: string
    workflow: LifecycleAgentWorkflow
    scope: LifecycleScope
  }) {
    if (!this.dataSource) return undefined
    const entity = await this.dataSource.getRepository(LifecycleAgentExecutionEntity).findOne({
      where: scopedWhere<LifecycleAgentExecutionEntity>(input.scope, {
        caseId: input.caseId,
        workflow: input.workflow
      }),
      order: { createdAt: 'DESC', id: 'DESC' }
    })
    return entity ? agentExecutionView(entity) : undefined
  }

  async listAgentExecutions(input: {
    caseId: string
    workflow: LifecycleAgentWorkflow
    xpertId?: string
    page: number
    pageSize: number
    scope: LifecycleScope
  }) {
    if (!this.dataSource) return { items: [], total: 0, page: input.page, pageSize: input.pageSize }
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const [entities, total] = await repository.findAndCount({
      where: scopedWhere<LifecycleAgentExecutionEntity>(input.scope, {
        caseId: input.caseId,
        workflow: input.workflow
      }),
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize
    })
    const synchronized = input.xpertId
      ? await Promise.all(entities.map(async (entity) => {
          try {
            return await this.synchronizeAgentExecution(repository, entity, input.xpertId!, input.scope)
          } catch {
            // Historical trace remains readable while the platform status endpoint is unavailable.
            return entity
          }
        }))
      : entities
    const runClassifications: Record<string, { runId: string; runStatus: string; historicalOrphan: boolean; historicalLabel: string | null }> = input.workflow === 'requirement_extraction'
      && typeof this.requirementExtraction?.classifyRunRequests === 'function'
      ? await this.requirementExtraction.classifyRunRequests({
          caseId: input.caseId,
          requestIds: synchronized.map((entity) => entity.requestId),
          scope: input.scope
        })
      : {}
    return {
      items: synchronized.map((entity) => agentExecutionView(entity, runClassifications[entity.requestId])),
      total,
      page: input.page,
      pageSize: input.pageSize
    }
  }

  async listLatestAgentExecutions(input: {
    caseId: string
    xpertId?: string
    scope: LifecycleScope
  }) {
    if (!this.dataSource) return []
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const entities = await repository.find({
      where: scopedWhere<LifecycleAgentExecutionEntity>(input.scope, { caseId: input.caseId }),
      order: { createdAt: 'DESC', id: 'DESC' }
    })
    const workflows = new Set<string>()
    const latest = entities.filter((entity) => {
      const executionKey = entity.workflow === 'flow_node' ? `flow_node:${entity.nodeKey ?? 'unknown'}` : entity.workflow
      if (workflows.has(executionKey)) return false
      workflows.add(executionKey)
      return true
    })
    const synchronized = input.xpertId
      ? await Promise.all(latest.map(async (entity) => {
          try {
            return await this.synchronizeAgentExecution(repository, entity, input.xpertId!, input.scope)
          } catch {
            // The flow must remain available when the platform task status endpoint is temporarily unavailable.
            return entity
          }
        }))
      : latest
    return synchronized.map((entity) => agentExecutionView(entity))
  }

  async refreshLatestAgentExecution(input: {
    caseId: string
    workflow: LifecycleAgentWorkflow
    xpertId: string
    scope: LifecycleScope
  }) {
    if (!this.dataSource) return undefined
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const entity = await repository.findOne({
      where: scopedWhere<LifecycleAgentExecutionEntity>(input.scope, {
        caseId: input.caseId,
        workflow: input.workflow
      }),
      order: { createdAt: 'DESC', id: 'DESC' }
    })
    if (!entity) return undefined
    const saved = await this.synchronizeAgentExecution(repository, entity, input.xpertId, input.scope)
    return agentExecutionView(saved)
  }

  private async synchronizeAgentExecution(
    repository: Repository<LifecycleAgentExecutionEntity>,
    entity: LifecycleAgentExecutionEntity,
    xpertId: string,
    scope: LifecycleScope
  ) {
    if (!['queued', 'running', 'unknown'].includes(entity.status)) return entity
    const task = await this.getAgentExtractionStatus({
      taskId: entity.taskId,
      executionId: entity.executionId,
      conversationId: entity.conversationId,
      threadId: entity.threadId,
      xpertId: entity.executorXpertId ?? entity.xpertId ?? xpertId
    })
    entity = { ...entity }
    entity.status = task.status
    entity.taskId = task.taskId ?? entity.taskId
    entity.executionId = task.executionId ?? entity.executionId
    entity.conversationId = task.conversationId ?? entity.conversationId
    entity.threadId = task.threadId ?? entity.threadId
    entity.errorMessage = task.errorMessage
    entity.completedAt = ['succeeded', 'failed', 'interrupted'].includes(task.status) ? new Date() : undefined
    const saved = await savePipelineExecution(repository, entity)
    await this.linkRequirementExtractionExecution(saved, task, scope)
    return saved
  }

  /**
   * Links a platform Assistant execution to the requirement extraction Run that
   * was created for the same idempotent request. Flow-node executions use the
   * canonical `flow_node` workflow, so the node key is part of the eligibility
   * check instead of relying on the legacy workflow value alone.
   */
  async linkRequirementExtractionExecution(
    entity: Pick<LifecycleAgentExecutionEntity, 'caseId' | 'workflow' | 'nodeKey' | 'requestId'>,
    task: Pick<AgentMiddlewareAssistantTaskResult, 'taskId' | 'executionId' | 'conversationId' | 'threadId'>,
    scope: LifecycleScope
  ) {
    const requirementNode = entity.workflow === 'requirement_extraction'
      || (entity.workflow === 'flow_node' && ['requirement-baseline', 'technical-notice-baseline'].includes(entity.nodeKey ?? ''))
    if (!this.requirementExtraction || !requirementNode) return
    const linkedRun = await this.requirementExtraction.getRunByRequest({
      caseId: entity.caseId,
      requestId: entity.requestId,
      scope
    })
    if (!linkedRun) return
    await this.requirementExtraction.linkAssistantExecution({
      runId: linkedRun.id,
      taskId: task.taskId,
      executionId: task.executionId,
      conversationId: task.conversationId,
      threadId: task.threadId,
      scope
    })
  }

  async getAgentExtractionStatus(
    input: AgentMiddlewareAssistantTaskStatusInput
  ): Promise<AgentMiddlewareAssistantTaskResult> {
    const api = this.capabilities.require(AssistantTaskRuntimeCapability)
    if (!api.getTaskStatus) {
      throw new Error('Assistant task status capability is not available')
    }
    return await api.getTaskStatus(input) ?? {
      status: 'unknown',
      taskId: input.taskId,
      executionId: input.executionId,
      conversationId: input.conversationId,
      threadId: input.threadId
    }
  }

  private assistantTaskApi() {
    return this.capabilities.require(AssistantTaskRuntimeCapability) as AgentMiddlewareAssistantTaskApi
  }

  private async statusForRun(
    run: { taskId?: string | null; executionId?: string | null; conversationId?: string | null; threadId?: string | null },
    xpertId: string
  ): Promise<AgentMiddlewareAssistantTaskResult> {
    if (!run.taskId && !run.executionId && !run.conversationId && !run.threadId) return { status: 'unknown' }
    try {
      return await this.getAgentExtractionStatus({
        taskId: run.taskId ?? undefined,
        executionId: run.executionId ?? undefined,
        conversationId: run.conversationId ?? undefined,
        threadId: run.threadId ?? undefined,
        xpertId
      })
    } catch {
      return {
        status: 'unknown',
        taskId: run.taskId ?? undefined,
        executionId: run.executionId ?? undefined,
        conversationId: run.conversationId ?? undefined,
        threadId: run.threadId ?? undefined
      }
    }
  }

  /**
   * Reuses the one durable supplemental Run and its persisted Assistant Task.
   * A terminal platform task is reconciled once before a replacement Run is
   * created; replayed requests and non-terminal tasks never launch duplicates.
   */
  private async prepareSupplementExtraction(input: {
    xpertId: string
    caseId: string
    baselineId: string
    baseRunId: string
    requestId: string
    targetRequirementKeys: string[]
    scope: LifecycleScope
  }): Promise<SupplementPreparationResult> {
    if (!this.requirementExtraction || !this.requirementSupplement) {
      throw new Error('Supplemental requirement extraction capability is not available')
    }
    const startInput = {
      caseId: input.caseId,
      baselineId: input.baselineId,
      baseRunId: input.baseRunId,
      requestId: input.requestId,
      reason: 'missing' as const,
      targetRequirementKeys: input.targetRequirementKeys,
      changeSummary: 'Continue targeted extraction for missing, invalid, unmapped or low-confidence contract fields',
      scope: input.scope
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const start = await this.requirementSupplement.startSupplement(startInput)
      const run = await this.requirementExtraction.getRunByRequest({
        caseId: input.caseId,
        requestId: start.requestId,
        scope: input.scope
      })
      if (!run) throw new Error(`Supplemental extraction Run '${start.runId}' could not be reloaded`)
      const disposition = supplementTaskDisposition(start.disposition)
      if (start.disposition === 'created') return { disposition, run }

      const existingTask = await this.statusForRun(run, input.xpertId)
      const domainPending = ['collecting', 'resolving', 'review_ready'].includes(run.status)
      const platformPending = ['queued', 'running', 'unknown'].includes(existingTask.status)
      if (start.disposition === 'idempotent_replay' || !domainPending || platformPending || attempt > 0) {
        return {
          disposition,
          run,
          existingTask: {
            ...existingTask,
            disposition,
            extractionRunId: run.id,
            ...(start.resumable ? {} : { warnings: [start.message] })
          }
        }
      }

      await this.requirementExtraction.failRun({
        runId: run.id,
        message: existingTask.status === 'succeeded'
          ? 'Assistant task succeeded without finalizing its governed supplemental extraction Run.'
          : existingTask.errorMessage ?? `Assistant task ended with ${existingTask.status}.`,
        scope: input.scope
      })
    }

    throw new Error('Supplemental extraction could not establish a current Run')
  }

  private async markAgentExecutionInterrupted(input: {
    canceledExecutionIds: string[]
    requestId: string
    message: string
    scope: LifecycleScope
  }) {
    if (!this.dataSource) return
    const repository = this.dataSource.getRepository(LifecycleAgentExecutionEntity)
    const entity = await repository.findOne({
      where: scopedWhere<LifecycleAgentExecutionEntity>(input.scope, { requestId: input.requestId })
    })
    if (!entity) return
    const confirmed = Boolean(entity.executionId && input.canceledExecutionIds.includes(entity.executionId))
    entity.status = confirmed ? 'interrupted' : 'unknown'
    entity.errorMessage = input.message.slice(0, 4000)
    entity.completedAt = confirmed ? new Date() : undefined
    const saved = await savePipelineExecution(repository, entity)
    if (['queued', 'running', 'unknown'].includes(saved.status))
      throw new Error('The previous Assistant execution has not been confirmed stopped')
  }
}



function agentExecutionView(entity: LifecycleAgentExecutionEntity, runClassification?: {
  runId: string
  runStatus: string
  historicalOrphan: boolean
  historicalLabel: string | null
}) {
  return {
    id: entity.id,
    caseId: entity.caseId,
    baselineId: entity.baselineId ?? null,
    workflow: entity.workflow,
    flowTemplateKey: entity.flowTemplateKey ?? null,
    flowTemplateVersion: entity.flowTemplateVersion ?? null,
    nodeKey: entity.nodeKey ?? legacyWorkflowNodeKey(entity.workflow),
    executionProfileKey: entity.executionProfileKey ?? legacyWorkflowExecutionProfile(entity.workflow),
    flowRouteRevision: entity.flowRouteRevision ?? null,
    expectedCaseRevision: entity.expectedCaseRevision ?? null,
    resultCaseRevision: entity.resultCaseRevision ?? null,
    operationId: entity.operationId ?? entity.requestId,
    agentKey: entity.agentKey ?? null,
    requestId: entity.requestId,
    xpertId: entity.xpertId ?? null,
    taskId: entity.taskId ?? null,
    executionId: entity.executionId ?? null,
    conversationId: entity.conversationId ?? null,
    threadId: entity.threadId ?? null,
    status: entity.status,
    errorMessage: entity.errorMessage ?? null,
    startedAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
    completedAt: entity.completedAt?.toISOString() ?? null,
    ...(runClassification ?? {})
  }
}

function legacyWorkflowNodeKey(workflow: LifecycleAgentWorkflow) {
  if (workflow === 'requirement_extraction') return 'requirement-baseline'
  return null
}

function legacyWorkflowExecutionProfile(workflow: LifecycleAgentWorkflow) {
  if (workflow === 'requirement_extraction') return 'inquiry_engineering'
  return null
}

function normalizeExtractionStart(value: unknown): {
  disposition: 'created' | 'replayed' | 'existing_active'
  run: ExtractionTaskRun
} {
  const record = value as Record<string, unknown>
  if (record && typeof record === 'object' && record['run']) {
    return record as unknown as {
      disposition: 'created' | 'replayed' | 'existing_active'
      run: ExtractionTaskRun
    }
  }
  return { disposition: 'created', run: record as unknown as ExtractionTaskRun }
}

function supplementTaskDisposition(
  disposition: 'created' | 'idempotent_replay' | 'existing_pending'
): NonNullable<AgentExtractionTaskResult['disposition']> {
  if (disposition === 'idempotent_replay') return 'replayed'
  if (disposition === 'existing_pending') return 'existing_active'
  return 'created'
}
