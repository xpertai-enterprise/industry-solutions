import { text } from '../contracts'
import type { StudioExecution, StudioExecutionEntry } from '../execution-history'
import type { StudioEvolution } from './ui-contracts'

export type StudioFeatureRequest = StudioEvolution['requests'][number]

/** All attempts for this exact product and requirement, including attempts that produced no candidate. */
export function featurePreparationHistory(executions: readonly StudioExecution[], productLineId: string, gapId: string): StudioExecutionEntry[] {
  return executions.filter(item => item.nodeKey === 'feature-model-draft' && item.productLineId === productLineId && item.operationId === gapId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((execution, index) => ({ execution, sequence: index + 1, title: text('进化草稿准备', 'Evolution draft preparation') }))
}

export function featureTestHistory(requests: readonly StudioFeatureRequest[], productLineId: string, gapId: string): StudioFeatureRequest[] {
  return requests.filter(item => item.productLineId === productLineId && item.gapId === gapId)
    .sort((a, b) => a.attempt - b.attempt || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

/** Provider preparations open their persisted proposal, not an Assistant conversation. */
export function featureProposalPreparationPresentation(request: StudioFeatureRequest): { status: StudioExecution['status']; label: ReturnType<typeof text> } {
  if (request.candidate) return { status: 'succeeded', label: text('候选已生成', 'Candidate generated') }
  if (request.status === 'failed' || request.failureReasons.length) return { status: 'failed', label: text('建议提交或候选生成失败', 'Proposal submission or generation failed') }
  if (request.status === 'preparing') return { status: 'running', label: text('候选生成中', 'Generating candidate') }
  if (request.status === 'pending') return { status: 'queued', label: text('建议已保存，等待生成', 'Proposal saved; awaiting generation') }
  return { status: 'unknown', label: text('尚未生成候选', 'No candidate generated') }
}

/** A completed Agent or a published/withdrawn request is not an automatic test result. */
export function featureTestPresentation(request: StudioFeatureRequest): { status: StudioExecution['status']; label: ReturnType<typeof text> } {
  if (request.evaluation) {
    if (!request.evaluation.passed) return { status: 'failed', label: text('测试未通过', 'Tests failed') }
    if (request.status === 'failed' || request.failureReasons.length) return { status: 'failed', label: text('测试已完成，后续检查失败', 'Tests completed; subsequent checks failed') }
    if (request.status === 'stale') return { status: 'unknown', label: text('测试记录已过期', 'Test results are stale') }
    return { status: 'succeeded', label: text('测试通过', 'Tests passed') }
  }
  if (request.status === 'failed' || request.status === 'test_failed' || request.failureReasons.length) return { status: 'failed', label: text('草稿校验失败，尚无测试结果', 'Draft validation failed; no test result') }
  if (request.status === 'testing') return { status: 'running', label: text('自动测试中', 'Tests running') }
  if (['pending', 'preparing', 'drafted'].includes(request.status)) return { status: 'queued', label: text('等待草稿准备与校验', 'Waiting for draft preparation and validation') }
  return { status: 'unknown', label: text('尚无测试结果', 'No test result') }
}
