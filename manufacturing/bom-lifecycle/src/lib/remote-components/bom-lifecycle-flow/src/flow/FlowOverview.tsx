import { ModuleIdentityIcon } from '../../../shared/module-identity-icon'
import { LIFECYCLE_FLOW_ICON } from '../../../../ui/module-icons'
import * as React from 'react'
import {
  Add01Icon,
  BotIcon,
  DatabaseIcon,
  GitBranchIcon,
  LockKeyholeIcon,
  MinusSignIcon,
  RefreshCwIcon,
  SparklesIcon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, HoverCard, HoverCardContent, HoverCardTrigger, cn } from '@xpert-ai/plugin-shadcn-ui'
import { objectValue, stringValue, type JsonObject } from '../bridge'
import type { I18n, MessageKey } from '../i18n'
import type { AgentExecutionStatus, AgentExecutionSummary, FlowNode, FlowProjection, FlowStatus } from '../model'
import { emojiFromUnified, iconFor, STATUS_TONE } from './constants'
import { CaseSelector, type FlowTemplateOption } from '../../../shared/CaseSelector'
import { FlowConnections } from './FlowConnections'

export function FlowOverview({ cases, flowTemplates, selectedCaseId, overview, flow, laneExecutions, selectedLaneKey, onlyBlockers, zoom, refreshing, canCreateCase, canManageMasterData, readOnly = false, extraActions, i18n, onCaseChange, onCreateCase, onOpenMasterData, onRefresh, onOnlyBlockers, onZoom, onSelectLane, onOpenLane, onOpenNode, onOpenExecution, onOpenNext }: {
  cases: JsonObject[]
  flowTemplates: FlowTemplateOption[]
  selectedCaseId: string
  overview?: JsonObject
  flow: FlowProjection
  laneExecutions: Record<string, AgentExecutionSummary[]>
  selectedLaneKey: string
  onlyBlockers: boolean
  zoom: number
  refreshing: boolean
  canCreateCase: boolean
  canManageMasterData: boolean
  readOnly?: boolean
  extraActions?: React.ReactNode
  i18n: I18n
  onCaseChange: (caseId: string) => void
  onCreateCase: () => void
  onOpenMasterData: () => void
  onRefresh: () => void
  onOnlyBlockers: (value: boolean) => void
  onZoom: (value: number) => void
  onSelectLane: (laneKey: string) => void
  onOpenLane: (laneKey: string) => void
  onOpenNode: (nodeId: string) => void
  onOpenExecution: (execution: AgentExecutionSummary) => void
  onOpenNext: () => void
}) {
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const gridRef = React.useRef<HTMLDivElement>(null)
  const dragRef = React.useRef<{ pointerId: number; startX: number; startY: number; scrollLeft: number; scrollTop: number; moved: boolean }>()
  const [isDragging, setIsDragging] = React.useState(false)
  const summary = summarize(flow.nodes.filter((node) => node.kind === 'task'))
  const masterDataContext = objectValue(overview?.['masterDataContext'])
  const masterDataSuperBom = objectValue(masterDataContext?.['superBom'])
  const taskOrder = new Map<string, number>()
  let taskIndex = 0
  for (const column of flow.columns) if (column.kind === 'task') taskOrder.set(column.key, ++taskIndex)

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target
    const scrollElement = scrollRef.current
    const interactiveTarget = target instanceof Element && target.closest('button, a, input, select, textarea, [role="button"], [role="link"], [contenteditable="true"]')
    if (event.button !== 0 || !event.isPrimary || event.pointerType === 'touch' || !(target instanceof Element) || !target.closest('.lane-cell') || interactiveTarget || !scrollElement) return
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, scrollLeft: scrollElement.scrollLeft, scrollTop: scrollElement.scrollTop, moved: false }
    scrollElement.setPointerCapture(event.pointerId)
  }
  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const scrollElement = scrollRef.current
    if (!drag || drag.pointerId !== event.pointerId || !scrollElement) return
    const deltaX = event.clientX - drag.startX
    const deltaY = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 4) return
    if (!drag.moved) { drag.moved = true; setIsDragging(true) }
    event.preventDefault()
    scrollElement.scrollLeft = drag.scrollLeft - deltaX
    scrollElement.scrollTop = drag.scrollTop - deltaY
  }
  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const scrollElement = scrollRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = undefined
    setIsDragging(false)
    if (scrollElement?.hasPointerCapture(event.pointerId)) scrollElement.releasePointerCapture(event.pointerId)
  }
  const cancelDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = undefined
    setIsDragging(false)
  }
  const gridStyle = {
    '--flow-zoom': zoom,
    gridTemplateColumns: `var(--role-width) ${flow.columns.map((column) => columnWidth(column.kind)).join(' ') || 'var(--stage-width)'}`
  } as React.CSSProperties
  const layoutKey = `${zoom}:${onlyBlockers}:${flow.columns.map((column) => column.key).join(',')}:${flow.lanes.map((lane) => lane.key).join(',')}:${flow.nodes.map((node) => `${node.id}:${node.status}`).join(',')}`

  return <section className="mx-auto max-w-[1800px] space-y-3 px-3 pb-3 lg:px-4 lg:pb-4">
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-1 py-3 lg:px-0" data-testid="flow-command-bar">
      <div className="flex shrink-0 items-center gap-2.5" title={i18n.t('app.subtitle')}><ModuleIdentityIcon icon={LIFECYCLE_FLOW_ICON} className="size-9 shrink-0" /><div className="min-w-0"><p className="text-[10px] font-medium uppercase leading-none tracking-[0.14em] text-muted-foreground">{i18n.t('app.eyebrow')}</p><h1 className="mt-1 whitespace-nowrap text-lg font-semibold leading-none tracking-tight">{i18n.t('app.title')}</h1></div></div>
      <div className="hidden h-8 w-px bg-border md:block" />
      <div className="flex min-w-[320px] flex-1 basis-[520px] flex-wrap items-center gap-2">
        <CaseSelector
          cases={cases.map(item => ({ id: stringValue(item['id']), caseNo: stringValue(item['caseNo']), title: stringValue(item['title']), customerCode: stringValue(item['customerCode']), status: stringValue(item['status']), updatedAt: stringValue(item['updatedAt']), flowTemplateKey: stringValue(item['flowTemplateKey']), flowTemplateVersion: Number(item['flowTemplateVersion'] ?? 0) }))}
          id="case-select"
          className="flex-1 basis-[300px] md:max-w-[470px]"
          templates={flowTemplates}
          selectedCaseId={selectedCaseId}
          activeTemplate={{ key: flow.templateKey, version: flow.templateVersion, title: flow.templateTitle }}
          i18n={i18n}
          onChange={onCaseChange}
        />
        {extraActions}
        {readOnly ? <Badge variant="outline" data-testid="flow-readonly-badge">{i18n.locale.startsWith('zh') ? '只读模式' : 'Read-only'}</Badge> : <>
          <Button variant="outline" disabled={!canCreateCase} title={!canCreateCase ? i18n.t('actions.notAvailable') : undefined} onClick={onCreateCase} data-testid="create-bom-scenario"><Icon icon={Add01Icon} className="size-4" />{i18n.t('actions.createScenario')}</Button>
          <Button variant="outline" disabled={!canManageMasterData} title={!canManageMasterData ? i18n.t('actions.notAvailable') : undefined} onClick={onOpenMasterData} className={cn(masterDataContext && 'border-emerald-500/30 bg-emerald-500/5')} data-testid="open-master-data-context"><Icon icon={DatabaseIcon} className="size-4" />{masterDataContext ? `${stringValue(masterDataSuperBom?.['familyCode'])} / ${stringValue(masterDataSuperBom?.['version'])}` : i18n.t('masterData.bind')}</Button>
        </>}
        <div className="flex flex-wrap gap-1.5">{(['done', 'active', 'blocked', 'pending'] as const).map((status) => <Badge key={status} variant="outline" className={cn('gap-1.5 rounded-md', summaryTone(status))}><span className="font-semibold tabular-nums">{summary[status]}</span>{i18n.t(`summary.${status}`)}</Badge>)}</div>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2"><Button type="button" size="icon" variant="outline" onClick={onRefresh} disabled={refreshing} aria-label={i18n.t('actions.refresh')} title={i18n.t('actions.refresh')} data-testid="refresh-flow"><Icon icon={RefreshCwIcon} className={cn('size-4', refreshing && 'animate-spin')} /></Button><label className="flex h-9 items-center gap-2 rounded-md border px-3 text-sm"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={onlyBlockers} onChange={(event) => onOnlyBlockers(event.target.checked)} data-testid="only-blockers" />{i18n.t('actions.onlyBlockers')}</label><div className="flex rounded-md border bg-background"><Button size="icon" variant="ghost" aria-label={i18n.t('actions.zoomOut')} data-testid="zoom-out" onClick={() => onZoom(Math.max(.8, +(zoom - .1).toFixed(1)))}><Icon icon={MinusSignIcon} className="size-4" /></Button><span className="grid min-w-12 place-items-center border-x text-xs tabular-nums">{Math.round(zoom * 100)}%</span><Button size="icon" variant="ghost" aria-label={i18n.t('actions.zoomIn')} data-testid="zoom-in" onClick={() => onZoom(Math.min(1.2, +(zoom + .1).toFixed(1)))}><Icon icon={Add01Icon} className="size-4" /></Button></div>{!readOnly && <Button onClick={onOpenNext} disabled={!flow.executableNodeKeys.length && !flow.nodes.some((node) => node.kind === 'task' && node.status === 'blocked')} data-testid="run-next"><Icon icon={SparklesIcon} className="size-4" />{i18n.t('actions.runNext')}</Button>}</div>
    </header>
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div ref={scrollRef} className={cn('flow-scroll', isDragging && 'is-dragging')} data-testid="flow-canvas" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={finishDrag} onPointerCancel={cancelDrag}>
        <div ref={gridRef} className="flow-grid" style={gridStyle} data-flow-edge-count={flow.edges.length}>
          <div className="stage-corner"><span>{stringValue(overview?.['caseNo'])}</span>{(!readOnly || overview?.['revision'] != null) && <small>R{String(overview?.['revision'] ?? 0)}</small>}</div>
          {flow.columns.map((column) => <ColumnHeader key={column.key} column={column} order={taskOrder.get(column.key)} />)}
          {flow.lanes.map((lane) => {
            const laneIcon = iconFor(lane.iconKey)
            const assistantAvatar = lane.assistantAvatar
            const assistantEmoji = emojiFromUnified(assistantAvatar?.emoji.unified ?? '')
            const laneExecutionItems = laneExecutions[lane.key] ?? []
            const selected = lane.key === selectedLaneKey
            return <React.Fragment key={lane.key}>
              <div className={cn('lane-label', lane.accessLevel === 'manage' && 'lane-label-manage', selected && 'lane-label-selected')} data-selected={selected} data-testid={`flow-lane-${lane.key}`}>
                <button type="button" className="lane-select-target" aria-label={lane.title} aria-pressed={selected} onClick={() => onSelectLane(lane.key)} data-testid={`select-flow-lane-${lane.key}`} />
                <div className="lane-label-main">
                  <div className={cn('lane-avatar', assistantEmoji && 'lane-avatar-assistant')} style={assistantEmoji && assistantAvatar?.background ? { backgroundColor: assistantAvatar.background } : undefined}>{assistantEmoji ? <span aria-hidden>{assistantEmoji}</span> : <Icon icon={laneIcon} className="size-5" />}</div>
                  <div className="lane-label-content"><div className="lane-title-row"><strong>{lane.title}</strong>{lane.accessLevel === 'manage' ? <Icon icon={BotIcon} className="size-3.5 text-primary" aria-label={i18n.t('laneDetail.canManage')} /> : <Icon icon={LockKeyholeIcon} className="size-3.5 text-muted-foreground" aria-label={i18n.t('laneDetail.overviewOnly')} />}</div><button type="button" className="lane-assistant-title" title={lane.assistantTitle || lane.subtitle} aria-haspopup="dialog" onClick={() => onOpenLane(lane.key)} data-testid={`open-lane-dialog-${lane.key}`}>{lane.assistantTitle || lane.subtitle}</button>{lane.accessLevel === 'manage' && <SlaBadge slaState={lane.operationsSla?.slaState} i18n={i18n} />}</div>
                </div>
                <LaneExecutionIndicators executions={laneExecutionItems} i18n={i18n} onOpen={onOpenExecution} laneKey={lane.key} />
              </div>
              {flow.columns.map((column) => {
                const node = flow.nodes.find((item) => item.presentationLane === lane.key && item.columnKey === column.key)
                const hidden = Boolean(node && onlyBlockers && node.status !== 'blocked')
                return <div className={cn('lane-cell', column.kind !== 'task' && 'lane-cell-logic', column.kind === 'terminal' && 'lane-cell-terminal', selected && 'lane-cell-selected')} data-selected={selected} key={`${lane.key}-${column.key}`}>
                  {node && !hidden && node.kind === 'task' && <NodeCard node={node} i18n={i18n} onOpen={onOpenNode} onOpenExecution={onOpenExecution} />}
                  {node && !hidden && node.kind === 'router' && <RouterNode node={node} i18n={i18n} onOpen={onOpenNode} />}
                  {node && !hidden && node.kind === 'terminal' && <TerminalNode node={node} i18n={i18n} />}
                </div>
              })}
            </React.Fragment>
          })}
          <FlowConnections gridRef={gridRef} edges={flow.edges} i18n={i18n} layoutKey={layoutKey} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-2 text-xs text-muted-foreground"><span>{i18n.t('flow.implementationNotice')}</span><span>{i18n.t('app.updated')} · {overview?.['updatedAt'] ? i18n.formatDate(stringValue(overview['updatedAt']), { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</span></div>
    </div>
  </section>
}

