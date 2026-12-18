import * as React from 'react'
import { BarChart, FunnelChart, HeatmapChart, LineChart, PieChart } from 'echarts/charts'
import {
  AriaComponent,
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent
} from 'echarts/components'
import { init, use, type ECharts, type EChartsCoreOption } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { BarChartIcon, Table01Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { createI18n } from './i18n'

use([
  AriaComponent,
  BarChart,
  CanvasRenderer,
  DataZoomComponent,
  FunnelChart,
  GridComponent,
  HeatmapChart,
  LegendComponent,
  LineChart,
  PieChart,
  TooltipComponent,
  VisualMapComponent
])

type I18n = ReturnType<typeof createI18n>
type ChartView = 'chart' | 'table'
type ChartDataRow = Record<string, string | number>
type ChartOptionBuilder = (theme: ChartTheme) => EChartsCoreOption

interface ChartTheme {
  background: string
  border: string
  card: string
  foreground: string
  muted: string
  primary: string
  success: string
  warning: string
  destructive: string
  palette: string[]
  fontFamily: string
}

interface TableColumn {
  key: string
  label: string
  format?: (value: string | number, row: ChartDataRow) => string
}

export function ChartPanel({
  title,
  description,
  rows,
  columns,
  option,
  i18n,
  height = 280,
  className = ''
}: {
  title: string
  description?: string
  rows: ChartDataRow[]
  columns: TableColumn[]
  option: ChartOptionBuilder
  i18n: I18n
  height?: number
  className?: string
}) {
  const [view, setView] = React.useState<ChartView>('chart')
  return <Card className={className}>
    <CardHeader className="flex-row items-start justify-between gap-3 pb-2">
      <div className="min-w-0">
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="flex shrink-0 rounded-md border bg-muted/30 p-0.5" role="group" aria-label={`${title} ${i18n.t('displayMode')}`}>
        <Button size="sm" variant={view === 'chart' ? 'default' : 'ghost'} className="h-7 px-2" aria-pressed={view === 'chart'} onClick={() => setView('chart')}><Icon icon={BarChartIcon} className="size-3.5"/><span className="sr-only sm:not-sr-only">{i18n.t('chart')}</span></Button>
        <Button size="sm" variant={view === 'table' ? 'default' : 'ghost'} className="h-7 px-2" aria-pressed={view === 'table'} onClick={() => setView('table')}><Icon icon={Table01Icon} className="size-3.5"/><span className="sr-only sm:not-sr-only">{i18n.t('table')}</span></Button>
      </div>
    </CardHeader>
    <CardContent>
      {view === 'chart'
        ? <EChart label={title} option={option} height={height} empty={!rows.length} emptyLabel={i18n.t('empty')}/>
        : <AccessibleDataTable rows={rows} columns={columns} emptyLabel={i18n.t('empty')}/>} 
    </CardContent>
  </Card>
}

function EChart({ label, option, height, empty, emptyLabel }: { label: string; option: ChartOptionBuilder; height: number; empty: boolean; emptyLabel: string }) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const chartRef = React.useRef<ECharts>()
  const [themeRevision, setThemeRevision] = React.useState(0)

  React.useEffect(() => {
    const element = containerRef.current
    if (!element || empty) return
    const chart = init(element, undefined, { renderer: 'canvas' })
    chartRef.current = chart
    const resizeObserver = new ResizeObserver(() => chart.resize())
    resizeObserver.observe(element)
    return () => { resizeObserver.disconnect(); chart.dispose(); chartRef.current = undefined }
  }, [empty])

  React.useEffect(() => {
    const observer = new MutationObserver(() => setThemeRevision((value) => value + 1))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
    return () => observer.disconnect()
  }, [])

  React.useEffect(() => {
    const chart = chartRef.current
    if (!chart || empty) return
    const theme = readChartTheme()
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    chart.setOption({
      animation: !reducedMotion,
      animationDuration: reducedMotion ? 0 : 280,
      aria: { enabled: true, decal: { show: true } },
      backgroundColor: 'transparent',
      color: theme.palette,
      textStyle: { color: theme.foreground, fontFamily: theme.fontFamily },
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: theme.card,
        borderColor: theme.border,
        textStyle: { color: theme.foreground }
      },
      ...option(theme)
    }, true)
    chart.resize()
  }, [empty, option, themeRevision])

  if (empty) return <div className="grid place-items-center text-sm text-muted-foreground" style={{ height }}>{emptyLabel}</div>
  return <div ref={containerRef} role="img" aria-label={label} className="w-full" style={{ height }}/>
}

