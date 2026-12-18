import { sourceFailureReason, sourceParseState } from './source-parse-state'

describe('source preview parse state', () => {
  it('treats registration and recognition as an in-progress parse', () => {
    expect(sourceParseState('registered')).toBe('parsing')
    expect(sourceParseState('recognizing')).toBe('parsing')
    expect(sourceParseState('processing')).toBe('parsing')
  })
  it('surfaces a parse failure instead of a preview error', () => {
    expect(sourceParseState('failed')).toBe('failed')
  })
  it('shows the provider failure reason and a useful fallback when none is returned', () => {
    expect(sourceFailureReason('  404 Unsupported embedding model\nCheck the model configuration.  ')).toBe('404 Unsupported embedding model\nCheck the model configuration.')
    expect(sourceFailureReason()).toBe('未返回具体失败原因，请查看知识库处理记录。')
    expect(sourceFailureReason('   ')).toBe(sourceFailureReason())
  })
  it('keeps recognized, reviewed and unknown statuses previewable', () => {
    expect(sourceParseState('recognized')).toBe('ready')
    expect(sourceParseState('reviewed')).toBe('ready')
    expect(sourceParseState('')).toBe('ready')
    expect(sourceParseState(undefined)).toBe('ready')
  })
})
