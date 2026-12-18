import type { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { bomExecutionError } from '../../integration/project-pipeline/bom-native-dispatch-receipt'

export function documentExecutionView(item: LifecycleAgentExecutionEntity) {
  return { id: item.id, productLineId: item.productLineId ?? null, operationId: item.operationId ?? null, nodeKey: item.nodeKey ?? '', status: item.status,
    workflowKey: item.executionProfileKey ?? undefined,
    businessStatus: item.status === 'succeeded' && item.errorMessage?.startsWith('source_scan_partial') ? 'partial' as const : item.errorMessage?.startsWith('feature_extraction_incomplete') ? 'incomplete' as const : undefined,
    errorMessage: bomExecutionError(item), executionId: item.executionId ?? null, conversationId: item.conversationId ?? null, threadId: item.threadId ?? null,
    executorAssistantTemplateKey: item.executorAssistantTemplateKey ?? null,
    createdAt: item.createdAt.toISOString(), updatedAt: item.updatedAt.toISOString(), completedAt: item.completedAt?.toISOString() ?? null }
}
