jest.mock('@xpert-ai/plugin-sdk', () => ({
  WorkspaceFilesRuntimeCapability: 'files',
  KnowledgebaseDocumentsRuntimeCapability: 'documents'
}))
import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { processingOptions, resolveSources, restartWithOcr } from './source'
import type { ImportSource } from './contracts'
function runtime() {
  const files = {
    readRuntimeBuffer: jest.fn(async ({ path }: { path: string }) => ({
      name: path,
      buffer: Buffer.from('neutral automotive fixture'),
      size: 26
    }))
  }
  const documents = {
    getProcessingOptions: jest.fn(async (input: { processor?: string }) => ({
      processor: input.processor ?? 'default',
      defaultProcessor: 'default',
      providers: [{ name: 'default' }, { name: 'baidu-document', integrationProvider: 'baidu-ocr' }],
      integrations: [],
      integrationRequired: input.processor === 'baidu-document',
      selectedIntegrationId: input.processor === 'baidu-document' ? 'ocr-connection' : undefined,
      parserConfig: { transformerType: input.processor ?? 'default' }
    })),
    reprocessDocuments: jest.fn(async () => ({ documents: [] }))
  }
  const context = {
    runtime: { capabilities: { get: (key: string) => (key === 'files' ? files : documents) } }
  } as unknown as IAgentMiddlewareContext
  return { context, files, documents }
}
describe('PBOM chat sources and parser selection', () => {
  it.each(['automotive.pdf', 'automotive.docx', 'automotive.xlsx', 'automotive.png', 'automotive.jpg'])(
    'uses scoped Workspace Files for %s',
    async (path) => {
      const r = runtime()
      const sources = await resolveSources(r.context, [{ path }])
      expect(r.files.readRuntimeBuffer).toHaveBeenCalledWith({ path })
      expect(sources[0].name).toBe(path)
      expect(sources[0].hash).toHaveLength(64)
    }
  )
  it('propagates host scope refusal and rejects CAD or empty sources', async () => {
    const r = runtime()
    r.files.readRuntimeBuffer.mockRejectedValueOnce(new Error('Foreign workspace denied'))
    await expect(resolveSources(r.context, [{ path: 'foreign.pdf' }])).rejects.toThrow('Foreign workspace')
    await expect(resolveSources(r.context, [{ path: 'automotive.dwg' }])).rejects.toThrow('仅支持')
    r.files.readRuntimeBuffer.mockResolvedValueOnce({ name: 'empty.pdf', buffer: Buffer.alloc(0), size: 0 })
    await expect(resolveSources(r.context, [{ path: 'empty.pdf' }])).rejects.toThrow('非空')
  })
  it('selects the discovered OCR provider and connection instead of guessing a name', async () => {
    const r = runtime()
    const selected = await processingOptions(r.context, 'source-kb', { name: 'scan.pdf', processor: 'baidu_ocr' })
    expect(selected.processor).toBe('baidu-document')
    expect(selected.selectedIntegrationId).toBe('ocr-connection')
    await expect(
      processingOptions(r.context, 'source-kb', { name: 'scan.pdf', processor: 'unknown-parser' })
    ).rejects.toThrow('default、baidu-document')
  })
  it('uses a registered OCR engine when multiple Baidu engines are available', async () => {
    const r = runtime()
    r.documents.getProcessingOptions.mockImplementation(async (input) => ({
      processor: input.processor ?? 'default',
      defaultProcessor: 'default',
      providers: [
        { name: 'default' },
        { name: 'baidu-paddleocr-vl', integrationProvider: 'baidu-ocr' },
        { name: 'baidu-unlimited-ocr', integrationProvider: 'baidu-ocr' }
      ],
      integrations: [],
      integrationRequired: input.processor !== 'default',
      selectedIntegrationId: 'ocr-connection',
      parserConfig: { transformerType: input.processor ?? 'default' }
    }))
    expect((await processingOptions(r.context, 'source-kb', { name: 'motor.png' }, true)).processor).toBe(
      'baidu-paddleocr-vl'
    )
  })
  it('reprocesses the same empty document once and never changes a snapshot already read', async () => {
    const r = runtime()
    const source: ImportSource = {
      id: 'source',
      name: 'scan.pdf',
      path: 'scan.pdf',
      hash: 'hash',
      documentId: 'doc',
      chunks: [],
      readChunks: []
    }
    expect(await restartWithOcr(r.context, 'source-kb', source)).toBe(true)
    expect(r.documents.reprocessDocuments).toHaveBeenCalledWith(expect.objectContaining({ documentIds: ['doc'] }))
    expect(await restartWithOcr(r.context, 'source-kb', source)).toBe(false)
    expect(await restartWithOcr(r.context, 'source-kb', { ...source, ocrAttempted: false, readChunks: ['read'] })).toBe(
      false
    )
  })
})