function ColumnHeader({ column, order }: { column: FlowProjection['columns'][number]; order?: number }) {
  if (column.kind !== 'task') return <div className={cn('stage-cell', 'stage-cell-logic', column.kind === 'terminal' && 'stage-cell-terminal')} aria-hidden="true" />
  const icon = iconFor(column.iconKey)
  return <div className="stage-cell"><div className="stage-index">{String(order ?? 0).padStart(2, '0')}</div><div className="stage-icon"><Icon icon={icon} className="size-4" /></div><span>{column.title}</span></div>
}

function SlaBadge({ slaState, i18n }: { slaState?: string; i18n: I18n }) {
  if (slaState !== 'due_soon' && slaState !== 'overdue') return null
  return <Badge variant={slaState === 'overdue' ? 'destructive' : 'secondary'} className="mt-1 h-5 w-fit px-1.5 text-[10px]">{i18n.t(slaState === 'overdue' ? 'operationsSla.overdue' : 'operationsSla.dueSoon')}</Badge>
}

function NodeCard({ node, onOpen, onOpenExecution, i18n }: { node: FlowNode; onOpen: (id: string) => void; onOpenExecution: (execution: AgentExecutionSummary) => void; i18n: I18n }) {
  const icon = iconFor(node.iconKey)
  return <div className={cn('node-card', `node-${node.status}`, !node.canOpenDetails && 'node-locked')} data-flow-anchor={node.id} data-testid={`flow-node-${node.id}`}><button type="button" className="node-card-body" disabled={!node.canOpenDetails} aria-label={!node.canOpenDetails ? `${node.title} · ${i18n.t('node.locked')}` : node.title} title={!node.canOpenDetails ? i18n.t('node.locked') : undefined} onClick={() => node.canOpenDetails && onOpen(node.id)}><div className="flex items-start justify-between gap-2"><span className="node-symbol"><Icon icon={icon} className="size-4" /></span><div className="flex items-center gap-1">{!node.canOpenDetails && <Icon icon={LockKeyholeIcon} className="size-3.5 text-muted-foreground" aria-hidden="true" />}<Badge variant="outline" className={cn('h-5 px-1.5 text-[10px]', STATUS_TONE[node.status])}>{statusLabel(node.status, i18n)}</Badge></div></div><strong>{node.title}</strong><span className="font-medium text-foreground/80">{node.identifier}</span><small>{node.meta}</small>{node.accessLevel === 'manage' && <SlaBadge slaState={node.operationsSla?.slaState} i18n={i18n} />}</button>{node.canOpenDetails && <NodeExecutionIndicators executions={node.agentExecutions} i18n={i18n} onOpen={onOpenExecution} nodeId={node.id} />}</div>
}

