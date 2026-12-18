import { randomUUID } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  AgentMiddlewareRuntimeCapabilityRegistry,
  AssistantTaskRuntimeCapability,
  MANAGED_QUEUE_SERVICE_TOKEN,
  type ManagedQueueService,
  RequestContext,
  XPERT_RUNTIME_CAPABILITIES_TOKEN
} from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME, bomArtifactSlug } from '../constants'
import { resolveBomManagedQueueScopeKey } from '../bom-managed-queue'
import { DrawingExtractionService, isTerminalRunStatus } from './drawing-extraction.service'
import type { DrawingScope } from './drawing-material.types'
import { DrawingRegistryService } from './drawing-registry.service'
import { DrawingLibraryQueueService } from './drawing-library-queue.service'
import { AutonomousDrawingRequestService } from './autonomous-drawing-request.service'
import { isHumanClassificationOverride } from './drawing-classification-override'

export const DRAWING_QUEUE_PLUGIN_NAME = BOM_DOCUMENT_INTAKE_PLUGIN_NAME
export const DRAWING_QUEUE_NAME = 'drawing-material'
export const DRAWING_DISPATCH_JOB_NAME = 'dispatch-extraction'
export const DRAWING_MONITOR_JOB_NAME = 'monitor-extraction'

export type DrawingExtractionQueuePayload = {
  documentId: string
  runId: string
  xpertId: string
  conversationId?: string
  autonomousQuickQuotationProjectId?: string
  mode?: 'autonomous_drawing_material'
  autonomousRequestId?: string
  autonomousRequestItemId?: string
}

const MONITOR_DELAY_MS = 5_000
const TASK_TIMEOUT_MS = 30 * 60 * 1_000
const QUEUE_STALE_MS = 2 * 60 * 1_000

