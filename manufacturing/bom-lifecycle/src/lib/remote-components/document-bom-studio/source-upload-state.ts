export function sourceUploadReadiness(sources: readonly { status: string }[]) {
  const ready = sources.filter(source => ['recognized', 'reviewed'].includes(source.status)).length
  const failed = sources.filter(source => source.status === 'failed').length
  const processing = sources.filter(source => ['registered', 'recognizing', 'processing'].includes(source.status)).length
  return { total: sources.length, ready, failed, processing, unknown: sources.length - ready - failed - processing, canContinue: sources.length > 0 && ready === sources.length }
}

/** Summarize only recognizable provider errors; the original message remains available in details. */
export function sourceUploadFailureSummary(message?: string) {
  if (!message?.trim()) return { zh_Hans: '文件处理失败，服务未返回具体原因。请查看知识库处理记录。', en_US: 'File processing failed without a reason. Check the knowledge document processing record.' }
  if (/unsupported model|model[_ ]not[_ ]found|model.*does not exist/i.test(message)) {
    return /embedding/i.test(message)
      ? { zh_Hans: '当前配置的向量模型不可用，请检查模型配置后重试。', en_US: 'The configured embedding model is unavailable. Check the model settings before retrying.' }
      : { zh_Hans: '当前配置的模型不可用，请检查模型配置后重试。', en_US: 'The configured model is unavailable. Check the model settings before retrying.' }
  }
  if (/\b401\b|unauthori[sz]ed|invalid api.?key/i.test(message)) return { zh_Hans: '处理服务认证失败，请检查服务连接或密钥后重试。', en_US: 'Service authentication failed. Check the connection or API key before retrying.' }
  if (/timed?\s*out|timeout|ETIMEDOUT/i.test(message)) return { zh_Hans: '文件处理请求超时，可以重试；持续失败时请检查服务状态。', en_US: 'File processing timed out. Retry, or check the service if it keeps failing.' }
  return { zh_Hans: '文件处理失败，请查看技术详情确认原因，再重试或删除此来源。', en_US: 'File processing failed. Check the technical details before retrying or removing this source.' }
}