function AccessibleDataTable({ rows, columns, emptyLabel }: { rows: ChartDataRow[]; columns: TableColumn[]; emptyLabel: string }) {
  if (!rows.length) return <p className="py-12 text-center text-sm text-muted-foreground">{emptyLabel}</p>
  return <div className="max-h-[320px] overflow-auto rounded-md border">
    <Table>
      <TableHeader><TableRow>{columns.map((column) => <TableHead key={column.key}>{column.label}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{rows.map((row, index) => <TableRow key={`${String(row[columns[0]?.key] ?? '')}:${index}`}>{columns.map((column) => <TableCell key={column.key} className="tabular-nums">{column.format ? column.format(row[column.key] ?? '', row) : row[column.key]}</TableCell>)}</TableRow>)}</TableBody>
    </Table>
  </div>
}

export function trendChart(rows: JsonObject[], i18n: I18n) {
  const data = rows.map((row) => ({ date: stringValue(row['date']), created: numberValue(row['created']), completed: numberValue(row['completed']) }))
  return {
    rows: data,
    columns: [{ key: 'date', label: i18n.t('date') }, { key: 'created', label: i18n.t('created') }, { key: 'completed', label: i18n.t('completed') }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { color: theme.muted } },
      grid: { left: 12, right: 16, top: 38, bottom: data.length > 14 ? 44 : 20, containLabel: true },
      xAxis: { type: 'category', boundaryGap: false, data: data.map((row) => row.date.slice(5)), axisLabel: { color: theme.muted }, axisLine: { lineStyle: { color: theme.border } } },
      yAxis: { type: 'value', minInterval: 1, axisLabel: { color: theme.muted }, splitLine: { lineStyle: { color: theme.border } } },
      dataZoom: data.length > 14 ? [{ type: 'inside' }, { type: 'slider', height: 16, bottom: 2 }] : [],
      series: [
        { name: i18n.t('created'), type: 'line', smooth: true, symbolSize: 6, areaStyle: { opacity: .12 }, data: data.map((row) => row.created) },
        { name: i18n.t('completed'), type: 'line', smooth: true, symbolSize: 6, areaStyle: { opacity: .08 }, data: data.map((row) => row.completed) }
      ]
    })
  }
}

export function slaChart(rows: JsonObject[], i18n: I18n) {
  const data = rows.map((row) => ({ scope: i18n.t(stringValue(row['scope']) === 'lane' ? 'lane' : 'node'), rate: numberValue(row['rate']), dueSoon: numberValue(row['dueSoon']), overdue: numberValue(row['overdue']) }))
  return {
    rows: data,
    columns: [{ key: 'scope', label: i18n.t('scope') }, { key: 'rate', label: i18n.t('achievementRate'), format: percent }, { key: 'dueSoon', label: i18n.t('dueSoon') }, { key: 'overdue', label: i18n.t('overdue') }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { color: theme.muted } },
      grid: { left: 12, right: 16, top: 42, bottom: 12, containLabel: true },
      xAxis: { type: 'category', data: data.map((row) => row.scope), axisLabel: { color: theme.muted }, axisLine: { lineStyle: { color: theme.border } } },
      yAxis: [
        { type: 'value', min: 0, max: 100, axisLabel: { color: theme.muted, formatter: '{value}%' }, splitLine: { lineStyle: { color: theme.border } } },
        { type: 'value', minInterval: 1, axisLabel: { color: theme.muted }, splitLine: { show: false } }
      ],
      series: [
        { name: i18n.t('achievementRate'), type: 'bar', barMaxWidth: 46, data: data.map((row) => row.rate), itemStyle: { borderRadius: [6, 6, 0, 0] } },
        { name: i18n.t('dueSoon'), type: 'line', yAxisIndex: 1, symbolSize: 8, data: data.map((row) => row.dueSoon), lineStyle: { color: theme.warning }, itemStyle: { color: theme.warning } },
        { name: i18n.t('overdue'), type: 'line', yAxisIndex: 1, symbolSize: 8, data: data.map((row) => row.overdue), lineStyle: { color: theme.destructive }, itemStyle: { color: theme.destructive } }
      ]
    })
  }
}

