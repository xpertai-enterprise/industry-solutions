import * as React from 'react'
import type { I18n } from '../i18n'
import type { FlowEdge } from '../model'

interface AnchorBox {
  left: number
  right: number
  top: number
  bottom: number
  centerX: number
  centerY: number
}

interface ConnectionLayout {
  width: number
  height: number
  anchors: Record<string, AnchorBox>
}

interface ConnectionPath {
  edge: FlowEdge
  d: string
  label?: { x: number; y: number; text: string; width: number }
}

export function FlowConnections({
  gridRef,
  edges,
  i18n,
  layoutKey
}: {
  gridRef: React.RefObject<HTMLDivElement>
  edges: FlowEdge[]
  i18n: I18n
  layoutKey: string
}) {
  const [layout, setLayout] = React.useState<ConnectionLayout>({ width: 0, height: 0, anchors: {} })

  React.useEffect(() => {
    const grid = gridRef.current
    if (!grid) return
    let animationFrame = 0
    const measure = () => {
      animationFrame = 0
      const gridRect = grid.getBoundingClientRect()
      const anchors = [...grid.querySelectorAll<HTMLElement>('[data-flow-anchor]')].reduce<Record<string, AnchorBox>>((result, element) => {
        const key = element.dataset['flowAnchor']
        if (!key) return result
        const rect = element.getBoundingClientRect()
        result[key] = {
          left: rect.left - gridRect.left,
          right: rect.right - gridRect.left,
          top: rect.top - gridRect.top,
          bottom: rect.bottom - gridRect.top,
          centerX: rect.left - gridRect.left + rect.width / 2,
          centerY: rect.top - gridRect.top + rect.height / 2
        }
        return result
      }, {})
      setLayout({ width: grid.scrollWidth, height: grid.scrollHeight, anchors })
    }
    const scheduleMeasure = () => {
      if (animationFrame) cancelAnimationFrame(animationFrame)
      animationFrame = requestAnimationFrame(measure)
    }
    // The Workbench renders this component inside a sandboxed srcdoc iframe.
    // Measure once during the layout phase so the connection layer does not
    // depend on ResizeObserver support or the iframe receiving its first
    // animation frame while visible.
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(scheduleMeasure) : undefined
    observer?.observe(grid)
    for (const element of grid.querySelectorAll<HTMLElement>('[data-flow-anchor]')) observer?.observe(element)
    window.addEventListener('resize', scheduleMeasure)
    return () => {
      if (animationFrame) cancelAnimationFrame(animationFrame)
      observer?.disconnect()
      window.removeEventListener('resize', scheduleMeasure)
    }
  }, [edges, gridRef, layoutKey])

  const outgoingEdges = edges.reduce<Map<string, FlowEdge[]>>((groups, edge) => {
    groups.set(edge.from, [...(groups.get(edge.from) ?? []), edge])
    return groups
  }, new Map())
  const paths = edges.flatMap((edge) => {
    const from = layout.anchors[edge.from]
    const to = layout.anchors[edge.to]
    if (!from || !to) return []
    const siblings = outgoingEdges.get(edge.from) ?? [edge]
    return [connectionPath(edge, from, to, i18n, siblings.length > 1, siblings.indexOf(edge), siblings.length)]
  })
  if (!layout.width || !layout.height || !paths.length) return null

  return <svg
    className="flow-connections"
    data-testid="flow-connections"
    width={layout.width}
    height={layout.height}
    viewBox={`0 0 ${layout.width} ${layout.height}`}
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <marker id="flow-arrow" markerWidth="8" markerHeight="8" refX="6.5" refY="4" orient="auto" markerUnits="strokeWidth">
        <path d="M0,0 L8,4 L0,8 Z" />
      </marker>
    </defs>
    {paths.map(({ edge, d, label }) => <g key={`${edge.from}-${edge.to}-${edge.conditionKey}`} className={`flow-connection flow-connection-${edge.routeState}`}>
      <path d={d} markerEnd="url(#flow-arrow)" />
      {label && <g className="flow-connection-label" transform={`translate(${label.x} ${label.y})`}>
        <rect x={-label.width / 2} y={-10} width={label.width} height={18} rx={8} />
        <text textAnchor="middle" dominantBaseline="middle">{label.text}</text>
      </g>}
    </g>)}
  </svg>
}

function connectionPath(edge: FlowEdge, from: AnchorBox, to: AnchorBox, i18n: I18n, showBranchLabel: boolean, branchIndex: number, branchCount: number): ConnectionPath {
  const startX = from.right
  const startY = from.centerY
  const endX = to.left
  const endY = to.centerY
  if (edge.conditionKey) {
    const offset = branchCount <= 2 ? (branchIndex === 0 ? -26 : 26) : (branchIndex - (branchCount - 1) / 2) * 32
    const branchY = startY + offset
    const startTurnX = Math.min(endX - 20, startX + 16)
    const endTurnX = Math.max(startTurnX + 12, endX - 16)
    const text = routeConditionLabel(edge.conditionKey, i18n)
    return {
      edge,
      d: `M ${startX} ${startY} H ${startTurnX} V ${branchY} H ${endTurnX} V ${endY} H ${endX}`,
      ...(showBranchLabel ? { label: {
        x: (startTurnX + endTurnX) / 2,
        y: branchY + (offset <= 0 ? -8 : 10),
        text,
        width: Math.max(42, text.length * 7 + 14)
      } } : {})
    }
  }
  if (Math.abs(startY - endY) < 1) return { edge, d: `M ${startX} ${startY} H ${endX}` }
  const middleX = startX + Math.max(18, (endX - startX) / 2)
  return { edge, d: `M ${startX} ${startY} H ${middleX} V ${endY} H ${endX}` }
}

function routeConditionLabel(conditionKey: string, i18n: I18n) {
  if (conditionKey === 'new_material_required') return i18n.t('flow.route.required')
  if (conditionKey === 'new_material_not_required') return i18n.t('flow.route.notRequired')
  if (conditionKey === 'standard_product') return i18n.t('flow.route.standardProduct')
  if (conditionKey === 'derivative_product') return i18n.t('flow.route.derivativeProduct')
  if (conditionKey === 'new_product_ipd') return i18n.t('flow.route.newProductIpd')
  return conditionKey
}
