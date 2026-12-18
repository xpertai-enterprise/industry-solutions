export type BatchPrimitive = string | number | boolean | null
export type BatchValue = BatchPrimitive | BatchObject | BatchValue[]

export interface BatchObject {
  [key: string]: BatchValue | undefined
}

export interface BatchRecord {
  id: string
  name: string
  status: string
  revision: number
  batchRevision: number
  documentCount: number
  snapshotId?: string
  sealedAt?: string
}

export interface BatchPartition {
  categoryCode: string
  registryVersion: string
  rowCount: number
}

export interface BatchColumn {
  cellKey: string
  attributeCode: string
  label: string
  subjectKey: string
  subjectType: 'material' | 'component'
  componentType?: string
  componentOrdinal?: number
  componentPath?: string
  valueType: string
  unit?: string
  allowedUnits: string[]
  enumValues: { code: string; labels: string[] }[]
  required: boolean
}

export interface BatchCandidate {
  characteristicId: string
  documentId: string
  runId: string
  fileName: string
  displayValue: string
  unit?: string
  confidence?: number
  subjectKey: string
  subjectType: 'material' | 'component'
  componentType?: string
  componentOrdinal?: number
  evidence?: BatchObject
}

export interface BatchCell {
  id?: string
  cellKey: string
  attributeCode: string
  attributeLabel: string
  subjectKey: string
  subjectType: 'material' | 'component'
  componentType?: string
  componentOrdinal?: number
  componentPath?: string
  displayValue?: string
  unit?: string
  status: string
  confidence?: number
  revision?: number
  required: boolean
  valueType: string
  candidates: BatchCandidate[]
}

export interface BatchSourceDocument {
  itemId: string
  documentId: string
  runId?: string
  fileName: string
  runStatus?: string
}

export interface BatchSubject {
  subjectKey: string
  subjectType: 'material' | 'component'
  componentType?: string
  componentOrdinal?: number
  label: string
  propertyCount: number
  conflictCount: number
  missingRequiredCount: number
}

export interface BatchRow {
  materialKey: string
  materialNo?: string
  categoryCode: string
  registryVersion: string
  sourceDocuments: BatchSourceDocument[]
  issueCount: number
  conflictCount: number
  status: string
  subjects: BatchSubject[]
  cells: { [cellKey: string]: BatchCell }
}

export interface BatchMatrixSummary {
  processingCount: number
  conflictCount: number
  missingRequiredCount: number
  unconfirmedCount: number
  openIssueCount: number
  canSeal: boolean
}

export interface BatchMatrix {
  batch: BatchRecord
  partitions: BatchPartition[]
  selectedPartition?: { categoryCode: string; registryVersion: string }
  columns: BatchColumn[]
  rows: BatchRow[]
  summary: BatchMatrixSummary
}

export interface BatchDraft {
  kind: 'material_no' | 'characteristic'
  sheetId: string
  materialKey: string
  cellKey: string
  baselineValue: string
  displayValue: string
  row: BatchRow
  cell?: BatchCell
  unit?: string
  selectedSourceCharacteristicId?: string
  conflictRevision?: number
}

export interface BatchSelection {
  sheetId: string
  materialKeys: string[]
  active?: {
    materialKey: string
    cellKey: string
    row: BatchRow
    cell?: BatchCell
  }
}