export function cycleChart(value: JsonObject | undefined, i18n: I18n) {
  const data = [
    { statistic: i18n.t('median'), total: hours(value?.['totalMedianMinutes']), controllable: hours(value?.['controllableMedianMinutes']) },
    { statistic: i18n.t('p90'), total: hours(value?.['totalP90Minutes']), controllable: hours(value?.['controllableP90Minutes']) }
  ]
  return {
    rows: data,
    columns: [{ key: 'statistic', label: i18n.t('statistic') }, { key: 'total', label: `${i18n.t('total')} (h)` }, { key: 'controllable', label: `${i18n.t('controllable')} (h)` }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'axis' }, legend: { top: 0, textStyle: { color: theme.muted } },
      grid: { left: 12, right: 16, top: 42, bottom: 12, containLabel: true },
      xAxis: { type: 'category', data: data.map((row) => row.statistic), axisLabel: { color: theme.muted }, axisLine: { lineStyle: { color: theme.border } } },
      yAxis: { type: 'value', name: 'h', axisLabel: { color: theme.muted }, splitLine: { lineStyle: { color: theme.border } } },
      series: [
        { name: i18n.t('total'), type: 'bar', data: data.map((row) => row.total), itemStyle: { borderRadius: [5, 5, 0, 0] } },
        { name: i18n.t('controllable'), type: 'bar', data: data.map((row) => row.controllable), itemStyle: { borderRadius: [5, 5, 0, 0] } }
      ]
    })
  }
}

export function backlogChart(rows: JsonObject[], i18n: I18n) {
  const data = rows.map((row) => ({ bucket: stringValue(row['bucket']), count: numberValue(row['count']) }))
  return horizontalBar(data, 'bucket', 'count', i18n.t('ageBucket'), i18n.t('caseCount'))
}

export function laneRiskChart(rows: JsonObject[], i18n: I18n) {
  const data = rows.map((row) => ({ lane: stringValue(row['laneKey']), active: numberValue(row['active']), dueSoon: numberValue(row['dueSoon']), overdue: numberValue(row['overdue']) }))
  return {
    rows: data,
    columns: [{ key: 'lane', label: i18n.t('lane') }, { key: 'active', label: i18n.t('active') }, { key: 'dueSoon', label: i18n.t('dueSoon') }, { key: 'overdue', label: i18n.t('overdue') }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } }, legend: { top: 0, textStyle: { color: theme.muted } },
      grid: { left: 12, right: 16, top: 42, bottom: data.length > 6 ? 42 : 12, containLabel: true },
      xAxis: { type: 'category', data: data.map((row) => row.lane), axisLabel: { color: theme.muted, hideOverlap: true }, axisLine: { lineStyle: { color: theme.border } } },
      yAxis: { type: 'value', minInterval: 1, axisLabel: { color: theme.muted }, splitLine: { lineStyle: { color: theme.border } } },
      dataZoom: data.length > 6 ? [{ type: 'inside' }, { type: 'slider', height: 16, bottom: 0 }] : [],
      series: [
        { name: i18n.t('active'), type: 'bar', stack: 'risk', data: data.map((row) => row.active) },
        { name: i18n.t('dueSoon'), type: 'bar', stack: 'risk', data: data.map((row) => row.dueSoon), itemStyle: { color: theme.warning } },
        { name: i18n.t('overdue'), type: 'bar', stack: 'risk', data: data.map((row) => row.overdue), itemStyle: { color: theme.destructive } }
      ]
    })
  }
}

export function nodeHeatmapChart(rows: JsonObject[], i18n: I18n) {
  const data = rows.slice(0, 18).map((row) => ({ node: stringValue(row['nodeKey']), active: numberValue(row['active']), blocked: numberValue(row['blocked']), overdue: numberValue(row['overdue']), medianHours: hours(row['medianMinutes']) }))
  const dimensions = [{ key: 'active', label: i18n.t('active') }, { key: 'blocked', label: i18n.t('blocked') }, { key: 'overdue', label: i18n.t('overdue') }, { key: 'medianHours', label: `${i18n.t('median')} (h)` }]
  const heatData = data.flatMap((row, y) => dimensions.map((dimension, x) => [x, y, row[dimension.key as 'active' | 'blocked' | 'overdue' | 'medianHours']]))
  const max = Math.max(1, ...heatData.map((item) => Number(item[2])))
  return {
    rows: data,
    columns: [{ key: 'node', label: i18n.t('node') }, ...dimensions.map((dimension) => ({ key: dimension.key, label: dimension.label }))],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { position: 'top' },
      grid: { left: 12, right: 42, top: 12, bottom: 36, containLabel: true },
      xAxis: { type: 'category', data: dimensions.map((item) => item.label), splitArea: { show: true }, axisLabel: { color: theme.muted }, axisLine: { lineStyle: { color: theme.border } } },
      yAxis: { type: 'category', data: data.map((row) => row.node), splitArea: { show: true }, axisLabel: { color: theme.muted, width: 160, overflow: 'truncate' }, axisLine: { lineStyle: { color: theme.border } } },
      visualMap: { min: 0, max, calculable: true, orient: 'vertical', right: 0, top: 'middle', inRange: { color: [theme.card, theme.warning, theme.destructive] }, textStyle: { color: theme.muted } },
      series: [{ name: i18n.t('bottleneck'), type: 'heatmap', data: heatData, label: { show: true, formatter: '{@[2]}' }, emphasis: { itemStyle: { shadowBlur: 10, shadowColor: theme.foreground } } }]
    })
  }
}

