import { text, type DocumentBomKind, type StudioProduct, type StudioSource, type StudioText } from './contracts'

/** Paginated sample source text and anchors are generated together; no real customer files are used. */
export function createPreviewDocuments(kind: DocumentBomKind, primaryName: StudioText, input: StudioProduct[]) {
  const primary: StudioSource = {
    id: 'source-001', name: primaryName, sourceType: kind === 'contract' ? 'contract' : kind === 'sales_order' ? 'sales_order' : 'technical_notice',
    status: 'ready', pages: 6, excerpts: [], previewPages: [{ number: 1, label: text('第 1 页 · 资料说明', 'Page 1 · Document overview'), blocks: [
      { id: 'cover-title', kind: 'heading', text: primaryName },
      { id: 'cover-description', kind: 'paragraph', text: text('汽车电动机产品资料。下列产品行分别列明型号、订购数量及成品特征；详细防护与冷却要求见技术条件附件。', 'Automotive motor product document. The following product lines specify model, order quantity and features. Protection and cooling requirements are in the technical conditions attachment.') }
    ] }]
  }
  const attachment: StudioSource = { id: 'source-002', name: text('汽车电动机技术条件附件.pdf', 'Automotive motor technical conditions.pdf'), sourceType: 'technical_agreement', status: 'ready', pages: input.length, excerpts: [], previewPages: [] }
  const products = input.map((product, index): StudioProduct => {
    const pageNumber = index + 2
    const primaryPage: StudioSource['previewPages'][number] = {
      number: pageNumber, label: kind === 'sales_order' ? text(`产品明细表 · 第 ${index + 2} 行`, `Product sheet · Row ${index + 2}`) : text(`第 ${pageNumber} 页 · 产品 ${product.lineNo}`, `Page ${pageNumber} · Product ${product.lineNo}`),
      blocks: [
        { id: `${product.id}-title`, kind: 'heading', text: text(`${product.lineNo} · ${product.name.zh_Hans}`, `${product.lineNo} · ${product.name.en_US}`) },
        { id: `${product.id}-identity`, kind: 'paragraph', text: text(`产品型号：${product.model}。订购数量：${product.orderQuantity} ${product.unit}。以下技术特征适用于单套成品，不与订单数量相乘。`, `Model: ${product.model}. Order quantity: ${product.orderQuantity} ${product.unit}. The following features apply to one assembly, independently of order quantity.`) }
      ]
    }
    const attachmentPage: StudioSource['previewPages'][number] = {
      number: index + 1, label: text(`第 ${index + 1} 页 · ${product.model}`, `Page ${index + 1} · ${product.model}`), blocks: [
        { id: `${product.id}-conditions-title`, kind: 'heading', text: text(`${product.name.zh_Hans} · 技术条件`, `${product.name.en_US} · Technical conditions`) },
        { id: `${product.id}-conditions-scope`, kind: 'paragraph', text: text(`本页技术约定仅适用于产品行 ${product.lineNo}，型号 ${product.model}，与主文件中的产品标识保持一致。`, `These technical conditions apply only to product line ${product.lineNo}, model ${product.model}, as identified in the primary document.`) }
      ]
    }
    const features = product.features.map((feature): StudioProduct['features'][number] => {
      const inAttachment = ['protection', 'cooling'].includes(feature.key)
      const target = inAttachment ? attachmentPage : primaryPage
      const source = inAttachment ? attachment : primary
      const blockId = `${product.id}-${feature.key}`
      const value = feature.key === 'cooling' ? text('液冷', 'Liquid cooling') : text(`${feature.value}${feature.unit ? ` ${feature.unit}` : ''}`, `${feature.value}${feature.unit ? ` ${feature.unit}` : ''}`)
      const quote = feature.status === 'missing' ? text('额定电压未提供。', 'Rated voltage is missing.') : text(`${feature.name.zh_Hans}：${value.zh_Hans}`, `${feature.name.en_US}: ${value.en_US}`)
      target.blocks.push({ id: blockId, kind: 'paragraph', text: text(`技术条款 ${target.blocks.length - 1}：${quote.zh_Hans}${feature.status === 'missing' ? '请补充后再进行匹配。' : '。该要求适用于本产品行。'}`, `Technical clause ${target.blocks.length - 1}: ${quote.en_US}${feature.status === 'missing' ? ' Supply this information before matching.' : '. This requirement applies to this product line.'}`) })
      return { ...feature, evidence: { sourceId: source.id, page: target.number, excerpt: quote, ...(feature.status !== 'missing' ? { anchor: { blockId, quote } } : {}) } }
    })
    for (const [operationIndex, operation] of product.operations.entries()) attachmentPage.blocks.push({ id: `${product.id}-change-${operationIndex}`, kind: 'paragraph', text: text(`变更要求：${operation.title.zh_Hans}，目标 ${operation.after}。`, `Change requirement: ${operation.title.en_US}; target ${operation.after}.`) })
    primary.previewPages.push(primaryPage)
    attachment.previewPages.push(attachmentPage)
    return { ...product, sourceEvidence: [{ sourceId: primary.id, page: primaryPage.number, excerpt: primaryPage.blocks[1].text, anchor: { blockId: primaryPage.blocks[1].id, quote: primaryPage.blocks[1].text } }], sourceIds: [primary.id, attachment.id], features, operations: product.operations.map((operation, operationIndex) => ({ ...operation, evidence: { sourceId: attachment.id, page: attachmentPage.number, excerpt: attachmentPage.blocks[attachmentPage.blocks.length - product.operations.length + operationIndex].text, anchor: { blockId: `${product.id}-change-${operationIndex}`, quote: text(operation.title.zh_Hans, operation.title.en_US) } } })) }
  })
  primary.previewPages.push({ number: 6, label: text('第 6 页 · 资料追溯', 'Page 6 · Document trace'), blocks: [{ id: 'document-trace', kind: 'paragraph', text: text('资料版本 DOC-R1。本文档及附件均为中性汽车产品示例，用于界面与证据定位预览。', 'Document revision DOC-R1. This document and its attachment are neutral automotive samples for interface and evidence navigation preview.') }] })
  return { sources: [primary, attachment], products }
}
