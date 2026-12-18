import ExcelJS from 'exceljs'
import {
  ReconciliationAuditEvent,
  ReconciliationBatch,
  ReconciliationExceptionCase,
  ReconciliationInvoiceRecord,
  ReconciliationRule,
  ReconciliationRun
} from './entities'
import type { BatchTotals, SourceReadiness, SourceRole } from './types'
import { normalizeUploadedFileName, repairUtf8Mojibake } from './file-names'

const DEFAULT_TOTALS: BatchTotals = {
  sapGross: 0,
  goldenGross: 0,
  differenceGross: 0,
  invoiceCount: 0,
  matchedCount: 0,
  exceptionCount: 0,
  blockingCount: 0,
  customerCount: 0
}

export function batchDto(batch: ReconciliationBatch) {
  return {
    id: batch.id,
    batchCode: batch.batchCode,
    companyCode: batch.companyCode,
    companyName: batch.companyName,
    fiscalYear: batch.fiscalYear,
    period: batch.period,
    revisionNo: batch.revisionNo,
    status: batch.status,
    sourceReadiness: normalizeSourceReadiness(batch.sourceReadiness),
    totals: batch.totals ?? { ...DEFAULT_TOTALS },
    parentBatchId: batch.parentBatchId,
    sealedAt: batch.sealedAt?.toISOString(),
    updatedAt: batch.updatedAt?.toISOString(),
    rowVersion: batch.rowVersion
  }
}

export function invoiceDto(row: ReconciliationInvoiceRecord) {
  return {
    id: row.id,
    invoiceNo: row.invoiceNo,
    referenceInvoiceNo: row.referenceInvoiceNo,
    customerCode: row.customerCode,
    customerName: row.customerName,
    customerTaxNo: row.customerTaxNo,
    invoiceDate: row.invoiceDate,
    currency: row.currency,
    materialCode: row.materialCode,
    materialName: row.materialName,
    quantity: row.quantity,
    grossAmount: row.grossAmount,
    taxAmount: row.taxAmount,
    netAmount: row.netAmount,
    materialGroup: row.materialGroup,
    invoiceUser: row.invoiceUser,
    incomeType: row.incomeType,
    status: row.status,
    matchedRecordId: row.matchedRecordId,
    grossDifference: row.grossDifference,
    taxDifference: row.taxDifference,
    netDifference: row.netDifference,
    rowVersion: row.rowVersion
  }
}

export function exceptionDto(item: ReconciliationExceptionCase) {
  return {
    id: item.id,
    invoiceRecordId: item.invoiceRecordId,
    type: item.type,
    severity: item.severity,
    status: item.status,
    title: item.title,
    reason: item.reason,
    evidence: item.evidence,
    aiSuggestion: item.aiSuggestion,
    decision: item.decision,
    ownerId: item.ownerId,
    reviewNote: item.reviewNote,
    reviewedAt: item.reviewedAt?.toISOString(),
    createdAt: item.createdAt?.toISOString()
  }
}

export function ruleDto(item: ReconciliationRule) {
  return {
    id: item.id,
    ruleCode: item.ruleCode,
    name: item.name,
    ruleType: item.ruleType,
    status: item.status,
    version: item.version,
    priority: item.priority,
    effectiveFrom: item.effectiveFrom,
    effectiveTo: item.effectiveTo,
    conditionJson: item.conditionJson,
    actionJson: item.actionJson,
    description: item.description,
    updatedAt: item.updatedAt?.toISOString()
  }
}

export function runDto(item: ReconciliationRun) {
  return {
    id: item.id,
    batchId: item.batchId,
    status: item.status,
    phase: item.phase,
    progress: item.progress,
    jobId: item.jobId,
    execution: item.execution ?? null,
    metrics: item.metrics,
    startedAt: item.startedAt?.toISOString(),
    finishedAt: item.finishedAt?.toISOString(),
    errorMessage: item.errorMessage,
    createdAt: item.createdAt?.toISOString()
  }
}

export function auditDto(item: ReconciliationAuditEvent) {
  return {
    id: item.id,
    execution: item.execution ?? null,
    entityType: item.entityType,
    entityId: item.entityId,
    action: item.action,
    summary: repairUtf8Mojibake(item.summary),
    detail: item.detail,
    createdById: item.createdById,
    createdAt: item.createdAt?.toISOString()
  }
}

export function addSheet(workbook: ExcelJS.Workbook, name: string, rows: Array<Array<unknown>>) {
  const sheet = workbook.addWorksheet(name)
  rows.forEach((row) => sheet.addRow(row))
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  sheet.autoFilter = { from: 'A1', to: { row: 1, column: rows[0]?.length ?? 1 } }
  const header = sheet.getRow(1)
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } }
  header.alignment = { vertical: 'middle' }
  header.height = 26
  sheet.columns.forEach((column) => {
    column.width = Math.min(36, Math.max(12, ...(column.values ?? []).map((value) => `${value ?? ''}`.length + 2)))
  })
}

export function cloneReadiness(): SourceReadiness {
  return {
    golden_tax: { ready: false },
    sap_invoice: { ready: false },
    customer_master: { ready: false },
    material_master: { ready: false }
  }
}

export function normalizeSourceReadiness(
  readiness?: SourceReadiness | null
): SourceReadiness {
  const normalized = cloneReadiness()
  for (const role of Object.keys(normalized) as SourceRole[]) {
    const item = readiness?.[role]
    if (!item) continue
    normalized[role] = {
      ...item,
      ...(item.fileName
        ? { fileName: normalizeUploadedFileName(item.fileName) }
        : {})
    }
  }
  return normalized
}

export function sourceRoleLabel(role: SourceRole) {
  return {
    golden_tax: '金税发票明细样例',
    sap_invoice: 'SAP 销售发票',
    customer_master: '客户主数据样例',
    material_master: '物料/开票用户主数据'
  }[role]
}

export function normalizePage(value?: number) {
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : 1
}

export function normalizePageSize(value?: number, max = 200) {
  return Number.isInteger(value) && Number(value) > 0 ? Math.min(max, Number(value)) : 25
}

export function escapeLike(value: string) {
  return value.trim().replace(/[%_]/g, '')
}

export function safeFileName(value: string) {
  return normalizeUploadedFileName(value)
}

export function copyWithoutGenerated<T extends {
  id: string
  createdAt: Date
  updatedAt: Date
  rowVersion?: number
}>(value: T) {
  const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, rowVersion: _rowVersion, ...copy } = value
  return copy
}

export function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function safeError(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
