import * as React from 'react'
import { BorderStyleTypes, LocaleType, WrapStrategy, mergeLocales, type IBorderData, type ICellData, type IStyleData, type IWorkbookData, type IWorksheetData } from '@univerjs/core'
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core'
import CoreEnUS from '@univerjs/preset-sheets-core/locales/en-US'
import CoreZhCN from '@univerjs/preset-sheets-core/locales/zh-CN'
import '@univerjs/preset-sheets-core/lib/index.css'
import { defaultTheme, type Theme } from '@univerjs/themes'
import type { Locale } from './i18n'
import { createQuotationUniver } from './univer-oss'

export interface CostAnalysisWorkbookLine {
  id: string
  position: number
  lineKey: string
  parentLineKey?: string
  level: number
  rowType: 'assembly' | 'material'
  componentRole?: string
  materialNo: string
  materialName: string
  specification?: string
  materialReferenceStatus: 'formal' | 'placeholder'
  quantity: number
  unit: string
  unitPrice?: number
  materialAmount: number
  scrapAmount: number
  totalAmount: number
  priceSource: 'price_list' | 'manual' | 'unpriced' | 'aggregate'
}

export interface QuoteWorkbookModel {
  id: string
  versionKey: string
  caseNo: string
  projectName: string
  customerName?: string
  customerCode?: string
  quotationNo: string
  revision: number
  status: string
  currency: string
  validUntil?: string
  technicalBomRevision: number
  lines: Array<{ position: number; itemCode: string; description: string; specification?: string; quantity: number; unit: string; unitPrice: number; lineAmount: number; remark?: string }>
  subtotal: number
  taxRate: number
  taxAmount: number
  total: number
  costing: {
    revision: number
    status: string
    lockedAt?: string
    materialCost: number
    scrapCost: number
    manufacturingCost: number
    salesCost: number
    totalCost: number
    targetGrossMarginRate: number
    assumptions: {
      scrapRate: number
      laborCost: number
      depreciationCost: number
      energyCost: number
      otherManufacturingCost: number
      salesCost: number
      taxRate: number
    }
    lines: CostAnalysisWorkbookLine[]
  }
}

const LOCALES = { [LocaleType.EN_US]: mergeLocales(CoreEnUS), [LocaleType.ZH_CN]: mergeLocales(CoreZhCN) }
const UNIVER_LOCALE = { 'en-US': LocaleType.EN_US, 'zh-Hans': LocaleType.ZH_CN } as const

export function QuotationWorkbook({ model, locale }: { model: QuoteWorkbookModel; locale: Locale }) {
  const ref = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!ref.current) return
    const colors = readColors()
    const { univer, api } = createQuotationUniver({
      locale: UNIVER_LOCALE[locale], locales: LOCALES, theme: theme(colors), darkMode: document.documentElement.classList.contains('dark'),
      presets: [UniverSheetsCorePreset({ container: ref.current, header: false, toolbar: false, formulaBar: true, footer: { sheetBar: true, statisticBar: true, menus: false, zoomSlider: true, addSheetButtonConfig: { show: false } }, statusBarStatistic: true })]
    })
    const workbook = api.createWorkbook(createWorkbook(model, locale, colors))
    void workbook.getWorkbookPermission().setReadOnly().catch(() => undefined)
    return () => univer.dispose()
  }, [locale, model.id, model.versionKey])
  return <div ref={ref} className="quotation-workbook-canvas" aria-label={model.quotationNo}/>
}

export function createWorkbook(model: QuoteWorkbookModel, locale: Locale, colors = readColors()): IWorkbookData {
  const zh = locale === 'zh-Hans'
  return {
    id: `quotation-${model.id}`.replace(/[^a-zA-Z0-9-_]/g, '-'),
    name: `${model.quotationNo} · ${model.projectName}`,
    appVersion: '0.25.1', locale: UNIVER_LOCALE[locale], styles: styles(colors),
    sheetOrder: ['cost-analysis', 'customer-quotation'],
    sheets: {
      'cost-analysis': createCostAnalysisSheet(model, zh),
      'customer-quotation': createCustomerQuotationSheet(model, zh)
    }
  }
}

