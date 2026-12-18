import * as React from 'react'
import {
  LocaleType,
  mergeLocales,
  type ICellData,
  type IDisposable,
  type IWorksheetData
} from '@univerjs/core'
import type { FUniver } from '@univerjs/core/lib/facade'
import { defaultTheme, type Theme } from '@univerjs/themes'
import { UniverSheetsCorePreset, type FWorkbook, type FWorksheet } from '@univerjs/preset-sheets-core'
import CoreEnUS from '@univerjs/preset-sheets-core/locales/en-US'
import CoreZhCN from '@univerjs/preset-sheets-core/locales/zh-CN'
import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation'
import DataValidationEnUS from '@univerjs/preset-sheets-data-validation/locales/en-US'
import DataValidationZhCN from '@univerjs/preset-sheets-data-validation/locales/zh-CN'
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter'
import FilterEnUS from '@univerjs/preset-sheets-filter/locales/en-US'
import FilterZhCN from '@univerjs/preset-sheets-filter/locales/zh-CN'
import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace'
import FindReplaceEnUS from '@univerjs/preset-sheets-find-replace/locales/en-US'
import FindReplaceZhCN from '@univerjs/preset-sheets-find-replace/locales/zh-CN'
import '@univerjs/preset-sheets-core/lib/index.css'
import '@univerjs/preset-sheets-data-validation/lib/index.css'
import '@univerjs/preset-sheets-filter/lib/index.css'
import '@univerjs/preset-sheets-find-replace/lib/index.css'
import {
  CHARACTERISTIC_COLUMN_OFFSET,
  createBatchWorkbookModel,
  createDraft,
  createLoadedWorksheet,
  DRAWINGS_COLUMN,
  draftKey,
  HEADER_ROW,
  MATERIAL_KEY_COLUMN,
  MATERIAL_NUMBER_COLUMN,
  partitionKey,
  resolveCellBinding,
  STATUS_COLUMN,
  STRUCTURE_COLUMN,
  type BatchSheetBinding,
  type BatchWorkbookLabels
} from './batch-matrix-univer-adapter'
import type { DrawingMaterialLocale } from './i18n'
import type { BatchDraft, BatchMatrix, BatchPartition, BatchRow, BatchSelection } from './batch-matrix-types'
import { createOssUniver } from './univer-oss'

export interface UniverBatchMatrixHandle {
  commitEditing(): Promise<void>
  undo(): void
  redo(): void
  applyDraft(draft: BatchDraft): void
  resetDrafts(drafts: Iterable<BatchDraft>): void
}

interface UniverBatchMatrixProps {
  matrix: BatchMatrix
  locale: DrawingMaterialLocale
  labels: BatchWorkbookLabels & {
    readonlyCell: string
    formulaRejected: string
    pasteRejected: string
    required: string
    loadFailed: string
  }
  drafts: ReadonlyMap<string, BatchDraft>
  onDraftChange: (key: string, draft: BatchDraft | undefined) => void
  onSelectionChange: (selection: BatchSelection) => void
  onOpenSources: (row: BatchRow) => void
  onOpenStructure: (row: BatchRow) => void
  onOpenProcessing: (row: BatchRow) => void
  onResolveConflict: (row: BatchRow) => void
  loadPartition: (partition: BatchPartition) => Promise<BatchMatrix>
  onError: (message: string) => void
}

const LOCALES = {
  [LocaleType.EN_US]: mergeLocales(CoreEnUS, DataValidationEnUS, FilterEnUS, FindReplaceEnUS),
  [LocaleType.ZH_CN]: mergeLocales(CoreZhCN, DataValidationZhCN, FilterZhCN, FindReplaceZhCN)
}

const UNIVER_LOCALE: Readonly<Record<DrawingMaterialLocale, LocaleType>> = {
  'en-US': LocaleType.EN_US,
  'zh-Hans': LocaleType.ZH_CN
}

