import type { Workbook, Worksheet } from 'exceljs'
import type {
  TechnicalBomComponentContextSnapshotV1,
  TechnicalContextCharacteristic
} from './quick-quotation.types'

const HEADER_FILL = 'FF27272A'

export function addTechnicalContextWorksheet(
  workbook: Workbook,
  snapshot: TechnicalBomComponentContextSnapshotV1 | undefined,
  zh: boolean
): Worksheet {
  const labels = zh ? ZH_LABELS : EN_LABELS
  const sheet = workbook.addWorksheet(labels.sheet)
  const headers = [
    labels.source,
    labels.componentPath,
    labels.attribute,
    labels.value,
    labels.unit,
    labels.status,
    labels.confidence,
    labels.evidence,
    labels.page
  ]
  const header = sheet.addRow(headers)
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } }
  header.alignment = { vertical: 'middle' }
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } }

  const sources = new Map((snapshot?.sources ?? []).map((source) => [source.sourceDocumentId, source] as const))
  for (const component of snapshot?.components ?? []) {
    for (const attribute of component.attributes) {
      addCharacteristicRow(sheet, sources, component.componentPath, attribute)
    }
  }
  for (const attribute of snapshot?.supplementalAttributes ?? []) {
    addCharacteristicRow(sheet, sources, labels.supplemental, attribute)
  }
  setWidths(sheet, [42, 24, 30, 30, 12, 16, 14, 72, 12])
  return sheet
}

function addCharacteristicRow(
  sheet: Worksheet,
  sources: Map<string, TechnicalBomComponentContextSnapshotV1['sources'][number]>,
  componentPath: string,
  attribute: TechnicalContextCharacteristic
): void {
  const source = sources.get(attribute.sourceDocumentId)
  const sourceTrace = [
    attribute.sourceDocumentId,
    source?.drawingDocumentId,
    source?.extractionRunId
  ].filter(Boolean).join(' · ')
  const pages = [...new Set(attribute.evidence.map((evidence) => evidence.page))]
  const evidence = attribute.evidence.map((item) => item.evidenceText).filter(Boolean).join('\n')
  const row = sheet.addRow([
    sourceTrace,
    componentPath,
    attribute.attributeCode,
    attribute.displayValue,
    attribute.unit ?? '',
    attribute.status,
    attribute.confidence ?? '',
    evidence,
    pages.join(', ')
  ])
  if (typeof attribute.confidence === 'number') row.getCell(7).numFmt = '0.0%'
}

function setWidths(sheet: Worksheet, widths: number[]): void {
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width })
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) row.alignment = { vertical: 'top', wrapText: true }
  })
}

const EN_LABELS = {
  sheet: 'Component Context',
  source: 'Source',
  componentPath: 'Component path',
  attribute: 'Attribute',
  value: 'Value',
  unit: 'Unit',
  status: 'Status',
  confidence: 'Confidence',
  evidence: 'Evidence',
  page: 'Page',
  supplemental: 'Supplemental reference'
}

const ZH_LABELS = {
  sheet: '组件特性快照',
  source: '来源',
  componentPath: '组件路径',
  attribute: '属性',
  value: '值',
  unit: '单位',
  status: '状态',
  confidence: '置信度',
  evidence: '证据',
  page: '页码',
  supplemental: '补充技术参考'
}
