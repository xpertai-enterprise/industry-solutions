import { Injectable } from '@nestjs/common'
import { Workbook, type Row } from 'exceljs'
import type { CostAnalysisLine } from './cost-analysis'

export interface QuotationExcelModel {
  caseNo: string
  projectName: string
  customerName?: string | null
  customerCode?: string | null
  technicalBomRevision: number
  quotationNo: string
  revision: number
  status: string
  currency: string
  validUntil?: string | null
  subtotalAmount: number
  taxRate: number
  taxAmount: number
  totalAmount: number
  lines: Array<{ position: number; itemCode: string; description: string; specification?: string | null; quantity: number; unit: string; unitPrice: number; lineAmount: number; remark?: string | null }>
  costing: {
    revision: number
    status: string
    lockedAt?: string | null
    materialCost: number
    scrapCost: number
    manufacturingCost: number
    salesCost: number
    totalCost: number
    targetGrossMarginRate: number
    assumptions: Record<string, unknown>
    lines: CostAnalysisLine[]
  }
}

const COLORS = { primary: 'FF315C52', title: 'FF111827', card: 'FFF3F4F6', border: 'FFD1D5DB', white: 'FFFFFFFF', success: 'FF047857', warning: 'FFD97706', danger: 'FFDC2626' }

@Injectable()
export class QuotationExcelService {
  async export(model: QuotationExcelModel, locale?: string) {
    const zh = locale?.toLowerCase().replace(/_/g, '-').startsWith('zh') !== false
    const workbook = new Workbook()
    workbook.creator = 'Xpert BOM Lifecycle'
    workbook.created = new Date()
    addCostAnalysisSheet(workbook, model, zh)
    addCustomerQuotationSheet(workbook, model, zh)
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer())
    return { buffer, fileName: `${safeFileName(model.quotationNo)}-${zh ? '成本报价簿' : 'costing-quotation-workbook'}.xlsx` }
  }
}

