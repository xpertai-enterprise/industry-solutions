import { randomUUID } from 'node:crypto'
import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import {
  AssistantTaskRuntimeCapability,
  MANAGED_QUEUE_SERVICE_TOKEN,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type AgentMiddlewareRuntimeCapabilityRegistry,
  type ManagedQueueService
} from '@xpert-ai/plugin-sdk'
import { Repository } from 'typeorm'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME, bomArtifactSlug } from '../constants'
import { resolveBomManagedQueueScopeKey } from '../bom-managed-queue'
import {
  AutonomousDrawingRequest,
  AutonomousDrawingRequestItem,
  type AutonomousDrawingCompletionMode,
  type AutonomousDrawingItemStatus
} from './autonomous-drawing-material.entities'
import type { DrawingExtractionRun } from './drawing-material.entities'
import type { DrawingScope } from './drawing-material.types'

const TERMINAL_ITEM_STATUSES = new Set<AutonomousDrawingItemStatus>([
  'validated',
  'needs_review',
  'skipped',
  'unsupported',
  'failed'
])

export const AUTONOMOUS_DRAWING_SUMMARY_QUEUE_NAME = 'drawing-material'
export const AUTONOMOUS_DRAWING_SUMMARY_JOB_NAME = 'dispatch-autonomous-summary'

export type AutonomousDrawingRequestSummary = {
  requestId: string
  status: AutonomousDrawingRequest['status']
  totalCount: number
  completedCount: number
  queuedCount: number
  processingCount: number
  validatedCount: number
  needsReviewCount: number
  skippedCount: number
  unsupportedCount: number
  failedCount: number
  characteristicCount: number
  issueCount: number
  reviewItems: Array<{ fileName: string; issueCount: number; summary: string }>
  failedFiles: Array<{ fileName: string; errorCode?: string; errorMessage?: string }>
}

export type AutonomousDrawingRequestItemDto = {
  ordinal: number
  fileName: string
  status: AutonomousDrawingItemStatus
  runId?: string
  materialNo?: string
  categoryCode?: string
  characteristicCount: number
  issueCount: number
  errorCode?: string
  errorMessage?: string
  reviewSummary?: string
}