export function funnelChart(rows: JsonObject[], i18n: I18n) {
  const data = rows.slice(0, 16).map((row) => ({ node: stringValue(row['nodeKey']), reached: numberValue(row['reached']), completed: numberValue(row['completed']), conversion: numberValue(row['conversionRate']) }))
  return {
    rows: data,
    columns: [{ key: 'node', label: i18n.t('node') }, { key: 'reached', label: i18n.t('reached') }, { key: 'completed', label: i18n.t('completed') }, { key: 'conversion', label: i18n.t('conversionRate'), format: percent }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'item' },
      series: [{ type: 'funnel', top: 8, bottom: 8, left: '8%', width: '84%', minSize: '18%', maxSize: '100%', sort: 'none', gap: 2, label: { show: true, position: 'inside', color: theme.foreground, formatter: '{b}' }, labelLine: { show: false }, data: data.map((row) => ({ name: `${row.node} · ${row.completed}/${row.reached} · ${row.conversion}%`, value: row.reached })) }]
    })
  }
}

export function blockersChart(rows: JsonObject[], i18n: I18n) {
  const data = rows.slice(0, 12).map((row) => ({ reason: stringValue(row['reason']), count: numberValue(row['count']) }))
  return donut(data, 'reason', 'count', i18n.t('reason'), i18n.t('count'), i18n)
}

export function externalWaitChart(ratio: number, i18n: I18n) {
  const value = Math.min(100, Math.max(0, ratio))
  const data = [{ state: i18n.t('externalWaiting'), value }, { state: i18n.t('controllable'), value: Math.max(0, 100 - value) }]
  return {
    rows: data,
    columns: [{ key: 'state', label: i18n.t('status') }, { key: 'value', label: i18n.t('ratio'), format: percent }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'item', valueFormatter: (raw) => `${Number(raw)}%` },
      legend: { bottom: 0, textStyle: { color: theme.muted } },
      series: [{ type: 'pie', radius: ['54%', '76%'], center: ['50%', '44%'], avoidLabelOverlap: true, label: { show: true, formatter: '{b}\n{c}%' }, data: [{ ...data[0], name: data[0].state }, { ...data[1], name: data[1].state }].map((item) => ({ name: item.name, value: item.value })) }]
    })
  }
}

export function agentExecutionChart(value: JsonObject | undefined, i18n: I18n) {
  const data = [
    { status: i18n.t('succeeded'), count: numberValue(value?.['succeeded']) },
    { status: i18n.t('failed'), count: numberValue(value?.['failed']) },
    { status: i18n.t('interrupted'), count: numberValue(value?.['interrupted']) }
  ]
  const successRate = numberValue(value?.['successRate'])
  const retried = numberValue(value?.['retried'])
  return {
    rows: [...data, { status: i18n.t('retried'), count: retried }],
    columns: [{ key: 'status', label: i18n.t('status') }, { key: 'count', label: i18n.t('count') }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'item' }, legend: { bottom: 0, textStyle: { color: theme.muted } },
      graphic: [{ type: 'text', left: 'center', top: '38%', style: { text: `${successRate}%\n${i18n.t('successRate')}\n${i18n.t('retried')} ${retried}`, textAlign: 'center', fill: theme.foreground, font: `600 14px ${theme.fontFamily}`, lineHeight: 20 } }],
      series: [{ type: 'pie', radius: ['52%', '76%'], center: ['50%', '42%'], label: { show: false }, data: data.map((item, index) => ({ name: item.status, value: item.count, ...(index === 1 ? { itemStyle: { color: theme.destructive } } : {}) })) }]
    })
  }
}

