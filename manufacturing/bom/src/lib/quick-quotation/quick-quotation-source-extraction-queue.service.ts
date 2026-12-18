import { randomUUID } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  AgentMiddlewareRuntimeCapabilityRegistry,
  type AgentMiddlewareAssistantTaskCancelResult,
  AssistantTaskRuntimeCapability,
  MANAGED_QUEUE_SERVICE_TOKEN,
  type ManagedQueueService,
  RequestContext,
  XPERT_RUNTIME_CAPABILITIES_TOKEN
} from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME, bomArtifactSlug } from '../constants'
import { resolveBomManagedQueueScopeKey } from '../bom-managed-queue'
import type { QuickQuotationScope } from './quick-quotation.types'
import {
  QuickQuotationSourceIntakeService,
} from './quick-quotation-source-intake.service'
import {
  QuickQuotationSourceMaterialBridgeService,
  type QuickQuotationImageFeatureMapping
} from './quick-quotation-source-material-bridge.service'

export const QUICK_QUOTATION_SOURCE_QUEUE_NAME = 'quick-quotation-source-extraction'
export const QUICK_QUOTATION_SOURCE_DISPATCH_JOB_NAME = 'dispatch-source-extraction'
export const QUICK_QUOTATION_SOURCE_MONITOR_JOB_NAME = 'monitor-source-extraction'

export interface QuickQuotationSourceExtractionQueuePayload {
  sourceId: string
  xpertId: string
  workflow?: 'autonomous_quick_quotation'
  projectId?: string
  conversationId?: string
  executionId?: string
  taskId?: string
  threadId?: string
  startedAt?: string
}

const MONITOR_DELAY_MS = 5_000
const TASK_TIMEOUT_MS = 15 * 60 * 1_000