@Injectable()
export class AutonomousDrawingRequestService {
  constructor(
    @InjectRepository(AutonomousDrawingRequest)
    private readonly requestRepository: Repository<AutonomousDrawingRequest>,
    @InjectRepository(AutonomousDrawingRequestItem)
    private readonly itemRepository: Repository<AutonomousDrawingRequestItem>,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry,
    @Optional()
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN)
    private readonly managedQueue?: ManagedQueueService
  ) {}

  async createRequest(
    scope: DrawingScope,
    input: {
      xpertId: string
      conversationId: string
      workspaceId?: string
      projectId?: string
      fileNames: string[]
      completionMode?: AutonomousDrawingCompletionMode
    }
  ) {
    return this.requestRepository.manager.transaction(async (manager) => {
      const requestRepository = manager.getRepository(AutonomousDrawingRequest)
      const itemRepository = manager.getRepository(AutonomousDrawingRequestItem)
      const request = await requestRepository.save(requestRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        xpertId: input.xpertId,
        conversationId: input.conversationId,
        workspaceId: input.workspaceId,
        projectId: input.projectId,
        status: 'processing',
        totalCount: input.fileNames.length,
        completedCount: 0,
        completionMode: input.completionMode ?? 'background_summary',
        summaryExecutionId: randomUUID()
      }))
      const requestId = requireId(request.id, 'autonomous drawing request')
      const items = await itemRepository.save(input.fileNames.map((fileName, index) => itemRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        requestId,
        ordinal: index + 1,
        fileName,
        status: 'queued',
        characteristicCount: 0,
        issueCount: 0
      })))
      return { request, items }
    })
  }

  async bindRun(
    scope: DrawingScope,
    itemId: string,
    input: { documentId: string; runId: string; fileName: string; status?: AutonomousDrawingItemStatus }
  ) {
    const item = await this.requireItem(scope, itemId)
    item.documentId = input.documentId
    item.runId = input.runId
    item.fileName = input.fileName
    item.status = input.status ?? 'queued'
    return this.itemRepository.save(item)
  }

  async markRunProcessing(scope: DrawingScope, runId: string) {
    const item = await this.itemRepository.findOne({ where: { ...scopeWhere(scope), runId } })
    if (!item || TERMINAL_ITEM_STATUSES.has(item.status)) return item
    item.status = 'processing'
    return this.itemRepository.save(item)
  }

  async completeRun(scope: DrawingScope, run: DrawingExtractionRun) {
    return this.completeTerminal(scope, {
      runId: requireId(run.id, 'drawing run'),
      status: terminalStatus(run.status),
      materialNo: undefined,
      categoryCode: run.categoryCode,
      characteristicCount: run.characteristicCount,
      issueCount: run.issueCount,
      errorCode: run.errorCode,
      errorMessage: run.errorMessage,
      reviewSummary: run.status === 'needs_review'
        ? run.errorMessage ?? `${run.issueCount} 个分类或特性校验问题待复核`
        : undefined
    })
  }

  async failItem(
    scope: DrawingScope,
    itemId: string,
    input: { errorCode: string; errorMessage: string; runId?: string }
  ) {
    return this.completeTerminal(scope, {
      itemId,
      runId: input.runId,
      status: 'failed',
      characteristicCount: 0,
      issueCount: 0,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage
    })
  }

  async getRequestSummary(scope: DrawingScope, requestId: string): Promise<AutonomousDrawingRequestSummary> {
    const request = await this.requestRepository.findOne({ where: { ...scopeWhere(scope), id: requestId } })
    if (!request) throw new Error('Autonomous drawing request was not found')
    const items = await this.itemRepository.find({
      where: { ...scopeWhere(scope), requestId },
      order: { ordinal: 'ASC' }
    })
    return summarizeRequest(request, items)
  }

  async getRequestItems(scope: DrawingScope, requestId: string) {
    const request = await this.requestRepository.findOne({ where: { ...scopeWhere(scope), id: requestId } })
    if (!request) throw new Error('Autonomous drawing request was not found')
    const items = await this.itemRepository.find({
      where: { ...scopeWhere(scope), requestId },
      order: { ordinal: 'ASC' }
    })
    return {
      request,
      items,
      summary: summarizeRequest(request, items),
      itemDtos: items.map(compactRequestItem)
    }
  }

  async requestExists(scope: DrawingScope, requestId: string) {
    return Boolean(await this.requestRepository.findOne({ where: { ...scopeWhere(scope), id: requestId } }))
  }

  async findItemByRun(scope: DrawingScope, runId: string) {
    return this.itemRepository.findOne({ where: { ...scopeWhere(scope), runId } })
  }

  private async completeTerminal(
    scope: DrawingScope,
    input: {
      itemId?: string
      runId?: string
      status: AutonomousDrawingItemStatus
      materialNo?: string
      categoryCode?: string
      characteristicCount: number
      issueCount: number
      errorCode?: string
      errorMessage?: string
      reviewSummary?: string
    }
  ) {
    if (!TERMINAL_ITEM_STATUSES.has(input.status)) throw new Error(`Drawing request item status '${input.status}' is not terminal`)
    const claimed = await this.requestRepository.manager.transaction(async (manager) => {
      const itemRepository = manager.getRepository(AutonomousDrawingRequestItem)
      const requestRepository = manager.getRepository(AutonomousDrawingRequest)
      const item = await findLockedItem(itemRepository, scope, input)
      if (!item) return undefined
      const request = await requestRepository.findOne({
        where: { ...scopeWhere(scope), id: item.requestId },
        lock: { mode: 'pessimistic_write' }
      })
      if (!request) throw new Error('Autonomous drawing request was not found')

      item.status = input.status
      item.materialNo = input.materialNo ?? item.materialNo
      item.categoryCode = input.categoryCode ?? item.categoryCode
      item.characteristicCount = input.characteristicCount
      item.issueCount = input.issueCount
      item.errorCode = input.errorCode
      item.errorMessage = input.errorMessage?.slice(0, 2_000)
      item.reviewSummary = input.reviewSummary?.slice(0, 500)
      item.completedAt = item.completedAt ?? new Date()
      await itemRepository.save(item)

      const items = await itemRepository.find({ where: { ...scopeWhere(scope), requestId: request.id } })
      request.completedCount = items.filter((candidate) => TERMINAL_ITEM_STATUSES.has(candidate.status)).length
      const completed = request.completedCount === request.totalCount
      if (completed) {
        request.status = 'completed'
        request.completedAt = request.completedAt ?? new Date()
      }
      const shouldDispatch = completed
        && request.completionMode !== 'agent_poll'
        && !request.summaryDispatchStartedAt
        && !request.summaryTaskId
      if (shouldDispatch) {
        request.summaryDispatchStartedAt = new Date()
        request.summaryError = undefined
      }
      await requestRepository.save(request)
      return {
        requestId: requireId(request.id, 'autonomous drawing request'),
        summary: summarizeRequest(request, items),
        shouldDispatch
      }
    })
    if (!claimed) return undefined
    if (claimed.shouldDispatch) await this.scheduleSummary(scope, claimed.requestId, claimed.summary)
    return claimed.summary
  }

  async dispatchSummary(scope: DrawingScope, requestId: string) {
    const summary = await this.getRequestSummary(scope, requestId)
    return this.dispatchSummaryTask(scope, requestId, summary)
  }

  private async scheduleSummary(
    scope: DrawingScope,
    requestId: string,
    summary: AutonomousDrawingRequestSummary
  ) {
    if (!this.managedQueue) return this.dispatchSummaryTask(scope, requestId, summary)
    const request = await this.requestRepository.findOne({ where: { ...scopeWhere(scope), id: requestId } })
    if (!request) return
    try {
      await this.managedQueue.enqueue({
        pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
        queueName: AUTONOMOUS_DRAWING_SUMMARY_QUEUE_NAME,
        jobName: AUTONOMOUS_DRAWING_SUMMARY_JOB_NAME,
        payload: { requestId },
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        scopeKey: resolveBomManagedQueueScopeKey(scope),
        userId: scope.userId,
        jobId: bomArtifactSlug(`autonomous-drawing-summary-${requestId}`),
        attempts: 3,
        backoffMs: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: 86_400, count: 1_000 },
        removeOnFail: { age: 604_800, count: 5_000 }
      })
    } catch (error) {
      await this.releaseSummaryClaim(request, error instanceof Error ? error.message : String(error))
      throw error
    }
  }

  private async dispatchSummaryTask(
    scope: DrawingScope,
    requestId: string,
    summary: AutonomousDrawingRequestSummary
  ) {
    const request = await this.requestRepository.findOne({ where: { ...scopeWhere(scope), id: requestId } })
    if (!request || request.summaryTaskId) return
    const assistantTask = this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability)
    if (!assistantTask) {
      await this.releaseSummaryClaim(request, 'Assistant task runtime capability is unavailable')
      throw new Error('Assistant task runtime capability is unavailable')
    }
    try {
      const result = await assistantTask.startTask({
        xpertId: request.xpertId,
        conversationId: request.conversationId,
        executionId: request.summaryExecutionId,
        clientMessageId: bomArtifactSlug(`autonomous-drawing-summary-${requestId}`),
        prompt: buildAutonomousDrawingSummaryPrompt(summary),
        context: { autonomousDrawingMaterial: { requestId, summary: true } }
      })
      if (result.status === 'failed' || result.status === 'interrupted') {
        throw new Error(result.errorMessage || `Summary task ended with status ${result.status}`)
      }
      request.summaryTaskId = result.taskId ?? request.summaryExecutionId
      request.summaryError = undefined
      await this.requestRepository.save(request)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await this.releaseSummaryClaim(request, message)
      throw error
    }
  }

  private async releaseSummaryClaim(request: AutonomousDrawingRequest, error: string) {
    request.summaryDispatchStartedAt = undefined
    request.summaryError = error.slice(0, 2_000)
    await this.requestRepository.save(request)
  }

  private async requireItem(scope: DrawingScope, itemId: string) {
    const item = await this.itemRepository.findOne({ where: { ...scopeWhere(scope), id: itemId } })
    if (!item) throw new Error('Autonomous drawing request item was not found')
    return item
  }
}

