import * as React from 'react'
import {
  LocaleType,
  mergeLocales,
  type ICellData,
  type IStyleData,
  type IWorkbookData,
  type IWorksheetData
} from '@univerjs/core'
import type { FUniver } from '@univerjs/core/lib/facade'
import { UniverSheetsCorePreset, type FWorkbook } from '@univerjs/preset-sheets-core'
import CoreEnUS from '@univerjs/preset-sheets-core/locales/en-US'
import CoreZhCN from '@univerjs/preset-sheets-core/locales/zh-CN'
import '@univerjs/preset-sheets-core/lib/index.css'
import { defaultTheme, type Theme } from '@univerjs/themes'
import { bomArtifactSlug } from '../../../artifact-names'
import { createQuickQuotationUniver } from './univer-oss'
import { createRemoteI18n, defineRemoteMessages, type RemoteLocale } from '../../i18n'

export type QuickQuotationWorkbookLocale = RemoteLocale
export type QuickQuotationPriceSource = 'price_list' | 'manual' | 'unpriced'

export interface QuickQuotationWorkbookLine {
  id: string
  position: number
  materialNo: string
  description: string
  specification?: string
  unit: string
  quantity: number
  unitPrice?: number
  materialCost: number
  scrapCost: number
  totalCost: number
  priceSource: QuickQuotationPriceSource
}

export interface QuickQuotationWorkbookSummary {
  materialCost: number
  scrapCost: number
  manufacturingCost: number
  salesCost: number
  grossMarginAmount: number
  subtotal: number
  taxAmount: number
  total: number
}

export interface QuickQuotationWorkbookModel {
  id: string
  versionKey: string
  projectNo: string
  projectName: string
  customerName?: string
  quotationNo: string
  revisionNo: number
  statusLabel: string
  quotationDate?: string
  validUntil?: string
  currency: string
  grossMarginRate: number
  lines: QuickQuotationWorkbookLine[]
  summary: QuickQuotationWorkbookSummary
}

interface WorkbookColors {
  foreground: string
  mutedForeground: string
  background: string
  card: string
  border: string
  primary: string
  success: string
  warning: string
  destructive: string
}

const LOCALES = {
  [LocaleType.EN_US]: mergeLocales(CoreEnUS),
  [LocaleType.ZH_CN]: mergeLocales(CoreZhCN)
}

const LABELS = defineRemoteMessages({
  'en-US': {
    title: 'QUICK QUOTATION', projectNo: 'Project No.', projectName: 'Project', customer: 'Customer', quotationNo: 'Quotation No.',
    revision: 'Revision', status: 'Status', quotationDate: 'Quotation date', validUntil: 'Valid until', currency: 'Currency', grossMarginRate: 'Gross margin',
    sequence: 'No.', materialNo: 'Material No.', description: 'Description', specification: 'Specification', unit: 'Unit', quantity: 'Quantity',
    unitPrice: 'Unit price', materialAmount: 'Material amount', scrapCost: 'Scrap cost', lineCost: 'Line cost', priceSource: 'Price source',
    priceList: 'Price list', manual: 'Manual override', unpriced: 'Unpriced', materialCost: 'Material cost', manufacturingCost: 'Manufacturing cost',
    salesCost: 'Sales cost', grossMarginAmount: 'Gross margin amount', subtotal: 'Quotation subtotal', tax: 'Tax', total: 'Quotation total'
  },
  'zh-Hans': {
    title: '快速报价单', projectNo: '项目编号', projectName: '报价项目', customer: '客户名称', quotationNo: '报价单号',
    revision: '报价版本', status: '状态', quotationDate: '报价日期', validUntil: '有效期至', currency: '币种', grossMarginRate: '毛利率',
    sequence: '序号', materialNo: '物料号', description: '物料描述', specification: '零件规格 / 技术 BOM', unit: '单位', quantity: '数量',
    unitPrice: '未税单价', materialAmount: '材料金额', scrapCost: '损耗成本', lineCost: '行成本', priceSource: '价格来源',
    priceList: '价格表匹配', manual: '手工定价', unpriced: '未定价', materialCost: '材料成本', manufacturingCost: '制造成本',
    salesCost: '销售成本', grossMarginAmount: '毛利额', subtotal: '未税报价小计', tax: '税额', total: '报价合计'
  }
})

const UNIVER_LOCALE: Readonly<Record<QuickQuotationWorkbookLocale, LocaleType>> = {
  'en-US': LocaleType.EN_US,
  'zh-Hans': LocaleType.ZH_CN
}

