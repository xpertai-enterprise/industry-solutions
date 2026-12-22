import * as React from 'react'
import { CircleIcon } from '@hugeicons/core-free-icons'
import { Icon, Button, Tooltip, TooltipTrigger, TooltipContent } from '@xpert-ai/shadcn-ui'
import { executionText as t, executionValueLabel } from './execution-i18n'
import type { ExecutionReference, Locale, Run } from './types'
import { dateTime } from './ui-helpers'

export function ExecutionDot(props: {
  locale: Locale; sequence: number; status: string; time?: string; role: string;
  execution?: ExecutionReference; onOpen: (execution: ExecutionReference) => void
}) {
  const label = t(props.locale, 'marker', {
    role: props.role, sequence: props.sequence,
    status: executionValueLabel(props.locale, props.status), time: dateTime(props.time, props.locale)
  })
  const available = Boolean(props.execution?.conversationId)
  const title = available ? label : `${label} · ${t(props.locale, 'unlinked')}`
  return <Tooltip><TooltipTrigger asChild>
    <Button variant="ghost" size="icon-sm" className={`sr-execution-dot sr-execution-${props.status}`}
      aria-label={title} aria-disabled={!available}
      onClick={() => { if (props.execution?.conversationId) props.onOpen(props.execution) }}>
      <Icon icon={CircleIcon} aria-hidden="true" />
    </Button>
  </TooltipTrigger><TooltipContent>{title}</TooltipContent></Tooltip>
}

export function ExecutionList(props: { locale: Locale; runs: Run[]; onOpen: (execution: ExecutionReference) => void }) {
  return <div className="sr-execution-list" role="list" aria-label={t(props.locale, 'history')}>
    {props.runs.map((run, index) => <div role="listitem" key={run.id}>
      <ExecutionDot locale={props.locale} sequence={props.runs.length - index} status={run.status}
        role={t(props.locale, 'run')} time={run.startedAt ?? run.createdAt}
        execution={run.execution} onOpen={props.onOpen} />
    </div>)}
    {!props.runs.length && <span className="sr-muted">{t(props.locale, 'empty')}</span>}
  </div>
}
