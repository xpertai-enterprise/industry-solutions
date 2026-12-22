import { BotIcon, BoxesIcon, LockKeyholeIcon, ShieldCheckIcon, UserRoundIcon } from '@hugeicons/core-free-icons'
import {
  Icon,
  type IconSvgElement,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Separator
} from '@xpert-ai/plugin-shadcn-ui'
import type { I18n, MessageKey } from '../i18n'
import type { AgentExecutionSummary, FlowLane, FlowProjection } from '../model'

export function LaneDetailDialog({ lane, flow, execution, i18n, onClose }: {
  lane?: FlowLane
  flow: FlowProjection
  execution?: AgentExecutionSummary
  i18n: I18n
  onClose: () => void
}) {
  if (!lane) return null
  const profile = flow.executionProfiles.find((candidate) => candidate.key === lane.executionProfileKey)
  const nodes = flow.nodes.filter((node) => node.lane === lane.key)
  const manageableNodes = nodes.filter((node) => node.accessLevel === 'manage')

  return <Dialog open onOpenChange={(open) => !open && onClose()}>
    <DialogContent
      className="grid max-h-[88vh] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-4xl"
      data-testid="lane-detail-dialog"
    >
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={lane.accessLevel === 'manage' ? 'default' : 'outline'}>
            {i18n.t(`access.${lane.accessLevel}` as MessageKey)}
          </Badge>
          <span className="text-xs text-muted-foreground">{i18n.t(`binding.${lane.runtimeBinding}` as MessageKey)}</span>
        </div>
        <div className="space-y-1">
          <DialogTitle>{lane.title}</DialogTitle>
          <DialogDescription>{lane.subtitle}</DialogDescription>
        </div>
      </DialogHeader>

      <div className="min-h-0 overflow-y-auto pr-1">
        <section className="grid gap-4 rounded-lg border bg-muted/20 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <Meta icon={ShieldCheckIcon} label={i18n.t('laneDetail.currentAssistant')} value={flow.viewer.assistantTitle || '—'} />
          <Meta icon={BotIcon} label={i18n.t('laneDetail.primaryAgent')} value={flow.viewer.primaryAgentKey || '—'} />
          <Meta icon={UserRoundIcon} label={i18n.t('laneDetail.accountableRole')} value={lane.accountableRoleKey || '—'} />
          <Meta icon={BotIcon} label={i18n.t('laneDetail.executionAgent')} value={lane.agentKey || i18n.t('dialog.systemExecutor')} />
          <Meta icon={BotIcon} label={i18n.t('laneDetail.boundAssistant')} value={lane.assistantTitle || '—'} />
          <Meta icon={BoxesIcon} label={i18n.t('laneDetail.assistantTemplate')} value={lane.assistantTemplateKey || '—'} />
          <Meta icon={BoxesIcon} label={i18n.t('laneDetail.templateSource')} value={lane.assistantTemplateKey ? `@xpert-ai/plugin-bom-lifecycle · ${lane.assistantTemplateKey}` : '—'} />
          <Meta icon={ShieldCheckIcon} label={i18n.t('laneDetail.publishedVersion')} value={lane.assistantPublishedVersion || '—'} />
          <Meta icon={LockKeyholeIcon} label={i18n.t('laneDetail.bindingDiagnostic')} value={lane.executionUnavailableReason ? i18n.t(`bindingReason.${lane.executionUnavailableReason}` as MessageKey) : i18n.t(`binding.${lane.runtimeBinding}` as MessageKey)} />
          <Meta icon={LockKeyholeIcon} label={i18n.t('laneDetail.access')} value={i18n.t(`access.${lane.accessLevel}` as MessageKey)} />
          <Meta icon={ShieldCheckIcon} label={i18n.t('laneDetail.sla')} value={i18n.t(`operationsSla.${lane.operationsSla?.slaState ?? 'notApplicable'}` as MessageKey)} />
        </section>

        <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.85fr)]">
          <div className="space-y-5">
            <DetailList title={i18n.t('laneDetail.middleware')} values={profile?.middlewareBindings.map((binding) => binding.mode ? `${binding.providerKey} · ${binding.mode}` : binding.providerKey) ?? []} />
            <DetailList title={i18n.t('laneDetail.features')} values={profile?.featureKeys ?? []} />
            <DetailList title={i18n.t('laneDetail.views')} values={profile?.viewKeys ?? []} />
          </div>

          <div className="space-y-5">
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold">{i18n.t('laneDetail.nodes')}</h3>
                <span className="text-xs text-muted-foreground">{i18n.t('laneDetail.manageableCount', { manageable: manageableNodes.length, total: nodes.length })}</span>
              </div>
              <div className="space-y-2">
                {nodes.map((node) => <div key={node.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                  <div className="min-w-0"><p className="truncate font-medium">{node.title}</p><p className="truncate text-xs text-muted-foreground">{node.identifier}</p></div>
                  <Badge variant="outline" className="shrink-0">{node.canOpenDetails ? i18n.t('laneDetail.canManage') : i18n.t('laneDetail.overviewOnly')}</Badge>
                </div>)}
              </div>
            </section>

            <Separator />
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">{i18n.t('laneDetail.latestExecution')}</h3>
              <p className="text-sm text-muted-foreground">{execution
                ? `${execution.executorAssistantTitle || lane.assistantTitle || execution.agentKey || lane.agentKey} · ${execution.dispatchMode ? i18n.t(`agentExecution.dispatch.${execution.dispatchMode}` as MessageKey) : ''} · ${i18n.t(`agentExecution.status.${execution.status}` as MessageKey)}`
                : i18n.t('agentExecution.none')}</p>
            </section>
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>{i18n.t('actions.close')}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function Meta({ icon, label, value }: { icon: IconSvgElement; label: string; value: string }) {
  return <div className="flex min-w-0 gap-2"><Icon icon={icon} className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 break-words text-sm font-medium">{value}</p></div></div>
}

function DetailList({ title, values }: { title: string; values: readonly string[] }) {
  return <section className="space-y-2"><h3 className="text-sm font-semibold">{title}</h3><div className="flex flex-wrap gap-2">{values.length
    ? values.map((value) => <Badge key={value} variant="secondary" className="max-w-full break-all font-mono text-[11px]">{value}</Badge>)
    : <span className="text-sm text-muted-foreground">—</span>}</div></section>
}