@Injectable()
export class DrawingExtractionQueueService {
  constructor(
    private readonly extractionService: DrawingExtractionService,
    private readonly registryService: DrawingRegistryService,
    @Optional()
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN)
    private readonly managedQueue?: ManagedQueueService,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry,
    @Optional()
    private readonly drawingLibraryQueue?: DrawingLibraryQueueService,
    @Optional()
    private readonly autonomousRequestService?: AutonomousDrawingRequestService
  ) {}

  async enqueueDispatch(payload: DrawingExtractionQueuePayload, scope: DrawingScope) {
    const queue = this.requireManagedQueue()
    const prepared = await this.extractionService.prepareManagedQueue(payload.documentId, payload.runId, scope, {
      queueJobId: bomArtifactSlug(`drawing-dispatch-${payload.runId}`),
      assistantConversationId: payload.conversationId ?? randomUUID(),
      assistantExecutionId: randomUUID()
    })
    const queueJobId = requireString(prepared.queueJobId, 'queueJobId')
    const existing = await queue.getJob({ jobId: queueJobId })
    if (existing?.state === 'failed') {
      throw new Error(
        `Drawing dispatch job failed${existing.failedReason ? `: ${existing.failedReason}` : ''}. Create a new extraction run to retry.`
      )
    }
    if (existing?.state === 'completed' && prepared.status === 'queued') {
      throw new Error('Drawing dispatch job completed without starting extraction. Create a new extraction run to retry.')
    }
    if (!existing) {
      await queue.enqueue({
        pluginName: DRAWING_QUEUE_PLUGIN_NAME,
        queueName: DRAWING_QUEUE_NAME,
        jobName: DRAWING_DISPATCH_JOB_NAME,
        payload,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        scopeKey: resolveBomManagedQueueScopeKey(scope),
        userId: scope.userId,
        jobId: queueJobId,
        attempts: 3,
        backoffMs: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: 86_400, count: 1_000 },
        removeOnFail: { age: 604_800, count: 5_000 }
      })
    }
    return prepared
  }

  async dispatch(payload: DrawingExtractionQueuePayload) {
    const scope = scopeFromRequest(payload.xpertId)
    let run = await this.extractionService.getRun(payload.documentId, payload.runId, scope)
    if (isTerminalRunStatus(run.status)) {
      await this.completeAutonomousRun(payload, scope, run)
      await this.enqueueLibraryIndexIfReady(payload, scope, run.status)
      return
    }
    run = await this.extractionService.markManagedQueueStarted(payload.documentId, payload.runId, scope)
    if (payload.mode === 'autonomous_drawing_material') {
      await this.autonomousRequestService?.markRunProcessing(scope, payload.runId)
    }
    if (isTerminalRunStatus(run.status)) return

    const assistantTask = this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability)
    if (!assistantTask) throw new Error('Assistant task runtime capability is unavailable')
    const document = await this.extractionService.getDocument(payload.documentId, scope)
    const classificationTargets = await this.extractionService.listClassificationTargets(scope)
    const compactTargets = classificationTargets.map((target) => ({
      categoryCode: target.code,
      name: target.name,
      version: target.activeVersion,
      classificationHints: target.classificationHints?.slice(0, 3) ?? []
    }))
    const classificationOverride = isHumanClassificationOverride(run)
      ? {
          categoryCode: requireString(run.categoryCode, 'categoryCode')
        }
      : undefined
    const taskTargets = classificationOverride
      ? compactTargets.filter((target) => target.categoryCode === classificationOverride.categoryCode)
      : compactTargets
    if (classificationOverride && !taskTargets.length) {
      throw new Error(`Human-selected drawing category '${classificationOverride.categoryCode}' is no longer active`)
    }
    const taskInput = {
      xpertId: payload.xpertId,
      conversationId: requireString(run.assistantConversationId, 'assistantConversationId'),
      executionId: requireString(run.assistantExecutionId, 'assistantExecutionId'),
      clientMessageId: `drawing-extraction:${payload.runId}`,
      prompt: payload.mode === 'autonomous_drawing_material'
        ? buildAutonomousDrawingExtractionPrompt(payload.runId, compactTargets)
        : buildDrawingExtractionPrompt(
            payload.documentId,
            payload.runId,
            taskTargets,
            payload.autonomousQuickQuotationProjectId,
            classificationOverride
          ),
      files: [
        {
          id: document.understoodFileId,
          fileId: document.understoodFileId,
          fileAssetId: document.fileAssetId,
          originalName: document.fileName,
          mimeType: document.mimeType,
          size: document.fileSize
        }
      ],
      context: {
        drawingExtraction: { documentId: payload.documentId, runId: payload.runId },
        ...(payload.mode === 'autonomous_drawing_material'
          ? { autonomousDrawingMaterial: { requestId: payload.autonomousRequestId, itemId: payload.autonomousRequestItemId } }
          : {}),
        ...(payload.autonomousQuickQuotationProjectId
          ? { autonomousQuickQuotation: { projectId: payload.autonomousQuickQuotationProjectId, continuation: true } }
          : {})
      }
    }
    const task = await assistantTask.startTask(taskInput)
    run = await this.extractionService.recordAssistantTask(payload.documentId, payload.runId, scope, task)
    if (
      payload.mode === 'autonomous_drawing_material' &&
      task.status === 'interrupted' &&
      !isTerminalRunStatus(run.status)
    ) {
      run = await this.extractionService.reportFailure(
        payload.documentId,
        payload.runId,
        scope,
        'assistant_task_interrupted',
        task.errorMessage?.slice(0, 500) || 'The drawing assistant task was interrupted.'
      )
    }
    if (task.status === 'failed' || task.status === 'interrupted' || isTerminalRunStatus(run.status)) {
      await this.completeAutonomousRun(payload, scope, run)
      return
    }
    await this.enqueueMonitor(payload, scope)
  }

  async monitor(payload: DrawingExtractionQueuePayload) {
    const scope = scopeFromRequest(payload.xpertId)
    const run = await this.extractionService.getRun(payload.documentId, payload.runId, scope)
    if (isTerminalRunStatus(run.status)) {
      await this.completeAutonomousRun(payload, scope, run)
      await this.enqueueLibraryIndexIfReady(payload, scope, run.status)
      return
    }
    const startedAt = run.startedAt ?? run.queuedAt
    if (startedAt && Date.now() - startedAt.getTime() >= TASK_TIMEOUT_MS) {
      const failed = await this.extractionService.reportFailure(
        payload.documentId,
        payload.runId,
        scope,
        'assistant_task_timeout',
        'The drawing assistant task did not finish within 30 minutes.'
      )
      await this.completeAutonomousRun(payload, scope, failed)
      return
    }

    const assistantTask = this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability)
    if (!assistantTask?.getTaskStatus) {
      const failed = await this.extractionService.reportFailure(
        payload.documentId,
        payload.runId,
        scope,
        'assistant_runtime_unavailable',
        'The assistant task runtime is unavailable for status monitoring.'
      )
      await this.completeAutonomousRun(payload, scope, failed)
      return
    }
    const status = await assistantTask.getTaskStatus({
      taskId: run.assistantTaskId,
      conversationId: run.assistantConversationId,
      threadId: run.assistantThreadId,
      executionId: run.assistantExecutionId,
      xpertId: payload.xpertId
    })
    if (!status || ['queued', 'running', 'unknown'].includes(status.status)) {
      await this.enqueueMonitor(payload, scope)
      return
    }
    if (status.status === 'succeeded') {
      const current = await this.extractionService.getRun(payload.documentId, payload.runId, scope)
      if (current.status === 'validated' || current.status === 'needs_review' || isTerminalRunStatus(current.status)) {
        await this.completeAutonomousRun(payload, scope, current)
        return
      }
      const failed = await this.extractionService.reportFailure(
        payload.documentId,
        payload.runId,
        scope,
        'assistant_completed_without_finalize',
        'The assistant task completed without finalizing the drawing extraction run.'
      )
      await this.completeAutonomousRun(payload, scope, failed)
      return
    }
    const failed = await this.extractionService.reportFailure(
      payload.documentId,
      payload.runId,
      scope,
      status.status === 'interrupted' ? 'assistant_task_interrupted' : 'assistant_task_failed',
      status.errorMessage?.slice(0, 500) || `The assistant task ended with status ${status.status}.`
    )
    await this.completeAutonomousRun(payload, scope, failed)
  }

  async reconcileRuns(runIds: string[], scope: DrawingScope) {
    let changedCount = 0
    for (const runId of [...new Set(runIds.filter(Boolean))].slice(0, 100)) {
      if (await this.reconcileRun(runId, scope)) changedCount += 1
    }
    return { changedCount }
  }

  async reconcileRun(runId: string, scope: DrawingScope) {
    const run = await this.extractionService.getRunById(runId, scope)
    if (isTerminalRunStatus(run.status) || !run.queueJobId) return false
    const job = await this.requireManagedQueue().getJob({ jobId: run.queueJobId })
    const queueAge = Date.now() - (run.queuedAt ?? run.startedAt ?? run.createdAt ?? new Date()).getTime()
    if (job?.state === 'failed') {
      await this.failReconciledRun(
        run.documentId,
        runId,
        scope,
        run.status === 'queued' ? 'drawing_queue_dispatch_failed' : 'assistant_monitor_failed',
        job.failedReason || 'The managed drawing job failed before the business status was updated.'
      )
      return true
    }
    if (job?.state === 'completed' && run.status === 'queued') {
      await this.failReconciledRun(
        run.documentId,
        runId,
        scope,
        'drawing_queue_completed_without_start',
        'The managed drawing dispatch job completed without starting extraction.'
      )
      return true
    }
    if (!job && queueAge >= QUEUE_STALE_MS) {
      await this.failReconciledRun(
        run.documentId,
        runId,
        scope,
        run.status === 'queued' ? 'drawing_queue_dispatch_missing' : 'assistant_monitor_missing',
        'The managed drawing job is missing after the queue wait timeout.'
      )
      return true
    }
    return false
  }

  private async enqueueMonitor(payload: DrawingExtractionQueuePayload, scope: DrawingScope) {
    const queued = await this.requireManagedQueue().enqueue({
      pluginName: DRAWING_QUEUE_PLUGIN_NAME,
      queueName: DRAWING_QUEUE_NAME,
      jobName: DRAWING_MONITOR_JOB_NAME,
      payload,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      scopeKey: resolveBomManagedQueueScopeKey(scope),
      userId: scope.userId,
      delayMs: MONITOR_DELAY_MS,
      ...(payload.mode === 'autonomous_drawing_material'
        ? { attempts: 3, backoffMs: { type: 'exponential' as const, delay: 5_000 } }
        : {}),
      removeOnComplete: { age: 86_400, count: 5_000 },
      removeOnFail: { age: 604_800, count: 5_000 }
    })
    await this.extractionService.recordManagedQueueJob(
      payload.documentId,
      payload.runId,
      scope,
      queued.jobId
    )
  }

  private requireManagedQueue() {
    if (!this.managedQueue) throw new Error('Managed Queue service is unavailable')
    return this.managedQueue
  }

  private async enqueueLibraryIndexIfReady(
    payload: DrawingExtractionQueuePayload,
    scope: DrawingScope,
    status: string
  ) {
    if (!this.drawingLibraryQueue || !['validated', 'needs_review'].includes(status)) return
    await this.drawingLibraryQueue.enqueueIndex(payload, scope)
  }

  async reportDispatchFailure(payload: DrawingExtractionQueuePayload, error: unknown) {
    const scope = scopeFromRequest(payload.xpertId)
    const failed = await this.extractionService.reportFailure(
      payload.documentId,
      payload.runId,
      scope,
      payload.mode === 'autonomous_drawing_material' ? 'drawing_queue_dispatch_failed' : 'assistant_dispatch_failed',
      dispatchFailureMessage(error)
    )
    await this.completeAutonomousRun(payload, scope, failed)
  }

  async reportMonitorFailure(payload: DrawingExtractionQueuePayload, error: unknown) {
    if (payload.mode !== 'autonomous_drawing_material') return
    const scope = scopeFromRequest(payload.xpertId)
    const failed = await this.extractionService.reportFailure(
      payload.documentId,
      payload.runId,
      scope,
      'assistant_monitor_failed',
      error instanceof Error ? error.message : String(error)
    )
    await this.completeAutonomousRun(payload, scope, failed)
  }

  private async failReconciledRun(
    documentId: string,
    runId: string,
    scope: DrawingScope,
    errorCode: string,
    errorMessage: string
  ) {
    const failed = await this.extractionService.reportFailure(
      documentId,
      runId,
      scope,
      errorCode,
      errorMessage.slice(0, 2_000)
    )
    await this.autonomousRequestService?.completeRun(scope, failed)
  }

  private async completeAutonomousRun(
    payload: DrawingExtractionQueuePayload,
    scope: DrawingScope,
    run: Awaited<ReturnType<DrawingExtractionService['getRunById']>>
  ) {
    if (payload.mode !== 'autonomous_drawing_material' || !isTerminalRunStatus(run.status)) return
    await this.autonomousRequestService?.completeRun(scope, run)
  }
}

