import ExcelJS from 'exceljs'
import type { Repository } from 'typeorm'
import type { SalesReconciliationService } from './reconciliation.service'
import type { ReconciliationAuditEvent, ReconciliationBatch } from './entities'
import type { ReconciliationScope } from './types'
import { addSheet } from './reconciliation-view-model'
import { scopeWhere } from './scope'
export type ExportSelection = { details?: boolean; customers?: boolean; exceptions?: boolean; audit?: boolean }
export async function buildReconciliationExport(service: SalesReconciliationService, auditEvents: Repository<ReconciliationAuditEvent>, scope: ReconciliationScope, batch: ReconciliationBatch, selection: ExportSelection) {
  const batchId = batch.id
    const include = {
      details: selection.details !== false,
      customers: selection.customers !== false,
      exceptions: selection.exceptions !== false,
      audit: selection.audit !== false
    }
    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'Xpert Sales Reconciliation'
    workbook.created = new Date()
    if (include.details) {
      const details = await service.listInvoices(scope, batchId, { page: 1, pageSize: 1000 })
      addSheet(workbook, '发票明细', [
        ['SAP发票号', '客户编码', '客户名称', '开票日期', '物料号', '物料名称', '价税合计', '税额', '未税金额', '物料组', '开票用户', '收入类型', '状态', '价税差异', '税额差异'],
        ...details.items.map((row) => [
          row.invoiceNo, row.customerCode, row.customerName, row.invoiceDate, row.materialCode, row.materialName,
          row.grossAmount, row.taxAmount, row.netAmount, row.materialGroup, row.invoiceUser, row.incomeType,
          row.status, row.grossDifference, row.taxDifference
        ])
      ])
    }
    if (include.customers) {
      const customers = await service.listCustomerSummaries(scope, batchId, { page: 1, pageSize: 1000 })
      addSheet(workbook, '客户汇总', [
        ['客户编码', '客户名称', '发票数', 'SAP价税合计', '金税价税合计', '价税差异', 'SAP税额', '金税税额', '税额差异'],
        ...customers.items.map((row) => [
          row.customerCode, row.customerName, row.invoiceCount, row.sapGross, row.goldenGross,
          row.grossDifference, row.sapTax, row.goldenTax, row.taxDifference
        ])
      ])
    }
    if (include.exceptions) {
      const cases = await service.listExceptions(scope, batchId, { page: 1, pageSize: 1000 })
      addSheet(workbook, '异常复核', [
        ['异常ID', '类型', '严重度', '状态', '标题', '原因', 'AI建议', '处理决定', '负责人', '复核备注'],
        ...cases.items.map((item) => [
          item.id, item.type, item.severity, item.status, item.title, item.reason,
          item.aiSuggestion, item.decision, item.ownerId, item.reviewNote
        ])
      ])
    }
    if (include.audit) {
      const events = await auditEvents.find({
        where: { ...scopeWhere<ReconciliationAuditEvent>(scope), batchId },
        order: { createdAt: 'ASC' }
      })
      addSheet(workbook, '审计轨迹', [
        ['时间', '对象类型', '对象ID', '动作', '摘要', '操作者'],
        ...events.map((event) => [
          event.createdAt.toISOString(), event.entityType, event.entityId, event.action, event.summary, event.createdById
        ])
      ])
    }
    const output = await workbook.xlsx.writeBuffer()
    return {
      buffer: Buffer.from(output),
      fileName: `${batch.batchCode}-sales-reconciliation-result.xlsx`
    }
}