function createCostAnalysisSheet(model: QuoteWorkbookModel, zh: boolean): Partial<IWorksheetData> {
  const headerRow = 8
  const dataStart = 9
  const cells: Record<number, Record<number, ICellData>> = {
    0: { 0: { v: zh ? '汽车电动机成本分析表' : 'AUTOMOTIVE MOTOR COST ANALYSIS', s: 'costTitle' }, 6: { v: zh ? '表号：AUTO-COST-001' : 'Form: AUTO-COST-001', s: 'formMeta' }, 8: { v: zh ? '版本：V1.0' : 'Version: V1.0', s: 'formMeta' } },
    1: { 0: { v: zh ? '客户名称：' : 'Customer:', s: 'costMetaLabel' }, 1: { v: model.customerName || model.customerCode || '—', s: 'costMetaValue' }, 6: { v: zh ? '成本版本：' : 'Costing revision:', s: 'costMetaLabel' }, 7: { v: `C${model.costing.revision}`, s: 'costMetaValue' } },
    2: { 0: { v: zh ? '报价日期：' : 'Quotation date:', s: 'costMetaLabel' }, 1: { v: dateText(new Date().toISOString()), s: 'costMetaValue' }, 6: { v: zh ? '有效期：' : 'Valid until:', s: 'costMetaLabel' }, 7: { v: dateText(model.validUntil), s: 'costMetaValue' } },
    3: { 0: { v: zh ? '即期汇率：' : 'Spot FX:', s: 'costMetaLabel' }, 1: { v: model.currency === 'CNY' ? '1.0000' : '—', s: 'costMetaValue' }, 6: { v: zh ? '材料锁定情况：' : 'Material lock:', s: 'costMetaLabel' }, 7: { v: model.costing.status === 'locked' ? (zh ? '已锁定' : 'Locked') : model.costing.status, s: model.costing.status === 'locked' ? 'approved' : 'pending' } },
    4: { 0: { v: zh ? '交货地点：' : 'Delivery location:', s: 'costMetaLabel' }, 1: { v: '—', s: 'costMetaValue' }, 6: { v: zh ? '技术 BOM：' : 'Technical BOM:', s: 'costMetaLabel' }, 7: { v: `R${model.technicalBomRevision}`, s: 'costMetaValue' } },
    5: { 0: { v: zh ? '图号或客户代号：' : 'Customer / drawing code:', s: 'costMetaLabel' }, 1: { v: model.customerCode || model.caseNo, s: 'costMetaValue' }, 6: { v: zh ? '报价单号：' : 'Quotation No.:', s: 'costMetaLabel' }, 7: { v: model.quotationNo, s: 'costMetaValue' } },
    6: { 0: { v: zh ? '售价预计（含税）：' : 'Estimated selling price (tax incl.):', s: 'costMetaLabel' }, 1: { v: model.total, s: 'costMoneyStrong' }, 6: { v: zh ? '毛利率：' : 'Gross margin:', s: 'costMetaLabel' }, 7: { v: model.costing.targetGrossMarginRate, s: 'percent' } },
    [headerRow]: Object.fromEntries((zh
      ? ['序号', '物料号', '物料描述', '零件规格', '单位', '数量', '单价（不含税）', '价格（不含税）', '备注（价格来源/模具费等）']
      : ['No.', 'Material No.', 'Material description', 'Specification', 'Unit', 'Quantity', 'Unit price (excl. tax)', 'Amount (excl. tax)', 'Remarks / price source'])
      .map((value, index) => [index, { v: value, s: 'costHeader' }]))
  }
  model.costing.lines.forEach((line, index) => {
    const row = dataStart + index
    if (line.rowType === 'assembly') {
      cells[row] = {
        0: { v: line.position, s: 'assemblyCenter' },
        1: { v: line.materialNo || '—', s: 'assembly' },
        2: { v: `${indent(line.level)}${line.materialName}`, s: 'assembly' },
        3: { v: line.specification || '', s: 'assembly' },
        4: { v: line.unit, s: 'assemblyCenter' },
        5: { v: line.quantity, s: 'assemblyNumber' },
        6: { v: '—', s: 'assemblyCenter' },
        7: { v: line.totalAmount, s: 'assemblyMoney' },
        8: { v: zh ? '组件小计' : 'Assembly subtotal', s: 'assembly' }
      }
      return
    }
    cells[row] = {
      0: { v: line.position, s: 'center' },
      1: { v: line.materialNo || '—', s: line.materialReferenceStatus === 'placeholder' ? 'placeholderMaterial' : 'material' },
      2: { v: `${indent(line.level)}${line.materialName}`, s: 'body' },
      3: { v: line.specification || '—', s: 'body' },
      4: { v: line.unit, s: 'center' },
      5: { v: line.quantity, s: 'number' },
      6: line.unitPrice === undefined ? { v: '—', s: 'unpriced' } : { v: line.unitPrice, s: 'costMoney' },
      7: { v: line.totalAmount, s: 'costMoney' },
      8: { v: priceSourceLabel(line.priceSource, zh), s: priceSourceStyle(line.priceSource) }
    }
  })
  const summary = dataStart + model.costing.lines.length + 1
  const assumptions = model.costing.assumptions
  const materialWithScrap = model.costing.materialCost + model.costing.scrapCost
  const summaryRows: Array<[string, number | string, string]> = [
    [zh ? '报废率（%）' : 'Scrap rate', assumptions.scrapRate, 'percent'],
    [zh ? '不含税材料成本' : 'Material cost excl. tax', materialWithScrap, 'costMoneyStrong'],
    [zh ? '含税材料成本' : 'Material cost incl. tax', materialWithScrap * (1 + assumptions.taxRate), 'costMoney'],
    [zh ? '汽车电动机标准报价（不含税）' : 'Standard automotive motor quotation excl. tax', model.subtotal, 'costMoneyStrong'],
    [zh ? '人工工资' : 'Labor cost', assumptions.laborCost, 'costMoney'],
    [zh ? '折旧成本' : 'Depreciation cost', assumptions.depreciationCost, 'costMoney'],
    [zh ? '动力成本' : 'Energy cost', assumptions.energyCost, 'costMoney'],
    [zh ? '其他制费' : 'Other manufacturing cost', assumptions.otherManufacturingCost, 'costMoney'],
    [zh ? '制费小计' : 'Manufacturing subtotal', model.costing.manufacturingCost, 'costMoneyStrong'],
    [zh ? '销售成本合计' : 'Sales cost total', model.costing.salesCost, 'costMoney'],
    [zh ? '内部总成本' : 'Internal total cost', model.costing.totalCost, 'costMoneyStrong'],
    [zh ? '销售价格（不含税）' : 'Selling price excl. tax', model.subtotal, 'costMoneyStrong'],
    [zh ? '销售价格（含税）' : 'Selling price incl. tax', model.total, 'totalValue'],
    [zh ? '毛利率（%）' : 'Gross margin', model.costing.targetGrossMarginRate, 'percentStrong']
  ]
  summaryRows.forEach(([label, value, style], index) => {
    cells[summary + index] = { 0: { v: label, s: index === 3 ? 'standardQuoteLabel' : 'summaryLabel' }, 7: { v: value, s: style } }
  })
  const approvalStart = summary + summaryRows.length + 1
  const approvalRows = zh
    ? [['▲营销部：', model.status === 'locked' ? '已确认' : '待确认'], ['◆技术部：', `技术 BOM R${model.technicalBomRevision} 已锁定`], ['■采购部：', model.costing.status === 'locked' ? '材料价格已锁定' : '待核价'], ['●财务核算：', model.costing.status === 'locked' ? `成本 C${model.costing.revision} 已锁定` : '待确认']]
    : [['Sales:', model.status === 'locked' ? 'Approved' : 'Pending'], ['Engineering:', `Technical BOM R${model.technicalBomRevision} locked`], ['Procurement:', model.costing.status === 'locked' ? 'Material prices locked' : 'Pending'], ['Finance:', model.costing.status === 'locked' ? `Costing C${model.costing.revision} locked` : 'Pending']]
  approvalRows.forEach(([label, value], index) => { cells[approvalStart + index] = { 0: { v: label, s: 'approvalLabel' }, 3: { v: value, s: value.includes('待') || value === 'Pending' ? 'pending' : 'approved' } } })
  return {
    id: 'cost-analysis', name: zh ? '成本分析表' : 'Cost Analysis', rowCount: approvalStart + approvalRows.length + 6, columnCount: 9,
    cellData: cells,
    mergeData: [
      { startRow: 0, endRow: 0, startColumn: 0, endColumn: 5 },
      { startRow: 1, endRow: 1, startColumn: 1, endColumn: 5 }, { startRow: 2, endRow: 2, startColumn: 1, endColumn: 5 },
      { startRow: 3, endRow: 3, startColumn: 1, endColumn: 5 }, { startRow: 4, endRow: 4, startColumn: 1, endColumn: 5 },
      { startRow: 5, endRow: 5, startColumn: 1, endColumn: 5 }, { startRow: 6, endRow: 6, startColumn: 1, endColumn: 5 },
      ...summaryRows.map((_, index) => ({ startRow: summary + index, endRow: summary + index, startColumn: 0, endColumn: 6 })),
      ...approvalRows.flatMap((_, index) => [
        { startRow: approvalStart + index, endRow: approvalStart + index, startColumn: 0, endColumn: 2 },
        { startRow: approvalStart + index, endRow: approvalStart + index, startColumn: 3, endColumn: 8 }
      ])
    ],
    rowData: { 0: { h: 38 }, [headerRow]: { h: 42 }, ...Object.fromEntries(model.costing.lines.map((line, index) => [dataStart + index, { h: line.rowType === 'assembly' ? 30 : 28 }])) },
    columnData: { 0: { w: 68 }, 1: { w: 190 }, 2: { w: 340 }, 3: { w: 230 }, 4: { w: 80 }, 5: { w: 105 }, 6: { w: 145 }, 7: { w: 155 }, 8: { w: 250 } },
    freeze: { startRow: dataStart, startColumn: 2, xSplit: 2, ySplit: dataStart }, rowHeader: { width: 42 }, columnHeader: { height: 22 }, showGridlines: 1
  }
}

