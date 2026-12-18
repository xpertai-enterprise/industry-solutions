import * as React from 'react'
import { TabsTrigger } from '@xpert-ai/plugin-shadcn-ui'

/** Radix skips onValueChange for the selected value, even when another tab is still opening. */
export function StageTabTrigger({ value, selected, onReselect, children }: {
  value: string; selected: boolean; onReselect: () => void; children: React.ReactNode
}) {
  return <TabsTrigger value={value}
    onMouseDown={(event) => { if (selected && event.button === 0 && !event.ctrlKey) onReselect() }}
    onKeyDown={(event) => { if (selected && (event.key === 'Enter' || event.key === ' ')) onReselect() }}>
    {children}
  </TabsTrigger>
}
