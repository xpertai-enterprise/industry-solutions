import type { EvidenceSourceType } from './types'

export const UPLOADABLE_SOURCE_TYPES = [
  'sales_order',
  'purchase_order',
  'inquiry_form',
  'technical_agreement',
  'quotation',
  'contract',
  'technical_notice',
  'bom',
  'drawing',
  'datasheet',
  'other'
] as const satisfies readonly EvidenceSourceType[]

export type UploadableSourceType = typeof UPLOADABLE_SOURCE_TYPES[number]

const SOURCE_FOLDER_NAMES: Record<UploadableSourceType, string> = {
  sales_order: '09-销售订单',
  purchase_order: '10-客户采购订单',
  inquiry_form: '01-技术征询',
  technical_agreement: '02-技术协议',
  contract: '03-合同',
  drawing: '04-图纸',
  datasheet: '05-供应商资料',
  quotation: '06-报价资料',
  technical_notice: '07-技术通知单',
  bom: '08-BOM',
  other: '99-其他资料'
}

const TECHNICAL_NOTICE_UPLOAD_SOURCE_TYPES = [
  'technical_notice',
  'contract',
  'bom'
] as const satisfies readonly UploadableSourceType[]

export const SOURCE_DOCUMENT_TYPE_CATALOG = UPLOADABLE_SOURCE_TYPES.map((sourceType) => ({
  sourceType,
  folderName: SOURCE_FOLDER_NAMES[sourceType]
}))

export function isUploadableSourceType(value: string): value is UploadableSourceType {
  return UPLOADABLE_SOURCE_TYPES.some((sourceType) => sourceType === value)
}

export function allowedUploadSourceTypesForTemplate(flowTemplateKey: string): readonly UploadableSourceType[] {
  return flowTemplateKey === 'technical_notice_bom_change'
    ? TECHNICAL_NOTICE_UPLOAD_SOURCE_TYPES
    : UPLOADABLE_SOURCE_TYPES
}

export function defaultUploadSourceTypeForTemplate(flowTemplateKey: string): UploadableSourceType {
  return flowTemplateKey === 'technical_notice_bom_change' ? 'technical_notice' : 'inquiry_form'
}

export function isUploadSourceTypeAllowed(flowTemplateKey: string, sourceType: string): sourceType is UploadableSourceType {
  return isUploadableSourceType(sourceType)
    && allowedUploadSourceTypesForTemplate(flowTemplateKey).some((allowed) => allowed === sourceType)
}
