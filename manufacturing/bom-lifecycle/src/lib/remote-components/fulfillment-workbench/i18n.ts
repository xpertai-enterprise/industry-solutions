const EN_US = {
  'preview.title': 'Word document preview',
  'preview.controlledVersion': 'Controlled document',
  'preview.current': 'Preview is current',
  'preview.stale': 'Edits are not included',
  'preview.generate': 'Generate preview',
  'preview.refresh': 'Refresh preview',
  'preview.download': 'Download DOCX',
  'preview.loading': 'Generating and rendering the controlled document…',
  'preview.error': 'The Word document preview could not be rendered.',
  'preview.retry': 'Try again',
  'preview.emptyTitle': 'No controlled document yet',
  'preview.emptyDescription': 'Create a controlled revision first, then the generated Word document will appear here.',
  'preview.zoomOut': 'Zoom out',
  'preview.zoomIn': 'Zoom in',
  'preview.pageCanvas': 'Word document pages',
  'layout.resizePreview': 'Resize the editor and document preview panels',
  'layout.resetPreviewWidth': 'Drag to resize; double-click to reset',
  'artifact.autosave.local': 'Saved when a controlled draft is created',
  'artifact.autosave.locked': 'Locked; create a governed revision to edit',
  'artifact.autosave.dispatched': 'Submitted to ERP/MES; editing is disabled',
  'artifact.autosave.dirty': 'Waiting to auto-save',
  'artifact.autosave.saving': 'Saving…',
  'artifact.autosave.saved': 'Auto-saved',
  'artifact.autosave.error': 'Auto-save failed'
} as const

type MessageKey = keyof typeof EN_US
type Catalog = { [Key in MessageKey]: string }

const ZH_HANS: Catalog = {
  'preview.title': 'Word 文档预览',
  'preview.controlledVersion': '受控文档',
  'preview.current': '预览已是最新',
  'preview.stale': '当前编辑尚未写入预览',
  'preview.generate': '生成预览',
  'preview.refresh': '刷新预览',
  'preview.download': '下载 DOCX',
  'preview.loading': '正在生成并渲染受控文档…',
  'preview.error': 'Word 文档预览渲染失败。',
  'preview.retry': '重试',
  'preview.emptyTitle': '尚未生成受控文档',
  'preview.emptyDescription': '请先创建受控修订，生成的 Word 文档将在这里显示。',
  'preview.zoomOut': '缩小预览',
  'preview.zoomIn': '放大预览',
  'preview.pageCanvas': 'Word 文档页面',
  'layout.resizePreview': '调整编辑区与文档预览区宽度',
  'layout.resetPreviewWidth': '拖拽调整宽度；双击恢复默认',
  'artifact.autosave.local': '创建受控草稿时保存',
  'artifact.autosave.locked': '已锁定；新建受控修订后可编辑',
  'artifact.autosave.dispatched': '已提交 ERP/MES，禁止编辑',
  'artifact.autosave.dirty': '等待自动保存',
  'artifact.autosave.saving': '正在保存…',
  'artifact.autosave.saved': '已自动保存',
  'artifact.autosave.error': '自动保存失败'
}

export type FulfillmentLocale = 'en-US' | 'zh-Hans'

export function normalizeFulfillmentLocale(value: string): FulfillmentLocale {
  if (value === 'zh-Hans' || value === 'zh_Hans' || value === 'zh-CN' || value === 'zh_CN') return 'zh-Hans'
  return 'en-US'
}

export function createFulfillmentI18n(locale: FulfillmentLocale) {
  const catalog = locale === 'zh-Hans' ? ZH_HANS : EN_US
  return {
    locale,
    t(key: MessageKey) { return catalog[key] }
  }
}