function RouterNode({ node, i18n, onOpen }: { node: FlowNode; i18n: I18n; onOpen: (id: string) => void }) {
  const routeLabel = node.meta === 'new_material_required'
    ? i18n.t('flow.route.required')
    : node.meta === 'new_material_not_required'
      ? i18n.t('flow.route.notRequired')
      : node.meta === 'standard_product'
        ? i18n.t('flow.route.standardProduct')
        : node.meta === 'derivative_product'
          ? i18n.t('flow.route.derivativeProduct')
          : node.meta === 'new_product_ipd'
            ? i18n.t('flow.route.newProductIpd')
            : i18n.t('flow.route.pending')
  return <button type="button" className={cn('router-node', `router-node-${node.status}`)} onClick={() => onOpen(node.id)} aria-label={`${node.title} · ${routeLabel}`} data-testid={`flow-node-${node.id}`}>
    <span className="router-anchor" data-flow-anchor={node.id}><span className="router-diamond"><Icon icon={GitBranchIcon} className="size-4" aria-hidden="true" /></span></span>
    <strong>{node.title}</strong>
    <small>{routeLabel}</small>
  </button>
}

function TerminalNode({ node, i18n }: { node: FlowNode; i18n: I18n }) {
  return <div className={cn('terminal-node', `terminal-node-${node.status}`)} aria-label={`${node.title} · ${statusLabel(node.status, i18n)}`} data-testid={`flow-node-${node.id}`}>
    <span className="terminal-anchor" data-flow-anchor={node.id}><Icon icon={Tick02Icon} className="size-4" aria-hidden="true" /></span>
    <strong>{i18n.t('flow.terminal')}</strong>
  </div>
}

