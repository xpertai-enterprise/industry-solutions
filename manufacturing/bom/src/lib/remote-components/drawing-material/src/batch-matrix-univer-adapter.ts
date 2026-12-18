import type { ICellData, IStyleData, IWorkbookData, IWorksheetData, LocaleType } from '@univerjs/core'
import type {
  BatchCell,
  BatchColumn,
  BatchDraft,
  BatchMatrix,
  BatchObject,
  BatchPartition,
  BatchRow
} from './batch-matrix-types'
import type { DrawingMaterialLocale } from './i18n'
import { bomArtifactSlug } from '../../../artifact-names'

export const MATERIAL_KEY_COLUMN = 0
export const MATERIAL_NUMBER_COLUMN = 1
export const DRAWINGS_COLUMN = 2
export const STRUCTURE_COLUMN = 3
export const STATUS_COLUMN = 4
export const ISSUES_COLUMN = 5
export const CHARACTERISTIC_COLUMN_OFFSET = 6
export const HEADER_ROW = 0
export const DATA_ROW_OFFSET = 1

const UNIVER_WORKBOOK_LOCALE: Readonly<Record<DrawingMaterialLocale, LocaleType>> = {
  'en-US': 'enUS' as LocaleType,
  'zh-Hans': 'zhCN' as LocaleType
}

export interface BatchSheetBinding {
  sheetId: string
  partition: BatchPartition
  columns: BatchColumn[]
  rowsByMaterialKey: Map<string, BatchRow>
  columnByIndex: Map<number, BatchColumn>
}

export interface BatchWorkbookModel {
  workbook: IWorkbookData
  bindings: Map<string, BatchSheetBinding>
}

export interface BatchWorkbookLabels {
  materialNo: string
  drawings: string
  structure: string
  materialSubject: string
  state: string
  issues: string
  loading: string
  openDrawings?: string
  linkColor?: string
}

export function createBatchWorkbookModel(
  matrix: BatchMatrix,
  loadedMatrices: Map<string, BatchMatrix>,
  locale: DrawingMaterialLocale,
  labels: BatchWorkbookLabels,
  drafts: ReadonlyMap<string, BatchDraft> = new Map()
): BatchWorkbookModel {
  const styles = createWorkbookStyles(labels.linkColor)
  const bindings = new Map<string, BatchSheetBinding>()
  const sheets: IWorkbookData['sheets'] = {}
  const sheetOrder: string[] = []
  matrix.partitions.forEach((partition) => {
    const key = partitionKey(partition)
    const loaded = loadedMatrices.get(key)
    if (loaded) {
      const subjectKeys = matrixSubjectKeys(loaded)
      subjectKeys.forEach((subjectKey) => {
        const sheetId = sheetIdForSubject(partition, subjectKey)
        const result = createLoadedWorksheet(sheetId, partition, loaded, labels, drafts, subjectKey)
        sheets[sheetId] = result.worksheet
        bindings.set(sheetId, result.binding)
        sheetOrder.push(sheetId)
      })
    } else {
      const sheetId = sheetIdForPartition(partition)
      const result = createPlaceholderWorksheet(sheetId, partition, labels.loading)
      sheets[sheetId] = result.worksheet
      bindings.set(sheetId, result.binding)
      sheetOrder.push(sheetId)
    }
  })
  return {
    workbook: {
      id: `${bomArtifactSlug('batch')}-${matrix.batch.id}`,
      name: matrix.batch.name,
      appVersion: '0.25.1',
      locale: UNIVER_WORKBOOK_LOCALE[locale],
      styles,
      sheetOrder,
      sheets
    },
    bindings
  }
}

