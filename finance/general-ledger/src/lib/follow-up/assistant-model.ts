import type { AgentMiddlewareAssistantTaskResult, ProjectTaskProjection } from '@xpert-ai/plugin-sdk'
import type { FollowUpCard } from '../../domain/follow-up-view.js'

/** Reserved before dispatch. The same execution identity is inspected after an uncertain send. */
export interface AssistantRun {
  key: string
  role: FollowUpCard['role']
  xpertId: string
  appointmentId: string
  publishedVersion: string
  agentKey: string
  actor: string
  operationId: string
  roundId: string
  executionId: string
  conversationId: string
  threadId?: string
  startedAt: string
  completedAt?: string
  status: AgentMiddlewareAssistantTaskResult['status']
  /** Only a matching host receipt or authenticated tool execution establishes that an attempt exists. */
  observed?: boolean
  readBasis?: string
  /** Only digests of the fields seen on an authorized read, never their original content. */
  comparison?: { revision: number; lines: string; amounts: string; auxiliary: string; evidence: string }
  submittedAt?: string
  submissionDigest?: string
  sources?: string[]
  advice?: string
  escalationRequested?: boolean
}

export function assistantText(run?: AssistantRun | null) {
  return run?.submittedAt ? run.advice : undefined
}

export function assistantStatus(run?: AssistantRun | null): 'waiting' | 'submitted' | 'failed' | 'running' | 'unknown' {
  if (!run) return 'waiting'
  if (run.submittedAt) return 'submitted'
  if (run.status === 'unknown') return 'unknown'
  if (run.status === 'queued' || run.status === 'running') return 'running'
  // Successful execution with no accepted follow-up remains an unavailable opinion.
  return 'failed'
}

export function assistantExecutions(
  runs: readonly (AssistantRun | null | undefined)[]
): ProjectTaskProjection['executions'] {
  const attempts: ProjectTaskProjection['executions'] = []
  const seen = new Set<string>()
  for (const r of runs) {
    if (!r?.observed || r.status === 'unknown' || seen.has(r.executionId)) continue
    seen.add(r.executionId)
    attempts.push({
      key: r.operationId,
      attempt: attempts.length + 1,
      agentExecutionId: r.executionId,
      conversationId: r.conversationId,
      threadId: r.threadId,
      xpertId: r.xpertId,
      agentKey: r.agentKey,
      // Keep the Project Task open during a pause. Never mark a receipt as business completion.
      status: r.status === 'interrupted' ? 'running' : r.status,
      startedAt: r.startedAt,
      completedAt: r.completedAt
    })
  }
  return attempts
}

/** Transport acknowledgement is independent of any concurrently submitted business evidence. */
export function observeRun(
  r: AssistantRun,
  response: AgentMiddlewareAssistantTaskResult | null,
  now: string
): AssistantRun {
  if (r.completedAt) return r
  if (
    !response ||
    response.executionId !== r.executionId ||
    response.conversationId !== r.conversationId ||
    (response.executorXpertId && response.executorXpertId !== r.xpertId) ||
    (response.executorPublishedVersion && response.executorPublishedVersion !== r.publishedVersion) ||
    (response.executorAgentKey && response.executorAgentKey !== r.agentKey) ||
    (r.threadId && response.threadId && response.threadId !== r.threadId)
  ) {
    return { ...r, status: 'unknown' }
  }
  const status = response.status
  return {
    ...r,
    status,
    observed: r.observed || status !== 'unknown',
    threadId: response.threadId ?? r.threadId,
    completedAt: status === 'failed' || status === 'succeeded' ? now : undefined
  }
}
