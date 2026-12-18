import { createHash } from 'node:crypto'
import { DomainRuleViolation } from '../../domain/errors'
import { productRowSchema, type ProductRow } from './product-row-contracts'

export interface RowSource { id: string; revision?: string; chunks: { id: string; text: string; page?: number }[] }
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const clean = (value: string) => value.replace(/<br\s*\/?\s*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').trim()
const rowNumber = /^(?:序号|序|行号|项次|项号|no\.?|item|line)$/i
interface TextRow { start: number; end: number; quote: string; cells: string[]; header?: boolean; spans?: boolean; inherited?: Map<number, { start: number; end: number; quote: string }> }

/** Table-like content that survives parsing but cannot be attributed to a projected table. */
export interface UnprojectedRows { chunkId: string; tableIndex: number; rowCount: number; start: number; end: number; reason: 'table_fragment_without_header' | 'ordinal_conflict' | 'fragment_before_any_table' | 'product_row_not_projected' }
interface TableContext { tableId: string; noIndex: number; columns: number; columnPaths: string[][]; lastOrdinal: number; afterTotal?: boolean }

function productTableBody(table: TextRow[], noIndex: number, columns: number, afterTotal = false) {
  const rows = table.filter(row => {
    const label = clean(row.cells[noIndex] ?? '')
    if (/^(?:合计|总计|grand\s+total\b|total\b)/i.test(label)) { afterTotal = true; return false }
    if (/^(?:小计|subtotal\b)/i.test(label)) return false
    // A total can summarize a group, not the whole table. Keep its columns and
    // inspect every later numbered row, including malformed or restarted ordinals.
    // Contract prose can start with a duration or amount. A standalone ordinal
    // (even malformed punctuation) or matching columns still requires review.
    // OCR-split clause grids can start with a contact-number fragment; require
    // a different layout whose other cells all carry explicit clause labels.
    if (afterTotal && row.cells.length > 1 && row.cells.length !== columns &&
      row.cells.every((cell, index) => index === noIndex || /^第[一二三四五六七八九十百\d]+条[：:\s]/.test(clean(cell)))) return false
    if (/^\d/.test(label) && (row.cells.length === columns || /^\d[^\p{L}\s]*$/u.test(label))) afterTotal = false
    return !afterTotal
  })
  return { rows, afterTotal }
}

/** A projection of already governed text, not another document/OCR ingestion pipeline. */
export function sourceProductRows(source: RowSource): ProductRow[] {
  return projectSourceRows(source).rows
}

/** Reassociate an unchanged source row after rebuilding the ordered snapshot. */
export function productRowIdsForWrite(saved: ProductRow[], current: ProductRow[], canonical?: { sourceIds: Set<string>; savedRows: ProductRow[] }): string[] {
  const origin = (row: ProductRow) => hash([row.sourceId, row.chunkId, row.lineNo, row.start, row.end, row.quote])
  const origins = new Set(saved.map(origin))
  // Switching from index fragments to parsed blocks changes offsets and chunk IDs.
  // Only alias literal, complete row evidence unique in both manifests. A matching
  // line number or model alone cannot distinguish repeated tables or revisions.
  const content = (row: ProductRow) => hash([row.sourceId, row.lineNo, row.quote, row.cells.map(cell => [cell.columnPath.slice(-1), cell.rawValue])])
  const aliases = saved.flatMap(row => {
    if (!canonical?.sourceIds.has(row.sourceId)) return []
    const key = content(row), matches = current.filter(candidate => content(candidate) === key)
    if (matches.length !== 1 || canonical.savedRows.filter(candidate => content(candidate) === key).length !== 1) return []
    // A fragment can lose parent headers. Permit only added ancestors, never a
    // changed leaf, conflicting parent, reordered column or changed cell value.
    return row.cells.every((cell, i) => hash(matches[0].cells[i].columnPath.slice(-cell.columnPath.length)) === hash(cell.columnPath)) ? [matches[0].rowId] : []
  })
  return [...new Set([...saved.map(row => row.rowId), ...current.filter(row => origins.has(origin(row))).map(row => row.rowId), ...aliases])]
}

/** Projects every row the governed snapshot can prove, stitching parser-split continuation chunks
 *  back onto their table, and reports the fragments it refused to guess about. */
export function projectSourceRows(source: RowSource): { rows: ProductRow[]; unprojected: UnprojectedRows[] } {
  if (!source.revision) return { rows: [], unprojected: [] }
  const result: ProductRow[] = []
  const unprojected: UnprojectedRows[] = []
  let active: TableContext | undefined
  for (const chunk of source.chunks) {
    const tables: TextRow[][] = []
    for (const table of chunk.text.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)) {
      const rows: TextRow[] = []
      const pending = new Map<number, { quote: string; remaining: number; origin: { start: number; end: number; quote: string } }>()
      for (const tr of table[0].matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
        const matches = [...tr[0].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)]
        const start = table.index! + tr.index!
        const end = start + tr[0].length, cells: string[] = [], inherited = new Map<number, { start: number; end: number; quote: string }>()
        for (const [column, item] of pending) {
          cells[column] = item.quote; inherited.set(column, item.origin)
          if (--item.remaining <= 0) pending.delete(column)
        }
        let column = 0, invalid = false
        for (const cell of matches) {
          while (cells[column] !== undefined) column++
          const colspan = Number(cell[1].match(/colspan\s*=\s*["']?(\d+)/i)?.[1] ?? 1)
          const rowspan = Number(cell[1].match(/rowspan\s*=\s*["']?(\d+)/i)?.[1] ?? 1)
          if (colspan < 1 || colspan > 100 || rowspan < 1 || rowspan > 500 || column + colspan > 100) { invalid = true; break }
          for (let i = 0; i < colspan; i++) {
            if (cells[column] !== undefined) { invalid = true; break }
            cells[column] = cell[2]
            if (rowspan > 1) pending.set(column, { quote: cell[2], remaining: rowspan - 1, origin: { start, end, quote: tr[0] } })
            column++
          }
        }
        rows.push({ start, end, quote: tr[0], cells, header: /<th\b/i.test(tr[0]), spans: invalid, inherited })
      }
      tables.push(rows)
    }
    let block: TextRow[] = []
    const lines = [...chunk.text.matchAll(/[^\r\n]+/g)]
    for (let index = 0; index < lines.length; index++) {
      const match = lines[index]
      let line = match[0]
      // Parsed PDF cells can contain literal newlines. Join only a pipe-delimited
      // row with a closing delimiter before any new row or paragraph. Keep its
      // exact source slice so row/cell evidence and offsets remain authoritative.
      if (line.trim().startsWith('|') && !/(?<!\\)\|\s*$/.test(line)) {
        for (let next = index + 1; next < lines.length; next++) {
          const previous = lines[next - 1], continuation = lines[next]
          const gap = chunk.text.slice(previous.index! + previous[0].length, continuation.index!)
          if (!/^(?:\r\n|[\r\n])$/.test(gap) || continuation[0].trim().startsWith('|') || /<\/?(?:table|tr|td|th)\b/i.test(continuation[0])) break
          if (/(?<!\\)\|\s*$/.test(continuation[0])) {
            line = chunk.text.slice(match.index!, continuation.index! + continuation[0].length)
            index = next
            break
          }
        }
      }
      const parts = line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/)
      if ((parts.length >= 3 && !line.includes('<')) || (line.trim().startsWith('|') && (parts.length >= 2 || block.length > 0))) {
        if (parts.every(p => /^\s*:?-+:?\s*$/.test(p))) continue
        block.push({ start: match.index!, end: match.index! + line.length, quote: line, cells: parts.map(p => p.trim()) })
      } else if (block.length) { tables.push(block); block = [] }
    }
    if (block.length) tables.push(block)
    for (const [tableIndex, table] of tables.entries()) {
      const reportFragment = (reason: UnprojectedRows['reason'], content = table, rowCount = content.length) => {
        unprojected.push({ chunkId: chunk.id, tableIndex, rowCount, reason, start: content[0]?.start ?? 0, end: content[content.length - 1]?.end ?? 0 })
      }
      const headerIndex = table.findIndex(r => r.cells.some(c => rowNumber.test(clean(c).replace(/\s/g, ''))))
      if (headerIndex < 0) {
        // A parser-split continuation segment repeats data rows without the column header.
        // Stitch it onto the active table only when the column fingerprint and ascending
        // integer ordinals line up; otherwise surface it — never silently drop rows.
        const context = active
        if (!context) {
          const possibleProductRows = table.some(row => /^[1-9]\d*$/.test(clean(row.cells[0] ?? '')) &&
            row.cells.slice(1).some(cell => /^\d+(?:\.\d+)?(?:\s*\D+)?$/.test(clean(cell))) &&
            row.cells.slice(1).some(cell => /[\p{L}]/u.test(clean(cell))))
          reportFragment(possibleProductRows ? 'table_fragment_without_header' : 'fragment_before_any_table')
          continue
        }
        const body = productTableBody(table, context.noIndex, context.columns, context.afterTotal)
        active = { ...context, afterTotal: body.afterTotal }
        if (!body.rows.length) continue
        const candidates = body.rows.filter(r => !r.spans && !r.header && r.cells.length === context.columns)
        const numbered = candidates.filter(r => /^\d+$/.test(clean(r.cells[context.noIndex])))
        const ordinals = numbered.map(r => Number(clean(r.cells[context.noIndex])))
        const continues = ordinals.length > 0 && ordinals.every(n => Number.isInteger(n)) &&
          ordinals.every((n, i) => i === 0 ? n > context.lastOrdinal : n > ordinals[i - 1])
        if (!continues) {
          reportFragment(ordinals.length ? 'ordinal_conflict' : 'table_fragment_without_header', body.rows)
          continue
        }
        for (const row of candidates) {
          const parsed = emitRow(source, chunk, context.tableId, context.noIndex, context.columnPaths, row)
          if (parsed) result.push(parsed)
          else if (/^\d/.test(clean(row.cells[context.noIndex] ?? ''))) reportFragment('product_row_not_projected', [row])
        }
        const rejected = body.rows.filter(r => !candidates.includes(r) && /^\d/.test(clean(r.cells[context.noIndex] ?? '')))
        if (rejected.length) reportFragment('product_row_not_projected', rejected)
        active = { ...context, afterTotal: body.afterTotal, lastOrdinal: ordinals[ordinals.length - 1] }
        continue
      }
      const header = table[headerIndex]
      if (header.spans) { reportFragment('product_row_not_projected'); continue }
      const noIndex = header.cells.findIndex(c => rowNumber.test(clean(c).replace(/\s/g, '')))
      const dataStart = table.findIndex((r, i) => i > headerIndex && /^\d+(?:[.\-]\d+)*$/.test(clean(r.cells[noIndex] ?? '')))
      // A split can contain only the header. Retain its columns for the next fragment;
      // a nonnumeric body still needs review and must not be mistaken for an empty header.
      const headerOnly = dataStart < 0 && table.slice(headerIndex + 1).every(r => r.header && !r.spans)
      if (dataStart < 0 && !headerOnly) { reportFragment('product_row_not_projected', table, Math.max(0, table.length - headerIndex - 1)); continue }
      const headers = table.slice(headerIndex, headerOnly ? undefined : dataStart)
      const tableId = hash([source.id, source.revision, chunk.id, tableIndex, header.quote])
      const columnPaths = header.cells.map((_, index) => [...new Set(headers.map(h => clean(h.cells[index] ?? '')
        .replace(/(\p{Script=Han})\s*[\r\n]+\s*(?=\p{Script=Han})/gu, '$1').replace(/[\r\n]+/g, ' ')).filter(Boolean))].slice(0, 8))
      if (headerOnly) { active = { tableId, noIndex, columns: header.cells.length, columnPaths, lastOrdinal: 0 }; continue }
      const emitted: number[] = []
      const body = productTableBody(table.slice(dataStart), noIndex, header.cells.length)
      for (const row of body.rows) {
        const parsed = emitRow(source, chunk, tableId, noIndex, columnPaths, row)
        if (parsed) { result.push(parsed); emitted.push(Number(parsed.lineNo)) }
        else if (/^\d/.test(clean(row.cells[noIndex] ?? ''))) reportFragment('product_row_not_projected', [row])
      }
      if (emitted.length) active = { tableId, noIndex, columns: header.cells.length, columnPaths, lastOrdinal: Math.max(...emitted), afterTotal: body.afterTotal }
    }
  }
  return { rows: result, unprojected }
}

function emitRow(source: RowSource, chunk: { id: string; page?: number }, tableId: string, noIndex: number, columnPaths: string[][], row: TextRow): ProductRow | undefined {
  if (row.spans || row.header || row.cells.length !== columnPaths.length) return undefined
  const lineNo = clean(row.cells[noIndex])
  if (!/^\d+(?:[.\-]\d+)*$/.test(lineNo)) return undefined
  const cells = row.cells.map((quote, index) => ({ columnPath: columnPaths[index], rawValue: clean(quote), quote,
    ...(row.inherited?.has(index) ? { inheritedFrom: row.inherited.get(index) } : {}) }))
  if (cells.some(c => !c.columnPath.length)) return undefined
  if (row.quote.length > 32000 || cells.some(c => c.quote.length > 8000) || cells.length > 100) return undefined
  return productRowSchema.parse({ sourceId: source.id, sourceRevision: source.revision, chunkId: chunk.id, ...(chunk.page ? { page: chunk.page } : {}),
    rowId: hash([tableId, row.start, row.quote]), tableId, lineNo, quote: row.quote, start: row.start, end: row.end, cells })
}

export function selectProductRows(sources: RowSource[], rowIds: string[], lineNo: string) {
  const available = sources.flatMap(sourceProductRows)
  const rows = [...new Set(rowIds)].map(id => {
    const row = available.find(r => r.rowId === id)
    if (!row) throw new DomainRuleViolation('product_row_unavailable', 'Re-read document_read_source and copy a current productRows[].rowId')
    if (row.lineNo !== lineNo) throw new DomainRuleViolation('product_row_identity_mismatch', `Selected row ${row.lineNo} does not belong to product line ${lineNo}`)
    return row
  })
  if (!rows.length) throw new DomainRuleViolation('product_row_required', 'A row selection cannot be empty. Omit rowIds to save source evidence without a row association.')
  return { schemaVersion: 1 as const, rows }
}

export function autoProductRows(sources: RowSource[], identity: { lineNo: string; equipmentTag?: string; model: string }) {
  const rows = sources.flatMap(sourceProductRows).filter(r => {
    if (r.lineNo !== identity.lineNo) return false
    // Legacy intake sometimes joined series and frame into model. An explicit
    // equipment-tag column plus ordinal is a stronger identity than that label.
    if (identity.equipmentTag) return r.cells.some(c =>
      /^(?:位号|设备位号|设备编号|equipment\s*tag|tag(?:\s*(?:no\.?|number))?)$/i.test(c.columnPath[c.columnPath.length - 1] ?? '') &&
      c.rawValue.replace(/\s/g, '') === identity.equipmentTag!.replace(/\s/g, ''))
    return r.cells.some(c => c.rawValue === identity.model)
  })
  // Multiple distinct tables may contain the same ordinal: they must not be auto-associated.
  return rows.length === 1 ? { schemaVersion: 1 as const, rows } : undefined
}

export function assertProductRowIdentity(raw: { rows: ProductRow[] }, identity: { model: string; equipmentTag?: string; orderQuantity: number | null }) {
  const normalize = (v: string) => v.replace(/[\s–—]/g, '').toLowerCase()
  for (const row of raw.rows) {
    const modelCells = row.cells.filter(c => /型号|model|产品系列|product series/i.test(c.columnPath.join(' ')))
    const candidates = modelCells.length ? modelCells : row.cells
    if (!candidates.some(c => normalize(c.rawValue) === normalize(identity.model))) throw new DomainRuleViolation('product_row_identity_mismatch',
      `product.model must copy a model cell from selected line ${row.lineNo}. Source model values: ${JSON.stringify(candidates.map(c => c.rawValue))}. Do not substitute or append frame size, power or pole count. Correct product.model and resubmit only this product; retain the selected rowIds.`)
    if (identity.equipmentTag && !row.cells.some(c => normalize(c.rawValue) === normalize(identity.equipmentTag!))) throw new DomainRuleViolation('product_row_identity_mismatch', 'Equipment tag must occur in this source row')
    const quantities = row.cells.filter(c => /^(?:数量|订货数量|订单数量|quantity|qty)$/i.test(c.columnPath[c.columnPath.length - 1] ?? ''))
    if (identity.orderQuantity !== null && quantities.length && !quantities.some(c => Number(c.rawValue.match(/^\s*([\d.]+)(?:\s*[^\d.]*)?$/)?.[1]) === identity.orderQuantity)) throw new DomainRuleViolation('product_row_quantity_mismatch', 'Copy the order quantity from this product row')
  }
}
