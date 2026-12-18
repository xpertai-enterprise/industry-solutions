import * as React from 'react'
import { GaugeChart } from 'echarts/charts'
import { AriaComponent } from 'echarts/components'
import { init, use, type ECharts } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'

use([AriaComponent, CanvasRenderer, GaugeChart])

export function ReadinessRingGauge({ value, label }: { value: number; label: string }) {
  const containerRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const element = containerRef.current
    if (!element) return

    const chart = init(element, undefined, { renderer: 'canvas' })
    const resizeObserver = new ResizeObserver(() => chart.resize())
    resizeObserver.observe(element)
    renderGauge(chart, element, value)

    return () => {
      resizeObserver.disconnect()
      chart.dispose()
    }
  }, [value])

  return <div
    ref={containerRef}
    role="img"
    aria-label={label}
    className="size-24 shrink-0"
    data-testid="requirement-readiness-ring-gauge"
  />
}

function renderGauge(chart: ECharts, element: HTMLElement, value: number) {
  const view = element.ownerDocument.defaultView
  const style = view?.getComputedStyle(element) ?? getComputedStyle(element)
  const rootStyle = view?.getComputedStyle(element.ownerDocument.documentElement) ?? getComputedStyle(document.documentElement)
  const foreground = semanticColor(style, rootStyle, '--foreground', '#18181b')
  const success = semanticColor(style, rootStyle, ['--success', '--xui-color-success'], '#047857')
  const muted = semanticColor(style, rootStyle, '--muted', '#f4f4f5')
  const reducedMotion = view?.matchMedia('(prefers-reduced-motion: reduce)').matches ?? false

  chart.setOption({
    animation: !reducedMotion,
    animationDuration: reducedMotion ? 0 : 280,
    aria: { enabled: true },
    series: [{
      type: 'gauge',
      startAngle: 90,
      endAngle: -270,
      radius: '88%',
      pointer: { show: false },
      progress: {
        show: true,
        overlap: false,
        roundCap: true,
        clip: false,
        itemStyle: { color: success }
      },
      axisLine: { lineStyle: { width: 8, color: [[1, muted]] } },
      splitLine: { show: false },
      axisTick: { show: false },
      axisLabel: { show: false },
      anchor: { show: false },
      title: { show: false },
      detail: {
        valueAnimation: !reducedMotion,
        formatter: '{value}%',
        color: foreground,
        fontSize: 22,
        fontWeight: 650,
        offsetCenter: [0, '1%']
      },
      data: [{ value: Math.max(0, Math.min(100, Math.round(value))) }]
    }]
  }, true)
  chart.resize()
}

function semanticColor(elementStyle: CSSStyleDeclaration, rootStyle: CSSStyleDeclaration, variables: string | string[], fallback: string) {
  const names = Array.isArray(variables) ? variables : [variables]
  const value = names.map((variable) => elementStyle.getPropertyValue(variable).trim() || rootStyle.getPropertyValue(variable).trim()).find(Boolean)
  if (!value) return fallback
  if (value.startsWith('#') || value.startsWith('rgb') || value.startsWith('hsl') || value.startsWith('oklch') || value.startsWith('color(')) return value
  return `hsl(${value})`
}