export const UniverBatchMatrix = React.forwardRef<UniverBatchMatrixHandle, UniverBatchMatrixProps>(
  function UniverBatchMatrix(props, forwardedRef): React.ReactElement {
    const containerRef = React.useRef<HTMLDivElement>(null)
    const apiRef = React.useRef<FUniver>()
    const workbookRef = React.useRef<FWorkbook>()
    const bindingsRef = React.useRef(new Map<string, BatchSheetBinding>())
    const draftsRef = React.useRef(props.drafts)
    const callbacksRef = React.useRef(props)
    const suppressValueEventsRef = React.useRef(false)
    const loadingSheetsRef = React.useRef(new Set<string>())
    const [loadingSheetId, setLoadingSheetId] = React.useState<string>()

    draftsRef.current = props.drafts
    callbacksRef.current = props

    React.useImperativeHandle(forwardedRef, () => ({
      async commitEditing() {
        const active = document.activeElement
        if (active instanceof HTMLElement && containerRef.current?.contains(active)) active.blur()
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      },
      undo() { workbookRef.current?.undo() },
      redo() { workbookRef.current?.redo() },
      applyDraft(draft) {
        applyDraftValue(workbookRef.current, bindingsRef.current, draft, suppressValueEventsRef)
      },
      resetDrafts(drafts) {
        for (const draft of drafts) {
          applyDraftValue(
            workbookRef.current,
            bindingsRef.current,
            { ...draft, displayValue: draft.baselineValue },
            suppressValueEventsRef
          )
        }
      }
    }), [])

    React.useEffect(() => {
      const container = containerRef.current
      if (!container) return
      const selected = props.matrix.selectedPartition
      const loaded = new Map<string, BatchMatrix>()
      if (selected) loaded.set(partitionKey(selected), props.matrix)
      const model = createBatchWorkbookModel(
        props.matrix,
        loaded,
        props.locale,
        { ...props.labels, linkColor: readHostCssVariable('--xui-color-primary') },
        props.drafts
      )
      bindingsRef.current = model.bindings
      const { univer, univerAPI } = createOssUniver({
        locale: UNIVER_LOCALE[props.locale],
        locales: LOCALES,
        theme: themeFromHost(),
        darkMode: document.documentElement.classList.contains('dark'),
        presets: [
          UniverSheetsCorePreset({
            container,
            header: false,
            toolbar: false,
            formulaBar: true,
            footer: {
              sheetBar: true,
              statisticBar: true,
              menus: false,
              zoomSlider: true,
              addSheetButtonConfig: { show: false }
            },
            statusBarStatistic: true,
          }),
          UniverSheetsDataValidationPreset({ showEditOnDropdown: false, showSearchOnDropdown: true }),
          UniverSheetsFilterPreset(),
          UniverSheetsFindReplacePreset()
        ]
      })
      const workbook = univerAPI.createWorkbook(model.workbook)
      apiRef.current = univerAPI
      workbookRef.current = workbook
      const disposables: IDisposable[] = []

      const cancelStructure = (event: { cancel?: boolean }) => { event.cancel = true }
      disposables.push(
        univerAPI.addEvent(univerAPI.Event.BeforeSheetCreate, cancelStructure),
        univerAPI.addEvent(univerAPI.Event.BeforeSheetDelete, cancelStructure),
        univerAPI.addEvent(univerAPI.Event.BeforeSheetMove, cancelStructure),
        univerAPI.addEvent(univerAPI.Event.BeforeSheetNameChange, cancelStructure),
        univerAPI.addEvent(univerAPI.Event.BeforeSheetTabColorChange, cancelStructure),
        univerAPI.addEvent(univerAPI.Event.BeforeSheetHideChange, cancelStructure)
      )
      disposables.push(univerAPI.addEvent(univerAPI.Event.BeforeSheetEditStart, (event) => {
        if (props.matrix.batch.sealedAt || !isEditableCell(event.worksheet, event.row, event.column, bindingsRef.current)) {
          event.cancel = true
          callbacksRef.current.onError(callbacksRef.current.labels.readonlyCell)
        }
      }))
      disposables.push(univerAPI.addEvent(univerAPI.Event.BeforeClipboardPaste, (event) => {
        const range = event.workbook.getActiveRange()
        const text = event.text ?? ''
        if (!range || containsFormula(text) || !isEditablePaste(range.getRange(), event.worksheet, text, bindingsRef.current)) {
          event.cancel = true
          callbacksRef.current.onError(containsFormula(text)
            ? callbacksRef.current.labels.formulaRejected
            : callbacksRef.current.labels.pasteRejected)
        }
      }))
      disposables.push(univerAPI.addEvent(univerAPI.Event.SheetValueChanged, (event) => {
        if (suppressValueEventsRef.current) return
        event.effectedRanges.forEach((range) => {
          const target = univerAPI.getSheetTarget(range.getUnitId(), range.getSheetId())
          const binding = bindingsRef.current.get(range.getSheetId())
          if (!target || !binding) return
          const affected = range.getRange()
          for (let rowIndex = affected.startRow; rowIndex <= affected.endRow; rowIndex += 1) {
            const materialKeyValue = target.worksheet.getRange(rowIndex, MATERIAL_KEY_COLUMN).getValue()
            if (typeof materialKeyValue !== 'string') continue
            for (let columnIndex = affected.startColumn; columnIndex <= affected.endColumn; columnIndex += 1) {
              const resolved = resolveCellBinding(binding, materialKeyValue, columnIndex)
              const current = target.worksheet.getRange(rowIndex, columnIndex)
              const value = toDraftValue(current.getValue())
              const invalid = !resolved?.editable || Boolean(current.getFormula()) ||
                Boolean(resolved.cell?.required && !value.trim())
              if (invalid) {
                restoreBaseline(target.worksheet, rowIndex, columnIndex, resolved, suppressValueEventsRef)
                callbacksRef.current.onError(current.getFormula()
                  ? callbacksRef.current.labels.formulaRejected
                  : resolved?.cell?.required ? callbacksRef.current.labels.required : callbacksRef.current.labels.readonlyCell)
                continue
              }
              const draft = createDraft(range.getSheetId(), resolved.row, resolved.cellKey, value, resolved.cell)
              callbacksRef.current.onDraftChange(
                draftKey(range.getSheetId(), materialKeyValue, resolved.cellKey),
                draft
              )
            }
          }
        })
      }))
      disposables.push(univerAPI.addEvent(univerAPI.Event.SelectionChanged, (event) => {
        const binding = bindingsRef.current.get(event.worksheet.getSheetId())
        if (!binding) return
        const materialKeys = new Set<string>()
        event.selections.forEach((selection) => {
          for (let rowIndex = Math.max(1, selection.startRow); rowIndex <= selection.endRow; rowIndex += 1) {
            const key = event.worksheet.getRange(rowIndex, MATERIAL_KEY_COLUMN).getValue()
            if (typeof key === 'string' && binding.rowsByMaterialKey.has(key)) materialKeys.add(key)
          }
        })
        const first = event.selections[0]
        const key = first ? event.worksheet.getRange(first.startRow, MATERIAL_KEY_COLUMN).getValue() : undefined
        const resolved = typeof key === 'string' && first
          ? resolveCellBinding(binding, key, first.startColumn)
          : undefined
        callbacksRef.current.onSelectionChange({
          sheetId: event.worksheet.getSheetId(),
          materialKeys: [...materialKeys],
          active: resolved ? { materialKey: key as string, cellKey: resolved.cellKey, row: resolved.row, cell: resolved.cell } : undefined
        })
      }))
      disposables.push(univerAPI.addEvent(univerAPI.Event.CellClicked, (event) => {
        if (event.row <= HEADER_ROW || ![DRAWINGS_COLUMN, MATERIAL_NUMBER_COLUMN, STRUCTURE_COLUMN, STATUS_COLUMN].includes(event.column)) return
        const binding = bindingsRef.current.get(event.worksheet.getSheetId())
        if (!binding) return
        const materialKey = event.worksheet.getRange(event.row, MATERIAL_KEY_COLUMN).getValue()
        const row = typeof materialKey === 'string' ? binding.rowsByMaterialKey.get(materialKey) : undefined
        if (!row) return
        if (event.column === DRAWINGS_COLUMN && row.sourceDocuments.length) callbacksRef.current.onOpenSources(row)
        if (event.column === STRUCTURE_COLUMN) callbacksRef.current.onOpenStructure(row)
        if (event.column === MATERIAL_NUMBER_COLUMN) callbacksRef.current.onOpenProcessing(row)
        if (event.column === STATUS_COLUMN && row.status === 'conflict') callbacksRef.current.onResolveConflict(row)
      }))
      disposables.push(univerAPI.addEvent(univerAPI.Event.ActiveSheetChanged, (event) => {
        const sheetId = event.activeSheet.getSheetId()
        const binding = bindingsRef.current.get(sheetId)
        if (!binding || binding.columns.length || loadingSheetsRef.current.has(sheetId)) return
        loadingSheetsRef.current.add(sheetId)
        setLoadingSheetId(sheetId)
        void callbacksRef.current.loadPartition(binding.partition).then(async (nextMatrix) => {
          const next = createLoadedWorksheet(sheetId, binding.partition, nextMatrix, callbacksRef.current.labels, draftsRef.current)
          suppressValueEventsRef.current = true
          try {
            applyWorksheetData(event.activeSheet, next.worksheet)
            bindingsRef.current.set(sheetId, next.binding)
            await applySheetRules(univerAPI, event.activeSheet, next.binding, Boolean(nextMatrix.batch.sealedAt))
          } finally {
            suppressValueEventsRef.current = false
          }
        }).catch(() => callbacksRef.current.onError(callbacksRef.current.labels.loadFailed)).finally(() => {
          loadingSheetsRef.current.delete(sheetId)
          setLoadingSheetId((current) => current === sheetId ? undefined : current)
        })
      }))

      void applyWorkbookRules(univerAPI, workbook, bindingsRef.current, Boolean(props.matrix.batch.sealedAt))
        .catch((reason) => {
          console.error(
            '[drawing-material] Failed to configure Univer permissions',
            reason instanceof Error ? reason.message : 'unknown_error'
          )
          callbacksRef.current.onError(callbacksRef.current.labels.readonlyCell)
        })

      return () => {
        disposables.forEach((disposable) => disposable.dispose())
        workbookRef.current = undefined
        apiRef.current = undefined
        bindingsRef.current = new Map()
        univer.dispose()
      }
    }, [props.locale, props.matrix.batch.id, props.matrix.batch.revision])

    return (
      <div className="relative h-full min-h-0 w-full overflow-hidden bg-background">
        <div ref={containerRef} className="h-full w-full" aria-label={props.matrix.batch.name} />
        {loadingSheetId && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center p-2">
            <span className="rounded-md border border-border bg-background/95 px-3 py-1 text-xs text-muted-foreground shadow-sm">
              {props.labels.loading}
            </span>
          </div>
        )}
      </div>
    )
  }
)

