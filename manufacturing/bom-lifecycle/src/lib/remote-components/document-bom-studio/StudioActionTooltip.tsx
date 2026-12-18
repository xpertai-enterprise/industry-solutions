import * as React from 'react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@xpert-ai/plugin-shadcn-ui'

/** Portal-based help remains visible outside the editor scroll area and above the footer. */
export function StudioActionTooltip({ label, description, disabled, children }: {
  label: string
  description: string
  disabled?: boolean
  children: React.ReactElement
}) {
  return <TooltipProvider delayDuration={250}>
    <Tooltip>
      <TooltipTrigger asChild>
        {disabled ? <span className="inline-flex" tabIndex={0} aria-label={label}>{children}</span> : children}
      </TooltipTrigger>
      <TooltipContent side="top" align="start" sideOffset={8} collisionPadding={12} className="max-w-[min(20rem,calc(100vw-2rem))] whitespace-normal text-left text-xs leading-5 [overflow-wrap:anywhere]">
        {description}
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
}
