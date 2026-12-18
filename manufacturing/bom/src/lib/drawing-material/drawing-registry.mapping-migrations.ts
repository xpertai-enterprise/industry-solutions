import type { DrawingOutputColumnMapping } from './drawing-material.entities'
import { LEAD_WIRE_EXCEL_COLUMNS } from './drawing-registry.seeds'

const LEGACY_CONNECTOR_OVERFLOW_COLUMN = 'BW'
const LEGACY_CONNECTOR_OVERFLOW_PATH = 'connector[7]'
const LEAD_WIRE_CONNECTOR_FIX_COLUMNS = new Set([
  'BH',
  'BI',
  'BJ',
  'BK',
  'BL',
  'BM',
  'BN',
  'BO',
  'BP',
  'BQ',
  'BR',
  'BS',
  'BT',
  'BU',
  'BV',
  'BW'
])

export function repairLegacyLeadWireConnectorColumns(
  columns: DrawingOutputColumnMapping[] | undefined
): { columns: DrawingOutputColumnMapping[]; repaired: boolean } {
  if (!columns?.some(
    (column) =>
      column.column.trim().toUpperCase() === LEGACY_CONNECTOR_OVERFLOW_COLUMN &&
      column.componentPath === LEGACY_CONNECTOR_OVERFLOW_PATH
  )) {
    return { columns: columns ?? [], repaired: false }
  }

  const correctedByColumn = new Map(
    LEAD_WIRE_EXCEL_COLUMNS.filter((column) => LEAD_WIRE_CONNECTOR_FIX_COLUMNS.has(column.column)).map((column) => [
      column.column,
      column
    ])
  )
  return {
    columns: columns.map((column) => {
      const columnName = column.column.trim().toUpperCase()
      return correctedByColumn.get(columnName) ?? column
    }),
    repaired: true
  }
}