function readHostCssVariable(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || undefined
}

async function applyWorkbookRules(
  api: FUniver,
  workbook: FWorkbook,
  bindings: Map<string, BatchSheetBinding>,
  sealed: boolean
): Promise<void> {
  const permission = workbook.getWorkbookPermission()
  if (sealed) {
    await permission.setReadOnly()
  } else {
    await permission.setEditable()
    await Promise.all([
      api.Enum.WorkbookPermissionPoint.CreateSheet,
      api.Enum.WorkbookPermissionPoint.DeleteSheet,
      api.Enum.WorkbookPermissionPoint.RenameSheet,
      api.Enum.WorkbookPermissionPoint.MoveSheet,
      api.Enum.WorkbookPermissionPoint.HideSheet,
      api.Enum.WorkbookPermissionPoint.InsertRow,
      api.Enum.WorkbookPermissionPoint.InsertColumn,
      api.Enum.WorkbookPermissionPoint.DeleteRow,
      api.Enum.WorkbookPermissionPoint.DeleteColumn,
      api.Enum.WorkbookPermissionPoint.CopySheet
    ].map((point) => permission.setPoint(point, false)))
  }
  await Promise.all(workbook.getSheets().map((worksheet) => {
    const binding = bindings.get(worksheet.getSheetId())
    return binding ? applySheetRules(api, worksheet, binding, sealed || !binding.columns.length) : Promise.resolve()
  }))
}