export function QuickQuotationWorkbook({ model, locale }: {
  model: QuickQuotationWorkbookModel
  locale: QuickQuotationWorkbookLocale
}): React.ReactElement {
  const containerRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const colors = readWorkbookColors()
    const { univer, univerAPI } = createQuickQuotationUniver({
      locale: UNIVER_LOCALE[locale],
      locales: LOCALES,
      theme: themeFromHost(colors),
      darkMode: document.documentElement.classList.contains('dark'),
      presets: [UniverSheetsCorePreset({
        container,
        header: false,
        toolbar: false,
        formulaBar: false,
        footer: {
          sheetBar: true,
          statisticBar: true,
          menus: false,
          zoomSlider: true,
          addSheetButtonConfig: { show: false }
        },
        statusBarStatistic: true
      })]
    })
    const workbook = univerAPI.createWorkbook(createQuickQuotationWorkbookData(model, locale, colors))
    void protectQuotationWorkbook(univerAPI, workbook)
    return () => univer.dispose()
  }, [locale, model.id, model.versionKey])

  return <div
    ref={containerRef}
    className="qq-quotation-workbook-canvas"
    aria-label={`${createRemoteI18n(LABELS, locale).messages.title} ${model.quotationNo}`}
  />
}

export function createQuickQuotationWorkbookData(
  model: QuickQuotationWorkbookModel,
  locale: QuickQuotationWorkbookLocale,
  colors: WorkbookColors = fallbackWorkbookColors()
): IWorkbookData {
  const labels = createRemoteI18n(LABELS, locale).messages
  return {
    id: bomArtifactSlug(`quick-quotation-${model.id}`),
    name: `${model.quotationNo} · ${model.projectName}`,
    appVersion: '0.25.1',
    locale: UNIVER_LOCALE[locale],
    styles: createWorkbookStyles(colors),
    sheetOrder: ['quotation'],
    sheets: {
      quotation: createQuotationSheet(model, labels)
    }
  }
}