@Injectable()
export class QuickQuotationSourceExtractionQueueService {
  constructor(
    private readonly intakeService: QuickQuotationSourceIntakeService,
    private readonly materialBridge: QuickQuotationSourceMaterialBridgeService,
    @Optional()
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN)
    private readonly managedQueue?: ManagedQueueService,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry
  ) {}

  async enqueueDispatch(payload: QuickQuotationSourceExtractionQueuePayload, scope: QuickQuotationScope) {
    const queue = this.requireManagedQueue()
    const jobId = dispatchJobId(payload.sourceId, payload.executionId)
    const existing = await queue.getJob({ jobId })
    if (!existing) {
      await queue.enqueue({
        pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
        queueName: QUICK_QUOTATION_SOURCE_QUEUE_NAME,
        jobName: QUICK_QUOTATION_SOURCE_DISPATCH_JOB_NAME,
        payload,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        scopeKey: resolveBomManagedQueueScopeKey(scope),
        userId: scope.userId,
        jobId,
        attempts: 3,
        backoffMs: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: 86_400, count: 1_000 },
        removeOnFail: { age: 604_800, count: 5_000 }
      })
    }
    return { queueJobId: jobId }
  }

  async stopSourceExtraction(scope: QuickQuotationScope, projectId: string, sourceId: string) {
    const source = await this.intakeService.stopSourceExtraction(scope, sourceId, projectId)
    let assistantCancellation: AgentMiddlewareAssistantTaskCancelResult | undefined
    try {
      const task = await this.materialBridge.getAssistantTaskReference(scope, sourceId)
      const assistantTask = this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability)
      if (task && assistantTask?.cancelTask && (task.conversationId || task.threadId)) {
        assistantCancellation = await assistantTask.cancelTask(task)
      }
    } catch {
      // The source remains stopped even if an already-finished Assistant task
      // wins the cancellation race or the host does not expose cancellation.
    }
    try {
      await this.materialBridge.reportMaterialFailure(
        scope,
        sourceId,
        'user_stopped',
        'Image material extraction was stopped manually.'
      )
    } catch {
      // The Quick Quotation logical stop remains authoritative even when the
      // linked Drawing Material run cannot be updated.
    }
    let queueCancellation: Awaited<ReturnType<ManagedQueueService['cancel']>> | undefined
    try {
      queueCancellation = await this.requireManagedQueue().cancel({
        jobId: dispatchJobId(sourceId, source.extractionExecutionId)
      })
    } catch {
      // Logical stop is authoritative. Queue cancellation is only a best-effort
      // optimization for dispatch work that has not started yet.
    }
    return { source, assistantCancellation, queueCancellation }
  }

  async restartSourceExtraction(scope: QuickQuotationScope, projectId: string, sourceId: string, xpertId: string) {
    const executionId = randomUUID()
    const source = await this.intakeService.restartSourceExtraction(scope, sourceId, projectId, executionId)
    try {
      await this.materialBridge.restartMaterialRun(scope, sourceId)
      const queued = await this.enqueueDispatch({ sourceId, xpertId, executionId }, scope)
      return { source, ...queued, executionId }
    } catch (error) {
      await this.reportFailure(
        scope,
        sourceId,
        'image_extraction_not_queued',
        'The image was stored, but its extraction task could not be queued.',
        executionId
      )
      throw error
    }
  }

  async dispatch(payload: QuickQuotationSourceExtractionQueuePayload) {
    const scope = scopeFromRequest()
    const context = await this.materialBridge.getExtractionContext(scope, payload.sourceId, payload.executionId)
    if (context.source.status === 'ready' || context.source.status === 'failed') return
    if (!context.categories.length) {
      await this.reportFailure(
        scope,
        payload.sourceId,
        'missing_material_registry',
        'Drawing Material has no active registry category for image extraction.',
        payload.executionId
      )
      return
    }
    const assistantTask = this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability)
    if (!assistantTask) throw new Error('Assistant task runtime capability is unavailable')
    const file = context.source.file
    if (!file || !context.source.understoodFileId || !context.source.fileAssetId) {
      await this.reportFailure(
        scope,
        payload.sourceId,
        'source_file_unavailable',
        'The image source does not have a complete understood workspace file reference.',
        payload.executionId
      )
      return
    }
    const conversationId = payload.conversationId ?? randomUUID()
    const executionId = payload.executionId ?? randomUUID()
    const task = await assistantTask.startTask({
      xpertId: payload.xpertId,
      conversationId,
      executionId,
      clientMessageId: `quick-quotation-source:${payload.sourceId}`,
      prompt: payload.workflow === 'autonomous_quick_quotation'
        ? buildAutonomousQuickQuotationSourceExtractionPrompt(
            payload.sourceId,
            context.featureMappings,
            executionId,
            context.categories,
            payload.projectId ?? context.projectId
          )
        : buildQuickQuotationSourceExtractionPrompt(
            payload.sourceId,
            context.featureMappings,
            executionId,
            context.categories
          ),
      files: [{
        id: context.source.understoodFileId,
        fileId: context.source.understoodFileId,
        fileAssetId: context.source.fileAssetId,
        originalName: context.source.name,
        mimeType: file.mimeType ?? undefined,
        size: file.size ?? undefined
      }],
      context: {
        quickQuotationSourceExtraction: {
          sourceId: payload.sourceId,
          projectId: context.projectId
        }
      }
    })
    if (task.status === 'failed' || task.status === 'interrupted') {
      await this.reportFailure(
        scope,
        payload.sourceId,
        task.status === 'interrupted' ? 'assistant_task_interrupted' : 'assistant_task_failed',
        task.errorMessage?.slice(0, 2_000) || `The image extraction task ended with status ${task.status}.`,
        executionId
      )
      return
    }
    await this.materialBridge.recordAssistantTask(scope, payload.sourceId, payload.executionId, {
      taskId: task.taskId,
      conversationId: task.conversationId ?? conversationId,
      threadId: task.threadId,
      executionId: task.executionId ?? executionId,
      status: task.status,
      errorMessage: task.errorMessage
    })
    await this.enqueueMonitor({
      ...payload,
      conversationId: task.conversationId ?? conversationId,
      executionId: task.executionId ?? executionId,
      taskId: task.taskId,
      threadId: task.threadId,
      startedAt: new Date().toISOString()
    }, scope)
  }

  async monitor(payload: QuickQuotationSourceExtractionQueuePayload) {
    const scope = scopeFromRequest()
    const context = await this.materialBridge.getExtractionContext(scope, payload.sourceId, payload.executionId)
    if (context.source.status === 'ready' || context.source.status === 'failed') return
    const startedAt = payload.startedAt ? new Date(payload.startedAt).getTime() : Date.now()
    if (Date.now() - startedAt >= TASK_TIMEOUT_MS) {
      await this.reportFailure(
        scope,
        payload.sourceId,
        'assistant_task_timeout',
        'The image extraction assistant did not finish within 15 minutes.',
        payload.executionId
      )
      return
    }
    const assistantTask = this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability)
    if (!assistantTask?.getTaskStatus) {
      await this.reportFailure(
        scope,
        payload.sourceId,
        'assistant_runtime_unavailable',
        'The assistant task runtime is unavailable for source extraction monitoring.',
        payload.executionId
      )
      return
    }
    const status = await assistantTask.getTaskStatus({
      taskId: payload.taskId,
      conversationId: payload.conversationId,
      threadId: payload.threadId,
      executionId: payload.executionId,
      xpertId: payload.xpertId
    })
    if (!status || status.status === 'queued' || status.status === 'running' || status.status === 'unknown') {
      await this.enqueueMonitor(payload, scope)
      return
    }
    if (status.status === 'succeeded') {
      const latest = await this.materialBridge.getExtractionContext(scope, payload.sourceId, payload.executionId)
      if (latest.source.status === 'ready' || latest.source.status === 'failed') return
      await this.reportFailure(
        scope,
        payload.sourceId,
        'assistant_completed_without_finalize',
        'The image extraction assistant completed without finalizing the source.',
        payload.executionId
      )
      return
    }
    await this.reportFailure(
      scope,
      payload.sourceId,
      status.status === 'interrupted' ? 'assistant_task_interrupted' : 'assistant_task_failed',
      status.errorMessage?.slice(0, 2_000) || `The image extraction task ended with status ${status.status}.`,
      payload.executionId
    )
  }

  private async enqueueMonitor(payload: QuickQuotationSourceExtractionQueuePayload, scope: QuickQuotationScope) {
    await this.requireManagedQueue().enqueue({
      pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
      queueName: QUICK_QUOTATION_SOURCE_QUEUE_NAME,
      jobName: QUICK_QUOTATION_SOURCE_MONITOR_JOB_NAME,
      payload,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      scopeKey: resolveBomManagedQueueScopeKey(scope),
      userId: scope.userId,
      delayMs: MONITOR_DELAY_MS,
      removeOnComplete: { age: 86_400, count: 5_000 },
      removeOnFail: { age: 604_800, count: 5_000 }
    })
  }

  private requireManagedQueue() {
    if (!this.managedQueue) throw new Error('Managed Queue service is unavailable')
    return this.managedQueue
  }

  async reportFailure(
    scope: QuickQuotationScope,
    sourceId: string,
    errorCode: string,
    errorMessage: string,
    executionId?: string
  ) {
    const source = await this.intakeService.reportSourceExtractionFailure(
      scope,
      sourceId,
      errorCode,
      errorMessage,
      executionId
    )
    try {
      await this.materialBridge.reportMaterialFailure(scope, sourceId, errorCode, errorMessage)
    } catch {
      // Preserve the source failure even when the linked material run is no
      // longer writable (for example, it already reached a terminal state).
    }
    return source
  }
}