async function applySheetRules(
  api: FUniver,
  worksheet: FWorksheet,
  binding: BatchSheetBinding,
  readOnly: boolean
): Promise<void> {
  const permission = worksheet.getWorksheetPermission()
  // Univer 0.25.1's facade documentation says setEditable()/setReadOnly()
  // creates worksheet protection automatically, but the implementation
  // requires the protection rule to exist before either method is called.
  if (!permission.isProtected()) {
    await permission.protect({ name: 'BOM matrix', allowViewByOthers: true })
  }
  if (readOnly) {
    await permission.setReadOnly()
    // Column width is presentation-only and remains adjustable on protected sheets.
    await permission.setPoint(api.Enum.WorksheetPermissionPoint.SetColumnStyle, true)
    return
  }
  await permission.setEditable()
  await Promise.all([
    api.Enum.WorksheetPermissionPoint.InsertRow,
    api.Enum.WorksheetPermissionPoint.InsertColumn,
    api.Enum.WorksheetPermissionPoint.DeleteRow,
    api.Enum.WorksheetPermissionPoint.DeleteColumn,
    api.Enum.WorksheetPermissionPoint.SetCellStyle,
    api.Enum.WorksheetPermissionPoint.SetRowStyle,
    api.Enum.WorksheetPermissionPoint.EditExtraObject,
    api.Enum.WorksheetPermissionPoint.InsertHyperlink,
    api.Enum.WorksheetPermissionPoint.ManageCollaborator,
    api.Enum.WorksheetPermissionPoint.DeleteProtection
  ].map((point) => permission.setPoint(point, false)))
  // Keep row height and cell formatting locked while allowing column-width resizing.
  await permission.setPoint(api.Enum.WorksheetPermissionPoint.SetColumnStyle, true)
  const lastRow = Math.max(1, binding.rowsByMaterialKey.size)
  const protectedRanges = await Promise.all([
    worksheet.getRange(HEADER_ROW, 0, 1, Math.max(1, worksheet.getMaxColumns())).getRangePermission().protect({ name: 'BOM header', allowViewByOthers: true }),
    worksheet.getRange(1, 0, lastRow, 1).getRangePermission().protect({ name: 'BOM material keys', allowViewByOthers: true }),
    worksheet.getRange(1, 2, lastRow, 3).getRangePermission().protect({ name: 'BOM source status', allowViewByOthers: true })
  ])
  await Promise.all(protectedRanges.map((rule) => rule.setPoint(api.Enum.RangePermissionPoint.Edit, false)))
  binding.columns.forEach((column, index) => {
    const range = worksheet.getRange(1, CHARACTERISTIC_COLUMN_OFFSET + index, lastRow, 1)
    let builder = api.newDataValidation()
    if (column.enumValues.length) {
      builder = builder.requireValueInList(
        [...new Set(column.enumValues.flatMap((value) => [value.code, ...value.labels]))],
        false,
        true
      )
    } else if (column.valueType === 'boolean') {
      builder = builder.requireCheckbox('true', 'false')
    } else if (column.valueType === 'number') {
      builder = builder.requireNumberBetween(-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)
    } else {
      return
    }
    range.setDataValidation(builder.setAllowBlank(!column.required).setAllowInvalid(false).build())
  })
}