function createQuotationSheet(model: QuickQuotationWorkbookModel, labels: typeof LABELS[QuickQuotationWorkbookLocale]): Partial<IWorksheetData> {
  const headerRow = 5
  const dataStart = 6
  const cellData: Record<number, Record<number, ICellData>> = {
    0: { 0: { v: labels.title, s: 'title' } },
    1: {
      0: { v: labels.projectNo, s: 'metaLabel' }, 1: { v: model.projectNo, s: 'metaValue' },
      4: { v: labels.quotationNo, s: 'metaLabel' }, 5: { v: model.quotationNo, s: 'metaValue' },
      8: { v: labels.revision, s: 'metaLabel' }, 9: { v: model.revisionNo, s: 'metaValue' }
    },
    2: {
      0: { v: labels.projectName, s: 'metaLabel' }, 1: { v: model.projectName, s: 'metaValue' },
      4: { v: labels.quotationDate, s: 'metaLabel' }, 5: { v: dateText(model.quotationDate), s: 'metaValue' },
      8: { v: labels.validUntil, s: 'metaLabel' }, 9: { v: dateText(model.validUntil), s: 'metaValue' }
    },
    3: {
      0: { v: labels.customer, s: 'metaLabel' }, 1: { v: model.customerName || '—', s: 'metaValue' },
      4: { v: labels.currency, s: 'metaLabel' }, 5: { v: model.currency, s: 'metaValue' },
      6: { v: labels.status, s: 'metaLabel' }, 7: { v: model.statusLabel, s: 'metaValue' },
      8: { v: labels.grossMarginRate, s: 'metaLabel' }, 9: { v: model.grossMarginRate, s: 'percent' }
    },
    [headerRow]: {
      0: { v: labels.sequence, s: 'header' },
      1: { v: labels.materialNo, s: 'header' },
      2: { v: labels.description, s: 'header' },
      3: { v: labels.specification, s: 'header' },
      4: { v: labels.unit, s: 'header' },
      5: { v: labels.quantity, s: 'header' },
      6: { v: labels.unitPrice, s: 'header' },
      7: { v: labels.materialAmount, s: 'header' },
      8: { v: labels.scrapCost, s: 'header' },
      9: { v: labels.lineCost, s: 'header' },
      10: { v: labels.priceSource, s: 'header' }
    }
  }

  model.lines.forEach((line, index) => {
    cellData[dataStart + index] = {
      0: { v: line.position, s: 'center' },
      1: { v: line.materialNo || '—', s: 'material' },
      2: { v: line.description, s: 'body' },
      3: { v: line.specification || '—', s: 'body' },
      4: { v: line.unit, s: 'center' },
      5: { v: line.quantity, s: 'number' },
      6: line.unitPrice === undefined ? { v: '—', s: 'center' } : { v: line.unitPrice, s: 'money' },
      7: { v: line.materialCost, s: 'money' },
      8: { v: line.scrapCost, s: 'money' },
      9: { v: line.totalCost, s: 'moneyStrong' },
      10: { v: priceSourceLabel(line.priceSource, labels), s: priceSourceStyle(line.priceSource) }
    }
  })

  const summaryStart = dataStart + model.lines.length + 1
  const summaryRows: Array<[string, number, string]> = [
    [labels.materialCost, model.summary.materialCost, 'summaryValue'],
    [labels.scrapCost, model.summary.scrapCost, 'summaryValue'],
    [labels.manufacturingCost, model.summary.manufacturingCost, 'summaryValue'],
    [labels.salesCost, model.summary.salesCost, 'summaryValue'],
    [labels.grossMarginAmount, model.summary.grossMarginAmount, 'summaryValue'],
    [labels.subtotal, model.summary.subtotal, 'summaryValueStrong'],
    [labels.tax, model.summary.taxAmount, 'summaryValue'],
    [labels.total, model.summary.total, 'totalValue']
  ]
  summaryRows.forEach(([label, value, valueStyle], index) => {
    const row = summaryStart + index
    cellData[row] = {
      7: { v: label, s: index === summaryRows.length - 1 ? 'totalLabel' : 'summaryLabel' },
      10: { v: value, s: valueStyle }
    }
  })

  const mergeData = [
    { startRow: 0, endRow: 0, startColumn: 0, endColumn: 10 },
    ...[1, 2].flatMap((row) => [
      { startRow: row, endRow: row, startColumn: 1, endColumn: 3 },
      { startRow: row, endRow: row, startColumn: 5, endColumn: 7 },
      { startRow: row, endRow: row, startColumn: 9, endColumn: 10 }
    ]),
    { startRow: 3, endRow: 3, startColumn: 1, endColumn: 3 },
    { startRow: 3, endRow: 3, startColumn: 9, endColumn: 10 },
    ...summaryRows.map((_, index) => ({
      startRow: summaryStart + index,
      endRow: summaryStart + index,
      startColumn: 7,
      endColumn: 9
    }))
  ]

  return {
    id: 'quotation',
    name: labels.title.slice(0, 31),
    rowCount: Math.max(summaryStart + summaryRows.length + 6, 36),
    columnCount: 11,
    cellData,
    rowData: {
      0: { h: 42 }, 1: { h: 30 }, 2: { h: 30 }, 3: { h: 30 }, [headerRow]: { h: 38 },
      ...Object.fromEntries(model.lines.map((_, index) => [dataStart + index, { h: 34 }]))
    },
    columnData: {
      0: { w: 58 }, 1: { w: 170 }, 2: { w: 230 }, 3: { w: 300 }, 4: { w: 72 }, 5: { w: 92 },
      6: { w: 120 }, 7: { w: 130 }, 8: { w: 120 }, 9: { w: 130 }, 10: { w: 170 }
    },
    freeze: { startRow: dataStart, startColumn: 2, xSplit: 2, ySplit: dataStart },
    defaultColumnWidth: 120,
    defaultRowHeight: 30,
    showGridlines: 1,
    rowHeader: { width: 42 },
    columnHeader: { height: 22 },
    mergeData
  }
}

function createWorkbookStyles(colors: WorkbookColors): Record<string, IStyleData> {
  return {
    title: { bg: { rgb: colors.primary }, cl: { rgb: colors.background }, bl: 1, fs: 16, ht: 2, vt: 2 },
    metaLabel: { bg: { rgb: colors.card }, cl: { rgb: colors.mutedForeground }, bl: 1, fs: 10, vt: 2 },
    metaValue: { bg: { rgb: colors.background }, cl: { rgb: colors.foreground }, fs: 10, vt: 2 },
    percent: { bg: { rgb: colors.background }, cl: { rgb: colors.foreground }, fs: 10, ht: 3, vt: 2, n: { pattern: '0.00%' } },
    header: { bg: { rgb: colors.card }, cl: { rgb: colors.foreground }, bl: 1, fs: 10, ht: 2, vt: 2, tb: 3 },
    center: { cl: { rgb: colors.foreground }, fs: 10, ht: 2, vt: 2 },
    material: { cl: { rgb: colors.primary }, bl: 1, fs: 10, vt: 2 },
    body: { cl: { rgb: colors.foreground }, fs: 10, vt: 2, tb: 3 },
    number: { cl: { rgb: colors.foreground }, fs: 10, ht: 3, vt: 2, n: { pattern: '0.######' } },
    money: { cl: { rgb: colors.foreground }, fs: 10, ht: 3, vt: 2, n: { pattern: '#,##0.000000' } },
    moneyStrong: { cl: { rgb: colors.foreground }, bl: 1, fs: 10, ht: 3, vt: 2, n: { pattern: '#,##0.000000' } },
    priceList: { bg: { rgb: colors.card }, cl: { rgb: colors.success }, fs: 9, vt: 2 },
    manual: { bg: { rgb: colors.card }, cl: { rgb: colors.warning }, fs: 9, vt: 2 },
    unpriced: { bg: { rgb: colors.card }, cl: { rgb: colors.destructive }, bl: 1, fs: 9, vt: 2 },
    summaryLabel: { bg: { rgb: colors.card }, cl: { rgb: colors.foreground }, bl: 1, fs: 10, ht: 3, vt: 2 },
    summaryValue: { bg: { rgb: colors.background }, cl: { rgb: colors.foreground }, fs: 10, ht: 3, vt: 2, n: { pattern: '#,##0.000000' } },
    summaryValueStrong: { bg: { rgb: colors.card }, cl: { rgb: colors.foreground }, bl: 1, fs: 10, ht: 3, vt: 2, n: { pattern: '#,##0.000000' } },
    totalLabel: { bg: { rgb: colors.primary }, cl: { rgb: colors.background }, bl: 1, fs: 11, ht: 3, vt: 2 },
    totalValue: { bg: { rgb: colors.primary }, cl: { rgb: colors.background }, bl: 1, fs: 11, ht: 3, vt: 2, n: { pattern: '#,##0.000000' } }
  }
}

