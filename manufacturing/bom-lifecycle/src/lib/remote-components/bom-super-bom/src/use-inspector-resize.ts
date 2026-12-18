import * as React from 'react'

/** Ephemeral layout preference: never access storage in the sandboxed view. */
export function useInspectorResize() {
  const workspaceRef = React.useRef<HTMLDivElement>(null)
  const [available, setAvailable] = React.useState(1200)
  const [preferredWidth, setPreferredWidth] = React.useState<number>()
  const [resizing, setResizing] = React.useState(false)
  const min = 320
  const max = Math.max(min, Math.floor(available * 0.6))
  const width = Math.round(Math.min(max, Math.max(min, preferredWidth ?? available * 0.3)))
  React.useEffect(() => {
    const element = workspaceRef.current
    if (!element) return
    const observer = new ResizeObserver(() => setAvailable(element.getBoundingClientRect().width))
    observer.observe(element)
    setAvailable(element.getBoundingClientRect().width)
    return () => observer.disconnect()
  }, [])
  const move = (clientX: number) => {
    const rect = workspaceRef.current?.getBoundingClientRect()
    if (rect) setPreferredWidth(Math.min(max, Math.max(min, rect.right - clientX)))
  }
  const handleProps = {
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.currentTarget.focus()
      event.currentTarget.setPointerCapture(event.pointerId)
      setResizing(true)
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event.clientX)
    },
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
      setResizing(false)
    },
    onLostPointerCapture: () => setResizing(false),
    onPointerCancel: () => setResizing(false),
    onDoubleClick: () => setPreferredWidth(undefined),
    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? 80 : 24
      const next = event.key === 'ArrowLeft' ? width + step : event.key === 'ArrowRight' ? width - step
        : event.key === 'Home' ? min : event.key === 'End' ? max : undefined
      if (next === undefined) return
      event.preventDefault()
      setPreferredWidth(Math.min(max, Math.max(min, next)))
    },
  }
  return { workspaceRef, width, min, max, resizing, handleProps }
}
