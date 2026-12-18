import * as XLSX from 'xlsx'
import type { ImportedInvoiceRow, ImportedMasterRow, SourceRole } from './types'

type CellValue = string | number | boolean | Date | null
type SourceParseResult =
  | { kind: 'invoices'; rows: ImportedInvoiceRow[] }
  | { kind: 'master'; rows: ImportedMasterRow[] }

const HEADER_ALIASES: Record<string, string[]> = {
  invoiceNo: ['invoice no', 'invoice_no', '发票号', 'sap发票号', 'sap发票凭证', '金税发票号'],
  referenceInvoiceNo: ['reference invoice no', 'reference_invoice_no', 'sap reference', 'sap参考发票号', '参考发票号'],
  customerCode: ['customer code', 'customer_code', '客户编码', '客户代码'],
  customerName: ['customer name', 'customer_name', '客户名称'],
  customerTaxNo: ['customer tax no', 'customer_tax_no', '纳税人识别号', '客户税号'],
  invoiceDate: ['invoice date', 'invoice_date', '开票日期', '凭证日期'],
  currency: ['currency', '币种'],
  materialCode: ['material code', 'material_code', '物料编码', '物料号'],
  materialName: ['material name', 'material_name', '物料名称', '物料描述'],
  materialGroup: ['material group', 'material_group', '物料组'],
  invoiceUser: ['invoice user', 'invoice_user', '开票用户'],
  incomeType: ['income type', 'income_type', '收入类型'],
  quantity: ['quantity', 'qty', '数量'],
  grossAmount: ['gross amount', 'gross_amount', '价税合计', '含税金额'],
  taxAmount: ['tax amount', 'tax_amount', '税额'],
  netAmount: ['net amount', 'net_amount', '未税金额', '不含税金额']
}

export async function parseSourceWorkbook(buffer: Buffer, role: SourceRole): Promise<SourceParseResult> {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true, raw: true })
  const sheetName = workbook.SheetNames[0]
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined
  if (!sheet) throw new Error('Workbook does not contain a worksheet')
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null })
  const headers = readHeaders(matrix[0] ?? [])
  const objects: Record<string, CellValue>[] = []
  for (let rowNumber = 1; rowNumber < matrix.length; rowNumber += 1) {
    const row = matrix[rowNumber] ?? []
    const object: Record<string, CellValue> = {}
    let nonEmpty = false
    headers.forEach((key, index) => {
      if (!key) return
      const value = normalizeCell(row[index])
      if (value !== null && `${value}`.trim()) nonEmpty = true
      object[key] = value
    })
    if (nonEmpty) objects.push(object)
  }
  if (!objects.length) throw new Error('Workbook does not contain data rows')

  if (role === 'sap_invoice' || role === 'golden_tax') {
    const sourceType = role === 'sap_invoice' ? 'sap' : 'golden_tax'
    const rows = objects.map((row, index): ImportedInvoiceRow => {
      const invoiceNo = requiredText(row['invoiceNo'], index, 'invoiceNo')
      const grossAmount = requiredNumber(row['grossAmount'], index, 'grossAmount')
      const taxAmount = numberValue(row['taxAmount']) ?? 0
      const netAmount = numberValue(row['netAmount']) ?? roundMoney(grossAmount - taxAmount)
      return {
        businessKey: `${sourceType}:${invoiceNo}:${textValue(row['materialCode']) ?? index + 1}`,
        sourceType,
        invoiceNo,
        referenceInvoiceNo: textValue(row['referenceInvoiceNo']),
        customerCode: textValue(row['customerCode']),
        customerName: textValue(row['customerName']),
        customerTaxNo: textValue(row['customerTaxNo']),
        invoiceDate: dateValue(row['invoiceDate']),
        currency: textValue(row['currency']) ?? 'CNY',
        materialCode: textValue(row['materialCode']),
        materialName: textValue(row['materialName']),
        materialGroup: textValue(row['materialGroup']),
        invoiceUser: textValue(row['invoiceUser']),
        incomeType: textValue(row['incomeType']),
        quantity: numberValue(row['quantity']),
        grossAmount,
        taxAmount,
        netAmount
      }
    })
    return { kind: 'invoices', rows }
  }

  const dataType = role === 'customer_master' ? 'customer' : 'material'
  const keyField = dataType === 'customer' ? 'customerCode' : 'materialCode'
  const rows = objects.map((row, index): ImportedMasterRow => {
    const entryKey = requiredText(row[keyField], index, keyField)
    return {
      entryKey,
      data: Object.fromEntries(
        Object.entries(row)
          .filter(([, value]) => value !== null)
          .map(([key, value]) => [key, serializeValue(value)])
      )
    }
  })
  return { kind: 'master', rows }
}

function readHeaders(headerRow: unknown[]) {
  return headerRow.map((cell) => {
    const raw = textValue(normalizeCell(cell))
    if (!raw) return ''
    const normalized = normalizeHeader(raw)
    const match = Object.entries(HEADER_ALIASES).find(([, aliases]) =>
      aliases.some((alias) => normalizeHeader(alias) === normalized)
    )
    return match?.[0] ?? raw.trim()
  })
}

function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, '')
}

function normalizeCell(value: unknown): CellValue {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'object' && 'result' in value) return normalizeCell(value.result)
  if (typeof value === 'object' && 'text' in value && typeof value.text === 'string') return value.text
  return String(value)
}

function requiredText(value: CellValue | undefined, index: number, field: string) {
  const text = textValue(value)
  if (!text) throw new Error(`Row ${index + 2} is missing required field ${field}`)
  return text
}

function requiredNumber(value: CellValue | undefined, index: number, field: string) {
  const number = numberValue(value)
  if (number === undefined) throw new Error(`Row ${index + 2} has invalid numeric field ${field}`)
  return number
}

function textValue(value: CellValue | undefined) {
  if (value === null || value === undefined) return undefined
  const text = value instanceof Date ? value.toISOString() : `${value}`
  const normalized = text.trim()
  return normalized || undefined
}

function numberValue(value: CellValue | undefined) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return undefined
  const normalized = value.replace(/,/g, '').replace(/[￥¥]/g, '').trim()
  if (!normalized) return undefined
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : undefined
}

function dateValue(value: CellValue | undefined) {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  const text = textValue(value)
  if (!text) return undefined
  const parsed = new Date(text.replace(/\//g, '-'))
  return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString().slice(0, 10)
}

function serializeValue(value: CellValue): string | number | boolean | null {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}
