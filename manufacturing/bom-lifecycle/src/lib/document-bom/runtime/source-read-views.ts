import { evidenceRefFor } from './evidence-refs'
import { projectSourceRows, type RowSource, type UnprojectedRows } from './product-source-rows'
import { z } from 'zod/v3'

export const readViewSchema = z.enum(['text', 'rows', 'refs'])
export const readQuerySchema = z.object({ offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(500).default(100), view: readViewSchema.default('text') }).strict()

export interface SlimRowTable { tableId: string; chunkId: string; page?: number; headers: string[][] }
export interface SlimProductRow { rowId: string; tableId: string; chunkId: string; page?: number; lineNo: string; cells: string[]; cellRefIds: string[] }
export interface SlimClauseRef { refId: string; chunkId: string; page?: number; preview: string }

/**
 * Character budget for one document_read_source page. Row/quote/offset duplication stays server-side,
 * so a whole contract table page must fit the model context together with the agent's own reasoning.
 */
export const MAX_READ_CHARS = 48_000

/**
 * Slim row projection for model selection. rowId and cellRefIds reuse the write-time catalog formulas,
 * so the model can echo them back without the server recomputing different identities. Raw row/cell
 * quotes and offsets never leave the server; resolveProductEvidence and selectProductRows rebuild them.
 */
export function slimRowView(source: RowSource): { tables: SlimRowTable[]; rows: SlimProductRow[]; unprojected: UnprojectedRows[] } {
  if (!source.revision) return { tables: [], rows: [], unprojected: [] }
  const chunks = new Map(source.chunks.map(chunk => [chunk.id, chunk]))
  const tables = new Map<string, SlimRowTable>()
  const rows: SlimProductRow[] = []
  const { rows: projected, unprojected } = projectSourceRows(source)
  for (const row of projected) {
    const chunk = chunks.get(row.chunkId)
    if (!chunk) continue
    if (!tables.has(row.tableId)) tables.set(row.tableId, { tableId: row.tableId, chunkId: row.chunkId, ...(chunk.page ? { page: chunk.page } : {}), headers: row.cells.map(cell => cell.columnPath) })
    rows.push({ rowId: row.rowId, tableId: row.tableId, chunkId: row.chunkId, ...(chunk.page ? { page: chunk.page } : {}), lineNo: row.lineNo ?? '',
      cells: row.cells.map(cell => cell.rawValue),
      cellRefIds: row.cells.map(cell => evidenceRefFor(source, chunk, cell.quote, row, cell.columnPath)?.refId ?? '') })
  }
  return { tables: [...tables.values()], rows, unprojected }
}

/** Advance one array page under a character budget; returns the delivered slice and whether items were withheld. */
export function budgetPage<T>(items: T[], offset: number, limit: number, size: (item: T) => number, budget = MAX_READ_CHARS): { items: T[]; truncated: boolean } {
  const page: T[] = []
  let chars = 0
  for (const item of items.slice(offset, offset + limit)) {
    const cost = size(item)
    if (page.length && chars + cost > budget) break
    page.push(item)
    chars += cost
  }
  return { items: page, truncated: offset + page.length < items.length }
}