export function buildAutonomousDrawingSummaryPrompt(summary: AutonomousDrawingRequestSummary) {
  const reviewFiles = summary.reviewItems
    .slice(0, 5)
    .map((item) => `${item.fileName}（${item.summary}）`)
    .join('、')
  const failedFiles = summary.failedFiles.slice(0, 5).map((item) => item.fileName).join('、')
  return [
    '这是全自动图纸物料标准化的最终汇总任务。不要调用任何工具，不要输出 JSON、UUID、workspacePath 或执行日志。',
    '面向钉钉等移动端，最多回复两个短句。第一句报告总数、完成数、已验证数、待审核数、跳过/不支持数和失败数；第二句仅在需要时列出待审核或失败文件。',
    `总数=${summary.totalCount}，完成=${summary.completedCount}，已验证=${summary.validatedCount}，待审核=${summary.needsReviewCount}，跳过=${summary.skippedCount + summary.unsupportedCount}，失败=${summary.failedCount}，标准化特性=${summary.characteristicCount}，问题=${summary.issueCount}。`,
    reviewFiles ? `待审核文件：${reviewFiles}。` : '',
    failedFiles ? `失败文件：${failedFiles}。` : '',
    '不要声称已人工确认或已发布物料主数据；待审核项提示用户到“图纸物料”工作台复核。'
  ].filter(Boolean).join('\n')
}

