import * as React from 'react'
import { AlertCircleIcon, CheckmarkCircle02Icon, CircleDashedIcon, Loading02Icon } from '@hugeicons/core-free-icons'
import { Icon, Badge, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { StepStatusTone } from './contracts'

const TONE_CLASS: Record<StepStatusTone, string> = {
  success: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  warning: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  danger: 'border-destructive/35 bg-destructive/10 text-destructive',
  neutral: 'border-border bg-muted/40 text-muted-foreground'
}

export function StatusBadge({ label, tone = 'neutral' }: { label: string; tone?: StepStatusTone }) {
  const icon = tone === 'success' ? CheckmarkCircle02Icon : tone === 'warning' || tone === 'danger' ? AlertCircleIcon : CircleDashedIcon
  return <Badge variant="outline" className={cn('gap-1 rounded-md font-medium', TONE_CLASS[tone])}><Icon icon={icon} className="size-3" />{label}</Badge>
}

export function LoadingBlock({ label }: { label: string }) {
  return <div className="grid min-h-48 place-items-center text-sm text-muted-foreground"><span className="flex items-center gap-2"><Icon icon={Loading02Icon} className="size-4 animate-spin" />{label}</span></div>
}
