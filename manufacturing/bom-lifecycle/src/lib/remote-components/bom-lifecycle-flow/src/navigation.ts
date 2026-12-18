import { WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import type { JsonObject } from './bridge'
import type { FlowProjection, FlowNode } from './model'

export const SUPER_BOM_VIEW_KEY = 'bom_lifecycle_super_bom' as const
export const PBOM_LIBRARY_VIEW_KEY = 'bom_lifecycle_pbom_library' as const

export type NextFlowStepResolution =
  | { state: 'ready'; node: FlowNode }
  | { state: 'current_incomplete' | 'route_pending' | 'flow_complete' | 'current_missing' }

/**
 * Resolves navigation from the authorized Flow Projection only. This deliberately
 * performs no action: it follows the route already selected by the backend and
 * returns the next governed task that the shell may open.
 */
export function resolveNextFlowStep(flow: FlowProjection, currentNodeKey: string): NextFlowStepResolution {
  const current = flow.nodes.find((node) => node.id === currentNodeKey)
  if (!current) return { state: 'current_missing' }
  if (current.status !== 'completed') return { state: 'current_incomplete' }

  const visited = new Set<string>([current.id])
  let cursor = current
  while (true) {
    const outgoing = flow.edges.filter((edge) => edge.from === cursor.id)
    const traversable = outgoing.filter((edge) => edge.routeState === 'unconditional' || edge.routeState === 'selected')
    if (!traversable.length) {
      return outgoing.some((edge) => edge.routeState === 'candidate')
        ? { state: 'route_pending' }
        : { state: 'flow_complete' }
    }

    const target = traversable
      .map((edge) => flow.nodes.find((node) => node.id === edge.to))
      .find((node): node is FlowNode => Boolean(node))
    if (!target || visited.has(target.id)) return { state: 'route_pending' }
    visited.add(target.id)

    if (target.kind === 'terminal') return { state: 'flow_complete' }
    if (target.kind !== 'router') return { state: 'ready', node: target }
    if (target.status !== 'completed') return { state: 'route_pending' }
    cursor = target
  }
}

export function agentExecutionNavigation(execution: JsonObject): {
  commandKey: typeof WORKBENCH_NAVIGATION_OPEN_COMMAND
  payload: JsonObject
} {
  const conversationId = readString(execution['conversationId'])
  if (!conversationId) throw new Error('assistant_conversation_id_required')
  const threadId = readString(execution['threadId'])
  const executionId = readString(execution['executionId'])
  return {
    commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
    payload: {
      target: 'assistant.conversation',
      conversationId,
      ...(threadId ? { threadId } : {}),
      ...(executionId ? { executionId } : {})
    }
  }
}

export function autoOpenAgentExecutionNavigation(
  execution: JsonObject,
  pendingRequestId: string
): ReturnType<typeof agentExecutionNavigation> | undefined {
  const requestId = pendingRequestId.trim()
  if (!requestId || readString(execution['requestId']) !== requestId) return undefined
  if (!readString(execution['conversationId'])) return undefined
  return agentExecutionNavigation(execution)
}

export function evidenceAgentExecutionNavigation(
  evidence: JsonObject
): ReturnType<typeof agentExecutionNavigation> {
  const context = readObject(evidence['agentContext'])
  if (!context) throw new Error('evidence_agent_context_required')
  return agentExecutionNavigation(context)
}

export function knowledgeEvidenceNavigation(evidence: JsonObject): {
  commandKey: typeof WORKBENCH_NAVIGATION_OPEN_COMMAND
  payload: JsonObject
} {
  const knowledgebaseId = readString(evidence['knowledgebaseId'])
  const documentId = readString(evidence['knowledgeDocumentId']) || readString(evidence['documentId'])
  if (!knowledgebaseId) throw new Error('knowledgebase_id_required')
  if (!documentId) throw new Error('knowledge_document_id_required')
  const chunkId = readString(evidence['chunkId'])
  const page = positiveInteger(evidence['page'])
  const sourceBlockIds = readStringArray(evidence['sourceBlockIds'])
  const evidenceText = readString(evidence['evidenceText'])
  return {
    commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
    payload: {
      target: 'knowledgebase.documents',
      knowledgebaseId,
      documentId,
      ...(chunkId ? { chunkId } : {}),
      ...(page ? { page } : {}),
      ...(sourceBlockIds.length ? { sourceBlockIds } : {}),
      ...(evidenceText ? { evidenceText } : {})
    }
  }
}

export function superBomVersionNavigation(versionId: string): {
  commandKey: typeof WORKBENCH_NAVIGATION_OPEN_COMMAND
  payload: JsonObject
} {
  const selectionId = versionId.trim()
  if (!selectionId) throw new Error('super_bom_version_id_required')
  return {
    commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
    payload: {
      target: 'workbench.view',
      viewKey: SUPER_BOM_VIEW_KEY,
      selectionId
    }
  }
}

/** Opens the governed PBOM Library at the exact selected PBOM root. */
export interface PbomReturnTarget { viewKey: string; caseId: string; productLineId: string; candidateId: string }

export function pbomReturnNavigation(target: PbomReturnTarget) {
  return { commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND, payload: {
    target: 'workbench.view', viewKey: target.viewKey, selectionId: target.caseId,
    parameters: { productLineId: target.productLineId, tab: 'matching', matchingCandidateId: target.candidateId }
  } }
}

export function pbomRootNavigation(rootId: string, tab?: 'features' | 'structure', returnTo?: PbomReturnTarget): {
  commandKey: typeof WORKBENCH_NAVIGATION_OPEN_COMMAND
  payload: JsonObject
} {
  const selectionId = rootId.trim()
  if (!selectionId) throw new Error('pbom_root_id_required')
  return {
    commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
    payload: {
      target: 'workbench.view',
      viewKey: PBOM_LIBRARY_VIEW_KEY,
      selectionId,
      ...(tab || returnTo ? { parameters: { section: 'library', tab: tab ?? 'features', ...(returnTo ? {
        returnViewKey: returnTo.viewKey, returnCaseId: returnTo.caseId,
        returnProductLineId: returnTo.productLineId, returnCandidateId: returnTo.candidateId
      } : {}) } } : {})
    }
  }
}

function readString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : ''
}

function readObject(value: unknown): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined
}

function readStringArray(value: unknown) {
  return Array.isArray(value) ? value.map(readString).filter(Boolean).slice(0, 20) : []
}

function positiveInteger(value: unknown) {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  return Number.isInteger(number) && number > 0 ? number : 0
}