function addCostAnalysisSheet(workbook: Workbook, model: QuotationExcelModel, zh: boolean) {
  const sheet = workbook.addWorksheet(zh ? '成本分析表' : 'Cost Analysis', { views: [{ state: 'frozen', xSplit: 2, ySplit: 9, topLeftCell: 'C10', activeCell: 'C10', showGridLines: true }] })
  sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, horizontalCentered: true, margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.15, footer: 0.15 } }
  sheet.mergeCells('A1:F1')
  sheet.mergeCells('G1:H1')
  sheet.getCell('A1').value = zh ? '汽车电动机成本分析表' : 'AUTOMOTIVE MOTOR COST ANALYSIS'
  sheet.getCell('G1').value = zh ? '表号：QEF4-0200-003' : 'Form: QEF4-0200-003'
  sheet.getCell('I1').value = zh ? '版本：V1.3' : 'Version: V1.3'
  sheet.getCell('A1').font = { bold: true, size: 18, color: { argb: COLORS.title } }
  sheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' }
  const meta: Array<[string, string | number, string, string | number]> = [
    [zh ? '客户名称：' : 'Customer:', model.customerName || model.customerCode || '—', zh ? '成本版本：' : 'Cost revision:', `C${model.costing.revision}`],
    [zh ? '报价日期：' : 'Quotation date:', formatDate(new Date()), zh ? '有效期：' : 'Valid until:', model.validUntil?.slice(0, 10) || '—'],
    [zh ? '即期汇率：' : 'Spot FX:', model.currency === 'CNY' ? '1.0000' : '—', zh ? '材料锁定情况：' : 'Material lock:', model.costing.status === 'locked' ? (zh ? '已锁定' : 'Locked') : model.costing.status],
    [zh ? '交货地点：' : 'Delivery location:', '—', zh ? '技术 BOM：' : 'Technical BOM:', `R${model.technicalBomRevision}`],
    [zh ? '图号或客户代号：' : 'Customer / drawing code:', model.customerCode || model.caseNo, zh ? '报价单号：' : 'Quotation No.:', model.quotationNo],
    [zh ? '售价预计（含税）：' : 'Estimated selling price incl. tax:', model.totalAmount, zh ? '毛利率：' : 'Gross margin:', model.costing.targetGrossMarginRate]
  ]
  meta.forEach((item, index) => {
    const rowNo = index + 2
    sheet.mergeCells(rowNo, 2, rowNo, 6)
    sheet.mergeCells(rowNo, 8, rowNo, 9)
    const row = sheet.getRow(rowNo)
    row.values = [item[0], item[1], '', '', '', '', item[2], item[3]]
    row.getCell(1).font = { bold: true }; row.getCell(7).font = { bold: true }
    if (index === 5) { row.getCell(2).numFmt = '#,##0.00'; row.getCell(8).numFmt = '0.00%' }
  })
  const headerRow = 9
  const dataStart = 10
  const headers = zh
    ? ['序号', '物料号', '物料描述', '零件规格', '单位', '数量', '单价（不含税）', '价格（不含税）', '备注（价格来源/模具费等）']
    : ['No.', 'Material No.', 'Material description', 'Specification', 'Unit', 'Quantity', 'Unit price (excl. tax)', 'Amount (excl. tax)', 'Remarks / price source']
  sheet.getRow(headerRow).values = headers
  styleHeader(sheet.getRow(headerRow))
  model.costing.lines.forEach((line, index) => {
    const row = sheet.getRow(dataStart + index)
    row.values = line.rowType === 'assembly'
      ? [line.position, line.materialNo || '—', `${indent(line.level)}${line.materialName}`, line.specification || '', line.unit, line.quantity, '—', line.totalAmount, zh ? '组件小计' : 'Assembly subtotal']
      : [line.position, line.materialNo || '—', `${indent(line.level)}${line.materialName}`, line.specification || '—', line.unit, line.quantity, line.unitPrice ?? '—', line.totalAmount, priceSourceLabel(line.priceSource, zh)]
    row.height = line.rowType === 'assembly' ? 24 : 22
    row.getCell(2).numFmt = '@'
    if (line.rowType === 'assembly') {
      row.eachCell({ includeEmpty: true }, (cell) => { cell.fill = solid(COLORS.card); cell.font = { bold: true } })
    } else if (line.priceSource === 'unpriced') {
      row.getCell(7).fill = solid('FFFFE4E6'); row.getCell(7).font = { color: { argb: COLORS.danger }, bold: true }
    }
    row.getCell(6).numFmt = '0.######'
    row.getCell(7).numFmt = '#,##0.000000'
    row.getCell(8).numFmt = '#,##0.000000'
  })
  const summaryStart = dataStart + model.costing.lines.length + 1
  const assumptions = model.costing.assumptions
  const assumption = (key: string) => numberValue(assumptions[key])
  const materialWithScrap = model.costing.materialCost + model.costing.scrapCost
  const summary: Array<[string, number, string]> = [
    [zh ? '报废率（%）' : 'Scrap rate', assumption('scrapRate'), '0.00%'],
    [zh ? '不含税材料成本' : 'Material cost excl. tax', materialWithScrap, '#,##0.00'],
    [zh ? '含税材料成本' : 'Material cost incl. tax', materialWithScrap * (1 + model.taxRate), '#,##0.00'],
    [zh ? '汽车电动机标准报价（不含税）' : 'Standard automotive motor quotation excl. tax', model.subtotalAmount, '#,##0.00'],
    [zh ? '人工工资' : 'Labor cost', assumption('laborCost'), '#,##0.00'],
    [zh ? '折旧成本' : 'Depreciation cost', assumption('depreciationCost'), '#,##0.00'],
    [zh ? '动力成本' : 'Energy cost', assumption('energyCost'), '#,##0.00'],
    [zh ? '其他制费' : 'Other manufacturing cost', assumption('otherManufacturingCost'), '#,##0.00'],
    [zh ? '制费小计' : 'Manufacturing subtotal', model.costing.manufacturingCost, '#,##0.00'],
    [zh ? '销售成本合计' : 'Sales cost total', model.costing.salesCost, '#,##0.00'],
    [zh ? '内部总成本' : 'Internal total cost', model.costing.totalCost, '#,##0.00'],
    [zh ? '销售价格（不含税）' : 'Selling price excl. tax', model.subtotalAmount, '#,##0.00'],
    [zh ? '销售价格（含税）' : 'Selling price incl. tax', model.totalAmount, '#,##0.00'],
    [zh ? '毛利率（%）' : 'Gross margin', model.costing.targetGrossMarginRate, '0.00%']
  ]
  summary.forEach(([label, value, numberFormat], index) => {
    const rowNo = summaryStart + index
    sheet.mergeCells(rowNo, 1, rowNo, 7)
    const row = sheet.getRow(rowNo)
    row.getCell(1).value = label
    row.getCell(8).value = value
    row.getCell(1).font = { bold: true, ...(index === 3 ? { color: { argb: COLORS.danger } } : {}) }
    row.getCell(1).alignment = { horizontal: 'right' }
    row.getCell(8).font = { bold: [1, 3, 8, 10, 11, 12, 13].includes(index) }
    row.getCell(8).numFmt = numberFormat
    if (index === 12) { row.getCell(1).fill = row.getCell(8).fill = solid(COLORS.primary); row.getCell(1).font = row.getCell(8).font = { bold: true, color: { argb: COLORS.white } } }
  })
  const approvalStart = summaryStart + summary.length + 1
  const approvals = zh
    ? [['▲营销部：', model.status === 'locked' ? '已确认' : '待确认'], ['◆技术部：', `技术 BOM R${model.technicalBomRevision} 已锁定`], ['■采购部：', model.costing.status === 'locked' ? '材料价格已锁定' : '待核价'], ['●财务核算：', model.costing.status === 'locked' ? `成本 C${model.costing.revision} 已锁定` : '待确认']]
    : [['Sales:', model.status === 'locked' ? 'Approved' : 'Pending'], ['Engineering:', `Technical BOM R${model.technicalBomRevision} locked`], ['Procurement:', model.costing.status === 'locked' ? 'Material prices locked' : 'Pending'], ['Finance:', model.costing.status === 'locked' ? `Costing C${model.costing.revision} locked` : 'Pending']]
  approvals.forEach(([label, value], index) => { const rowNo = approvalStart + index; sheet.mergeCells(rowNo, 1, rowNo, 3); sheet.mergeCells(rowNo, 4, rowNo, 9); sheet.getCell(rowNo, 1).value = label; sheet.getCell(rowNo, 1).font = { bold: true }; sheet.getCell(rowNo, 4).value = value; sheet.getCell(rowNo, 4).font = { color: { argb: value.includes('待') || value === 'Pending' ? COLORS.warning : COLORS.success } } })
  const lastRow = approvalStart + approvals.length - 1
  sheet.columns = [8, 23, 40, 27, 10, 13, 19, 20, 34].map((width) => ({ width }))
  sheet.getRow(1).height = 30
  sheet.eachRow({ includeEmpty: true }, (row, rowNo) => { if (rowNo > lastRow) return; row.eachCell({ includeEmpty: true }, (cell) => { cell.border = lightBorder(); cell.alignment = { ...cell.alignment, vertical: 'middle', wrapText: true }; cell.font = { name: zh ? 'Microsoft YaHei' : 'Arial', size: cell.font?.size ?? 10, ...cell.font } }) })
  sheet.pageSetup.printArea = `A1:I${lastRow}`
  sheet.headerFooter.oddFooter = zh ? '第 &P 页，共 &N 页' : 'Page &P of &N'
}

