import * as React from 'react'
import { Badge, cn } from '@xpert-ai/plugin-shadcn-ui'

export function statusTone(status: string) {
  if (['recognized', 'reviewed', 'ready', 'confirmed', 'accepted', 'resolved', 'reused', 'locked', 'passed', 'eligible', 'completed', 'succeeded', 'planReviewed', 'planUnchanged', 'planAutomaticChange'].includes(status)) return 'success'
  if (['failed', 'blocked', 'conflict', 'missing', 'ineligible', 'notPassed'].includes(status)) return 'danger'
  if (['pending', 'review', 'change', 'registered', 'queued', 'unknown', 'interrupted', 'planUnknown', 'planPending', 'inlinePending'].includes(status)) return 'warning'
  if (['processing', 'recognizing', 'running', 'selected'].includes(status)) return 'info'
  return 'neutral'
}
export function StudioStatusBadge({ status, children, className, title }: { status: string; children: React.ReactNode; className?: string; title?: string }) {
  return <Badge variant="outline" data-tone={statusTone(status)} className={cn('studio-status shrink-0 whitespace-nowrap text-xs font-normal', className)} title={title}>{children}</Badge>
}