function ExecutionIndicator({ execution, i18n, onOpen, className, testId }: { execution?: AgentExecutionSummary; i18n: I18n; onOpen: (execution: AgentExecutionSummary) => void; className?: string; testId: string }) {
  if (!execution) return <span className={cn('agent-execution-indicator agent-execution-empty', className)} title={i18n.t('agentExecution.none')} aria-label={i18n.t('agentExecution.none')} data-testid={testId}><ExecutionDot status="unknown" /></span>
  const canOpen = Boolean(execution.conversationId)
  const status = i18n.t(`agentExecution.status.${execution.status}` as MessageKey)
  const mode = execution.dispatchMode ? i18n.t(`agentExecution.dispatch.${execution.dispatchMode}` as MessageKey) : ''
  const label = [execution.executorAssistantTitle, mode, status].filter(Boolean).join(' · ')
  const assistantTitle = execution.executorAssistantTitle || i18n.t('agentExecution.unknownAssistant')
  const templateVersion = [execution.executorAssistantTemplateKey, execution.executorPublishedVersion && `v${execution.executorPublishedVersion}`].filter(Boolean).join(' · ')
  const updatedAt = execution.completedAt || execution.updatedAt
  return <HoverCard openDelay={180} closeDelay={100}>
    <HoverCardTrigger asChild>
      <button
        type="button"
        className={cn('agent-execution-indicator', !canOpen && 'agent-execution-unavailable', className)}
        aria-disabled={!canOpen}
        aria-label={canOpen ? `${label} · ${i18n.t('agentExecution.open')}` : label}
        data-testid={testId}
        onClick={() => canOpen && onOpen(execution)}
      ><ExecutionDot status={execution.status} /></button>
    </HoverCardTrigger>
    <HoverCardContent side="top" align="start" sideOffset={8} className="w-72 space-y-3 p-3" data-testid={`${testId}-hover-card`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">{i18n.t('agentExecution.hover.title')}</p><p className="mt-1 break-words text-sm font-semibold leading-tight">{assistantTitle}</p></div>
        <Badge variant="outline" className="h-6 shrink-0 gap-1.5 px-2 text-[10px]"><ExecutionDot status={execution.status} />{status}</Badge>
      </div>
      <dl className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs">
        <ExecutionFact label={i18n.t('agentExecution.hover.agent')} value={execution.agentKey} />
        <ExecutionFact label={i18n.t('agentExecution.hover.dispatch')} value={mode} />
        <ExecutionFact label={i18n.t('agentExecution.hover.template')} value={templateVersion} />
        <ExecutionFact label={i18n.t('agentExecution.hover.started')} value={formatExecutionDate(execution.startedAt, i18n)} />
        <ExecutionFact label={i18n.t('agentExecution.hover.updated')} value={formatExecutionDate(updatedAt, i18n)} />
      </dl>
      <div className="border-t pt-2 text-[11px] text-muted-foreground">{i18n.t(canOpen ? 'agentExecution.hover.openHint' : 'agentExecution.hover.noConversation')}</div>
    </HoverCardContent>
  </HoverCard>
}

function ExecutionFact({ label, value }: { label: string; value: string }) {
  return <><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 break-words font-medium text-foreground">{value || '—'}</dd></>
}

function formatExecutionDate(value: string, i18n: I18n) {
  if (!value || Number.isNaN(new Date(value).getTime())) return '—'
  return i18n.formatDate(value, { dateStyle: 'medium', timeStyle: 'short' })
}

function LaneExecutionIndicators({ executions, i18n, onOpen, laneKey }: { executions: AgentExecutionSummary[]; i18n: I18n; onOpen: (execution: AgentExecutionSummary) => void; laneKey: string }) {
  if (!executions.length) return null
  return <div className="lane-agent-executions" data-testid={`lane-agent-executions-${laneKey}`}>
    {executions.map((execution, index) => <ExecutionIndicator key={execution.id || execution.executionId || `${execution.workflow}-${index}`} execution={execution} i18n={i18n} onOpen={onOpen} testId={`lane-agent-execution-${laneKey}-${execution.id || execution.executionId || index}`} />)}
  </div>
}

function NodeExecutionIndicators({ executions, i18n, onOpen, nodeId }: { executions: AgentExecutionSummary[]; i18n: I18n; onOpen: (execution: AgentExecutionSummary) => void; nodeId: string }) {
  if (!executions.length) return <ExecutionIndicator i18n={i18n} onOpen={onOpen} className="node-agent-execution" testId={`node-agent-execution-${nodeId}-empty`} />
  return <div className="node-agent-executions" data-testid={`node-agent-executions-${nodeId}`}>
    {executions.map((execution, index) => <ExecutionIndicator key={execution.id || execution.executionId || `${execution.workflow}-${index}`} execution={execution} i18n={i18n} onOpen={onOpen} testId={`node-agent-execution-${nodeId}-${execution.id || execution.executionId || index}`} />)}
  </div>
}

function ExecutionDot({ status }: { status: AgentExecutionStatus }) {
  return <span className={cn('agent-execution-dot', `agent-execution-dot-${status}`, status === 'running' && 'animate-pulse')} aria-hidden="true" />
}

function summarize(nodes: FlowNode[]) {
  return nodes.reduce((result, node) => {
    if (node.status === 'completed') result.done += 1
    else if (node.status === 'blocked') result.blocked += 1
    else if (node.status === 'ready' || node.status === 'active') result.active += 1
    else result.pending += 1
    return result
  }, { done: 0, active: 0, blocked: 0, pending: 0 })
}

function summaryTone(status: 'done' | 'active' | 'blocked' | 'pending') {
  return status === 'done' ? STATUS_TONE.completed : status === 'pending' ? STATUS_TONE.not_started : STATUS_TONE[status]
}

function statusLabel(status: FlowStatus, i18n: I18n) {
  return i18n.t(`status.${status}` as MessageKey)
}

function columnWidth(kind: FlowProjection['columns'][number]['kind']) {
  if (kind === 'router') return 'calc(var(--logic-width) * var(--flow-zoom))'
  if (kind === 'terminal') return 'calc(var(--terminal-width) * var(--flow-zoom))'
  return 'calc(var(--stage-width) * var(--flow-zoom))'
}
