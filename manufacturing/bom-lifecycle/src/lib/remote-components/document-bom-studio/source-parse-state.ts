const parsingStatuses = ['registered', 'recognizing', 'processing']
export type SourceParseState = 'parsing' | 'failed' | 'ready'

export function sourceFailureReason(message?: string): string {
  return message?.trim() || '未返回具体失败原因，请查看知识库处理记录。'
}

/**
 * Live source entity status → preview availability. Parsing sources must not
 * request the original file: the Case row has no adopted snapshot yet and the
 * platform document is still being processed, so the preview shows an
 * in-progress state and re-renders from the studio polling instead.
 */
export function sourceParseState(status?: string): SourceParseState {
  if (status === 'failed') return 'failed'
  if (status && parsingStatuses.includes(status)) return 'parsing'
  return 'ready'
}
