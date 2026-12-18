import type { JsonObject } from '../../bridge'
import type { FlowNode } from '../../model'

export type NoticePreparationFailure = {
  code: string
  state: 'blocked' | 'unavailable'
}

/**
 * Reads the current automatic-preparation action contract. A dispatch failure
 * is an unsuccessful action with a governed `blocked` receipt; the nested
 * execution reason remains a final audit fallback for the diagnostic code.
 */
export function noticePreparationFailureFromAction(result: JsonObject): NoticePreparationFailure | undefined {
  const data = objectValue(result['data'])
  const execution = objectValue(data?.['execution'])
  if (result['success'] !== false || stringValue(data?.['disposition']) !== 'blocked') return undefined

  const code = stringValue(data?.['errorCode'])
    || stringValue(data?.['reason'])
    || stringValue(execution?.['reason'])
  return { code: code || 'preparation_blocked', state: 'blocked' }
}

/** Surfaces a known runtime-binding problem before an automatic ensure call finishes. */
export function noticePreparationFailureFromNode(node: FlowNode | undefined): NoticePreparationFailure | undefined {
  if (!node || node.runtimeBinding !== 'unavailable') return undefined
  return {
    code: node.executionUnavailableReason || 'assistant_binding_missing',
    state: 'unavailable'
  }
}

function objectValue(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
