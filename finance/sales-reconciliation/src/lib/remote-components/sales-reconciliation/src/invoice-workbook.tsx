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
import { defaultTheme } from '@univerjs/themes'
import type { Invoice, Locale } from './types'
import { createOssUniver } from './univer-oss'

const LOCALES = {
  [LocaleType.EN_US]: mergeLocales(CoreEnUS),
  [LocaleType.ZH_CN]: mergeLocales(CoreZhCN)
}

const UNIVER_LOCALE: Record<Locale, LocaleType> = {
  'zh-Hans': LocaleType.ZH_CN,
  'en-US': LocaleType.EN_US
}

const HEADERS: Record<Locale, string[]> = {
  'zh-Hans': ['SAP 发票号', '客户编码', '客户名称', '开票日期', '物料号', '物料名称', '价税合计', '税额', '未税金额', '物料组', '开票用户', '收入类型', '状态', '价税差异'],
  'en-US': ['SAP Invoice', 'Customer', 'Customer name', 'Invoice date', 'Material', 'Material name', 'Gross', 'Tax', 'Net', 'Material group', 'Invoice user', 'Income type', 'Status', 'Gross diff']
}

export function InvoiceWorkbook(props: {
  batchId: string
  invoices: Invoice[]
  locale: Locale
}) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const versionKey = `${props.batchId}:${props.invoices.map((row) => `${row.id}:${row.rowVersion}:${row.status}`).join('|')}`
  React.useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const darkMode = isDarkTheme()
    const { univer, univerAPI } = createOssUniver({
      locale: UNIVER_LOCALE[props.locale],
      locales: LOCALES,
      theme: defaultTheme,
      darkMode,
      presets: [UniverSheetsCorePreset({
        container,
        header: true,
        toolbar: false,
        formulaBar: false,
        footer: {
          sheetBar: false,
          statisticBar: true,
          menus: false,
          zoomSlider: true,
          addSheetButtonConfig: { show: false }
        },
        statusBarStatistic: true
      })]
    })
    const workbook = univerAPI.createWorkbook(workbookData(props.invoices, props.locale))
    void protectWorkbook(univerAPI, workbook)
    return () => univer.dispose()
  }, [props.locale, versionKey])

  return (
    <div
      ref={containerRef}
      className="sr-univer-canvas"
      aria-label={props.locale === 'zh-Hans' ? 'SAP 发票对账明细表' : 'SAP invoice reconciliation workbook'}
    />
  )
}

export function workbookData(invoices: Invoice[], locale: Locale): IWorkbookData {
  return {
    id: 'sales-reconciliation-invoices',
    name: locale === 'zh-Hans' ? '销售对账发票明细' : 'Sales reconciliation invoices',
    appVersion: '0.25.1',
    locale: UNIVER_LOCALE[locale],
    styles: styles(),
    sheetOrder: ['invoices'],
    sheets: {
      invoices: invoiceSheet(invoices, locale)
    }
  }
}

function invoiceSheet(invoices: Invoice[], locale: Locale): Partial<IWorksheetData> {
  const cellData: Record<number, Record<number, ICellData>> = {
    0: Object.fromEntries(HEADERS[locale].map((header, column) => [column, { v: header, s: 'header' }]))
  }
  invoices.forEach((row, index) => {
    cellData[index + 1] = {
      0: { v: row.invoiceNo, s: 'key' },
      1: { v: row.customerCode ?? '—', s: 'body' },
      2: { v: row.customerName ?? '—', s: 'body' },
      3: { v: row.invoiceDate ?? '—', s: 'center' },
      4: { v: row.materialCode ?? '—', s: 'body' },
      5: { v: row.materialName ?? '—', s: 'body' },
      6: { v: row.grossAmount, s: 'money' },
      7: { v: row.taxAmount, s: 'money' },
      8: { v: row.netAmount, s: 'money' },
      9: { v: row.materialGroup ?? '—', s: row.materialGroup ? 'body' : 'missing' },
      10: { v: row.invoiceUser ?? '—', s: row.invoiceUser ? 'body' : 'missing' },
      11: { v: row.incomeType ?? '—', s: row.incomeType ? 'body' : 'missing' },
      12: { v: statusLabel(row.status, locale), s: statusStyle(row.status) },
      13: { v: row.grossDifference, s: Math.abs(row.grossDifference) > 0.01 ? 'difference' : 'money' }
    }
  })
  return {
    id: 'invoices',
    name: locale === 'zh-Hans' ? '发票明细' : 'Invoices',
    rowCount: Math.max(invoices.length + 20, 40),
    columnCount: 14,
    cellData,
    defaultRowHeight: 36,
    rowData: { 0: { h: 40 } },
    columnData: {
      0: { w: 175 }, 1: { w: 126 }, 2: { w: 252 }, 3: { w: 147 },
      4: { w: 140 }, 5: { w: 224 }, 6: { w: 140 }, 7: { w: 126 },
      8: { w: 140 }, 9: { w: 147 }, 10: { w: 154 }, 11: { w: 182 },
      12: { w: 126 }, 13: { w: 140 }
    },
    freeze: { startRow: 0, startColumn: 0, ySplit: 1, xSplit: 1 }
  }
}

function baseFontSize() {
  return Number.parseFloat(getComputedStyle(document.body).fontSize) || 16
}

