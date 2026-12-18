/// <reference types="jest" />

import { createI18n } from '../../i18n'
import { documentCategoryLabel, documentProcessorLabel, documentStatusPresentation, sourceTypeLabel } from './document-display'

describe('inquiry KnowledgeDocument display adapters', () => {
  const zh = createI18n('zh-Hans')
  const en = createI18n('en-US')

  it('localizes persisted source types and platform document categories', () => {
    expect(sourceTypeLabel('contract', zh)).toBe('合同与附件')
    expect(sourceTypeLabel('quotation', zh)).toBe('报价资料')
    expect(sourceTypeLabel('technical_notice', zh)).toBe('技术通知单')
    expect(sourceTypeLabel('bom', zh)).toBe('BOM')
    expect(sourceTypeLabel('drawing', zh)).toBe('图纸')
    expect(sourceTypeLabel('other', zh)).toBe('其他资料')
    expect(documentCategoryLabel('text', zh)).toBe('文本')
    expect(sourceTypeLabel('contract', en)).toBe('Contract and attachments')
  })

  it('prefers the current processor provider label and falls back to a localized provider key', () => {
    expect(documentProcessorLabel({ processorLabel: '百度 PaddleOCR-VL', processorType: 'baidu-paddleocr-vl' }, zh))
      .toBe('百度 PaddleOCR-VL')
    expect(documentProcessorLabel({ processorType: 'default' }, zh)).toBe('平台默认解析')
    expect(documentProcessorLabel({ processorType: 'custom-transformer' }, zh)).toBe('custom-transformer')
  })

  it('localizes platform processing statuses while preserving their semantic tone', () => {
    expect(documentStatusPresentation('running', zh)).toEqual({ label: '处理中', tone: 'warning' })
    expect(documentStatusPresentation('finish', zh)).toEqual({ label: '已完成', tone: 'success' })
    expect(documentStatusPresentation('error', zh)).toEqual({ label: '处理失败', tone: 'danger' })
  })
})