function createCustomerQuotationSheet(model: QuoteWorkbookModel, zh: boolean): Partial<IWorksheetData> {
  const header = 5, start = 6
  const cells: Record<number, Record<number, ICellData>> = {
    0: { 0: { v: zh ? '客户产品报价单' : 'CUSTOMER PRODUCT QUOTATION', s: 'title' } },
    1: { 0: { v: zh ? '项目编号' : 'Project No.', s: 'label' }, 1: { v: model.caseNo, s: 'value' }, 5: { v: zh ? '报价单号' : 'Quotation No.', s: 'label' }, 6: { v: model.quotationNo, s: 'value' } },
    2: { 0: { v: zh ? '项目名称' : 'Project', s: 'label' }, 1: { v: model.projectName, s: 'value' }, 5: { v: zh ? '报价版本' : 'Revision', s: 'label' }, 6: { v: `R${model.revision}`, s: 'value' } },
    3: { 0: { v: zh ? '客户名称' : 'Customer', s: 'label' }, 1: { v: model.customerName || '—', s: 'value' }, 5: { v: zh ? '有效期至' : 'Valid until', s: 'label' }, 6: { v: dateText(model.validUntil), s: 'value' }, 8: { v: model.status, s: 'value' } },
    [header]: Object.fromEntries((zh ? ['序号', '产品编码', '产品/服务描述', '规格说明', '数量', '单位', '未税单价', '未税金额', '备注'] : ['No.', 'Item Code', 'Description', 'Specification', 'Qty', 'Unit', 'Unit price', 'Amount', 'Remark']).map((value, index) => [index, { v: value, s: 'header' }]))
  }
  model.lines.forEach((line, index) => { cells[start + index] = { 0: { v: line.position, s: 'center' }, 1: { v: line.itemCode, s: 'body' }, 2: { v: line.description, s: 'body' }, 3: { v: line.specification || '—', s: 'body' }, 4: { v: line.quantity, s: 'number' }, 5: { v: line.unit, s: 'center' }, 6: { v: line.unitPrice, s: 'money' }, 7: { v: line.lineAmount, s: 'money' }, 8: { v: line.remark || '', s: 'body' } } })
  const summary = start + model.lines.length + 2
  ;[[zh ? '未税小计' : 'Subtotal', model.subtotal], [`${zh ? '税额' : 'Tax'} ${(model.taxRate * 100).toFixed(2)}%`, model.taxAmount], [zh ? '价税合计' : 'Total', model.total]].forEach(([label, value], index) => { cells[summary + index] = { 5: { v: label, s: index === 2 ? 'totalLabel' : 'summaryLabel' }, 8: { v: value, s: index === 2 ? 'totalValue' : 'moneyStrong' } } })
  return { id: 'customer-quotation', name: zh ? '客户报价单' : 'Customer Quotation', rowCount: Math.max(summary + 8, 36), columnCount: 9, cellData: cells, mergeData: [{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 8 }, { startRow: 1, endRow: 1, startColumn: 1, endColumn: 4 }, { startRow: 2, endRow: 2, startColumn: 1, endColumn: 4 }, { startRow: 3, endRow: 3, startColumn: 1, endColumn: 4 }, ...[0, 1, 2].map((index) => ({ startRow: summary + index, endRow: summary + index, startColumn: 5, endColumn: 7 }))], columnData: { 0: { w: 60 }, 1: { w: 170 }, 2: { w: 260 }, 3: { w: 300 }, 4: { w: 90 }, 5: { w: 90 }, 6: { w: 130 }, 7: { w: 140 }, 8: { w: 220 } }, freeze: { startRow: start, startColumn: 2, xSplit: 2, ySplit: start }, rowHeader: { width: 42 }, columnHeader: { height: 22 }, showGridlines: 1 }
}

