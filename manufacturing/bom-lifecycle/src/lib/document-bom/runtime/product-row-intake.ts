import { DomainRuleViolation } from '../../domain/errors'
import type { DocumentProductInput } from './contracts'
import type { ProductRow } from './product-row-contracts'
import { identificationHash, type identifyProductScope } from './product-identification'
import type { ProductColumnMapping } from './product-identification-contracts'

type Scope = ReturnType<typeof identifyProductScope>
const headers: Record<keyof ProductColumnMapping, RegExp> = {
  name: /^(?:设备名称|产品名称|物料名称|货物名称|名称|品名|product\s*name|description|name)$/i,
  model: /^(?:设备型号|产品型号|型号|规格型号|model|product\s*model)$/i,
  orderQuantity: /^(?:订货数量|订单数量|采购数量|数量|quantity|qty)(?:[（(][^）)]+[）)])?$/i,
  unit: /^(?:计量单位|单位|unit|uom)$/i,
  equipmentTag: /^(?:设备位号|设备编号|位号|equipment\s*tag|tag)$/i,
}
export function productColumnMapping(row: ProductRow): ProductColumnMapping {
  const result: ProductColumnMapping = {}
  for (const key of Object.keys(headers) as (keyof ProductColumnMapping)[]) {
    const matches = row.cells.flatMap((cell,index) => headers[key].test(cell.columnPath[cell.columnPath.length - 1]?.replace(/\s+/g, ' ').trim() ?? '') ? [index] : [])
    if (matches.length === 1) result[key] = matches[0]
  }
  return result
}
export function restoreProductRow(row: ProductRow, overrides: ProductColumnMapping = {}): DocumentProductInput {
  const mapping = { ...productColumnMapping(row), ...overrides }
  const value = (key: keyof ProductColumnMapping) => mapping[key] === undefined ? undefined : row.cells[mapping[key]!] ?.rawValue.trim()
  const name = value('name'), model = value('model'), quantity = value('orderQuantity')
  if (!name || !model || !quantity) throw new DomainRuleViolation('product_columns_ambiguous', 'Select name, model and orderQuantity column indexes from this table; do not rewrite source values')
  // Only a bare positive decimal or a number followed by an explicit unit is unambiguous.
  const parsed = quantity.match(/^(\d+(?:\.\d+)?)\s*([^\d\s.,]+)?$/)
  if (!parsed || Number(parsed[1]) <= 0) throw new DomainRuleViolation('product_quantity_ambiguous', 'Order quantity is not an unambiguous positive number; inspect the source and use an evidence-backed correction')
  const quantityHeader = row.cells[mapping.orderQuantity!].columnPath.slice(-1)[0] ?? ''
  const headerUnit = quantityHeader.match(/[（(]([^）)]+)[）)]$/)?.[1].trim()
  const unit = value('unit') || parsed[2] || headerUnit
  if (!unit) throw new DomainRuleViolation('product_unit_missing', 'The source row or quantity header must supply the unit; use the evidence-backed product tool when the unit is in prose')
  return { lineNo: row.lineNo!, name, model, orderQuantity: Number(parsed[1]), unit,
    ...(value('equipmentTag') ? { equipmentTag: value('equipmentTag') } : {}),
    rawExtraction: { schemaVersion: 1, rows: [row] },
    sourceReferences: [{ sourceId: row.sourceId, sourceRevision: row.sourceRevision, chunkId: row.chunkId, ...(row.page ? { page: row.page } : {}), quote: row.quote }],
  }
}
export function productIntakeBatch(scope: Scope, caseId: string, executionOperationId: string) {
  const rows: ProductRow[] = []
  let chars = 0
  for (const row of scope.pending) {
    const cost = JSON.stringify(row.cells.map(c => c.rawValue)).length + 400
    if (rows.length >= 20 || (rows.length && chars + cost > 24000)) break
    rows.push(row); chars += cost
  }
  const tables = [...new Set(rows.map(r => r.tableId))].map(tableId => {
    const row = rows.find(r => r.tableId === tableId)!
    return { tableId, headers: row.cells.map(c => c.columnPath), suggestedColumns: productColumnMapping(row) }
  })
  return { batchRef: identificationHash({ caseId, executionOperationId, fingerprint: scope.summary.fingerprint }),
    tables, rows: rows.map(row => ({ rowId: row.rowId, tableId: row.tableId, lineNo: row.lineNo, cells: row.cells.map(c => c.rawValue) })) }
}

/** A repeated model can stand in for the name only if no unique source name is available. */
export function sourceProductName(product: Pick<DocumentProductInput, 'name' | 'model'>, rows: ProductRow[] = []) {
  if (product.name !== product.model || !rows.length) return product.name
  const names = new Set(rows.map(row => {
    const columns = productColumnMapping(row)
    if (columns.name === undefined || columns.model === undefined || row.cells[columns.model].rawValue.trim() !== product.model) return undefined
    return row.cells[columns.name].rawValue.trim()
  }))
  const [name] = names
  return names.size === 1 && name && name.length <= 300 ? name : product.name
}