function scopeFromRequest(xpertId: string): DrawingScope {
  return {
    tenantId: RequestContext.currentTenantId() ?? undefined,
    organizationId: RequestContext.getOrganizationId() ?? undefined,
    userId: RequestContext.currentUserId() ?? undefined,
    xpertId
  }
}

function dispatchFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.trim() || 'The drawing assistant task could not be dispatched after three attempts.'
}

export function buildDrawingExtractionPrompt(
  documentId: string,
  runId: string,
  targets: { categoryCode: string; name: string; version: string; classificationHints: string[] }[],
  autonomousQuickQuotationProjectId?: string,
  classificationOverride?: { categoryCode: string }
) {
  const prompt = [
    `解析图纸任务 documentId=${documentId}, runId=${runId}。`,
    'Workbench 已经创建了本次图纸和抽取运行；不要调用 bom_begin_drawing_extraction，不要创建新的 documentId 或 runId。',
    classificationOverride
      ? `本次运行的图纸类别已由人工审核并锁定为 ${classificationOverride.categoryCode}。调用 bom_classify_drawing_material 时必须使用这个类别，不得重新选择或改写类别。活动类别上下文：${JSON.stringify(targets)}。`
      : `只能从以下活动类别中选择并调用 bom_classify_drawing_material：${JSON.stringify(targets)}。`,
    '先用 parsed_file_page_images 获取 PDF 每一页的完整原始页面 workspacePath，并调用 view_image 查看原图。不得凭模型自动阅读后的主观感觉直接判断原始像素方向：视觉模型会在内部自动转正文字，因此不能可靠选择旋转面板。每页必须把 documentId、runId、page 和该原始 workspacePath 传给 bom_prepare_drawing_orientation_candidates；插件会以统一横版工程图坐标系确定性登记 recognitionRotation，并生成带 ROTATE 0/90/180/270 CLOCKWISE 标签的 2x2 对照图供审计。本后台任务必须接受工具登记的角度，不得调用 bom_set_drawing_page_orientation 覆盖它；下一步直接用同一原始 workspacePath 调用 bom_prepare_drawing_upright_artifacts。禁止自行用 sandbox_shell 生成方向图、upright 或裁剪图。',
    '登记方向后必须立即用相同原始 workspacePath 调用 bom_prepare_drawing_upright_artifacts。插件会按登记角度完成物理旋转，并在本次 run 的隔离目录生成 upright 完整页以及局部裁剪。先单独用 view_image 查看 uprightPath，确认标题栏位于底部且所有主要文字正向；再只查看 crops.title.path。标题裁剪中必须存在清晰印刷的物料号字段和值（例如 MATERIAL NO.、PART CODE、部品代码、物料号或料号）才继续，并把该精确值作为 materialNo 传给 bom_classify_drawing_material。不得用文件名猜物料号。若标题中没有物料号，下一步立即调用 bom_skip_drawing_without_material_number 并停止，不得分类、查看其他裁剪、保存观察值或 finalize。分类证据框仍使用完整 upright 页坐标。查看完这些插件生成物后仍不得使用 File Memory、历史运行、其他附件或常识补充当前图纸事实。',
    '分类成功后，必须把 bom_classify_drawing_material 成功返回中的 category-specific crop plan 和 extractionInstructions 视为本次运行的唯一处理计划；不要使用固定六阶段，也不要查看计划之外的裁剪。shock_absorbing_ring 使用 title、requirements、geometry；lead_wire_assembly 使用 title、lead_parts_rows_1_3、lead_parts_rows_4_6、lead_wiring、requirements、geometry，其中两个 lead_parts_rows 裁剪分别读取明细表 1-3 行和 4-6 行，lead_wiring 专门读取端子序号/颜色；motor_assembly_bom 的 assemblyPartsLayout 已由插件根据 upright 页面区域密度确定，模型不得覆盖：返回 stacked_left 时只处理 title、assembly_parts_top、assembly_parts_bottom，返回 single_right 时只处理 title、assembly_parts_right。每次 view_image 的下一步必须立即调用一个裁剪记录工具，且 crop 必须等于刚查看的裁剪名，中间不得调用其他工具或输出解释。有清晰目标事实时调用 bom_upsert_drawing_attribute_observations，observations 必须是原生非空数组，绝不能是 JSON 字符串；如果当前裁剪没有任何清晰目标事实，调用 bom_record_drawing_crop_no_observations 并传 reason=no_clear_evidence、target_not_present、crop_unreadable 或 not_applicable。空检查是合法成功结果，绝不能为满足数量要求编造观察值。',
    '每条观察值必须有原始属性名、原始值、证据原文、页码和当前裁剪图内的 [0,1] x/y/width/height；普通标量 rawValue 必须是 evidenceText 中逐字可找到的最短印刷原文，不能传归一化值、枚举代码、推断值或摘要。只有 wiring_sequence 与 connector.wiring_sequence 可以把多个印刷单元格按端子顺序聚合，但每个端子号和颜色 token 都必须逐字存在于 evidenceText，并保留空位。证据含引号时保留印刷的中文全角引号“”，绝不能在工具 JSON 字符串中放未转义的英文双引号。建议填写真实方法 vlm_transcription/vlm_semantic、置信度和 attributeCode，省略时批量工具默认 method=vlm_transcription、confidence=0.8、occurrenceIndex=1。若 rawAttributeName 已经是注册属性代码（例如 wire.supplier、material_name、drawing_no），可省略 attributeCode。无印刷单位的事实省略 rawUnit 或传 null。当前 view_image 展示的裁剪图是一个新坐标平面：左/上=0，右/下=1；必须在这张图中重新测量印刷值。绝不能把裁剪窗口边界、整图边界或上一张图的坐标复制到 observation.box。每个 box 必须紧包该字段自己的印刷值；不同印刷值禁止复用同一分组框、整行框或整裁剪框。title 中只有语义相同的字段才能复用证据，例如 material_name/material_description；material_no、drawing_no 和型号是不同字段，禁止互相复用。含 GB/ISO 标准号的未注尺寸公差必须保存为 tolerance_standard（原始属性名“公差标准”），只有明确数值上下偏差才保存为 general_tolerance。批量工具会根据 crop 把裁剪内坐标统一换算回完整 upright 页，再由后端逆变换为宿主展示的原始 PDF 页面坐标。不要自行换算完整页坐标；标量字段省略 componentPath，只有重复组件才传合法的非空 componentPath；VLM 结果绝不能标记为 OCR。',
    '完成后调用 bom_finalize_drawing_extraction；无法完成时调用 bom_report_drawing_extraction_failure。'
  ]
  if (autonomousQuickQuotationProjectId) {
    prompt.push(...autonomousQuickQuotationContinuationPrompt(autonomousQuickQuotationProjectId))
  }
  return prompt.join('\n')
}