function priceSourceLabel(source: QuickQuotationPriceSource, labels: typeof LABELS[QuickQuotationWorkbookLocale]): string {
  if (source === 'manual') return labels.manual
  if (source === 'price_list') return labels.priceList
  return labels.unpriced
}

function priceSourceStyle(source: QuickQuotationPriceSource): string {
  if (source === 'manual') return 'manual'
  if (source === 'price_list') return 'priceList'
  return 'unpriced'
}

function dateText(value?: string): string {
  return value ? value.slice(0, 10) : '—'
}

async function protectQuotationWorkbook(api: FUniver, workbook: FWorkbook): Promise<void> {
  try {
    await workbook.getWorkbookPermission().setReadOnly()
    await Promise.all(workbook.getSheets().map(async (sheet) => {
      const permission = sheet.getWorksheetPermission()
      if (!permission.isProtected()) await permission.protect({ name: 'Quick quotation', allowViewByOthers: true })
      await permission.setReadOnly()
      // Column width is presentation-only and remains adjustable on the read-only quotation.
      await permission.setPoint(api.Enum.WorksheetPermissionPoint.SetColumnStyle, true)
    }))
  } catch {
    // The workbook data is still rendered as values only; permission APIs are
    // best-effort because a disposed iframe can race an async protection call.
  }
}

function readWorkbookColors(): WorkbookColors {
  return {
    foreground: readCss('--xui-color-foreground', defaultTheme.gray[900]),
    mutedForeground: readCss('--xui-color-muted-foreground', defaultTheme.gray[600]),
    background: readCss('--xui-color-background', defaultTheme.gray[50]),
    card: readCss('--xui-color-card', defaultTheme.gray[100]),
    border: readCss('--xui-color-border', defaultTheme.gray[200]),
    primary: readCss('--xui-color-primary', defaultTheme.primary[600]),
    success: readCss('--xui-color-success', defaultTheme.green[600]),
    warning: readCss('--xui-color-warning', defaultTheme.orange[600]),
    destructive: readCss('--xui-color-destructive', defaultTheme.red[600])
  }
}

function fallbackWorkbookColors(): WorkbookColors {
  return {
    foreground: defaultTheme.gray[900], mutedForeground: defaultTheme.gray[600], background: defaultTheme.gray[50],
    card: defaultTheme.gray[100], border: defaultTheme.gray[200], primary: defaultTheme.primary[600],
    success: defaultTheme.green[600], warning: defaultTheme.orange[600], destructive: defaultTheme.red[600]
  }
}

function themeFromHost(colors: WorkbookColors): Theme {
  return {
    ...defaultTheme,
    white: colors.background,
    black: colors.foreground,
    primary: { ...defaultTheme.primary, 500: colors.primary, 600: colors.primary },
    gray: { ...defaultTheme.gray, 50: colors.background, 100: colors.card, 200: colors.border, 600: colors.mutedForeground, 900: colors.foreground },
    green: { ...defaultTheme.green, 500: colors.success, 600: colors.success },
    orange: { ...defaultTheme.orange, 500: colors.warning, 600: colors.warning },
    red: { ...defaultTheme.red, 500: colors.destructive, 600: colors.destructive }
  }
}

function readCss(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}