function addCustomerQuotationSheet(workbook: Workbook, model: QuotationExcelModel, zh: boolean) {
  const sheet = workbook.addWorksheet(zh ? '客户报价单' : 'Customer Quotation', { views: [{ state: 'frozen', ySplit: 7 }] })
  sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 }
  sheet.mergeCells('A1:I1')
  sheet.getCell('A1').value = zh ? '客户产品报价单' : 'CUSTOMER PRODUCT QUOTATION'
  sheet.getCell('A1').font = { bold: true, size: 18, color: { argb: COLORS.white } }
  sheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' }
  sheet.getCell('A1').fill = solid(COLORS.primary)
  sheet.getRow(1).height = 34
  const metadata: Array<[string, string | number, string, string | number]> = [
    [zh ? '项目编号' : 'Project No.', model.caseNo, zh ? '报价单号' : 'Quotation No.', model.quotationNo],
    [zh ? '项目名称' : 'Project', model.projectName, zh ? '版本' : 'Revision', `R${model.revision}`],
    [zh ? '客户名称' : 'Customer', model.customerName || '—', zh ? '有效期至' : 'Valid Until', model.validUntil?.slice(0, 10) || '—'],
    [zh ? '币种' : 'Currency', model.currency, zh ? '状态' : 'Status', model.status]
  ]
  metadata.forEach((values, index) => { const row = sheet.getRow(index + 2); row.values = [values[0], values[1], '', '', '', values[2], values[3]]; sheet.mergeCells(index + 2, 2, index + 2, 5); sheet.mergeCells(index + 2, 7, index + 2, 9); row.getCell(1).font = { bold: true }; row.getCell(6).font = { bold: true } })
  const header = sheet.getRow(7)
  header.values = zh ? ['序号', '产品编码', '产品/服务描述', '规格说明', '数量', '单位', '未税单价', '未税金额', '备注'] : ['No.', 'Item Code', 'Description', 'Specification', 'Quantity', 'Unit', 'Unit Price', 'Amount', 'Remark']
  styleHeader(header)
  model.lines.forEach((line) => sheet.addRow([line.position, line.itemCode, line.description, line.specification || '—', line.quantity, line.unit, line.unitPrice, line.lineAmount, line.remark || '']))
  const summaryStart = sheet.rowCount + 2
  ;[[zh ? '未税小计' : 'Subtotal', model.subtotalAmount], [`${zh ? '税额' : 'Tax'} (${(model.taxRate * 100).toFixed(2)}%)`, model.taxAmount], [zh ? '价税合计' : 'Total', model.totalAmount]].forEach(([label, value], index) => { const row = sheet.getRow(summaryStart + index); sheet.mergeCells(row.number, 1, row.number, 7); row.getCell(1).value = label; row.getCell(8).value = value; row.getCell(1).alignment = { horizontal: 'right' }; row.getCell(1).font = { bold: true }; row.getCell(8).font = { bold: true }; row.getCell(8).numFmt = '#,##0.00'; if (index === 2) { row.getCell(1).fill = row.getCell(8).fill = solid(COLORS.primary); row.getCell(1).font = row.getCell(8).font = { bold: true, color: { argb: COLORS.white } } } })
  sheet.columns = [10, 22, 32, 38, 12, 12, 16, 16, 28].map((width) => ({ width }))
  sheet.eachRow({ includeEmpty: false }, (row) => row.eachCell((cell) => { cell.border = lightBorder(); cell.alignment = { ...cell.alignment, vertical: 'middle', wrapText: true } }))
  for (let row = 8; row < summaryStart; row += 1) { sheet.getCell(row, 7).numFmt = '#,##0.00'; sheet.getCell(row, 8).numFmt = '#,##0.00' }
}

function styleHeader(row: Row) { row.font = { bold: true, color: { argb: COLORS.white } }; row.fill = solid(COLORS.primary); row.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; row.height = 28 }
function priceSourceLabel(source: CostAnalysisLine['priceSource'], zh: boolean) { if (source === 'price_list') return zh ? '价格表匹配' : 'Price list'; if (source === 'manual') return zh ? '手工定价' : 'Manual'; if (source === 'aggregate') return zh ? '组件汇总' : 'Assembly total'; return zh ? '未定价' : 'Unpriced' }
function lightBorder() { return { top: { style: 'thin' as const, color: { argb: COLORS.border } }, left: { style: 'thin' as const, color: { argb: COLORS.border } }, bottom: { style: 'thin' as const, color: { argb: COLORS.border } }, right: { style: 'thin' as const, color: { argb: COLORS.border } } } }
function solid(argb: string) { return { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } } }
function indent(level: number) { return '　'.repeat(Math.max(0, Math.min(level, 6))) }
function numberValue(value: unknown) { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }
function formatDate(value: Date) { return value.toISOString().slice(0, 10) }
function safeFileName(value: string) { return value.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) || 'quotation' }