export function buildAutonomousDrawingExtractionPrompt(
  runId: string,
  targets: { categoryCode: string; name: string; version: string; classificationHints: string[] }[]
) {
  return [
    `执行全自动图纸物料标准化，runId=${runId}。运行已创建，禁止调用 submit 或旧 bom_* 图纸工具。`,
    `活动类别仅限：${JSON.stringify(targets)}。只能使用 bom_auto_drawing_material_* 工具以及 parsed_file_page_images、view_image。`,
    '从 parsed_file_page_images 取得每页完整原图路径。每页调用 prepare_page；它会确定性登记方向并生成该页隔离的 upright、标题栏和特性裁剪。查看 upright 后先查看 title；不得用文件名、历史、常识或其他附件补事实。',
    '标题栏没有清晰印刷的物料号字段和值时立即调用 skip 并结束。存在时用原文物料号、活动 categoryCode、证据原文和完整 upright 页 location 调用 classify；若返回 needs_review，立即结束。',
    '分类成功后只按 cropPlan 查看裁剪，并且只保存 classify 返回 targets 中的注册属性。每看完一个裁剪，立即逐条调用 save_observation；location 固定为 [page,x,y,width,height,occurrenceIndex]，坐标是在当前裁剪内重新测量的 [0,1] 紧框。observation.evidenceText 必须逐字来自当前裁剪，rawValue 必须是 evidenceText 中逐字存在的最短印刷原文，不能传归一化值、枚举代码、推断值或摘要；证据含引号时保留中文全角引号“”，不要生成未转义的英文双引号。rawUnit 无印刷单位时传 null，confidence 填本条实际视觉置信度。标量 componentPath 传 null；重复组件必须使用 target.componentType[n]，例如 segment[1]、connector[2]，禁止 segment_A。segment.length 的 rawValue 必须同时包含图上明确印刷且与 componentPath 对应的标签和值，例如 segment[1] 传 A=30±2；没有印刷 A-E 标签就跳过该 target。裁剪无清晰注册事实时调用 record_empty_crop，禁止猜测或创建未知属性。',
    'lead_wire_assembly 必须分别查看 lead_parts_rows_1_3、lead_parts_rows_4_6 和 lead_wiring。当前自主流程只返回经过验证的安全字段：标题栏字段、第1行含明确 UL 样式与 AWG 线规的 wire.specification、根级 wiring_sequence、RoHS、公差标准和根级 wire.total_length。密集零件表中的连接器、端子、扎带、套管、橡皮筋、segment.*、control_mode、supplier，以及自由文本 notes/wire.special_requirement，在接入结构化表格/OCR复核器前不自动返回也不落库。wire.specification 只能来自 rows_1_3 中印刷的第1行引线物料，并且只能绑定 segment[1]；第2-3行是其他组件行，绝不能复制第1行线规。rows_4_6 必须记录空检查，绝不能把端子或护套规格改写成 wire.specification。wiring_sequence 只按印刷端子号逐位转写且 componentPath=null；wire.total_length 只保存清晰总长且 componentPath=null，证据原文必须明确包含“总长/全长/overall length/total length”，不得把 A-E 或其他局部尺寸保存或覆盖为引线总长。material_no 只读取物料号字段；drawing_no 只读取明确标注图号/Drawing No./Drawing Mark 的非空值格，物料名称中的型号不能充当图号；drawing_revision 只读取标题栏 Version/Revision/版本值格，不能读取修订记录行号、零件序号或连接器标记。RoHS 事实把包含 RoHS 的完整要求句同时作为 rawValue 和 evidenceText；含 GB/ISO 标准号的未注公差存入 tolerance_standard，只有明确数值上下偏差才存 general_tolerance。',
    '完成计划内全部裁剪后调用 finalize。无法继续时调用 report_failure。不得向聊天用户发送过程结果；批次全部结束后系统会统一汇总。'
  ].join('\n')
}

function autonomousQuickQuotationContinuationPrompt(projectId: string) {
  return [
    `本图纸属于独立全自动快速报价项目 projectId=${projectId}。完成图纸抽取后，必须调用 bom_auto_quick_quotation_sync_sources 同步项目来源。`,
    '如果仍有 processing 来源，结束本次后台子任务，最后完成的来源任务会继续；如果有 failed 来源，停止报价并清楚报告失败，不得忽略附件。',
    '全部来源 ready 后，读取 configuration 并只接受有持久证据、无冲突的候选事实；不得根据常识补值。然后匹配标准 PBOM，自动选择排名最高且 eligible、detailAvailable 的候选并记录理由。',
    '依次生成、校验并锁定技术 BOM；预览成本。存在未定价行时停止并报告具体行，禁止猜价；否则创建并锁定成本版本，创建、核对并锁定报价版本。',
    '最后调用 bom_auto_quick_quotation_export_excel；用 download.url 返回文件名对应的 Markdown 下载链接且不得输出 workspacePath；当前连接器有发送文件工具时，再把精确 Workspace file reference 交给它发送 .xlsx 文件。'
  ]
}

function requireString(value: string | undefined, field: string) {
  if (!value) throw new Error(`${field} is required`)
  return value
}
