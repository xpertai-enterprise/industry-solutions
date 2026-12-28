import * as React from 'react'
import {
  AlertCircleIcon,
  ArrowRight02Icon,
  CpuIcon,
  EyeIcon,
  GitBranchIcon,
  HierarchyIcon,
  Key01Icon,
  Layers01Icon,
  LockIcon,
  Notification03Icon,
  PlugSocketIcon,
  RefreshCwIcon,
  SecurityCheckIcon,
  Shield01Icon,
  ShieldKeyIcon,
  Tick02Icon,
  UserGroupIcon,
  WorkflowSquare10Icon
} from '@hugeicons/core-free-icons'
import {
  Badge,
  Button,
  Card,
  CardContent,
  Icon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  type IconSvgElement
} from '@xpert-ai/plugin-shadcn-ui'
import type { Locale } from './i18n'
import { createGovernanceI18n } from './governance-i18n'
import {
  pickText,
  type PlatformGovernanceNotificationsSafety,
  type PlatformGovernancePayload,
  type PlatformGovernanceSopNode
} from './platform-governance.types'

function MetricPill({ value, label, tone = 'default' }: { value: string | number; label: string; tone?: 'default' | 'success' | 'warning' }) {
  return (
    <div className="flex items-center gap-1.5 rounded-md border bg-muted/30 px-2.5 py-1 text-xs">
      <span className={cn(
        'font-semibold tabular-nums',
        tone === 'success' && 'text-[#138464]',
        tone === 'warning' && 'text-[#ac650a]'
      )}>{value}</span>
      <span className="text-muted-foreground">{label}</span>
    </div>
  )
}

function SectionHeader({
  icon,
  title,
  subtitle,
  meta
}: {
  icon: IconSvgElement
  title: string
  subtitle: string
  meta?: React.ReactNode
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <div className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/30">
          <Icon icon={icon} className="size-4" />
        </div>
        <div className="min-w-0">
          <h1 className="text-base font-semibold tracking-tight">{title}</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      {meta && <div className="flex flex-wrap items-center gap-2">{meta}</div>}
    </header>
  )
}

export function GovernanceUnavailableNotice({ locale, onRetry }: { locale: Locale; onRetry: () => void }) {
  const t = createGovernanceI18n(locale)
  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed bg-muted/20 p-5">
        <div className="flex items-start gap-3">
          <Icon icon={AlertCircleIcon} className="mt-0.5 size-4 shrink-0 text-[#ac650a]" />
          <div>
            <p className="text-sm font-medium">{t('unavailableTitle')}</p>
            <p className="mt-1 max-w-2xl text-xs text-muted-foreground">{t('unavailableHint')}</p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={onRetry}>
          <Icon icon={RefreshCwIcon} className="size-3.5" />
          {t('retry')}
        </Button>
      </div>
    </div>
  )
}

