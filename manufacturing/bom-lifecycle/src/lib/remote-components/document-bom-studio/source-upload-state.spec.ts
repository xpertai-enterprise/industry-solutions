import { sourceUploadReadiness, sourceUploadFailureSummary } from './source-upload-state'

describe('source upload readiness', () => {
  it('requires at least one source and accepts only readable sources', () => {
    expect(sourceUploadReadiness([]).canContinue).toBe(false)
    expect(sourceUploadReadiness([{ status: 'recognized' }, { status: 'reviewed' }])).toMatchObject({ total: 2, ready: 2, canContinue: true })
    for (const status of ['failed', 'registered', 'recognizing', 'processing', 'unknown', '']) {
      expect(sourceUploadReadiness([{ status: 'recognized' }, { status }]).canContinue).toBe(false)
    }
  })
  it('separates failures, processing, and unconfirmed states', () => {
    expect(sourceUploadReadiness(['recognized', 'failed', 'processing', 'registered', 'unknown'].map(status => ({ status })))).toEqual({ total: 5, ready: 1, failed: 1, processing: 2, unknown: 1, canContinue: false })
  })
})

describe('source failure explanation', () => {
  it('explains an unsupported embedding model without blaming the file parser', () => {
    const summary = sourceUploadFailureSummary('404 Unsupported model `multimodal-embedding-v1` for OpenAI compatibility mode.').zh_Hans
    expect(summary).toContain('向量模型')
    expect(summary).toContain('配置')
  })
  it('distinguishes an unavailable model from a timeout', () => {
    expect(sourceUploadFailureSummary('404 Unsupported model `auto-model`').zh_Hans).not.toContain('向量')
    expect(sourceUploadFailureSummary('ETIMEDOUT').zh_Hans).toContain('超时')
  })
  it('does not invent a cause for unrecognized or absent failures', () => {
    expect(sourceUploadFailureSummary('Unexpected automotive document response').zh_Hans).toContain('技术详情')
    expect(sourceUploadFailureSummary().zh_Hans).toContain('未返回具体原因')
  })
})
