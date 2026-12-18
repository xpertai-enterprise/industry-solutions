import { createHash, randomUUID } from 'node:crypto'
import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { KnowledgebaseDocumentsRuntimeCapability, WorkspaceFilesRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { sourceParserConfig } from '../../../../document-bom/runtime/source-processing'
import type { ImportSource } from './contracts'
export const digest = (value: object | string) =>
  createHash('sha256')
    .update(typeof value === 'string' ? value : JSON.stringify(value))
    .digest('hex')
export function documentApi(context: IAgentMiddlewareContext) {
  const api = context.runtime?.capabilities?.get(KnowledgebaseDocumentsRuntimeCapability)
  if (!api) throw new Error('平台文档解析能力不可用')
  return api
}
export async function resolveSources(
  context: IAgentMiddlewareContext,
  files: Array<{ path: string; processor?: string; transformerIntegration?: string }>
) {
  const api = context.runtime?.capabilities?.get(WorkspaceFilesRuntimeCapability)
  if (!api) throw new Error('聊天附件读取能力不可用')
  const sources: ImportSource[] = []
  for (const file of files) {
    const result = await api.readRuntimeBuffer({ path: file.path })
    if (!result.buffer.length || result.buffer.length > 100 * 1024 * 1024)
      throw new Error('附件必须非空且不超过 100 MB')
    if (!/\.(pdf|docx?|xlsx?|png|jpe?g|webp|gif)$/i.test(result.name))
      throw new Error('仅支持 PDF、Word、Excel 和图片附件')
    const hash = createHash('sha256').update(result.buffer).digest('hex')
    if (sources.some((s) => s.hash === hash)) continue
    sources.push({
      id: randomUUID(),
      name: result.name,
      path: file.path,
      hash,
      processor: file.processor,
      transformerIntegration: file.transformerIntegration,
      readChunks: [],
      chunks: []
    })
  }
  return sources
}
export async function uploadSource(context: IAgentMiddlewareContext, knowledgebaseId: string, source: ImportSource) {
  const files = context.runtime?.capabilities?.get(WorkspaceFilesRuntimeCapability)
  if (!files) throw new Error('聊天附件读取能力不可用')
  const file = await files.readRuntimeBuffer({ path: source.path })
  if (createHash('sha256').update(file.buffer).digest('hex') !== source.hash)
    throw new Error('聊天附件已变化，请创建新导入任务')
  const api = documentApi(context),
    options = await processingOptions(context, knowledgebaseId, source, /\.(png|jpe?g|webp|gif)$/i.test(source.name))
  source.processor = options.processor
  source.transformerIntegration = options.selectedIntegrationId
  if (options.integrationRequired && !options.selectedIntegrationId) throw new Error('文档解析所需的 OCR 集成未配置')
  const folder = await api.createFolder({ knowledgebaseId, name: 'PBOM 文档导入' })
  const uploaded = await api.uploadFile({
    knowledgebaseId,
    parentId: folder.folder.id,
    file: { buffer: file.buffer, originalname: source.name, mimetype: file.mimeType, size: file.size }
  })
  const created = await api.createDocuments({
    knowledgebaseId,
    documents: [
      {
        id: source.id,
        name: source.name,
        filePath: uploaded.filePath,
        fileUrl: uploaded.fileUrl,
        mimeType: uploaded.mimeType,
        size: uploaded.size,
        parentId: folder.folder.id,
        parserConfig: sourceParserConfig(options),
        metadata: { pbom_import_source: true, source_hash: source.hash }
      }
    ],
    process: true
  })
  if (!created.documents[0]) throw new Error('文档创建失败')
  source.documentId = created.documents[0].id
  source.error = undefined
}

export async function processingOptions(
  context: IAgentMiddlewareContext,
  knowledgebaseId: string,
  source: Pick<ImportSource, 'name' | 'processor' | 'transformerIntegration'>,
  preferOcr = false
) {
  const api = documentApi(context),
    defaults = await api.getProcessingOptions({ knowledgebaseId, fileName: source.name })
  const ocr = defaults.providers.filter((p) => p.integrationProvider === 'baidu-ocr')
  const preferredOcr =
    ocr.find((p) => p.name === defaults.processor) ??
    ocr.find((p) => p.name === 'baidu-paddleocr-vl') ??
    ocr.find((p) => p.name === 'baidu-unlimited-ocr') ??
    (ocr.length === 1 ? ocr[0] : undefined)
  const requested = source.processor
  const provider = defaults.providers.find((p) => p.name === requested)
  const alias = requested && ['baidu_ocr', 'baidu-ocr', 'xpert_ocr_chain'].includes(requested)
  const selected =
    provider?.name ?? ((preferOcr || alias) && preferredOcr ? preferredOcr.name : (requested ?? defaults.processor))
  if (!defaults.providers.some((p) => p.name === selected))
    throw new Error(
      `文档解析器不可用；可用标识：${defaults.providers.map((p) => p.name).join('、')}。请先以 inspectOnly 查询，不要猜测解析器。`
    )
  return api.getProcessingOptions({
    knowledgebaseId,
    fileName: source.name,
    processor: selected,
    transformerIntegration: source.transformerIntegration
  })
}
export async function restartWithOcr(context: IAgentMiddlewareContext, knowledgebaseId: string, source: ImportSource) {
  if (
    source.ocrAttempted ||
    source.readChunks.length ||
    !source.documentId ||
    !/\.(pdf|png|jpe?g|webp|gif)$/i.test(source.name)
  )
    return false
  const options = await processingOptions(context, knowledgebaseId, { name: source.name }, true)
  const provider = options.providers.find((p) => p.name === options.processor)
  if (provider?.integrationProvider !== 'baidu-ocr' || !options.selectedIntegrationId) return false
  source.ocrAttempted = true
  source.processor = options.processor
  source.transformerIntegration = options.selectedIntegrationId
  await documentApi(context).reprocessDocuments({
    knowledgebaseId,
    documentIds: [source.documentId],
    parserConfig: sourceParserConfig(options)
  })
  source.version = undefined
  source.total = undefined
  source.error = undefined
  return true
}