export function buildQuickQuotationSourceExtractionPrompt(
  sourceId: string,
  featureMappings: QuickQuotationImageFeatureMapping[],
  executionId?: string,
  categories: Array<{ code: string; name: string; classificationHints: string[]; activeVersion: string }> = []
) {
  return [
    `执行快速报价图片来源抽取，sourceId=${sourceId}，executionId=${executionId ?? 'legacy'}。`,
    '这是快速报价发起的图纸物料特性任务。图纸物料特性模块是观察值、标准化特性、审核问题和交付状态的唯一真相源；快速报价只接收版本绑定后的产品特征候选。不要调用 bom_begin_drawing_extraction 创建第二份图纸记录。',
    '先调用 bom_get_quick_quotation_source_extraction_context；再用 view_image 查看本任务唯一附件的原始图片。',
    `可分类的注册表类别摘要：${JSON.stringify(categories)}。`,
    `当前快速报价产品特征映射：${JSON.stringify(featureMappings)}。这些映射只决定最终投影，不限制完整物料观察。`,
    '根据图片可见内容选择最合适的注册表类别，调用 bom_classify_quick_quotation_source_material。分类工具会返回该类别当前发布版本的完整 targets。',
    '逐项检查全部注册表 targets，并保存图片中有清晰证据的观察值。对图片中明显存在但注册表尚未定义的业务属性，也要提交为未知属性，使其进入属性提案；不要因为它没有产品特征映射而丢弃。',
    '注册表中 cardinality=repeatable 的对象必须按 target.componentType 使用稳定 componentPath 分别保存；空值、负向标记和计数语义完全遵循该 target 的 imageLookupMethod 与注册表规则，不得在任务提示或程序逻辑中另写具体业务特征规则。',
    '只有图片中有可见证据，或注册表 target 明确声明了确定性规则时才可提交。不得使用文件名、历史资料、业务常识或代码内置特征补值。',
    '每次调用本任务的快速报价来源工具都必须原样携带上述 sourceId 和 executionId；它们用于拒绝旧对话或旧任务污染当前解析。',
    '调用 bom_upsert_quick_quotation_source_observations 批量保存观察值。rawValue 保留原图值，枚举使用注册表 target 给出的 code/labels，单位单独放 rawUnit；每条包含证据原文或简明视觉证据、confidence、region、method、occurrenceIndex，以及原图 [0,1] 坐标 box。',
    'observations 必须直接传原生非空 JSON 数组，绝不能传 JSON 字符串；禁止对 observations 调用 JSON.stringify，也禁止把数组放入引号中。正确结构是 {"sourceId":"...","executionId":"...","observations":[{...}]}，错误结构是 {"sourceId":"...","executionId":"...","observations":"[{...}]"}。',
    '如果工具返回 Expected array, received string，说明 observations 被错误地二次序列化；必须移除字符串外层引号并改为数组后只重试一次。不得使用完全相同的参数重复调用。',
    '看不清或没有证据的目标不提交，禁止为满足必填项而猜测。完成后必须调用 bom_finalize_quick_quotation_source_extraction；该步骤会统一标准化、生成审核问题/属性提案，并只把已校验且命中 FeatureBinding 的特性投影为快速报价待审核候选。若附件无法读取或工具失败，调用 bom_report_quick_quotation_source_extraction_failure。'
  ].join('\n')
}