export function createLoadedWorksheet(
  sheetId: string,
  partition: BatchPartition,
  matrix: BatchMatrix,
  labels: BatchWorkbookLabels,
  drafts: ReadonlyMap<string, BatchDraft> = new Map(),
  subjectKey?: string
): { worksheet: Partial<IWorksheetData>; binding: BatchSheetBinding } {
  const columns = subjectKey ? matrix.columns.filter((column) => column.subjectKey === subjectKey) : matrix.columns
  const rows = subjectKey && subjectKey !== 'root'
    ? matrix.rows.filter((row) => row.subjects.some((subject) => subject.subjectKey === subjectKey))
    : matrix.rows
  const cellData: Record<number, Record<number, ICellData>> = {
    [HEADER_ROW]: {
      [MATERIAL_KEY_COLUMN]: { v: 'materialKey', s: 'header' },
      [MATERIAL_NUMBER_COLUMN]: { v: labels.materialNo, s: 'header' },
      [DRAWINGS_COLUMN]: { v: labels.drawings, s: 'header' },
      [STRUCTURE_COLUMN]: { v: labels.structure, s: 'header' },
      [STATUS_COLUMN]: { v: labels.state, s: 'header' },
      [ISSUES_COLUMN]: { v: labels.issues, s: 'header' }
    }
  }
  columns.forEach((column, index) => {
    const subject = column.subjectType === 'component' ? column.subjectKey : labels.materialSubject
    const label = `${subject} · ${column.label}${column.required ? ' *' : ''}${column.unit ? ` · ${column.unit}` : ''}`
    cellData[HEADER_ROW][CHARACTERISTIC_COLUMN_OFFSET + index] = { v: label, s: 'header' }
  })
  rows.forEach((row, index) => {
    const rowIndex = DATA_ROW_OFFSET + index
    const materialDraft = drafts.get(draftKey(sheetId, row.materialKey, 'materialNo'))
    const rowCells: Record<number, ICellData> = {
      [MATERIAL_KEY_COLUMN]: { v: row.materialKey, s: 'technical' },
      [MATERIAL_NUMBER_COLUMN]: { v: materialDraft?.displayValue ?? row.materialNo ?? '', s: 'editableLink' },
      [DRAWINGS_COLUMN]: {
        v: drawingLinkLabel(row, labels),
        s: row.sourceDocuments.length ? 'link' : 'readonly'
      },
      [STRUCTURE_COLUMN]: {
        v: structureLinkLabel(row, labels),
        s: row.subjects.length ? 'link' : 'readonly'
      },
      [STATUS_COLUMN]: { v: row.status, s: statusStyle(row.status) },
      [ISSUES_COLUMN]: {
        v: row.issueCount + row.conflictCount,
        s: row.issueCount + row.conflictCount ? 'issue' : 'readonly'
      }
    }
    columns.forEach((column, columnIndex) => {
      const cell = row.cells[column.cellKey]
      const draft = drafts.get(draftKey(sheetId, row.materialKey, column.cellKey))
      rowCells[CHARACTERISTIC_COLUMN_OFFSET + columnIndex] = {
        v: draft?.displayValue ?? cell?.displayValue ?? '',
        s: characteristicStyle(cell)
      }
    })
    cellData[rowIndex] = rowCells
  })
  const columnByIndex = new Map<number, BatchColumn>()
  columns.forEach((column, index) => columnByIndex.set(CHARACTERISTIC_COLUMN_OFFSET + index, column))
  return {
    worksheet: {
      id: sheetId,
      name: sheetName(partition, subjectKey, labels),
      rowCount: Math.max(rows.length + DATA_ROW_OFFSET, 50),
      columnCount: Math.max(columns.length + CHARACTERISTIC_COLUMN_OFFSET, 12),
      cellData,
      rowData: { [HEADER_ROW]: { h: 34 }, ...Object.fromEntries(rows.map((_, index) => [index + 1, { h: 30 }])) },
      columnData: {
        [MATERIAL_KEY_COLUMN]: { hd: 1, w: 1 },
        [MATERIAL_NUMBER_COLUMN]: { w: 150 },
        [DRAWINGS_COLUMN]: { w: 230 },
        [STRUCTURE_COLUMN]: { w: 230 },
        [STATUS_COLUMN]: { w: 100 },
        [ISSUES_COLUMN]: { w: 76 },
        ...Object.fromEntries(columns.map((_, index) => [CHARACTERISTIC_COLUMN_OFFSET + index, { w: 168 }]))
      },
      freeze: { startRow: 1, startColumn: CHARACTERISTIC_COLUMN_OFFSET, xSplit: CHARACTERISTIC_COLUMN_OFFSET, ySplit: 1 },
      defaultColumnWidth: 120,
      defaultRowHeight: 30,
      showGridlines: 1,
      rowHeader: { width: 42 },
      columnHeader: { height: 22 },
      mergeData: []
    },
    binding: {
      sheetId,
      partition,
      columns,
      rowsByMaterialKey: new Map(rows.map((row) => [row.materialKey, row])),
      columnByIndex
    }
  }
}

