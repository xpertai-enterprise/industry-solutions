import type { AgentMiddlewareAssistantTaskApi, AgentMiddlewareAssistantTaskInput } from '@xpert-ai/plugin-sdk'
import type { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { documentExecutionView } from './execution-view'

/** The caller has already persisted the queued intent. An ambiguous dispatch is never retried blindly. */
export async function dispatchDocumentExecution(
  repository: { save(entity: LifecycleAgentExecutionEntity): Promise<LifecycleAgentExecutionEntity> },
  api: Pick<AgentMiddlewareAssistantTaskApi, 'startTask'>,
  execution: LifecycleAgentExecutionEntity,
  input: AgentMiddlewareAssistantTaskInput
) {
  try {
    const task = await api.startTask(input)
    Object.assign(execution, { taskId: task.taskId, executionId: task.executionId ?? execution.executionId, threadId: task.threadId, conversationId: task.conversationId ?? execution.conversationId,
      executorXpertId: task.executorXpertId ?? input.xpertId, executorAssistantTemplateKey: task.executorAssistantTemplateKey,
      executorPublishedVersion: task.executorPublishedVersion, status: task.status, errorMessage: task.errorMessage ?? null })
    if (!['queued', 'running', 'unknown'].includes(task.status)) execution.completedAt = new Date()
  } catch (error) {
    execution.status = 'unknown'
    execution.errorMessage = error instanceof Error ? error.message : 'Assistant task dispatch could not be confirmed'
  }
  return documentExecutionView(await repository.save(execution))
}
