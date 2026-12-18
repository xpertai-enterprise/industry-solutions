import { toKnowledgeDocumentReference } from './knowledge-document-reference'

describe('KnowledgeDocument bounded projection', () => {
  it('keeps trace identifiers and processing metadata without leaking file locations or provider payloads', () => {
    const result = toKnowledgeDocumentReference({
      id: 'doc-case-001',
      name: 'SLN-2725-0000-65-D-0025.pdf',
      knowledgebaseId: 'kb-1',
      status: 'finish',
      progress: 100,
      filePath: '/private/storage/contract.pdf',
      fileUrl: 'https://private.example/contract.pdf',
      metadata: {
        sourceHash: 'sha256-source',
        ocrProvider: 'baidu_ocr',
        providerNativePayload: { secret: 'must-not-cross-boundary' },
        transformSnapshot: { transformFingerprint: 'tfp-123', chunkCount: 48 }
      }
    })

    expect(result).toEqual({
      knowledgebaseId: 'kb-1',
      knowledgeDocumentId: 'doc-case-001',
      name: 'SLN-2725-0000-65-D-0025.pdf',
      platformStatus: 'finish',
      status: 'recognized',
      processingProgress: 100,
      processMessage: undefined,
      processorType: undefined,
      processorLabel: undefined,
      snapshotRevision: 'tfp-123',
      chunkCount: 48,
      contentHash: 'sha256-source',
      recognitionProvider: 'baidu_ocr'
    })
    expect(result).not.toHaveProperty('filePath')
    expect(result).not.toHaveProperty('fileUrl')
    expect(result).not.toHaveProperty('providerNativePayload')
  })

  it.each([
    ['waiting', 'processing'], ['embedding', 'processing'], ['finish', 'recognized'], ['error', 'failed'], ['cancel', 'failed']
  ])('maps platform status %s to bounded status %s', (platformStatus, status) => {
    expect(toKnowledgeDocumentReference({ id: 'doc-1', name: 'demo.pdf', knowledgebaseId: 'kb-1', status: platformStatus }).status)
      .toBe(status)
  })

  it('projects the current processor provider from the platform record or safe BOM metadata', () => {
    expect(toKnowledgeDocumentReference({
      id: 'doc-platform-provider',
      name: 'contract.pdf',
      knowledgebaseId: 'kb-1',
      processorType: 'baidu-paddleocr-vl'
    }).processorType).toBe('baidu-paddleocr-vl')

    expect(toKnowledgeDocumentReference({
      id: 'doc-metadata-provider',
      name: 'agreement.pdf',
      knowledgebaseId: 'kb-1',
      metadata: { processor_provider: 'baidu-unlimited-ocr' }
    }).processorType).toBe('baidu-unlimited-ocr')
  })
})