export function highRiskChart(rows: JsonObject[], i18n: I18n) {
  const data = rows.slice(0, 12).map((row) => ({ caseNo: stringValue(row['caseNo']), overdue: numberValue(row['overdueCount']), blocked: numberValue(row['blockerCount']), dueSoon: numberValue(row['dueSoonCount']) }))
  return {
    rows: data,
    columns: [{ key: 'caseNo', label: i18n.t('caseNo') }, { key: 'overdue', label: i18n.t('overdue') }, { key: 'blocked', label: i18n.t('blocked') }, { key: 'dueSoon', label: i18n.t('dueSoon') }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } }, legend: { top: 0, textStyle: { color: theme.muted } },
      grid: { left: 12, right: 18, top: 40, bottom: 12, containLabel: true },
      xAxis: { type: 'value', minInterval: 1, axisLabel: { color: theme.muted }, splitLine: { lineStyle: { color: theme.border } } },
      yAxis: { type: 'category', inverse: true, data: data.map((row) => row.caseNo), axisLabel: { color: theme.muted, width: 190, overflow: 'truncate' }, axisLine: { lineStyle: { color: theme.border } } },
      series: [
        { name: i18n.t('overdue'), type: 'bar', stack: 'risk', data: data.map((row) => row.overdue), itemStyle: { color: theme.destructive } },
        { name: i18n.t('blocked'), type: 'bar', stack: 'risk', data: data.map((row) => row.blocked), itemStyle: { color: theme.warning } },
        { name: i18n.t('dueSoon'), type: 'bar', stack: 'risk', data: data.map((row) => row.dueSoon) }
      ]
    })
  }
}

function horizontalBar(data: ChartDataRow[], labelKey: string, valueKey: string, label: string, valueLabel: string) {
  return {
    rows: data,
    columns: [{ key: labelKey, label }, { key: valueKey, label: valueLabel }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: 12, right: 18, top: 8, bottom: 12, containLabel: true },
      xAxis: { type: 'value', minInterval: 1, axisLabel: { color: theme.muted }, splitLine: { lineStyle: { color: theme.border } } },
      yAxis: { type: 'category', inverse: true, data: data.map((row) => row[labelKey]), axisLabel: { color: theme.muted }, axisLine: { lineStyle: { color: theme.border } } },
      series: [{ type: 'bar', barMaxWidth: 26, data: data.map((row) => row[valueKey]), itemStyle: { borderRadius: [0, 5, 5, 0] }, label: { show: true, position: 'right', color: theme.foreground } }]
    })
  }
}

function donut(data: ChartDataRow[], labelKey: string, valueKey: string, label: string, valueLabel: string, i18n: I18n) {
  return {
    rows: data,
    columns: [{ key: labelKey, label }, { key: valueKey, label: valueLabel }],
    option: (theme: ChartTheme): EChartsCoreOption => ({
      tooltip: { trigger: 'item' }, legend: { type: 'scroll', bottom: 0, textStyle: { color: theme.muted } },
      series: [{ type: 'pie', radius: ['45%', '72%'], center: ['50%', '42%'], minAngle: 3, label: { show: true, formatter: '{b}\n{d}%' }, data: data.map((row) => ({ name: String(row[labelKey] || i18n.t('unknown')), value: Number(row[valueKey]) })) }]
    })
  }
}

function readChartTheme(): ChartTheme {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string, fallback: string) => normalizeCanvasColor(style.getPropertyValue(name).trim() || fallback, fallback)
  const foreground = color('--foreground', '#18181b')
  const primary = color('--primary', '#18181b')
  return {
    background: color('--background', '#ffffff'), border: color('--border', '#e4e4e7'), card: color('--card', '#ffffff'), foreground,
    muted: color('--muted-foreground', '#71717a'), primary, success: color('--xui-color-success', '#16a34a'), warning: color('--xui-color-warning', '#d97706'), destructive: color('--destructive', '#dc2626'),
    palette: ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5'].map((name, index) => color(name, [primary, '#16a34a', '#2563eb', '#d97706', '#7c3aed'][index] ?? primary)),
    fontFamily: style.getPropertyValue('--xui-font-family').trim() || 'ui-sans-serif, system-ui, sans-serif'
  }
}

function normalizeCanvasColor(value: string, fallback: string) {
  const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return fallback
  context.clearRect(0, 0, 1, 1); context.fillStyle = fallback; context.fillStyle = value; context.fillRect(0, 0, 1, 1)
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data
  return alpha === 255 ? `rgb(${red}, ${green}, ${blue})` : `rgba(${red}, ${green}, ${blue}, ${Math.round(alpha / 255 * 1000) / 1000})`
}

function hours(value: unknown) { return Math.round(numberValue(value) / 60 * 10) / 10 }
function percent(value: string | number) { return `${value}%` }
