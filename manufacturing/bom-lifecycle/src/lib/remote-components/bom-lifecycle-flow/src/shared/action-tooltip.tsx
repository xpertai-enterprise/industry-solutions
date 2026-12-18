import * as React from 'react'
import { cn } from '@xpert-ai/plugin-shadcn-ui'

export interface ActionTooltipCopy {
  title: string
  description: string
  disabledReason?: string
}

export function ActionTooltip({ copy, disabled = false, children, align = 'end' }: {
  copy: ActionTooltipCopy
  disabled?: boolean
  children: React.ReactElement
  align?: 'start' | 'center' | 'end'
}) {
  const tooltipId = React.useId()
  const positionClass = align === 'start'
    ? 'left-0'
    : align === 'center'
      ? 'left-1/2 -translate-x-1/2'
      : 'right-0'
  const message = disabled && copy.disabledReason ? copy.disabledReason : copy.description

  return <span
    className="group/action-tooltip relative inline-flex"
    tabIndex={disabled ? 0 : undefined}
    aria-describedby={tooltipId}
    aria-label={disabled ? copy.title : undefined}
  >
    {children}
    <span
      id={tooltipId}
      role="tooltip"
      className={cn(
        'pointer-events-none absolute top-[calc(100%+8px)] z-50 w-max max-w-[280px] rounded-md bg-foreground px-3 py-2 text-left text-xs leading-5 text-background opacity-0 shadow-md transition-opacity',
        'group-hover/action-tooltip:opacity-100 group-focus-within/action-tooltip:opacity-100',
        positionClass
      )}
    >
      {message}
    </span>
  </span>
}
