import * as React from 'react'
import { Button, HoverCard, HoverCardContent, HoverCardTrigger } from '@xpert-ai/plugin-shadcn-ui'

export type ExecutionStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'interrupted' | 'unknown'
const tones: Record<ExecutionStatus, string> = {
  queued: 'border-muted-foreground', unknown: 'border-muted-foreground',
  running: 'border-primary bg-primary motion-safe:animate-pulse',
  succeeded: 'border-emerald-600 bg-emerald-600 dark:border-emerald-400 dark:bg-emerald-400',
  failed: 'border-destructive bg-destructive', interrupted: 'border-amber-500 bg-amber-500'
}
export const ExecutionStatusDot = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { status: ExecutionStatus; label: string }>(function ExecutionStatusDot({ status, label, ...props }, ref) {
  return <Button ref={ref} variant="ghost" size="icon" className="size-7 shrink-0 rounded-full" aria-label={label} {...props}><span aria-hidden="true" data-status={status} className={`size-2.5 rounded-full border-2 ${tones[status]}`} /></Button>
})
/** Shared across workbenches. Hover, keyboard focus and touch/click all expose the same quick view. */
export function ExecutionQuickView({ status, label, children }: { status: ExecutionStatus; label: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  return <HoverCard open={open} onOpenChange={setOpen} openDelay={150} closeDelay={200}>
    <HoverCardTrigger asChild><ExecutionStatusDot status={status} label={label} aria-expanded={open} onFocus={() => setOpen(true)} onBlur={(event: React.FocusEvent<HTMLButtonElement>) => { if (!event.relatedTarget?.closest('[data-execution-quick-view]')) setOpen(false) }} onClick={() => setOpen(true)} onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => { if (event.key === 'Escape') { setOpen(false); event.stopPropagation() } }} /></HoverCardTrigger>
    <HoverCardContent side="top" align="start" data-execution-quick-view role="region" aria-label={label} className="max-h-[70dvh] w-80 max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto break-words text-xs" onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => { if (event.key === 'Escape') setOpen(false) }}>{children}</HoverCardContent>
  </HoverCard>
}
