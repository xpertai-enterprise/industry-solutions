/** Shared by the Studio and the locked server mutation. Unknown states fail closed. */
export function sourceDeletionBlocker(input: { status: string; referenced: boolean; productsConfirmed?: boolean; taskRunning?: boolean }) {
  if (input.productsConfirmed) return { code: 'source_package_frozen', zh_Hans: '产品清单已确认，来源资料已冻结。', en_US: 'The product list is confirmed. Source documents are locked.' }
  if (input.taskRunning) return { code: 'source_task_running', zh_Hans: '当前 Case 的任务正在运行，请等待完成或停止任务后再操作来源。', en_US: 'Wait for the current Case tasks to finish or stop them before changing sources.' }
  if (input.referenced) return { code: 'source_in_use', zh_Hans: '该来源已被产品引用，请先校正或重置产品明细。', en_US: 'Products reference this source. Correct or reset the product lines first.' }
  if (['registered', 'recognizing', 'processing'].includes(input.status)) return { code: 'source_processing', zh_Hans: '文件正在解析，请等待处理结束后再删除。', en_US: 'This file is being processed. Wait for processing to finish before deleting it.' }
  if (!['recognized', 'reviewed', 'failed'].includes(input.status)) return { code: 'source_status_unconfirmed', zh_Hans: '文件状态尚未确认，请刷新后再删除。', en_US: 'The file status is unconfirmed. Refresh before deleting it.' }
  return undefined
}

export type SourceReferencedProduct = { input: {
  sourceReferences: readonly { sourceId: string }[]
  rawExtraction?: { rows: readonly { sourceId: string }[] }
} }

export function productsReferenceSource(products: readonly SourceReferencedProduct[], sourceId: string) {
  return products.some(product => product.input.sourceReferences.some(ref => ref.sourceId === sourceId)
    || product.input.rawExtraction?.rows.some(row => row.sourceId === sourceId))
}
