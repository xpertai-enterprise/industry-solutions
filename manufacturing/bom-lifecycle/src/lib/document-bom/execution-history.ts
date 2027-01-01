import { PRODUCT_ANALYSIS_WORKFLOW_KEY, SOURCE_SCAN_WORKFLOW_KEY } from './workflow-keys'
import { z } from 'zod/v3'
import { text, type DocumentBomBlueprint, type DocumentBomTab, type StudioText } from './contracts'

export const studioExecutionSchema = z.object({
  id: z.string(), productLineId: z.string().nullable(), operationId: z.string().nullable(), nodeKey: z.string(),
  status: z.enum(['queued', 'running', 'succeeded', 'failed', 'interrupted', 'unknown']),
  businessStatus: z.enum(['incomplete', 'partial']).optional(), workflowKey: z.string().optional(),
  errorMessage: z.string().nullable(), executionId: z.string().nullable(), conversationId: z.string().nullable(),
  threadId: z.string().nullable(), executorAssistantTemplateKey: z.string().nullable(),
  createdAt: z.string(), updatedAt: z.string(), completedAt: z.string().nullable()
})
export type StudioExecution = z.infer<typeof studioExecutionSchema>
export interface StudioExecutionEntry { execution: StudioExecution; title: StudioText; sequence: number }

/** Input is already Case-scoped by the provider. Product tasks must have an exact product identity. */
export function selectStudioExecutions(executions: readonly StudioExecution[], blueprint: DocumentBomBlueprint, tab: DocumentBomTab, productLineId?: string): StudioExecutionEntry[] {
  const tasks = new Map(blueprint.tasks.map((task) => [task.nodeKey, task]))
  const selected = executions.filter((execution) => {
    const task = tasks.get(execution.nodeKey)
    if (task?.scope === 'case') {
      if (execution.productLineId !== null) return false
    } else if (!productLineId || execution.productLineId !== productLineId) return false
    return tab === 'history' || task?.tab === tab || (tab === 'features' && ['product-feature-conflict', 'product-feature-investigation', 'feature-model-draft'].includes(execution.nodeKey))
  }).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  const sequences = new Map<string, number>()
  return selected.map((execution) => {
    const key = execution.workflowKey ?? execution.nodeKey
    const sequence = (sequences.get(key) ?? 0) + 1
    sequences.set(key, sequence)
    return { execution, sequence, title: execution.workflowKey === PRODUCT_ANALYSIS_WORKFLOW_KEY ? text('产品要求分析', 'Product requirement analysis') : execution.workflowKey === SOURCE_SCAN_WORKFLOW_KEY ? text('资料要求扫描', 'Source requirement scan') : tasks.get(execution.nodeKey)?.title ?? (execution.nodeKey === 'product-feature-investigation' ? text('单特征专项调查', 'Feature investigation') : execution.nodeKey === 'product-feature-conflict' ? text('冲突专项分析', 'Conflict analysis') : execution.nodeKey === 'feature-model-draft' ? text('进化草稿准备', 'Evolution draft preparation') : text('Assistant', 'Assistant')) }
  })
}

/** Display only. A later decision never rewrites the attempt or a real execution failure. */
export function resolvedFeatureAttempt(item: StudioExecution, current?: {
  id: string; extractionComplete: boolean; featuresConfirmedAt?: string
  featureReviews: readonly { current: boolean; reviewedAt: string }[]
}) {
  if (!current?.extractionComplete || item.productLineId !== current.id || item.nodeKey !== 'product-features' ||
      item.status !== 'succeeded' || !item.businessStatus || !item.completedAt) return false
  const ended = Date.parse(item.completedAt)
  return Boolean(current.featuresConfirmedAt && Date.parse(current.featuresConfirmedAt) > ended) ||
    current.featureReviews.some(r => r.current && Date.parse(r.reviewedAt) > ended)
}
