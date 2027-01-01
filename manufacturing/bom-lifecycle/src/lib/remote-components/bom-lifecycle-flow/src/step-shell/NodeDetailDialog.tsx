import { ArrowDownRight01Icon, BotIcon, Loading02Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Separator } from '@xpert-ai/plugin-shadcn-ui'
import type { I18n, MessageKey } from '../i18n'
import type { FlowNode } from '../model'
import { isImplementedWorkspace } from '../features/WorkspaceRouter'
import { STATUS_TONE } from '../flow/constants'

export function NodeDetailDialog({ node, i18n, runningAgent, canRunNodeAgent, readOnly = false, availableFeatureKeys, onClose, onOpenWorkspace, onOpenExternal, onRunAgent }: {
  node?: FlowNode
  i18n: I18n
  runningAgent: boolean
  canRunNodeAgent: boolean
  readOnly?: boolean
  availableFeatureKeys: ReadonlySet<string>
  onClose: () => void
  onOpenWorkspace: (workspaceKey: string) => void
  onOpenExternal: (workspaceKey: string) => void
  onRunAgent: (node: FlowNode) => void
}) {
  if (!node) return null
  const implemented = isImplementedWorkspace(node.workspaceKey)
  const externallyImplemented = ['quotation', 'contract', 'production-release'].includes(node.workspaceKey)
  const hasWorkspaceFeature = node.requiredFeatureKeys.every((featureKey) => availableFeatureKeys.has(featureKey))
  const available = node.canOpenWorkspace && (implemented || externallyImplemented) && hasWorkspaceFeature
  const canRunAgent = canRunNodeAgent && node.canExecute && node.executable && node.executionMode === 'agent_assisted'
  const routeDecision = node.routeDecision
  const routeLabel = routeDecision?.conditionKey === 'new_material_required'
    ? i18n.t('flow.route.required')
    : routeDecision?.conditionKey === 'new_material_not_required'
      ? i18n.t('flow.route.notRequired')
      : i18n.t('flow.route.pending')

  return <Dialog open onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="grid max-h-[88vh] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-4xl" data-testid="node-detail-dialog">
      <DialogHeader>
        <DialogTitle>{node.title}</DialogTitle>
        <DialogDescription>{node.description}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={STATUS_TONE[node.status]}>{i18n.t(`status.${node.status}` as MessageKey)}</Badge>
          <span className="font-mono text-xs text-muted-foreground">{node.identifier}</span>
        </div>
        <div className="grid gap-3 rounded-lg border bg-muted/25 p-3 sm:grid-cols-3">
          <Meta label={i18n.t('dialog.accountableRole')} value={node.accountableRoleKey || '—'} />
          <Meta label={i18n.t('dialog.executionProfile')} value={node.executionProfileTitle || node.executionProfileKey || '—'} />
          <Meta label={i18n.t('dialog.executorAgent')} value={node.executorAgentKey || i18n.t('dialog.systemExecutor')} />
          <Meta label={i18n.t('dialog.assistantTemplate')} value={node.assistantTemplateKey || '—'} />
          <Meta label={i18n.t('dialog.stage')} value={`${node.workspaceKey || node.kind} · ${node.workspaceMode}`} />
          <Meta label={i18n.t('dialog.status')} value={i18n.t(`status.${node.status}` as MessageKey)} />
        </div>
        {node.kind === 'router' && <div className="grid gap-3 rounded-lg border bg-muted/15 p-3 sm:grid-cols-2">
          <Meta label={i18n.t('dialog.routeDecision')} value={routeLabel} />
          <Meta label={i18n.t('dialog.routeDecidedAt')} value={routeDecision?.decidedAt ? i18n.formatDate(routeDecision.decidedAt, { dateStyle: 'medium', timeStyle: 'short' }) : '—'} />
          <Meta label={i18n.t('dialog.routeReason')} value={routeDecision?.reason || i18n.t('flow.route.pending')} />
          <Meta label={i18n.t('dialog.routeFactsHash')} value={routeDecision?.factsHash || '—'} />
        </div>}
        <div className="grid gap-4 sm:grid-cols-2">
          <DetailBlock title={i18n.t('dialog.summary')} text={node.meta || node.description} />
          <DetailBlock title={i18n.t('dialog.relations')} text={node.identifier} />
          <DetailBlock title={i18n.t('dialog.evidence')} text={node.blockingReasons.length ? node.blockingReasons.join('；') : i18n.t('dialog.noEvidence')} />
          <DetailBlock title={i18n.t('dialog.activity')} text={node.allowedActions.length ? node.allowedActions.join(' · ') : i18n.t('dialog.activityHuman')} />
        </div>
        <Separator />
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm text-muted-foreground">
          <div className="flex gap-2"><Icon icon={BotIcon} className="mt-0.5 size-4 shrink-0 text-primary" /><span>{node.executionMode === 'system' ? i18n.t('dialog.systemBoundary') : <>{i18n.t('dialog.agentBoundary')} {node.fallbackPolicy === 'human' ? i18n.t('dialog.humanFallback') : ''}</>}</span></div>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>{i18n.t('actions.close')}</Button>
        {!readOnly && node.executable && node.executionMode === 'agent_assisted' && <Button variant="secondary" disabled={!canRunAgent || runningAgent} title={!canRunNodeAgent ? i18n.t('actions.notAvailable') : undefined} onClick={() => onRunAgent(node)} data-testid="run-flow-node-agent">{runningAgent ? <Icon icon={Loading02Icon} className="size-4 animate-spin" /> : <Icon icon={SparklesIcon} className="size-4" />}{runningAgent ? i18n.t('actions.runningNodeAgent') : i18n.t('actions.runNodeAgent')}</Button>}
        {node.kind === 'task' && (!readOnly || available) && <Button disabled={!available} title={!hasWorkspaceFeature ? i18n.t('actions.notAvailable') : undefined} onClick={() => externallyImplemented ? onOpenExternal(node.workspaceKey) : implemented && onOpenWorkspace(node.workspaceKey)}>{available ? i18n.t('actions.openStep') : hasWorkspaceFeature ? i18n.t('dialog.futurePhase') : i18n.t('actions.notAvailable')}<Icon icon={ArrowDownRight01Icon} className="size-4" /></Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function DetailBlock({ title, text }: { title: string; text: string }) {
  return <section className="rounded-lg border p-3"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3><p className="mt-2 text-sm leading-6">{text}</p></section>
}

function Meta({ label, value }: { label: string; value: string }) {
  return <div><span className="text-xs text-muted-foreground">{label}</span><p className="mt-1 break-words text-sm font-medium">{value}</p></div>
}