function applyWorksheetData(worksheet: FWorksheet, data: Partial<IWorksheetData>): void {
  const rowCount = data.rowCount ?? 1
  const columnCount = data.columnCount ?? 1
  const values: ICellData[][] = Array.from({ length: rowCount }, (_, row) =>
    Array.from({ length: columnCount }, (_, column) => data.cellData?.[row]?.[column] ?? {})
  )
  worksheet.getRange(0, 0, worksheet.getMaxRows(), worksheet.getMaxColumns()).clear()
  worksheet.getRange(0, 0, rowCount, columnCount).setValues(values)
  Object.entries(data.rowData ?? {}).forEach(([index, row]) => {
    if (row?.h) worksheet.setRowHeight(Number(index), row.h)
  })
  Object.entries(data.columnData ?? {}).forEach(([index, column]) => {
    if (column?.w) worksheet.setColumnWidth(Number(index), column.w)
    if (column?.hd) worksheet.hideColumns(Number(index), 1)
  })
  if (data.freeze) worksheet.setFreeze(data.freeze)
}

function isEditableCell(
  worksheet: FWorksheet,
  row: number,
  column: number,
  bindings: Map<string, BatchSheetBinding>
): boolean {
  if (row <= HEADER_ROW) return false
  const binding = bindings.get(worksheet.getSheetId())
  const materialKey = worksheet.getRange(row, MATERIAL_KEY_COLUMN).getValue()
  return Boolean(
    binding && typeof materialKey === 'string' && resolveCellBinding(binding, materialKey, column)?.editable
  )
}