function styles(): Record<string, IStyleData> {
  const theme = workbookTheme(isDarkTheme())
  return {
    header: {
      bg: { rgb: theme.headerBackground },
      cl: { rgb: theme.onPrimary },
      bl: 1,
      ht: 2,
      vt: 2,
      fs: baseFontSize(),
      bd: {
        b: { s: 1, cl: { rgb: theme.primaryStrong } },
        r: { s: 1, cl: { rgb: theme.primaryStrong } }
      }
    },
    body: { cl: { rgb: theme.foreground }, vt: 2, fs: baseFontSize() },
    key: { cl: { rgb: theme.primary }, bl: 1, vt: 2, fs: baseFontSize() },
    center: { cl: { rgb: theme.mutedForeground }, ht: 2, vt: 2, fs: baseFontSize() },
    money: { cl: { rgb: theme.foreground }, n: { pattern: '#,##0.00' }, ht: 3, vt: 2, fs: baseFontSize() },
    difference: { bg: { rgb: theme.dangerSoft }, cl: { rgb: theme.danger }, n: { pattern: '#,##0.00' }, ht: 3, vt: 2, bl: 1, fs: baseFontSize() },
    missing: { bg: { rgb: theme.warningSoft }, cl: { rgb: theme.warning }, vt: 2, fs: baseFontSize() },
    matched: { bg: { rgb: theme.successSoft }, cl: { rgb: theme.success }, ht: 2, vt: 2, bl: 1, fs: baseFontSize() },
    warning: { bg: { rgb: theme.warningSoft }, cl: { rgb: theme.warning }, ht: 2, vt: 2, bl: 1, fs: baseFontSize() },
    error: { bg: { rgb: theme.dangerSoft }, cl: { rgb: theme.danger }, ht: 2, vt: 2, bl: 1, fs: baseFontSize() }
  }
}

function workbookTheme(darkMode: boolean) {
  // Univer converts workbook source colors when darkMode is enabled. Feeding it
  // already-dark host colors would apply that conversion twice.
  if (darkMode) {
    return {
      foreground: '#1f2937',
      mutedForeground: '#475467',
      headerBackground: resolveCssColor('var(--xui-color-primary, #2dd4bf)', '#2dd4bf'),
      primary: '#0f766e',
      primaryStrong: '#115e59',
      onPrimary: '#042f2e',
      danger: '#b42318',
      dangerSoft: '#fef2f2',
      warning: '#b54708',
      warningSoft: '#fffaeb',
      success: '#067647',
      successSoft: '#ecfdf3'
    }
  }
  return {
    foreground: resolveCssColor('var(--xui-color-foreground, #1f2937)', '#1f2937'),
    mutedForeground: resolveCssColor('var(--xui-color-muted-foreground, #667085)', '#667085'),
    headerBackground: resolveCssColor('var(--xui-color-primary, #0f766e)', '#0f766e'),
    primary: resolveCssColor('var(--xui-color-primary, #0f766e)', '#0f766e'),
    primaryStrong: resolveCssColor(
      'color-mix(in oklab, var(--xui-color-primary, #0f766e) 78%, var(--xui-color-foreground, #172033))',
      '#115e59'
    ),
    onPrimary: resolveCssColor('var(--xui-color-primary-foreground, #ffffff)', '#ffffff'),
    danger: resolveCssColor('var(--xui-color-destructive, #b42318)', '#b42318'),
    dangerSoft: resolveCssColor(
      'var(--xui-color-destructive-background, color-mix(in oklab, var(--xui-color-destructive, #b42318) 13%, var(--xui-color-card, #ffffff)))',
      '#fef2f2'
    ),
    warning: resolveCssColor('var(--xui-color-warning, #b54708)', '#b54708'),
    warningSoft: resolveCssColor(
      'color-mix(in oklab, var(--xui-color-warning, #b54708) 13%, var(--xui-color-card, #ffffff))',
      '#fffaeb'
    ),
    success: resolveCssColor('var(--xui-color-success, #067647)', '#067647'),
    successSoft: resolveCssColor(
      'var(--xui-color-success-background, color-mix(in oklab, var(--xui-color-success, #067647) 13%, var(--xui-color-card, #ffffff)))',
      '#ecfdf3'
    )
  }
}

function isDarkTheme() {
  return typeof document !== 'undefined'
    && (document.documentElement.dataset.theme === 'dark'
      || document.documentElement.classList.contains('dark'))
}

function resolveCssColor(expression: string, fallback: string) {
  if (typeof document === 'undefined' || !document.body) return fallback
  const probe = document.createElement('span')
  probe.style.color = expression
  probe.style.display = 'none'
  document.body.appendChild(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  if (!color) return fallback
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return color
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data
  return alpha === 255
    ? `rgb(${red}, ${green}, ${blue})`
    : `rgba(${red}, ${green}, ${blue}, ${Number((alpha / 255).toFixed(3))})`
}

async function protectWorkbook(api: FUniver, workbook: FWorkbook) {
  try {
    await workbook.getWorkbookPermission().setReadOnly()
  } catch {
    try {
      const permission = workbook.getWorkbookPermission()
      await permission.setPoint(api.Enum.WorkbookPermissionPoint.Edit, false)
    } catch {
      // A read-only view is also enforced by the absence of mutation bindings.
    }
  }
}

function statusStyle(status: string) {
  if (status === 'matched') return 'matched'
  if (status === 'difference' || status === 'missing') return 'error'
  return 'warning'
}

function statusLabel(status: string, locale: Locale) {
  const zh: Record<string, string> = {
    pending: '待对账',
    matched: '已匹配',
    difference: '有差异',
    missing: '缺票',
    mapping: '待映射'
  }
  const en: Record<string, string> = {
    pending: 'Pending',
    matched: 'Matched',
    difference: 'Difference',
    missing: 'Missing',
    mapping: 'Mapping'
  }
  return (locale === 'zh-Hans' ? zh : en)[status] ?? status
}