export function createPlaceholderWorksheet(
  sheetId: string,
  partition: BatchPartition,
  loading: string
): { worksheet: Partial<IWorksheetData>; binding: BatchSheetBinding } {
  return {
    worksheet: {
      id: sheetId,
      name: sheetName(partition),
      rowCount: 20,
      columnCount: 8,
      cellData: { 0: { 0: { v: loading, s: 'placeholder' } } },
      rowData: { 0: { h: 36 } },
      columnData: { 0: { w: 260 } },
      freeze: { startRow: 0, startColumn: 0, xSplit: 0, ySplit: 0 },
      defaultColumnWidth: 120,
      defaultRowHeight: 30,
      showGridlines: 1,
      rowHeader: { width: 42 },
      columnHeader: { height: 22 },
      mergeData: []
    },
    binding: {
      sheetId,
      partition,
      columns: [],
      rowsByMaterialKey: new Map(),
      columnByIndex: new Map()
    }
  }
}

export function resolveCellBinding(
  binding: BatchSheetBinding,
  materialKey: string,
  column: number
): { row: BatchRow; cellKey: string; cell?: BatchCell; editable: boolean } | undefined {
  const row = binding.rowsByMaterialKey.get(materialKey)
  if (!row) return undefined
  if (column === MATERIAL_NUMBER_COLUMN) return { row, cellKey: 'materialNo', editable: true }
  const definition = binding.columnByIndex.get(column)
  if (!definition) return { row, cellKey: '', editable: false }
  return { row, cellKey: definition.cellKey, cell: row.cells[definition.cellKey], editable: true }
}

export function createDraft(
  sheetId: string,
  row: BatchRow,
  cellKey: string,
  displayValue: string,
  cell?: BatchCell
): BatchDraft | undefined {
  const baselineValue = cellKey === 'materialNo' ? row.materialNo ?? '' : cell?.displayValue ?? ''
  if (displayValue === baselineValue) return undefined
  return {
    kind: cellKey === 'materialNo' ? 'material_no' : 'characteristic',
    sheetId,
    materialKey: row.materialKey,
    cellKey,
    baselineValue,
    displayValue,
    row,
    cell,
    unit: cell?.unit
  }
}

export function draftKey(sheetId: string, materialKey: string, cellKey: string): string {
  return `${sheetId}\u0000${materialKey}\u0000${cellKey}`
}

export function draftsToChanges(drafts: Iterable<BatchDraft>): BatchObject[] {
  const changes: BatchObject[] = []
  const materialItems = new Set<string>()
  for (const draft of drafts) {
    if (draft.kind === 'material_no') {
      draft.row.sourceDocuments.forEach((source) => {
        if (materialItems.has(source.itemId)) return
        materialItems.add(source.itemId)
        changes.push({ kind: 'material_no', itemId: source.itemId, materialNo: draft.displayValue })
      })
      continue
    }
    if (!draft.cell) continue
    changes.push({
      kind: 'characteristic',
      materialKey: draft.materialKey,
      categoryCode: draft.row.categoryCode,
      registryVersion: draft.row.registryVersion,
      attributeCode: draft.cell.attributeCode,
      componentPath: draft.cell.componentPath,
      displayValue: draft.selectedSourceCharacteristicId ? undefined : draft.displayValue,
      unit: draft.unit,
      selectedSourceCharacteristicId: draft.selectedSourceCharacteristicId,
      expectedRevision: draft.conflictRevision ?? draft.cell.revision
    })
  }
  return changes
}

export function sheetIdForPartition(partition: Pick<BatchPartition, 'categoryCode' | 'registryVersion'>): string {
  return `bom-${encodeURIComponent(partition.categoryCode)}-${encodeURIComponent(partition.registryVersion)}`
}

export function sheetIdForSubject(
  partition: Pick<BatchPartition, 'categoryCode' | 'registryVersion'>,
  subjectKey: string
): string {
  const base = sheetIdForPartition(partition)
  return subjectKey === 'root' ? base : `${base}-${encodeURIComponent(subjectKey)}`
}