export function buildAutonomousQuickQuotationSourceExtractionPrompt(
  sourceId: string,
  featureMappings: QuickQuotationImageFeatureMapping[],
  executionId: string,
  categories: Array<{ code: string; name: string; classificationHints: string[]; activeVersion: string }>,
  projectId: string
) {
  return [
    `执行独立全自动快速报价图片来源抽取，sourceId=${sourceId}，executionId=${executionId}。`,
    '只使用 bom_auto_quick_quotation_* 命名空间的来源与报价工具；不得调用原快速报价来源工具。',
    '先调用 bom_auto_quick_quotation_source_context，再用 view_image 查看本任务唯一附件的原始图片。',
    `可分类的注册表类别摘要：${JSON.stringify(categories)}。`,
    `当前快速报价产品特征映射：${JSON.stringify(featureMappings)}。这些映射只决定最终投影，不限制完整物料观察。`,
    '根据图片可见内容选择最合适的注册表类别，调用 bom_auto_quick_quotation_classify_source。',
    '逐项检查分类结果返回的全部 targets；只有图片中有可见证据时才提交，不得使用文件名、历史资料或常识补值。',
    '每次调用本任务的来源工具都必须原样携带 sourceId 和 executionId，用于拒绝旧任务污染。',
    '对每个有清晰证据的 target 分别调用一次 bom_auto_quick_quotation_save_source_observation。attributeCode 使用 target code，rawValue 保留原图值并包含可见单位，evidenceText 写证据；location 固定为 [page,x,y,width,height,occurrenceIndex]，坐标归一化到 [0,1]；repeatable target 使用不同且稳定的 occurrenceIndex。',
    '观察值工具一次只保存一条，不接收 observations 对象数组、JSON 字符串、box 对象或模型自填 confidence/method。',
    '完成后调用 bom_auto_quick_quotation_finalize_source；无法读取或完成时调用 bom_auto_quick_quotation_report_source_failure。',
    `本图片属于全自动快速报价项目 projectId=${projectId}。完成来源抽取后，必须调用 bom_auto_quick_quotation_sync_sources 检查项目的全部附件。`,
    '如果仍有 processing 来源，结束本次后台子任务，最后完成的来源任务会继续；如果有 failed 来源，停止报价并清楚报告失败，不得忽略附件。',
    '全部来源 ready 后，读取 configuration 并只接受有持久证据、无冲突的候选事实；不得根据常识补值。然后匹配标准 PBOM，自动选择排名最高且 eligible、detailAvailable 的候选并记录理由。',
    '依次生成、校验并锁定技术 BOM；预览成本。存在未定价行时停止并报告具体行，禁止猜价；否则创建并锁定成本版本，创建、核对并锁定报价版本。',
    '最后调用 bom_auto_quick_quotation_export_excel；用 download.url 返回文件名对应的 Markdown 下载链接且不得输出 workspacePath；当前连接器有发送文件工具时，再把精确 Workspace file reference 交给它发送 .xlsx 文件。'
  ].join('\n')
}

function scopeFromRequest(): QuickQuotationScope {
  return {
    tenantId: RequestContext.currentTenantId() ?? undefined,
    organizationId: RequestContext.getOrganizationId() ?? undefined,
    userId: RequestContext.currentUserId() ?? undefined
  }
}

function dispatchJobId(sourceId: string, executionId?: string) {
  return bomArtifactSlug(`quick-quotation-source-${sourceId}${executionId ? `-${executionId}` : ''}`)
}
