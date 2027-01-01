import * as React from 'react'
import { ArrowLeft02Icon, InfoIcon, RefreshCwIcon, WorkflowIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, HoverCard, HoverCardContent, HoverCardTrigger, Separator, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { I18n } from '../i18n'
import type { JsonObject } from '../bridge'
import { numberValue, stringValue } from '../bridge'
import { ActionTooltip, type ActionTooltipCopy } from '../shared/action-tooltip'

const StepWorkspaceReadOnlyContext = React.createContext(false)
export function useStepWorkspaceReadOnly() {
  return React.useContext(StepWorkspaceReadOnlyContext)
}

export function StepWorkspaceShell({ title, subtitle, titleIcon, titleBadge, role, status, version, extraMeta, summary, summaryMode = 'split', summaryChrome = 'card', overview, i18n, refreshing, refreshTooltip, refreshIconOnly = false, readOnly = false, onBack, onRefresh, actions, studio = false, compact = false, footer, children }: {
  title: string
  subtitle: string
  titleIcon?: React.ReactNode
  titleBadge?: React.ReactNode
  role: string
  status: string
  version: string
  extraMeta?: { label: string; value: React.ReactNode }
  summary?: React.ReactNode
  summaryMode?: 'split' | 'full'
  summaryChrome?: 'card' | 'plain'
  overview: JsonObject
  i18n: I18n
  refreshing?: boolean
  refreshTooltip?: ActionTooltipCopy
  refreshIconOnly?: boolean
  readOnly?: boolean
  onBack: () => void
  onRefresh: () => void
  actions?: React.ReactNode
  studio?: boolean
  compact?: boolean
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const effectiveBadge = readOnly
    ? <>{titleBadge}<Badge variant="outline" data-testid="workspace-readonly-badge">{i18n.locale.startsWith('zh') ? '只读模式' : 'Read-only'}</Badge></>
    : titleBadge
  return <StepWorkspaceReadOnlyContext.Provider value={readOnly}><main className={cn(
    'bg-background text-foreground',
    'min-h-screen',
    studio && 'relative'
  )} data-testid="step-workspace" data-layout={studio ? 'studio' : 'document'}>
    <header className={cn(
      'border-b bg-card px-4 lg:px-5',
      compact ? 'py-2' : 'py-3',
      studio && 'sticky top-0 z-40 supports-[backdrop-filter]:bg-card/95 supports-[backdrop-filter]:backdrop-blur'
    )}>
      <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button size="sm" variant="ghost" onClick={onBack} data-testid="back-to-flow"><Icon icon={ArrowLeft02Icon} className="size-4" />{i18n.t('workspace.backToFlow')}</Button>
          <Separator orientation="vertical" className="h-7" />
          <div className={cn('grid shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground', compact ? 'size-8' : 'size-9')}>{titleIcon ?? <Icon icon={WorkflowIcon} className="size-4" />}</div>
          <div className="min-w-0"><div className="flex min-w-0 items-center gap-2"><h1 className={cn('truncate font-semibold', compact ? 'text-base' : 'text-lg')}>{title}</h1>{effectiveBadge}{compact && subtitle ? <HoverCard openDelay={150} closeDelay={100}><HoverCardTrigger asChild><Button type="button" size="icon-sm" variant="ghost" className="size-6 shrink-0 text-muted-foreground" aria-label={subtitle}><Icon icon={InfoIcon} className="size-3.5" /></Button></HoverCardTrigger><HoverCardContent align="start" className="w-80 text-sm text-muted-foreground">{subtitle}</HoverCardContent></HoverCard> : null}</div>{!compact ? <p className="truncate text-xs text-muted-foreground">{subtitle}</p> : null}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{stringValue(overview['caseNo'])} · R{numberValue(overview['revision'])}</Badge>
          {refreshTooltip ? <ActionTooltip copy={refreshTooltip} disabled={Boolean(refreshing)}>
            <Button size={refreshIconOnly ? 'icon-sm' : 'sm'} variant="outline" onClick={onRefresh} disabled={refreshing} aria-label={i18n.t('actions.refresh')}><Icon icon={RefreshCwIcon} className={refreshing ? 'size-4 animate-spin' : 'size-4'} />{refreshIconOnly ? null : i18n.t('actions.refresh')}</Button>
          </ActionTooltip> : <Button size={refreshIconOnly ? 'icon-sm' : 'sm'} variant="outline" onClick={onRefresh} disabled={refreshing} aria-label={i18n.t('actions.refresh')}><Icon icon={RefreshCwIcon} className={refreshing ? 'size-4 animate-spin' : 'size-4'} />{refreshIconOnly ? null : i18n.t('actions.refresh')}</Button>}
          {!readOnly && actions}
        </div>
      </div>
    </header>
    {summary ? <section className={cn('border-b px-3 lg:px-4', compact ? 'py-1' : 'py-1.5', summaryChrome === 'card' ? 'bg-muted/20' : 'bg-background', studio && 'relative z-30')}>
      <div className={cn('mx-auto max-w-[1800px] overflow-hidden', summaryChrome === 'card' && 'rounded-lg border bg-card', summaryMode === 'split' && 'grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]')}>
        {summaryMode === 'split' ? <MetadataGrid role={role} status={status} version={version} extraMeta={extraMeta} i18n={i18n} compact /> : null}
        <div className={cn('min-w-0', summaryMode === 'split' && 'border-t xl:border-l xl:border-t-0')}>{summary}</div>
      </div>
    </section> : <section className={cn('border-b bg-muted/20 px-4 py-3 lg:px-5', studio && 'relative z-30')}>
      <MetadataGrid role={role} status={status} version={version} extraMeta={extraMeta} i18n={i18n} />
    </section>}
    <section className={cn(
      'mx-auto w-full max-w-[1800px]',
      compact ? 'space-y-2 p-2 lg:p-3' : 'space-y-3 p-4 lg:p-5'
    )}>{children}</section>
    {!readOnly && footer ? <footer className={cn(
      'border-t bg-card px-4 py-2 lg:px-5',
      studio && 'sticky bottom-0 z-40 supports-[backdrop-filter]:bg-card/95 supports-[backdrop-filter]:backdrop-blur'
    )} data-testid="step-workspace-bottom-bar">
      <div className="mx-auto max-w-[1800px]">{footer}</div>
    </footer> : null}
  </main></StepWorkspaceReadOnlyContext.Provider>
}

function MetadataGrid({ role, status, version, extraMeta, i18n, compact = false }: {
  role: string
  status: string
  version: string
  extraMeta?: { label: string; value: React.ReactNode }
  i18n: I18n
  compact?: boolean
}) {
  return <div className={cn(
    'grid min-w-0',
    compact
      ? extraMeta
        ? 'sm:grid-cols-2 lg:grid-cols-[1.5fr_.8fr_.6fr_1.5fr]'
        : 'sm:grid-cols-3'
      : cn('mx-auto max-w-[1800px] gap-3', extraMeta ? 'sm:grid-cols-2 md:grid-cols-4' : 'sm:grid-cols-3')
  )}>
    <Meta compact={compact} label={i18n.t('workspace.role')} value={role} />
    <Meta compact={compact} label={i18n.t('workspace.status')} value={status} />
    <Meta compact={compact} label={i18n.t('workspace.version')} value={version} />
    {extraMeta ? <Meta compact={compact} label={extraMeta.label} value={extraMeta.value} /> : null}
  </div>
}

function Meta({ label, value, compact = false }: { label: string; value: React.ReactNode; compact?: boolean }) {
  return <div className={cn('min-w-0', compact && 'border-b px-3 py-2 sm:[&:nth-child(odd)]:border-r lg:border-b-0 lg:border-r lg:last:border-r-0')}>
    <span className="text-[11px] text-muted-foreground">{label}</span>
    <div className="mt-0.5 min-w-0 text-sm font-medium">{value}</div>
  </div>
}