export function partitionKey(partition: Pick<BatchPartition, 'categoryCode' | 'registryVersion'>): string {
  return `${partition.categoryCode}\u0000${partition.registryVersion}`
}

function sheetName(partition: BatchPartition, subjectKey?: string, labels?: BatchWorkbookLabels): string {
  const subject = subjectKey === 'root' ? labels?.materialSubject ?? 'Materials' : subjectKey
  const value = subject ? `${subject} · ${partition.categoryCode}` : `${partition.categoryCode} · ${partition.registryVersion}`
  return value.length <= 31 ? value : `${value.slice(0, 28)}…`
}

function matrixSubjectKeys(matrix: BatchMatrix): string[] {
  const keys = new Set(matrix.rows.flatMap((row) => row.subjects.map((subject) => subject.subjectKey)))
  if (matrix.columns.some((column) => column.subjectKey === 'root')) keys.add('root')
  return [...keys].sort((left, right) => {
    if (left === 'root') return -1
    if (right === 'root') return 1
    const leftMatch = left.match(/^(.+)\[(\d+)\]$/)
    const rightMatch = right.match(/^(.+)\[(\d+)\]$/)
    if (leftMatch && rightMatch && leftMatch[1] === rightMatch[1])
      return Number(leftMatch[2]) - Number(rightMatch[2])
    return left.localeCompare(right)
  })
}

function createWorkbookStyles(linkColor = '#2563EB'): Record<string, IStyleData> {
  return {
    header: { bg: { rgb: '#F1F5F9' }, cl: { rgb: '#334155' }, bl: 1, fs: 10, ff: 'Inter' },
    technical: { cl: { rgb: '#64748B' }, fs: 9, ff: 'ui-monospace' },
    readonly: { cl: { rgb: '#475569' }, fs: 10, ff: 'Inter' },
    link: { cl: { rgb: linkColor }, ul: { s: 1 }, fs: 10, ff: 'Inter' },
    editableLink: { cl: { rgb: linkColor }, ul: { s: 1 }, fs: 10, ff: 'Inter' },
    editable: { cl: { rgb: '#0F172A' }, fs: 10, ff: 'Inter' },
    issue: { bg: { rgb: '#FEF2F2' }, cl: { rgb: '#B91C1C' }, bl: 1, fs: 10, ff: 'ui-monospace' },
    conflict: { bg: { rgb: '#FEF2F2' }, cl: { rgb: '#B91C1C' }, fs: 10, ff: 'Inter' },
    missing: { bg: { rgb: '#FFFBEB' }, cl: { rgb: '#92400E' }, fs: 10, ff: 'Inter' },
    confirmed: { bg: { rgb: '#F0FDF4' }, cl: { rgb: '#166534' }, fs: 10, ff: 'Inter' },
    processing: { bg: { rgb: '#EFF6FF' }, cl: { rgb: '#1D4ED8' }, fs: 10, ff: 'Inter' },
    placeholder: { cl: { rgb: '#64748B' }, fs: 10, ff: 'Inter' }
  }
}

function drawingLinkLabel(row: BatchRow, labels: BatchWorkbookLabels): string {
  if (!row.sourceDocuments.length) return '—'
  if (row.sourceDocuments.length === 1) return `↗ ${row.sourceDocuments[0].fileName}`
  return `↗ ${labels.openDrawings ?? labels.drawings} · ${row.sourceDocuments.length}`
}

function structureLinkLabel(row: BatchRow, labels: BatchWorkbookLabels): string {
  if (!row.subjects.length) return '—'
  const components = row.subjects.filter((subject) => subject.subjectType === 'component')
  if (!components.length) return `↗ ${labels.materialSubject}`
  const preview = components.slice(0, 3).map((subject) => subject.subjectKey).join(' · ')
  return `↗ ${labels.materialSubject} · ${preview}${components.length > 3 ? ` · +${components.length - 3}` : ''}`
}

function characteristicStyle(cell?: BatchCell): string {
  if (cell?.status === 'conflict') return 'conflict'
  if (cell?.status === 'missing' && cell.required) return 'missing'
  if (cell?.status === 'confirmed') return 'confirmed'
  return 'editable'
}

function statusStyle(status: string): string {
  if (status === 'conflict') return 'conflict'
  if (status === 'confirmed') return 'confirmed'
  if (status === 'processing') return 'processing'
  return 'readonly'
}