type Colors = { foreground: string; muted: string; background: string; card: string; border: string; primary: string; success: string; warning: string; destructive: string }
function styles(c: Colors): Record<string, IStyleData> {
  const workbookStyles: Record<string, IStyleData> = {
  title: { bg: { rgb: c.primary }, cl: { rgb: c.background }, bl: 1, fs: 16, ht: 2, vt: 2, bd: gridBorder(c.border) },
  costTitle: { cl: { rgb: c.foreground }, bl: 1, fs: 17, ht: 2, vt: 2, bd: gridBorder(c.border) }, formMeta: { cl: { rgb: c.foreground }, bl: 1, fs: 10, vt: 2, bd: gridBorder(c.border) },
  costMetaLabel: { cl: { rgb: c.foreground }, bl: 1, fs: 10, vt: 2, bd: gridBorder(c.border) }, costMetaValue: { cl: { rgb: c.foreground }, fs: 10, vt: 2, bd: gridBorder(c.border) },
  costHeader: { bg: { rgb: c.card }, cl: { rgb: c.foreground }, bl: 1, fs: 10, ht: 2, vt: 2, tb: 3, bd: gridBorder(c.border) },
  label: { bg: { rgb: c.card }, cl: { rgb: c.muted }, bl: 1, fs: 10, vt: 2, bd: gridBorder(c.border) }, value: { bg: { rgb: c.background }, cl: { rgb: c.foreground }, fs: 10, vt: 2, bd: gridBorder(c.border) },
  header: { bg: { rgb: c.card }, cl: { rgb: c.foreground }, bl: 1, fs: 10, ht: 2, vt: 2, tb: 3, bd: gridBorder(c.border) }, center: { cl: { rgb: c.foreground }, ht: 2, vt: 2, bd: gridBorder(c.border) }, body: { cl: { rgb: c.foreground }, vt: 2, tb: 3, bd: gridBorder(c.border) },
  material: { cl: { rgb: c.foreground }, bl: 1, vt: 2, bd: gridBorder(c.border) }, placeholderMaterial: { bg: { rgb: c.card }, cl: { rgb: c.warning }, bl: 1, vt: 2, bd: gridBorder(c.border) },
  assembly: { bg: { rgb: c.card }, cl: { rgb: c.foreground }, bl: 1, vt: 2, tb: 3, bd: gridBorder(c.border) }, assemblyCenter: { bg: { rgb: c.card }, cl: { rgb: c.foreground }, bl: 1, ht: 2, vt: 2, bd: gridBorder(c.border) }, assemblyNumber: { bg: { rgb: c.card }, cl: { rgb: c.foreground }, bl: 1, ht: 3, n: { pattern: '0.######' }, bd: gridBorder(c.border) }, assemblyMoney: { bg: { rgb: c.card }, cl: { rgb: c.foreground }, bl: 1, ht: 3, n: { pattern: '#,##0.00' }, bd: gridBorder(c.border) },
  number: { cl: { rgb: c.foreground }, ht: 3, n: { pattern: '0.######' }, bd: gridBorder(c.border) }, money: { cl: { rgb: c.foreground }, ht: 3, n: { pattern: '#,##0.00' }, bd: gridBorder(c.border) }, moneyStrong: { cl: { rgb: c.foreground }, bl: 1, ht: 3, n: { pattern: '#,##0.00' }, bd: gridBorder(c.border) },
  costMoney: { cl: { rgb: c.foreground }, ht: 3, n: { pattern: '#,##0.000000' }, bd: gridBorder(c.border) }, costMoneyStrong: { cl: { rgb: c.foreground }, bl: 1, ht: 3, n: { pattern: '#,##0.00' }, bd: gridBorder(c.border) },
  unpriced: { bg: { rgb: c.card }, cl: { rgb: c.destructive }, bl: 1, ht: 2, bd: gridBorder(c.border) }, priceList: { cl: { rgb: c.success }, vt: 2, bd: gridBorder(c.border) }, manual: { cl: { rgb: c.warning }, vt: 2, bd: gridBorder(c.border) }, aggregate: { cl: { rgb: c.muted }, vt: 2, bd: gridBorder(c.border) },
  percent: { cl: { rgb: c.foreground }, ht: 3, n: { pattern: '0.00%' } }, percentStrong: { cl: { rgb: c.foreground }, bl: 1, ht: 3, n: { pattern: '0.00%' } },
  summaryLabel: { cl: { rgb: c.foreground }, bl: 1, ht: 3 }, standardQuoteLabel: { cl: { rgb: c.destructive }, bl: 1, ht: 1 },
  totalLabel: { bg: { rgb: c.primary }, cl: { rgb: c.background }, bl: 1, ht: 3 }, totalValue: { bg: { rgb: c.primary }, cl: { rgb: c.background }, bl: 1, ht: 3, n: { pattern: '#,##0.00' } },
  approvalLabel: { cl: { rgb: c.foreground }, bl: 1, ht: 3 }, approved: { cl: { rgb: c.success }, bl: 1, vt: 2 }, pending: { cl: { rgb: c.warning }, bl: 1, vt: 2 }
  }
  return Object.fromEntries(Object.entries(workbookStyles).map(([key, style]) => [key, { ...style, tb: WrapStrategy.CLIP }]))
}
function gridBorder(color: string): IBorderData { const edge = { s: BorderStyleTypes.THIN, cl: { rgb: color } }; return { t: edge, r: edge, b: edge, l: edge } }
function readColors(): Colors { const css = getComputedStyle(document.documentElement); const get = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback; return { foreground: get('--xui-color-foreground', defaultTheme.gray[900]), muted: get('--xui-color-muted-foreground', defaultTheme.gray[600]), background: get('--xui-color-background', defaultTheme.gray[50]), card: get('--xui-color-card', defaultTheme.gray[100]), border: get('--xui-color-border', defaultTheme.gray[200]), primary: get('--xui-color-primary', defaultTheme.primary[600]), success: get('--xui-color-success', defaultTheme.green[600]), warning: get('--xui-color-warning', defaultTheme.orange[600]), destructive: get('--xui-color-destructive', defaultTheme.red[600]) } }
function theme(c: Colors): Theme { return { ...defaultTheme, white: c.background, black: c.foreground, primary: { ...defaultTheme.primary, 500: c.primary, 600: c.primary }, gray: { ...defaultTheme.gray, 50: c.background, 100: c.card, 200: c.border, 600: c.muted, 900: c.foreground } } }
function indent(level: number) { return '　'.repeat(Math.max(0, Math.min(level, 6))) }
function dateText(value?: string) { return value ? value.slice(0, 10) : '—' }
function priceSourceLabel(source: CostAnalysisWorkbookLine['priceSource'], zh: boolean) { if (source === 'price_list') return zh ? '价格表匹配' : 'Price list'; if (source === 'manual') return zh ? '手工定价' : 'Manual'; if (source === 'aggregate') return zh ? '组件汇总' : 'Assembly total'; return zh ? '未定价' : 'Unpriced' }
function priceSourceStyle(source: CostAnalysisWorkbookLine['priceSource']) { if (source === 'price_list') return 'priceList'; if (source === 'manual') return 'manual'; if (source === 'aggregate') return 'aggregate'; return 'unpriced' }