export function AppSetupPanel({ data, locale }: { data: PlatformGovernancePayload; locale: Locale }) {
  const t = createGovernanceI18n(locale)
  const { appSetup } = data
  const businessRoles = appSetup.roles.filter((r) => r.kind === 'role')
  const standalones = appSetup.roles.filter((r) => r.kind === 'standalone')
  const allMembers = [
    { ...appSetup.coordinator, badge: t('coordinatorBadge'), tone: 'coordinator' as const },
    ...businessRoles.map((role) => ({ ...role, badge: t('businessRoleBadge'), tone: 'role' as const })),
    ...standalones.map((role) => ({ ...role, badge: t('standaloneBadge'), tone: 'standalone' as const }))
  ]

  return (
    <div className="min-w-0 flex-1 space-y-3 overflow-auto p-3" data-testid="governance-app-setup">
      <section className="overflow-hidden rounded-lg border bg-background">
        <SectionHeader
          icon={Layers01Icon}
          title={t('appSetupTitle')}
          subtitle={t('appSetupSubtitle')}
          meta={
            <>
              <MetricPill value={allMembers.length} label={t('suiteCount')} tone="success" />
              <MetricPill value={1} label={t('coordinatorLabel')} />
              <MetricPill value={businessRoles.length} label={t('businessRolesLabel')} />
              <MetricPill value={standalones.length} label={t('standaloneLabel')} />
            </>
          }
        />
        <div className="grid gap-2.5 p-3 sm:grid-cols-2 lg:grid-cols-3">
          {allMembers.map((member) => (
            <div key={member.key} className="min-w-0 rounded-md border bg-background p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-semibold">{pickText(member.title, locale)}</p>
                <Badge
                  variant="outline"
                  className={cn(
                    'shrink-0 text-[10px] font-normal',
                    member.tone === 'coordinator' && 'border-[#138464]/40 text-[#138464]',
                    member.tone === 'standalone' && 'border-[#ac650a]/40 text-[#ac650a]'
                  )}
                >
                  {member.badge}
                </Badge>
              </div>
              <dl className="mt-2 space-y-1 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-muted-foreground">{t('templateKey')}</dt>
                  <dd className="truncate font-mono text-[10px]">{member.templateKey}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-muted-foreground">{t('agentKey')}</dt>
                  <dd className="truncate font-mono text-[10px]">{member.primaryAgentKey}</dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="min-w-0 shadow-none">
          <CardContent className="p-0">
            <div className="border-b px-4 py-3">
              <div className="flex items-center gap-2">
                <Icon icon={PlugSocketIcon} className="size-4" />
                <h2 className="text-sm font-semibold">{t('pluginDependencies')}</h2>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">{t('pluginDependenciesHint')}</p>
            </div>
            <div className="space-y-2 p-3">
              {appSetup.pluginDependencies.map((dep) => (
                <div key={dep.name} className="rounded-md border p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-medium">{dep.name}</span>
                    <Badge variant="outline" className="shrink-0 text-[10px] font-normal">
                      {dep.required ? t('required') : t('optional')}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{pickText(dep.purpose, locale)}</p>
                  {dep.version && <p className="mt-1 font-mono text-[10px] text-muted-foreground">v{dep.version}</p>}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 shadow-none">
          <CardContent className="p-0">
            <div className="border-b px-4 py-3">
              <div className="flex items-center gap-2">
                <Icon icon={Key01Icon} className="size-4" />
                <h2 className="text-sm font-semibold">{t('systemIntegrations')}</h2>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">{t('systemIntegrationsHint')}</p>
            </div>
            <div className="space-y-2 p-3">
              {appSetup.systemIntegrations.map((integration) => (
                <div key={integration.key} className="rounded-md border p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-medium">{pickText(integration.label, locale)}</p>
                    <Badge variant="outline" className="shrink-0 text-[10px] font-normal">
                      {integration.optional ? t('optional') : t('required')}
                    </Badge>
                  </div>
                  <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                    {integration.provider} · {integration.kind}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{pickText(integration.description, locale)}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 shadow-none">
          <CardContent className="p-0">
            <div className="border-b px-4 py-3">
              <div className="flex items-center gap-2">
                <Icon icon={CpuIcon} className="size-4" />
                <h2 className="text-sm font-semibold">{t('modelPolicyTitle')}</h2>
              </div>
            </div>
            <div className="space-y-2.5 p-3">
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="outline" className="gap-1 border-[#138464]/40 text-[10px] font-normal text-[#138464]">
                  <Icon icon={Tick02Icon} className="size-3" />
                  {t('modelPolicyDynamic')}
                </Badge>
                {appSetup.modelBindingPolicy.primaryRequired && (
                  <Badge variant="outline" className="text-[10px] font-normal">{t('modelPrimaryRequired')}</Badge>
                )}
                <Badge variant="outline" className="text-[10px] font-normal">{t('noHardcodedModel')}</Badge>
              </div>
              <p className="text-xs leading-5 text-muted-foreground">{pickText(appSetup.modelBindingPolicy.summary, locale)}</p>
              <div className="rounded-md border bg-muted/20 p-2.5 font-mono text-[11px]">
                scope: {appSetup.scope} · suite v{appSetup.assistantSuiteVersion}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <section className="overflow-hidden rounded-lg border bg-background">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">{t('orgSetupTitle')}</h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{t('orgSetupHint')}</p>
          </div>
          <Badge variant="outline" className="text-[10px] font-normal tabular-nums">{appSetup.organizationSetup.length}</Badge>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('orgSetupTitle')}</TableHead>
                <TableHead>Key</TableHead>
                <TableHead>{t('categoryLabel')}</TableHead>
                <TableHead>{t('projectRoles')}</TableHead>
                <TableHead className="w-24 text-right">{t('required')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {appSetup.organizationSetup.map((item) => (
                <TableRow key={item.key}>
                  <TableCell className="text-xs font-medium">{pickText(item.label, locale)}</TableCell>
                  <TableCell className="font-mono text-[11px] text-muted-foreground">{item.key}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[10px] font-normal">
                      {item.kind === 'approvers' ? t('approversKind') : t('membersKind')}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {(item.projectRoles ?? ['—']).map((role) => (
                        <Badge key={role} variant="secondary" className="font-mono text-[10px] font-normal">{role}</Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-[11px] text-muted-foreground">
                    {item.optional ? t('optional') : t('required')}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  )
}

export function RoleMatrixPanel({ data, locale }: { data: PlatformGovernancePayload; locale: Locale }) {
  const t = createGovernanceI18n(locale)
  const [selectedKey, setSelectedKey] = React.useState(data.roles[0]?.key ?? '')
  const activeRole = data.roles.find((role) => role.key === selectedKey) ?? data.roles[0]

  const kindLabel = (kind: PlatformGovernancePayload['roles'][number]['kind']) => {
    if (kind === 'coordinator') return t('coordinatorBadge')
    if (kind === 'standalone') return t('standaloneBadge')
    return t('businessRoleBadge')
  }

  return (
    <div className="min-w-0 flex-1 space-y-3 overflow-auto p-3" data-testid="governance-roles">
      <section className="overflow-hidden rounded-lg border bg-background">
        <SectionHeader
          icon={UserGroupIcon}
          title={t('rolesTitle')}
          subtitle={t('rolesSubtitle')}
          meta={
            <>
              <MetricPill value={data.roles.length} label={t('suiteCount')} tone="success" />
              <MetricPill
                value={data.roles.filter((r) => r.readOnly).length}
                label={t('readOnlyIsolation')}
                tone="warning"
              />
            </>
          }
        />
        <div className="grid min-w-0 gap-3 p-3 lg:grid-cols-[260px_minmax(0,1fr)]">
          <div className="space-y-1.5" role="listbox" aria-label={t('rolesTitle')}>
            {data.roles.map((role) => {
              const selected = activeRole?.key === role.key
              return (
                <button
                  key={role.key}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => setSelectedKey(role.key)}
                  className={cn(
                    'flex w-full min-w-0 items-start justify-between gap-2 rounded-md border px-3 py-2 text-left transition-colors',
                    selected ? 'border-primary bg-accent/60' : 'border-border bg-background hover:bg-muted/40'
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{pickText(role.title, locale)}</p>
                    <p className="truncate font-mono text-[10px] text-muted-foreground">{role.key}</p>
                  </div>
                  {role.readOnly ? (
                    <Badge variant="outline" className="shrink-0 gap-0.5 border-[#138464]/40 text-[9px] font-normal text-[#138464]">
                      <Icon icon={LockIcon} className="size-2.5" />
                      RO
                    </Badge>
                  ) : (
                    <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                      {role.managedTools.reduce((sum, group) => sum + group.tools.length, 0)}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {activeRole && (
            <div className="min-w-0 space-y-3 rounded-md border bg-muted/10 p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold">{pickText(activeRole.title, locale)}</h2>
                    <Badge variant="outline" className="text-[10px] font-normal">{kindLabel(activeRole.kind)}</Badge>
                    {activeRole.readOnly ? (
                      <Badge variant="outline" className="gap-1 border-[#138464]/50 bg-[#138464]/5 text-[10px] font-normal text-[#138464]">
                        <Icon icon={Shield01Icon} className="size-3" />
                        {t('readOnlyIsolation')}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px] font-normal">{t('writableRole')}</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{pickText(activeRole.description, locale)}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <MetricPill value={activeRole.requiredFeatures.length} label={t('featureCount')} />
                  <MetricPill
                    value={activeRole.managedTools.reduce((sum, g) => sum + g.tools.length, 0)}
                    label={t('toolCount')}
                  />
                  <MetricPill value={activeRole.views.length} label={t('viewCount')} />
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="min-w-0 rounded-md border bg-background p-3">
                  <p className="text-[11px] font-semibold">{t('defaultLanding')}</p>
                  <p className="mt-1.5 break-all font-mono text-[11px]">{activeRole.landing.viewKey}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">page: {activeRole.landing.pageKey}</p>
                </div>
                <div className="min-w-0 rounded-md border bg-background p-3">
                  <p className="text-[11px] font-semibold">{t('requiredFeatures')}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {activeRole.requiredFeatures.map((feature) => (
                      <Badge key={feature} variant="outline" className="max-w-full break-all font-mono text-[10px] font-normal">
                        {feature}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>

              <div className="min-w-0 rounded-md border bg-background p-3">
                <p className="text-[11px] font-semibold">{t('managedTools')}</p>
                {activeRole.managedTools.length === 0 ? (
                  <p className="mt-2 rounded border border-dashed p-3 text-xs text-muted-foreground">{t('noTools')}</p>
                ) : (
                  <div className="mt-2 space-y-2.5">
                    {activeRole.managedTools.map((group) => (
                      <div key={group.provider} className="rounded-md border bg-muted/20 p-2.5">
                        <p className="font-mono text-[11px] font-medium">{group.provider}</p>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {group.tools.map((tool) => (
                            <span key={tool} className="break-all rounded border bg-background px-1.5 py-0.5 font-mono text-[10px]">
                              {tool}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="min-w-0 rounded-md border bg-background p-3">
                <p className="text-[11px] font-semibold">{t('managedViews')}</p>
                <div className="mt-2 space-y-2">
                  {activeRole.views.map((view) => (
                    <div key={view.viewKey} className="rounded-md border p-2.5">
                      <p className="break-all font-mono text-[11px] font-medium">{view.viewKey}</p>
                      <div className="mt-2 space-y-1.5">
                        {view.pages.map((page) => (
                          <div key={page.pageKey} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-1.5 text-[11px] first:border-t-0 first:pt-0">
                            <span className="font-mono font-medium">{page.pageKey}</span>
                            {page.projection && (
                              <span className="text-[10px] text-muted-foreground">
                                {t('projectionLabel')}: <span className="font-mono">{page.projection}</span>
                              </span>
                            )}
                            <span className="text-[10px] text-muted-foreground">{t('actionsLabel')}:</span>
                            <div className="flex flex-wrap gap-1">
                              {page.actions.map((action) => (
                                <Badge key={action} variant="secondary" className="font-mono text-[9px] font-normal">{action}</Badge>
                              ))}
                            </div>
                            {page.filePurposes && page.filePurposes.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="text-[10px] text-muted-foreground">{t('filePurposesLabel')}:</span>
                                {page.filePurposes.map((purpose) => (
                                  <Badge key={purpose} variant="outline" className="font-mono text-[9px] font-normal">{purpose}</Badge>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

export function SopCatalogPanel({ data, locale }: { data: PlatformGovernancePayload; locale: Locale }) {
  const t = createGovernanceI18n(locale)
  const [selectedSopKey, setSelectedSopKey] = React.useState(data.sops[0]?.sopKey ?? '')
  const activeSop = data.sops.find((sop) => sop.sopKey === selectedSopKey) ?? data.sops[0]

  const nodeKindBadge = (node: PlatformGovernanceSopNode) => {
    if (node.kind === 'human_gate') {
      return <Badge variant="outline" className="border-[#ac650a]/50 bg-[#ac650a]/10 text-[9px] font-normal text-[#ac650a]">{t('humanGateKind')}</Badge>
    }
    if (node.kind === 'router') {
      return <Badge variant="outline" className="border-primary/40 bg-primary/5 text-[9px] font-normal text-primary">{t('routerKind')}</Badge>
    }
    if (node.kind === 'terminal') {
      return <Badge variant="secondary" className="text-[9px] font-normal">{t('terminalKind')}</Badge>
    }
    if (node.foldIntoApproval) {
      return <Badge variant="outline" className="border-[#138464]/40 bg-[#138464]/10 text-[9px] font-normal text-[#138464]">{t('foldedReceipt')}</Badge>
    }
    return <Badge variant="outline" className="text-[9px] font-normal">{t('workKind')}</Badge>
  }

  return (
    <div className="min-w-0 flex-1 space-y-3 overflow-auto p-3" data-testid="governance-sops">
      <section className="overflow-hidden rounded-lg border bg-background">
        <SectionHeader
          icon={WorkflowSquare10Icon}
          title={t('sopsTitle')}
          subtitle={t('sopsSubtitle')}
          meta={
            <>
              <MetricPill value={data.sops.length} label={t('sopCount')} tone="success" />
              <MetricPill
                value={data.sops.reduce((sum, s) => sum + s.humanGates.length, 0)}
                label={t('gateCount')}
                tone="warning"
              />
              <MetricPill
                value={data.sops.reduce((sum, s) => sum + s.routers.length, 0)}
                label={t('routerCount')}
              />
            </>
          }
        />

        <div className="grid gap-2 border-b bg-muted/15 p-3 sm:grid-cols-2 lg:grid-cols-4">
          {data.sops.map((sop) => {
            const selected = activeSop?.sopKey === sop.sopKey
            return (
              <button
                key={sop.sopKey}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedSopKey(sop.sopKey)}
                className={cn(
                  'min-w-0 rounded-md border p-2.5 text-left transition-colors',
                  selected ? 'border-primary bg-background ring-1 ring-primary/20' : 'border-border bg-background/70 hover:bg-background'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold">{pickText(sop.title, locale)}</span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">v{sop.version}</span>
                </div>
                <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">{sop.sopKey}</p>
                <div className="mt-1.5 flex flex-wrap gap-1 text-[10px] text-muted-foreground">
                  <span>{sop.stages.length} stages</span>
                  <span>·</span>
                  <span>{sop.humanGates.length} gates</span>
                  <span>·</span>
                  <span>{sop.routers.length} routers</span>
                </div>
              </button>
            )
          })}
        </div>

        {activeSop && (
          <div className="space-y-3 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold">{pickText(activeSop.title, locale)}</h2>
                  <Badge variant="outline" className="border-[#138464]/40 text-[10px] font-normal text-[#138464]">
                    {t('platformAuthority')}
                  </Badge>
                  <Badge variant="outline" className="font-mono text-[10px] font-normal">{activeSop.templateRef}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{pickText(activeSop.description, locale)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground">{t('entrypointsLabel')}:</span>
                {activeSop.entrypoints.map((ep) => (
                  <Badge key={ep.assistant} variant="secondary" className="text-[10px] font-normal">
                    {pickText(ep.label, locale)}
                  </Badge>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 text-[11px] font-semibold">{t('stagesLabel')}</p>
              <div className={cn(
                'grid gap-2.5 md:grid-cols-2',
                activeSop.stages.length === 3 ? 'xl:grid-cols-3' : 'xl:grid-cols-4'
              )}>
                {[...activeSop.stages].sort((a, b) => a.order - b.order).map((stage) => {
                  const stageNodes = activeSop.nodes.filter((n) => n.stageKey === stage.key)
                  return (
                    <div key={stage.key} className="flex min-w-0 flex-col rounded-md border bg-muted/15 p-2.5">
                      <div className="mb-2 flex items-center justify-between gap-2 border-b pb-1.5">
                        <span className="truncate text-xs font-semibold">{stage.order + 1}. {pickText(stage.label, locale)}</span>
                        <span className="shrink-0 font-mono text-[9px] text-muted-foreground">{stage.key}</span>
                      </div>
                      <div className="space-y-2">
                        {stageNodes.map((node) => (
                          <div
                            key={node.key}
                            className={cn(
                              'min-w-0 rounded border bg-background p-2',
                              node.kind === 'human_gate' && 'border-[#ac650a]/40',
                              node.foldIntoApproval && 'border-dashed border-[#138464]/40 bg-[#138464]/[0.03]'
                            )}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <p className="min-w-0 text-[11px] font-medium leading-4">{pickText(node.label, locale)}</p>
                              <div className="shrink-0">{nodeKindBadge(node)}</div>
                            </div>
                            <p className="mt-1 truncate font-mono text-[9px] text-muted-foreground">{node.key}</p>
                            {node.executorSlot && (
                              <p className="mt-1 text-[10px] text-muted-foreground">
                                {node.executorKind === 'service' ? t('serviceExecutor') : t('assistantExecutor')}:{' '}
                                <span className="font-mono text-foreground">{node.executorRole ?? node.executorSlot}</span>
                              </p>
                            )}
                            {node.foldIntoApproval && (
                              <p className="mt-1 text-[10px] text-[#138464]">
                                {t('foldedInto')}: <span className="font-mono">{node.foldIntoApproval}</span>
                              </p>
                            )}
                            {node.outcomes && node.outcomes.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {node.outcomes.map((outcome) => (
                                  <Badge key={outcome} variant="outline" className="font-mono text-[9px] font-normal">{outcome}</Badge>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              <div className="min-w-0 rounded-md border bg-background p-3">
                <p className="text-[11px] font-semibold">{t('slotsLabel')}</p>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {activeSop.assistantSlots.map((slot) => (
                    <div key={slot.slot} className="rounded border bg-muted/20 p-2">
                      <p className="text-xs font-medium">{pickText(slot.label, locale)}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{slot.slot} → {slot.roleKey}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="min-w-0 rounded-md border bg-background p-3">
                <div className="flex items-center gap-1.5">
                  <Icon icon={GitBranchIcon} className="size-3.5" />
                  <p className="text-[11px] font-semibold">{t('edgesTitle')}</p>
                </div>
                <div className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1">
                  {activeSop.edges.map((edge, idx) => (
                    <div key={`${edge.from}-${edge.to}-${idx}`} className="flex flex-wrap items-center gap-1.5 rounded border bg-muted/15 px-2 py-1 text-[10px]">
                      <span className="font-mono">{edge.from}</span>
                      <Icon icon={ArrowRight02Icon} className="size-3 shrink-0 text-muted-foreground" />
                      <span className="font-mono">{edge.to}</span>
                      <Badge variant="outline" className="ml-auto font-mono text-[9px] font-normal">
                        {edge.outcome ?? t('unconditional')}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-lg border bg-background">
        <div className="border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <Icon icon={HierarchyIcon} className="size-4" />
            <h2 className="text-sm font-semibold">{t('projectTypesTitle')}</h2>
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{t('projectTypesHint')}</p>
        </div>
        <div className="grid gap-3 p-3 lg:grid-cols-2">
          {data.projectTypes.map((pt) => (
            <div key={pt.key} className="min-w-0 overflow-hidden rounded-md border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{pickText(pt.title, locale)}</p>
                  <p className="font-mono text-[10px] text-muted-foreground">
                    {pt.key}{pt.providerKey ? ` · ${pt.providerKey}` : ''}
                  </p>
                </div>
                <Badge variant="outline" className="text-[10px] font-normal">
                  {pt.bindingKind === 'entity' ? t('entityBinding') : t('projectBinding')}
                </Badge>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('paramKey')}</TableHead>
                      <TableHead>{t('paramType')}</TableHead>
                      <TableHead>{t('paramDefault')}</TableHead>
                      <TableHead>{t('paramConstraints')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pt.parameters.map((param) => (
                      <TableRow key={param.key}>
                        <TableCell>
                          <p className="font-mono text-[11px] font-medium">{param.key}</p>
                          <p className="text-[10px] text-muted-foreground">{pickText(param.title, locale)}</p>
                        </TableCell>
                        <TableCell className="font-mono text-[10px]">{param.type}</TableCell>
                        <TableCell className="font-mono text-[10px]">{String(param.defaultValue)}</TableCell>
                        <TableCell className="font-mono text-[10px] text-muted-foreground">{param.constraints ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export function NotificationsSafetyPanel({
  data,
  locale
}: {
  data: PlatformGovernancePayload
  locale: Locale
}) {
  const t = createGovernanceI18n(locale)
  const safety: PlatformGovernanceNotificationsSafety = data.notificationsSafety
  const [sampleTool, setSampleTool] = React.useState(safety.toolPresentation.samples[0]?.toolName ?? '')
  const activeSample =
    safety.toolPresentation.samples.find((s) => s.toolName === sampleTool) ??
    safety.toolPresentation.samples[0]

  return (
    <div className="min-w-0 flex-1 space-y-3 overflow-auto p-3" data-testid="governance-notifications">
      <section className="overflow-hidden rounded-lg border bg-background">
        <SectionHeader
          icon={SecurityCheckIcon}
          title={t('notificationsTitle')}
          subtitle={t('notificationsSubtitle')}
          meta={
            <>
              <MetricPill
                value={`${safety.outbox.connectedAssistantCount}/${safety.outbox.totalAssistantCount}`}
                label={t('outboxConnected')}
                tone="success"
              />
              <MetricPill value={safety.toolPresentation.whitelistCount} label={t('whitelistTools')} />
              <MetricPill
                value={`${safety.permissions.integrations.length}+${safety.permissions.runtimeCapabilities.length}`}
                label={t('capabilitiesLabel')}
              />
            </>
          }
        />

        <div className="space-y-3 p-3">
          <div className="rounded-md border bg-muted/15 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <Icon icon={Notification03Icon} className="mt-0.5 size-4 shrink-0 text-[#138464]" />
                <div>
                  <h2 className="text-xs font-semibold">{t('outboxTitle')}</h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{pickText(safety.outbox.policySummary, locale)}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="outline" className="font-mono text-[10px] font-normal">
                  {safety.outbox.middlewareProvider} · {safety.outbox.toolName}
                </Badge>
                <Badge variant="outline" className="border-[#138464]/40 text-[10px] font-normal text-[#138464]">
                  {t('defaultChannelInApp')}
                </Badge>
                {!safety.outbox.externalChannelsEnabled && (
                  <Badge variant="secondary" className="text-[10px] font-normal">{t('externalDisabled')}</Badge>
                )}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-2.5 text-[11px]">
              <span>
                {t('titleLimit')}: <strong className="tabular-nums">{safety.outbox.titleMaxLength}</strong> {t('charsUnit')}
              </span>
              <span>
                {t('messageLimit')}: <strong className="tabular-nums">{safety.outbox.messageMaxLength}</strong> {t('charsUnit')}
              </span>
              <div className="flex flex-wrap gap-1">
                {safety.outbox.connectedAssistants.map((assistant) => (
                  <Badge key={assistant.key} variant="outline" className="gap-1 bg-background text-[10px] font-normal">
                    <Icon icon={Tick02Icon} className="size-2.5 text-[#138464]" />
                    {pickText(assistant.title, locale)}
                  </Badge>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-md border bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <Icon icon={EyeIcon} className="size-4" />
                  <h2 className="text-xs font-semibold">{t('toolPresentationTitle')}</h2>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{t('toolPresentationHint')}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                {safety.toolPresentation.samples.map((sample) => (
                  <Button
                    key={sample.toolName}
                    size="sm"
                    variant={activeSample?.toolName === sample.toolName ? 'secondary' : 'outline'}
                    className="h-7 px-2 font-mono text-[10px]"
                    onClick={() => setSampleTool(sample.toolName)}
                  >
                    {pickText(sample.title, locale)}
                  </Button>
                ))}
              </div>
            </div>
            {activeSample && (
              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                <div className="min-w-0 rounded-md border border-destructive/30 bg-destructive/[0.03] p-2.5">
                  <p className="text-[11px] font-medium text-destructive">{t('rawPayload')}</p>
                  <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[10px] leading-4 text-foreground/80">
                    {activeSample.rawPreview}
                  </pre>
                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-destructive/20 pt-2">
                    <span className="text-[10px] text-muted-foreground">{t('hiddenFields')}:</span>
                    {activeSample.hiddenFields.map((field) => (
                      <Badge key={field} variant="outline" className="border-destructive/30 font-mono text-[9px] font-normal text-destructive">
                        {field}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="min-w-0 rounded-md border border-[#138464]/30 bg-[#138464]/[0.03] p-2.5">
                  <p className="text-[11px] font-medium text-[#138464]">{t('publicPayload')}</p>
                  <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all font-mono text-[10px] leading-4 text-foreground">
                    {activeSample.publicPreview}
                  </pre>
                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-[#138464]/20 pt-2">
                    <span className="text-[10px] text-muted-foreground">{t('exposedFields')}:</span>
                    {activeSample.exposedFields.map((field) => (
                      <Badge key={field} variant="outline" className="border-[#138464]/30 font-mono text-[9px] font-normal text-[#138464]">
                        {field}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-lg border bg-background">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <Icon icon={ShieldKeyIcon} className="size-4" />
              <h2 className="text-sm font-semibold">{t('permissionsTitle')}</h2>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{t('permissionsHint')}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {safety.permissions.integrations.map((item) => (
              <Badge key={item.service} variant="outline" className="font-mono text-[10px] font-normal">
                {t('integrationsLabel')}: {item.service} ({item.operations.join(', ')})
              </Badge>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-72">{t('capabilityId')}</TableHead>
                <TableHead className="w-32">{t('categoryLabel')}</TableHead>
                <TableHead>{t('operationsLabel')}</TableHead>
                <TableHead className="w-20 text-right">{t('operationCount')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {safety.permissions.runtimeCapabilities.map((cap) => (
                <TableRow key={cap.id}>
                  <TableCell className="break-all font-mono text-[11px] font-medium">{cap.id}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[10px] font-normal">{cap.category}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {cap.operations.map((op) => (
                        <span key={op} className="rounded border bg-muted/30 px-1.5 py-0.5 font-mono text-[10px]">
                          {op}
                        </span>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums text-muted-foreground">
                    {cap.operations.length}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  )
}