async function findLockedItem(
  repository: Repository<AutonomousDrawingRequestItem>,
  scope: DrawingScope,
  input: { itemId?: string; runId?: string }
) {
  const identifier = input.itemId ? { id: input.itemId } : input.runId ? { runId: input.runId } : undefined
  if (!identifier) throw new Error('Autonomous drawing request item identifier is required')
  return repository.findOne({
    where: { ...scopeWhere(scope), ...identifier },
    lock: { mode: 'pessimistic_write' }
  })
}

function summarizeRequest(
  request: AutonomousDrawingRequest,
  items: AutonomousDrawingRequestItem[]
): AutonomousDrawingRequestSummary {
  const count = (status: AutonomousDrawingItemStatus) => items.filter((item) => item.status === status).length
  return {
    requestId: requireId(request.id, 'autonomous drawing request'),
    status: request.status,
    totalCount: request.totalCount,
    completedCount: request.completedCount,
    queuedCount: count('queued'),
    processingCount: count('processing'),
    validatedCount: count('validated'),
    needsReviewCount: count('needs_review'),
    skippedCount: count('skipped'),
    unsupportedCount: count('unsupported'),
    failedCount: count('failed'),
    characteristicCount: items.reduce((total, item) => total + item.characteristicCount, 0),
    issueCount: items.reduce((total, item) => total + item.issueCount, 0),
    reviewItems: items.filter((item) => item.status === 'needs_review').slice(0, 10).map((item) => ({
      fileName: item.fileName,
      issueCount: item.issueCount,
      summary: item.reviewSummary ?? `${item.issueCount} 个问题待复核`
    })),
    failedFiles: items.filter((item) => item.status === 'failed').slice(0, 10).map((item) => ({
      fileName: item.fileName,
      errorCode: item.errorCode,
      errorMessage: item.errorMessage
    }))
  }
}

function compactRequestItem(item: AutonomousDrawingRequestItem): AutonomousDrawingRequestItemDto {
  return {
    ordinal: item.ordinal,
    fileName: item.fileName,
    status: item.status,
    runId: item.runId,
    materialNo: item.materialNo,
    categoryCode: item.categoryCode,
    characteristicCount: item.characteristicCount,
    issueCount: item.issueCount,
    errorCode: item.errorCode,
    errorMessage: item.errorMessage,
    reviewSummary: item.reviewSummary
  }
}

function terminalStatus(status: DrawingExtractionRun['status']): AutonomousDrawingItemStatus {
  if (status === 'validated' || status === 'needs_review' || status === 'skipped' || status === 'unsupported' || status === 'failed') {
    return status
  }
  throw new Error(`Drawing run status '${status}' is not terminal`)
}

function scopeEntity(scope: DrawingScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}

function scopeWhere(scope: DrawingScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}

function requireId(value: string | undefined, label: string) {
  if (!value) throw new Error(`${label} id is missing`)
  return value
}
