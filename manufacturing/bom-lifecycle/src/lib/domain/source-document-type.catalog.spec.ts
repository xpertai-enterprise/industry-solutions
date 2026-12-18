import {
  SOURCE_DOCUMENT_TYPE_CATALOG,
  UPLOADABLE_SOURCE_TYPES,
  allowedUploadSourceTypesForTemplate,
  defaultUploadSourceTypeForTemplate,
  isUploadSourceTypeAllowed,
  isUploadableSourceType
} from './source-document-type.catalog'

describe('source document type catalog', () => {
  it('defines the complete physical upload folder catalog once', () => {
    expect(UPLOADABLE_SOURCE_TYPES).toEqual([
      'sales_order', 'purchase_order', 'inquiry_form',
      'technical_agreement',
      'quotation',
      'contract',
      'technical_notice',
      'bom',
      'drawing',
      'datasheet',
      'other'
    ])
    expect(SOURCE_DOCUMENT_TYPE_CATALOG).toEqual(expect.arrayContaining([
      { sourceType: 'technical_notice', folderName: '07-技术通知单' },
      { sourceType: 'bom', folderName: '08-BOM' },
      { sourceType: 'purchase_order', folderName: '10-客户采购订单' }
    ]))
    expect(isUploadableSourceType('plm')).toBe(false)
    expect(isUploadableSourceType('human')).toBe(false)
  })

  it('filters technical-notice Cases without reducing other templates', () => {
    expect(allowedUploadSourceTypesForTemplate('technical_notice_bom_change')).toEqual([
      'technical_notice',
      'contract',
      'bom'
    ])
    expect(allowedUploadSourceTypesForTemplate('full_lifecycle')).toEqual(UPLOADABLE_SOURCE_TYPES)
    expect(defaultUploadSourceTypeForTemplate('technical_notice_bom_change')).toBe('technical_notice')
    expect(defaultUploadSourceTypeForTemplate('sales_inquiry')).toBe('inquiry_form')
    expect(isUploadSourceTypeAllowed('technical_notice_bom_change', 'drawing')).toBe(false)
  })
})