function isEditablePaste(
  range: { startRow: number; endRow: number; startColumn: number; endColumn: number },
  worksheet: FWorksheet,
  text: string,
  bindings: Map<string, BatchSheetBinding>
): boolean {
  const lines = text ? text.replace(/\r/g, '').split('\n') : ['']
  const height = Math.max(1, lines.length)
  const width = Math.max(1, ...lines.map((line) => line.split('\t').length))
  for (let row = range.startRow; row < range.startRow + height; row += 1) {
    for (let column = range.startColumn; column < range.startColumn + width; column += 1) {
      if (!isEditableCell(worksheet, row, column, bindings)) return false
      const binding = bindings.get(worksheet.getSheetId())
      const key = worksheet.getRange(row, MATERIAL_KEY_COLUMN).getValue()
      const resolved = binding && typeof key === 'string' ? resolveCellBinding(binding, key, column) : undefined
      const pasted = lines[row - range.startRow]?.split('\t')[column - range.startColumn] ?? ''
      if (resolved?.cell?.required && !pasted.trim()) return false
    }
  }
  return true
}

function restoreBaseline(
  worksheet: FWorksheet,
  rowIndex: number,
  columnIndex: number,
  resolved: ReturnType<typeof resolveCellBinding>,
  suppressRef: React.MutableRefObject<boolean>
): void {
  if (!resolved) return
  suppressRef.current = true
  try {
    const baseline = resolved.cellKey === 'materialNo' ? resolved.row.materialNo ?? '' : resolved.cell?.displayValue ?? ''
    worksheet.getRange(rowIndex, columnIndex).setValue(baseline)
  } finally {
    suppressRef.current = false
  }
}

function applyDraftValue(
  workbook: FWorkbook | undefined,
  bindings: Map<string, BatchSheetBinding>,
  draft: BatchDraft,
  suppressRef: React.MutableRefObject<boolean>
): void {
  const worksheet = workbook?.getSheetBySheetId(draft.sheetId)
  const binding = bindings.get(draft.sheetId)
  if (!worksheet || !binding?.columns.length) return
  let rowIndex = -1
  for (let row = 1; row < worksheet.getMaxRows(); row += 1) {
    if (worksheet.getRange(row, MATERIAL_KEY_COLUMN).getValue() === draft.materialKey) {
      rowIndex = row
      break
    }
  }
  if (rowIndex < 0) return
  const columnIndex = draft.cellKey === 'materialNo'
    ? 1
    : [...binding.columnByIndex].find(([, column]) => column.cellKey === draft.cellKey)?.[0]
  if (columnIndex === undefined) return
  suppressRef.current = true
  try {
    worksheet.getRange(rowIndex, columnIndex).setValue(draft.displayValue)
  } finally {
    suppressRef.current = false
  }
}

function containsFormula(text: string): boolean {
  return text.replace(/\r/g, '').split(/[\n\t]/).some((value) => value.trimStart().startsWith('='))
}

function toDraftValue(value: string | number | boolean | null): string {
  return value === null ? '' : String(value)
}

function themeFromHost(): Theme {
  const primary = readCssVariable('--xui-color-primary', defaultTheme.primary[600])
  const background = readCssVariable('--xui-color-background', defaultTheme.gray[50])
  const foreground = readCssVariable('--xui-color-foreground', defaultTheme.gray[900])
  const border = readCssVariable('--xui-color-border', defaultTheme.gray[200])
  const success = readCssVariable('--xui-color-success', defaultTheme.green[600])
  const warning = readCssVariable('--xui-color-warning', defaultTheme.orange[500])
  const destructive = readCssVariable('--xui-color-destructive', defaultTheme.red[600])
  return {
    ...defaultTheme,
    white: background,
    black: foreground,
    primary: { ...defaultTheme.primary, 500: primary, 600: primary },
    gray: { ...defaultTheme.gray, 50: background, 200: border, 900: foreground },
    green: { ...defaultTheme.green, 500: success, 600: success },
    orange: { ...defaultTheme.orange, 500: warning, 600: warning },
    red: { ...defaultTheme.red, 500: destructive, 600: destructive }
  }
}

function readCssVariable(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}
