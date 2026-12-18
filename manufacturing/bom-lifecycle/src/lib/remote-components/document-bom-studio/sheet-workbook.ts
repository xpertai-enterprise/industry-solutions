import { type ICellData, type IObjectArrayPrimitiveType, type IRange, type IWorkbookData, type IWorksheetData } from '@univerjs/core'
import { utils, type CellAddress, type WorkBook } from 'xlsx'
import { LocaleType } from '@univerjs/core'
import { findPreviewQuote } from '../../document-bom/original-evidence'

export interface SheetMatch { sheet: string; row: number; column: number }

const maxRows = 5000
const maxColumns = 200

type SheetCell = { t: string; v?: unknown; w?: string; z?: string }
type SheetRange = { s: CellAddress; e: CellAddress }

function cellValue(cell: SheetCell): ICellData {
  if (cell.t === 'n') {
    const data: ICellData = { v: cell.v as number }
    if (cell.z) data.s = { n: { pattern: cell.z } }
    return data
  }
  if (cell.t === 'b') return { v: Boolean(cell.v) }
  return { v: cell.w ?? (cell.v === undefined || cell.v === null ? '' : String(cell.v)) }
}

function sheetRange(sheet: Record<string, unknown>) {
  const ref = (sheet['!ref'] as string | undefined) ?? 'A1'
  const range = utils.decode_range(ref)
  return { range, rowEnd: Math.min(range.e.r, range.s.r + maxRows - 1), columnEnd: Math.min(range.e.c, range.s.c + maxColumns - 1) }
}

/**
 * Converts a SheetJS workbook into Univer's read-only workbook model. Column
 * widths, merged cells and row heights come from the original file so the
 * preview reflects the source layout instead of a uniform grid.
 */
export function convertWorkbookData(book: WorkBook): IWorkbookData {
  const sheets: Record<string, Partial<IWorksheetData>> = {}
  book.SheetNames.forEach((name, index) => {
    const sheet = book.Sheets[name] as Record<string, unknown> | undefined
    const { range, rowEnd, columnEnd } = sheetRange(sheet ?? {})
    const cellData: Record<number, Record<number, ICellData>> = {}
    for (let row = range.s.r; row <= rowEnd; row++) {
      for (let column = range.s.c; column <= columnEnd; column++) {
        const cell = sheet?.[utils.encode_cell({ r: row, c: column })] as SheetCell | undefined
        if (!cell || cell.v === undefined || cell.v === null || cell.t === 'z') continue
        cellData[row] = cellData[row] ?? {}
        cellData[row][column] = cellValue(cell)
      }
    }
    const columnData: IObjectArrayPrimitiveType<{ w: number }> = {}
    for (const [index, column] of ((sheet?.['!cols'] as Array<{ wpx?: number; w?: number }> | undefined) ?? []).entries()) {
      const width = column?.wpx ?? (column?.w ? Math.round(column.w * 8) : 0)
      if (width > 0) columnData[index] = { w: width }
    }
    const rowData: IObjectArrayPrimitiveType<{ h: number }> = {}
    for (const [index, row] of ((sheet?.['!rows'] as Array<{ hpx?: number; hpt?: number }> | undefined) ?? []).entries()) {
      const height = row?.hpx ?? (row?.hpt ? Math.round(row.hpt * 96 / 72) : 0)
      if (height > 0) rowData[index] = { h: height }
    }
    const mergeData: IRange[] = ((sheet?.['!merges'] as SheetRange[] | undefined) ?? [])
      .map((merge) => ({ startRow: merge.s.r, startColumn: merge.s.c, endRow: merge.e.r, endColumn: merge.e.c }))
    sheets[`sheet-${index}`] = {
      id: `sheet-${index}`, name,
      rowCount: rowEnd + 1, columnCount: Math.max(columnEnd + 1, 8),
      defaultRowHeight: 20, defaultColumnWidth: 88,
      cellData, columnData, rowData, mergeData
    }
  })
  return { id: 'source-sheet-preview', name: 'source-sheet-preview', appVersion: '0.25.1', locale: 'zh-CN' as LocaleType, sheetOrder: book.SheetNames.map((_, index) => `sheet-${index}`), sheets, styles: {} }
}

function eachCell(book: WorkBook, visit: (sheet: string, row: number, column: number, text: string) => void) {
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name] as Record<string, unknown> | undefined
    if (!sheet) continue
    const { range, rowEnd, columnEnd } = sheetRange(sheet)
    for (let row = range.s.r; row <= rowEnd; row++) {
      for (let column = range.s.c; column <= columnEnd; column++) {
        const cell = sheet[utils.encode_cell({ r: row, c: column })] as SheetCell | undefined
        const text = cell ? (cell.w ?? (cell.v === undefined || cell.v === null ? '' : String(cell.v))) : ''
        if (text.trim()) visit(name, row, column, text)
      }
    }
  }
}

export function findSheetQuoteMatches(book: WorkBook, quote: string, limit = 50): SheetMatch[] {
  if (!quote.trim()) return []
  const matches: SheetMatch[] = []
  eachCell(book, (sheet, row, column, text) => {
    if (matches.length >= limit) return
    if (findPreviewQuote(text, quote).length) matches.push({ sheet, row, column })
  })
  return matches
}

export function findSheetTermMatches(book: WorkBook, term: string, limit = 50): SheetMatch[] {
  const needle = term.trim().toLowerCase()
  if (!needle) return []
  const matches: SheetMatch[] = []
  eachCell(book, (sheet, row, column, text) => {
    if (matches.length >= limit) return
    if (text.toLowerCase().includes(needle)) matches.push({ sheet, row, column })
  })
  return matches
}
