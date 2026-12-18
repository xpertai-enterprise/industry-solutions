import type { JsonObject } from '../../bridge'
import type { I18n, MessageKey } from '../../i18n'
import type { StepStatusTone } from '../../shared/contracts'

const SOURCE_TYPE_KEYS = {
  inquiry_form: 'inquiry.sourceType.inquiryForm',
  technical_agreement: 'inquiry.sourceType.technicalAgreement',
  quotation: 'inquiry.sourceType.quotation',
  technical_notice: 'inquiry.sourceType.technicalNotice',
  bom: 'inquiry.sourceType.bom',
  drawing: 'inquiry.sourceType.drawing',
  datasheet: 'inquiry.sourceType.datasheet',
  contract: 'inquiry.sourceType.contract',
  plm: 'inquiry.sourceType.plm',
  sap: 'inquiry.sourceType.sap',
  human: 'inquiry.sourceType.human',
  other: 'inquiry.sourceType.other'
} satisfies Record<string, MessageKey>

const DOCUMENT_CATEGORY_KEYS = {
  text: 'inquiry.documentCategory.text',
  image: 'inquiry.documentCategory.image',
  audio: 'inquiry.documentCategory.audio',
  video: 'inquiry.documentCategory.video',
  sheet: 'inquiry.documentCategory.sheet',
  spreadsheet: 'inquiry.documentCategory.sheet',
  other: 'inquiry.documentCategory.other'
} satisfies Record<string, MessageKey>

const PROCESSOR_KEYS = {
  default: 'inquiry.processor.default',
  'baidu-paddleocr-vl': 'inquiry.processor.baiduPaddleOcrVl',
  'baidu-unlimited-ocr': 'inquiry.processor.baiduUnlimitedOcr',
  text: 'inquiry.processor.text',
  'pdf-visual': 'inquiry.processor.pdfVisual',
  mineru: 'inquiry.processor.mineru',
  unstructured: 'inquiry.processor.unstructured',
  'lark-document': 'inquiry.processor.larkDocument'
} satisfies Record<string, MessageKey>

const DOCUMENT_STATUS_KEYS = {
  waiting: 'inquiry.documentStatus.waiting',
  validate: 'inquiry.documentStatus.validate',
  running: 'inquiry.documentStatus.running',
  transformed: 'inquiry.documentStatus.transformed',
  splitted: 'inquiry.documentStatus.splitted',
  understood: 'inquiry.documentStatus.understood',
  embedding: 'inquiry.documentStatus.embedding',
  finish: 'inquiry.documentStatus.finish',
  error: 'inquiry.documentStatus.error',
  cancel: 'inquiry.documentStatus.cancel',
  registered: 'inquiry.documentStatus.registered',
  processing: 'inquiry.documentStatus.processing',
  recognizing: 'inquiry.documentStatus.recognizing',
  recognized: 'inquiry.documentStatus.recognized',
  failed: 'inquiry.documentStatus.failed',
  reviewed: 'inquiry.documentStatus.reviewed',
  ready: 'inquiry.documentStatus.ready'
} satisfies Record<string, MessageKey>

export function sourceTypeLabel(value: string, i18n: I18n) {
  return enumLabel(value, SOURCE_TYPE_KEYS, i18n)
}

export function documentCategoryLabel(value: string, i18n: I18n) {
  return enumLabel(value, DOCUMENT_CATEGORY_KEYS, i18n)
}

export function documentProcessorLabel(document: JsonObject, i18n: I18n) {
  const platformLabel = stringValue(document['processorLabel'])
  if (platformLabel) return platformLabel
  const provider = stringValue(document['processorType']) || stringValue(document['recognitionProvider']) || 'default'
  return enumLabel(provider, PROCESSOR_KEYS, i18n)
}

function stringValue(value: unknown) {
  return typeof value === 'string' ? value : ''
}

export function documentStatusPresentation(value: string, i18n: I18n): { label: string; tone: StepStatusTone } {
  const status = value.trim().toLowerCase()
  const label = enumLabel(status, DOCUMENT_STATUS_KEYS, i18n)
  if (['finish', 'recognized', 'reviewed', 'ready'].includes(status)) return { label, tone: 'success' }
  if (['error', 'cancel', 'failed'].includes(status)) return { label, tone: 'danger' }
  return { label, tone: 'warning' }
}

function enumLabel(value: string, mapping: Record<string, MessageKey>, i18n: I18n) {
  const normalized = value.trim().toLowerCase()
  const key = mapping[normalized]
  return key ? i18n.t(key) : value || '—'
}
