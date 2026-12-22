import * as React from 'react'
import { GripVerticalIcon } from '@hugeicons/core-free-icons'
import { Icon } from '@xpert-ai/shadcn-ui'

export function StudioSplitPane({ left, right, ariaLabel, resetTitle, viewportBound = false, initialEditorWidth = 58 }: { left: React.ReactNode; right: React.ReactNode; ariaLabel: string; resetTitle: string; viewportBound?: boolean; initialEditorWidth?: number }) {
  const [editorWidth, setEditorWidth] = React.useState(initialEditorWidth)
  React.useEffect(() => setEditorWidth(initialEditorWidth), [initialEditorWidth])
  const [dragging, setDragging] = React.useState(false)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const updateWidth = React.useCallback((clientX: number) => { const rect = containerRef.current?.getBoundingClientRect(); if (!rect?.width) return; setEditorWidth(Math.min(72, Math.max(34, ((clientX - rect.left) / rect.width) * 100))) }, [])
  const move = (event: React.PointerEvent<HTMLDivElement>) => { if (!dragging) return; event.preventDefault(); updateWidth(event.clientX) }
  const release = (event: React.PointerEvent<HTMLDivElement>) => { setDragging(false); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }
  const keyDown = (event: React.KeyboardEvent<HTMLDivElement>) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); setEditorWidth((value) => Math.min(72, Math.max(34, value + (event.key === 'ArrowLeft' ? -2 : 2)))) } else if (event.key === 'Home') { event.preventDefault(); setEditorWidth(34) } else if (event.key === 'End') { event.preventDefault(); setEditorWidth(72) } }
  return <div ref={containerRef} className={`fulfillment-resizable-split grid min-w-0 gap-4 ${viewportBound ? 'items-stretch' : 'items-start'}`} style={{ '--fulfillment-editor-width': `${editorWidth}%` } as React.CSSProperties} data-testid="fulfillment-resizable-split">
    {left}
    <div className={`fulfillment-split-handle group relative hidden ${viewportBound ? 'min-h-0' : 'min-h-[720px]'} cursor-col-resize touch-none select-none items-center justify-center outline-none ${dragging ? 'bg-primary/5' : ''}`} role="separator" aria-label={ariaLabel} aria-orientation="vertical" aria-valuemin={34} aria-valuemax={72} aria-valuenow={Math.round(editorWidth)} tabIndex={0} title={resetTitle} onDoubleClick={() => setEditorWidth(initialEditorWidth)} onKeyDown={keyDown} onPointerDown={(event) => { setDragging(true); event.currentTarget.setPointerCapture(event.pointerId) }} onPointerMove={move} onPointerUp={release} onPointerCancel={release}>
      <span className={`absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors ${dragging ? 'bg-primary' : 'bg-border group-hover:bg-primary'}`} aria-hidden="true"/>
      <span className="relative z-10 grid size-6 place-items-center rounded-md border bg-background text-muted-foreground shadow-sm transition-colors group-hover:text-foreground group-focus-visible:ring-2 group-focus-visible:ring-ring"><Icon icon={GripVerticalIcon} className="size-3.5" aria-hidden="true"/></span>
    </div>
    <div className={viewportBound ? 'min-h-0 min-w-0 overflow-hidden' : 'min-w-0'}>{right}</div>
  </div>
}
