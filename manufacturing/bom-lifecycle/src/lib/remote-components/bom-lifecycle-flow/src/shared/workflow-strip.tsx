import * as React from 'react'
import { BotIcon, FileCheckIcon, GitCommitHorizontalIcon, ShieldCheckIcon } from '@hugeicons/core-free-icons'
import { Icon, type IconSvgElement } from '@xpert-ai/shadcn-ui'
import type { I18n, MessageKey } from '../i18n'
import type { StepStatusTone } from './contracts'
import { StatusBadge } from './status'

interface StripItem {
  icon: IconSvgElement
  label: MessageKey
  value: string
  tone: StepStatusTone
}

export function WorkflowStrip({ i18n, evidence, agent, version, gate, gateTone = 'neutral' }: {
  i18n: I18n
  evidence: string
  agent: string
  version: string
  gate: string
  gateTone?: StepStatusTone
}) {
  const items: StripItem[] = [
    { icon: FileCheckIcon, label: 'workspace.evidenceTrace', value: evidence, tone: 'success' },
    { icon: BotIcon, label: 'workspace.agentTask', value: agent, tone: agent === '—' ? 'neutral' : 'success' },
    { icon: GitCommitHorizontalIcon, label: 'workspace.versionBundle', value: version, tone: 'neutral' },
    { icon: ShieldCheckIcon, label: 'workspace.decisionGate', value: gate, tone: gateTone }
  ]
  return <div className="grid overflow-hidden rounded-lg border bg-card sm:grid-cols-2 md:grid-cols-4">
    {items.map((item, index) => {
      return <div key={item.label} className={index ? 'flex items-center gap-3 border-t px-4 py-3 sm:border-l sm:border-t-0' : 'flex items-center gap-3 px-4 py-3'}>
        <Icon icon={item.icon} className="size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1"><p className="text-[11px] text-muted-foreground">{i18n.t(item.label)}</p><p className="truncate text-sm font-medium">{item.value}</p></div>
        <StatusBadge label={i18n.t(`workspace.tone.${item.tone}`)} tone={item.tone} />
      </div>
    })}
  </div>
}
