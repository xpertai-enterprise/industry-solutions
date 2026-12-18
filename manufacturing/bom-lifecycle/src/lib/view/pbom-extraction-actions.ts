import type { PbomExtractionTasksService } from '../application/capabilities/master-data/pbom-extraction-tasks.service'
import { AssistantTaskRuntimeCapability, type AgentMiddlewareRuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import type { PbomLibraryService } from '../application/capabilities/master-data/pbom-library.service'
import { startPbomExtractionSchema } from '../application/capabilities/master-data/pbom-extraction'
import { scopeFromContext, success } from './master-data-view.helpers'

export async function startExtraction(library: PbomLibraryService, capabilities: AgentMiddlewareRuntimeCapabilityRegistry | undefined, context: XpertResolvedViewHostContext, input: unknown, tasks?: PbomExtractionTasksService) {
  if (!tasks || !capabilities?.get(AssistantTaskRuntimeCapability)) throw new Error('当前平台未提供分批 Agent 任务能力')
  const { run, created } = await tasks.start(scopeFromContext(context), startPbomExtractionSchema.parse(input))
  return { ...success(created ? '已创建分批提取任务' : '提取任务已存在', { run }), refresh: false }
}

export async function extractionStatus(library: PbomLibraryService, capabilities: AgentMiddlewareRuntimeCapabilityRegistry | undefined, context: XpertResolvedViewHostContext, runId: string) {
  const scope = scopeFromContext(context)
  let run = await library.extractionRun(scope, runId)
  if (run.batchVersion === 1) return { ...run, batches: await library.extractionBatchProgress(scope, run.id) }
  if (['queued', 'running'].includes(run.status) || ['queued', 'running', 'unknown'].includes(run.task?.status ?? '')) {
    const api = capabilities?.get(AssistantTaskRuntimeCapability)
    const task = await api?.getTaskStatus?.({ ...run.task, xpertId: run.xpertId, clientMessageId: `pbom-extraction:${run.id}` })
    if (task) run = await library.updateExtractionTask(scope, run.id, task)
    else if (Date.now() - run.createdAt.getTime() > 30 * 60 * 1000) run = await library.updateExtractionTask(scope, run.id, { status: 'failed', errorMessage: '30 分钟内未找到任务执行记录，请检查 Agent 配置后重试' })
  }
  return run
}
