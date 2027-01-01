import * as React from 'react'
import {
  Cancel01Icon,
  ExternalLinkIcon,
  FileTextIcon,
  InfoIcon,
  ListFilterIcon,
  LockKeyholeIcon,
  MoreHorizontalIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  SparklesIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger, Badge, Button, Dialog, DialogContent, DropdownMenu,
  DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, HoverCard, HoverCardContent, HoverCardTrigger,
  DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Textarea, Tooltip, TooltipContent,
  TooltipProvider, TooltipTrigger, cn
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject, type JsonValue } from '../../bridge'
import type { MessageKey } from '../../i18n'
import { StepWorkspaceShell } from '../../step-shell/StepWorkspaceShell'
import type { StepWorkspaceProps } from '../../shared/contracts'
import { actionMessage } from '../../shared/action-result'
import { actionData, actionSucceeded, displayValue, requestItem, uniqueKey, uuidKey } from '../../shared/data'
import { LoadingBlock, StatusBadge } from '../../shared/status'
import { useRemoteTable } from '../../shared/use-remote-table'
import { documentStatusPresentation, sourceTypeLabel } from '../inquiry-package/document-display'
import { RequirementReviewMatrix } from './RequirementReviewMatrix'
import {
  agentExecutionNavigation,
  autoOpenAgentExecutionNavigation,
  evidenceAgentExecutionNavigation,
  knowledgeEvidenceNavigation
} from '../../navigation'
import { requirementDetailParameters, selectedRequirementRow } from './requirement-detail-reference'

export function RequirementBaselineWorkspace(props: StepWorkspaceProps) {
  const { caseId, overview, i18n } = props
  const sources = useRemoteTable('sources', caseId, 20)
  const requirements = useRemoteTable('requirement_review_fields', caseId, 100)
  const agentExecutions = useRemoteTable('agent_executions', caseId, 200, { nodeKey: props.nodeKey })
  const [summary, setSummary] = React.useState<JsonObject>()
  const [extraction, setExtraction] = React.useState<JsonObject>()
  const [selectedId, setSelectedId] = React.useState('')
  const [detail, setDetail] = React.useState<JsonObject>()
  const [loadingDetail, setLoadingDetail] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [actionError, setActionError] = React.useState('')
  const [editOpen, setEditOpen] = React.useState(false)
  const [supplementOpen, setSupplementOpen] = React.useState(false)
  const [sourcesOpen, setSourcesOpen] = React.useState(false)
  const [editComment, setEditComment] = React.useState('')
  const [supplementGuidance, setSupplementGuidance] = React.useState('')
  const [supplementTargets, setSupplementTargets] = React.useState<string[]>([])
  const [normalized, setNormalized] = React.useState('')
  const pendingAutoOpenRequestRef = React.useRef('')
  const autoOpenedExecutionRef = React.useRef('')
  const revision = numberValue(overview['revision'])
  const references = objectValue(overview['references'])
  const baselineId = stringValue(references?.['baselineId'])
  const summaryTotal = numberValue(summary?.['total'])
  const blockingIssues = objectArray(summary?.['blockingIssues'])
  const reviewBlockerCount = requirements.items.filter((item) => item['isBlocking'] === true).length
  const agentExecution = agentExecutions.items.find((item) => item['historicalOrphan'] !== true) ?? agentExecutions.items[0]
  const agentStatus = stringValue(agentExecution?.['status'])
  const agentActive = ['queued', 'running', 'unknown'].includes(agentStatus) && agentExecution?.['historicalOrphan'] !== true
  const restartRunId = stringValue(agentExecution?.['runId'])
  const extractionRun = objectValue(extraction?.['run'])
  const pendingSupplement = objectValue(extraction?.['pendingSupplement'])
  const canContinueExtraction = stringValue(extractionRun?.['status']) === 'completed'
  const canReextract = canContinueExtraction || summaryTotal > 0

  const loadSummary = React.useCallback(async () => {
    setSummary(await requestItem('requirement_summary', caseId))
  }, [caseId])

  const loadExtraction = React.useCallback(async () => {
    setExtraction(await requestItem('requirement_extraction', caseId))
  }, [caseId])

  const loadDetail = React.useCallback(async (row?: JsonObject) => {
    const parameters = requirementDetailParameters(row)
    if (!parameters) { setDetail(undefined); return }
    setLoadingDetail(true)
    try {
      const item = await requestItem('requirement_detail', caseId, parameters)
      setDetail(item)
      setNormalized(item ? displayValue(item['normalizedValue']) : '')
    } finally { setLoadingDetail(false) }
  }, [caseId])

  React.useEffect(() => { void Promise.all([loadSummary(), loadExtraction()]) }, [loadSummary, loadExtraction])
  React.useEffect(() => {
    pendingAutoOpenRequestRef.current = ''
    autoOpenedExecutionRef.current = ''
  }, [caseId])
  React.useEffect(() => {
    const nextRow = selectedRequirementRow(requirements.items, selectedId)
    const next = stringValue(nextRow?.['id'])
    if (next !== selectedId) setSelectedId(next)
    void loadDetail(nextRow)
  }, [requirements.items, selectedId, loadDetail])

  const refresh = async () => {
    await Promise.all([requirements.refresh(), sources.refresh(), agentExecutions.refresh(), loadSummary(), loadExtraction(), props.onRefreshOverview()])
  }

  const run = async (actionKey: string, input: JsonObject, success: string) => {
    setBusy(actionKey)
    setActionError('')
    try {
      const result = await remoteBridge.executeAction(actionKey, input)
      if (!actionSucceeded(result)) throw new Error(actionMessage(result, i18n.locale) || i18n.t('workspace.actionFailed'))
      remoteBridge.notify('success', success)
      await refresh()
      return result
    } catch (cause) {
      const message = cause instanceof Error && cause.message.trim() ? cause.message : i18n.t('workspace.actionFailed')
      setActionError(message)
      remoteBridge.notify('error', message)
      return undefined
    } finally { setBusy('') }
  }

  const startBaseline = () => run('start_baseline', {
    caseId, expectedRevision: revision,
    changeSummary: 'Start requirement baseline for evidence review', idempotencyKey: uniqueKey('start-baseline')
  }, i18n.t('inquiry.baselineStarted'))

  const runExtraction = async (options?: { targetRequirementKeys?: string[]; userGuidance?: string }) => {
    const requestId = uuidKey()
    pendingAutoOpenRequestRef.current = requestId
    const result = await run('run_inquiry_agent', {
      caseId, expectedRevision: revision, idempotencyKey: requestId,
      ...(options?.targetRequirementKeys?.length ? { targetRequirementKeys: options.targetRequirementKeys } : {}),
      ...(options?.userGuidance?.trim() ? { userGuidance: options.userGuidance.trim() } : {})
    }, i18n.t('baseline.agentStarted'))
    if (!result) {
      if (pendingAutoOpenRequestRef.current === requestId) pendingAutoOpenRequestRef.current = ''
      return
    }
    const task = actionData(result, 'task')
    if (task) await maybeAutoOpenAgentConversation({ ...task, requestId }, requestId)
    return result
  }

  const restartExtraction = async () => {
    const requestId = uuidKey()
    pendingAutoOpenRequestRef.current = requestId
    const result = await run('restart_inquiry_agent', {
      caseId,
      expectedRevision: revision,
      idempotencyKey: requestId,
      runId: restartRunId,
      confirmRestart: true
    }, i18n.t('baseline.agentRestarted'))
    if (!result) return
    const task = actionData(result, 'task')
    if (task) await maybeAutoOpenAgentConversation({ ...task, requestId }, requestId)
  }

  const refreshAgentExecution = React.useCallback(async () => {
    try {
      const result = await remoteBridge.executeAction('refresh_agent_execution', { caseId, nodeKey: props.nodeKey })
      if (!actionSucceeded(result)) throw new Error('refresh_agent_execution')
      const next = actionData(result, 'agentExecution')
      await agentExecutions.refresh()
      return next
    } catch {
      remoteBridge.notify('error', i18n.t('baseline.executionRefreshFailed'))
      return undefined
    }
  }, [agentExecutions, caseId, i18n, props.nodeKey])

  React.useEffect(() => {
    if (!['queued', 'running', 'unknown'].includes(agentStatus)) return
    const timer = window.setTimeout(() => {
      void refreshAgentExecution().then((next) => {
        const status = stringValue(next?.['status'])
        if (['succeeded', 'failed', 'interrupted'].includes(status)) void refresh()
      })
    }, 3_000)
    return () => window.clearTimeout(timer)
  }, [agentStatus, refreshAgentExecution])

  const openAgentConversation = React.useCallback(async (execution?: JsonObject) => {
    if (!execution) return
    try {
      const navigation = agentExecutionNavigation(execution)
      const result = await remoteBridge.invokeClientCommand(navigation.commandKey, navigation.payload)
      if (result['success'] === false) throw new Error(stringValue(result['message']))
    } catch {
      remoteBridge.notify('error', i18n.t('baseline.executionOpenFailed'))
    }
  }, [i18n])

  const maybeAutoOpenAgentConversation = React.useCallback(async (execution: JsonObject | undefined, requestId: string) => {
    if (!execution || pendingAutoOpenRequestRef.current !== requestId) return
    const navigation = autoOpenAgentExecutionNavigation(execution, requestId)
    if (!navigation) return
    const executionKey = stringValue(execution['executionId']) || stringValue(execution['taskId']) || stringValue(execution['conversationId'])
    if (autoOpenedExecutionRef.current === executionKey) {
      pendingAutoOpenRequestRef.current = ''
      return
    }
    autoOpenedExecutionRef.current = executionKey
    pendingAutoOpenRequestRef.current = ''
    await openAgentConversation(execution)
  }, [openAgentConversation])

  React.useEffect(() => {
    const requestId = pendingAutoOpenRequestRef.current
    if (requestId) void maybeAutoOpenAgentConversation(agentExecution, requestId)
  }, [agentExecution, maybeAutoOpenAgentConversation])

  const updateRequirementValue = async () => {
    if (!detail) return
    const normalizedValue = parseValue(detail['normalizedValue'], normalized)
    const comment = editComment.trim() || i18n.t('baseline.editDefaultComment')
    const missing = detail['virtual'] === true
    const ok = await run(missing ? 'upsert_requirement_value' : 'update_requirement_value', missing ? {
      caseId, baselineId, scopeId: stringValue(detail['scopeId']) || 'case', requirementKey: stringValue(detail['requirementKey']),
      category: stringValue(detail['category']) || 'uncategorized', normalizedValue,
      ...(stringValue(detail['unit']) ? { unit: stringValue(detail['unit']) } : {}),
      riskLevel: stringValue(detail['riskLevel']) || 'medium', evidenceText: comment,
      changeSummary: `Supply missing ${stringValue(detail['requirementKey'])}`,
      idempotencyKey: uniqueKey('requirement-supply')
    } : {
      caseId, expectedRevision: revision, requirementId: stringValue(detail['id']), normalizedValue, comment,
      changeSummary: `Manually update ${stringValue(detail['requirementKey'])}`,
      idempotencyKey: uniqueKey('requirement-update')
    }, i18n.t('baseline.valueUpdated'))
    if (ok) { setEditOpen(false); setEditComment('') }
  }

  const openSupplement = (row?: JsonObject) => {
    const explicitTarget = stringValue(row?.['fieldKey'])
    const defaults = requirements.items
      .filter((item) => stringValue(item['status']) === 'missing' || item['isBlocking'] === true || stringValue(item['confidenceBand']) === 'low')
      .map((item) => stringValue(item['fieldKey']))
      .filter(Boolean)
    setSupplementTargets([...new Set(explicitTarget ? [explicitTarget] : defaults)])
    setSupplementGuidance('')
    setSupplementOpen(true)
  }

  const submitSupplement = async () => {
    const result = await runExtraction({
      targetRequirementKeys: supplementTargets,
      userGuidance: supplementGuidance
    })
    if (result) setSupplementOpen(false)
  }

  const lockBaseline = () => run('lock_baseline', {
    caseId, expectedRevision: revision, baselineId,
    changeSummary: 'Accept current extracted requirements and lock baseline for Technical BOM', idempotencyKey: uniqueKey('lock-baseline')
  }, i18n.t('baseline.locked'))

  const openKnowledgeDocument = async (source: JsonObject, page?: number) => {
    try {
      const result = await remoteBridge.invokeClientCommand('workbench.navigation.open', {
        target: 'knowledgebase.documents',
        knowledgebaseId: stringValue(source['knowledgebaseId']),
        documentId: stringValue(source['knowledgeDocumentId']) || stringValue(source['id']),
        ...(page ? { page } : {})
      })
      if (result['success'] === false) throw new Error(stringValue(result['message']))
    } catch {
      remoteBridge.notify('error', i18n.t('inquiry.navigationFailed'))
    }
  }

  const openEvidence = async (evidence: JsonObject) => {
    try {
      const navigation = knowledgeEvidenceNavigation(evidence)
      const result = await remoteBridge.invokeClientCommand(navigation.commandKey, navigation.payload)
      if (result['success'] === false) throw new Error(stringValue(result['message']))
    } catch {
      remoteBridge.notify('error', i18n.t('inquiry.navigationFailed'))
    }
  }

  const openEvidenceAgentExecution = async (evidence: JsonObject) => {
    try {
      const navigation = evidenceAgentExecutionNavigation(evidence)
      const result = await remoteBridge.invokeClientCommand(navigation.commandKey, navigation.payload)
      if (result['success'] === false) throw new Error(stringValue(result['message']))
    } catch {
      remoteBridge.notify('error', i18n.t('baseline.executionOpenFailed'))
    }
  }

  const locked = stringValue(summary?.['baselineStatus']) === 'locked'
    || stringValue(overview['stage']) === 'baseline_locked'
    || !['difference_review', 'inquiry_draft', 'evidence_processing'].includes(stringValue(overview['stage']))
  const canLock = summary?.['canLock'] === true && !locked
  const baselineRevision = numberValue(summary?.['baselineRevision']) || numberValue(objectValue(overview['versionBundle'])?.['requirementBaselineRevision']) || revision

  return <StepWorkspaceShell
    studio
    title={i18n.t('baseline.title')} subtitle={i18n.t('baseline.subtitle')} role={i18n.t('baseline.role')}
    status={locked ? i18n.t('baseline.lockedStatus') : i18n.t('baseline.reviewing')} version={`R${baselineRevision}`}
    summaryMode="full"
    summary={<BaselineContextStrip
      i18n={i18n}
      sourceCount={sources.total}
      total={requirements.total || summaryTotal}
      blockers={reviewBlockerCount || blockingIssues.length}
      locked={locked}
      readOnly={props.readOnly}
      baselineId={baselineId}
      busy={busy}
      agentActive={agentActive}
      restartRunId={restartRunId}
      canContinueExtraction={canReextract}
      extraction={extraction}
      executions={agentExecutions.items}
      onOpenSources={() => setSourcesOpen(true)}
      onStartBaseline={() => void startBaseline()}
      onRunExtraction={() => canReextract ? openSupplement() : void runExtraction()}
      onRestartExtraction={() => void restartExtraction()}
      onOpenExecution={(execution) => void openAgentConversation(execution)}
    />}
    overview={overview} i18n={i18n} refreshing={requirements.loading} readOnly={props.readOnly} onBack={props.onBack} onRefresh={() => void refresh()}
    actions={<>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" size="icon-sm" variant="outline" aria-label={i18n.t('baseline.moreActions')}><Icon icon={MoreHorizontalIcon} className="size-4" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setSourcesOpen(true)}><Icon icon={FileTextIcon} className="size-4" />{i18n.t('baseline.caseDocuments')}</DropdownMenuItem>
          {!baselineId ? <><DropdownMenuSeparator /><DropdownMenuItem disabled={busy !== ''} onSelect={() => void startBaseline()}><Icon icon={ListFilterIcon} className="size-4" />{i18n.t('baseline.create')}</DropdownMenuItem></> : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog><AlertDialogTrigger asChild><Button size="sm" disabled={!canLock || busy !== ''}><Icon icon={LockKeyholeIcon} className="size-4" />{i18n.t('baseline.lock')}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t('baseline.lockTitle')}</AlertDialogTitle><AlertDialogDescription>{i18n.t('baseline.lockDescription')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{i18n.t('actions.cancel')}</AlertDialogCancel><AlertDialogAction onClick={() => void lockBaseline()}>{i18n.t('baseline.lock')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </>}
  >
    {actionError && <section
      className="flex items-start gap-3 rounded-lg border border-destructive/35 bg-destructive/5 p-4 text-destructive"
      role="alert"
      data-testid="requirement-action-error"
    >
      <Icon icon={ShieldAlertIcon} className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{i18n.t('workspace.actionFailed')}</p>
        <p className="mt-1 break-words text-sm text-foreground">{actionError}</p>
      </div>
      <Button type="button" size="icon" variant="ghost" className="size-8 shrink-0" aria-label={i18n.t('actions.close')} onClick={() => setActionError('')}>
        <Icon icon={Cancel01Icon} className="size-4" />
      </Button>
    </section>}

    <RequirementReviewMatrix
      i18n={i18n}
      rows={requirements.items}
      loading={requirements.loading}
      selectedId={selectedId}
      detail={detail}
      detailLoading={loadingDetail}
      locked={locked || Boolean(props.readOnly)}
      onSelect={(row) => {
        setSelectedId(stringValue(row['id']))
        void loadDetail(row)
      }}
      onOpenEvidence={(evidence) => void openEvidence(evidence)}
      onOpenEvidenceExecution={(evidence) => void openEvidenceAgentExecution(evidence)}
      onEdit={(row) => {
        setSelectedId(stringValue(row['id']))
        void loadDetail(row)
        setNormalized(displayValue(row['normalizedValue']))
        setEditComment('')
        setEditOpen(true)
      }}
      onSupplement={(row) => {
        setSelectedId(stringValue(row['id']))
        openSupplement(row)
      }}
    />
    <CaseSourceDocumentsDialog
      i18n={i18n}
      open={sourcesOpen}
      onOpenChange={setSourcesOpen}
      sources={sources.items}
      total={sources.total}
      loading={sources.loading}
      onOpenDocument={(source) => void openKnowledgeDocument(source)}
    />

    <Dialog open={editOpen} onOpenChange={setEditOpen}><DialogContent><DialogHeader><DialogTitle>{i18n.t('baseline.editValueTitle')}</DialogTitle><DialogDescription>{i18n.t('baseline.editValueDescription', { field: stringValue(detail?.['requirementKey']) })}</DialogDescription></DialogHeader><div className="space-y-3 py-1"><label className="space-y-1 text-sm"><span>{i18n.t('baseline.normalizedValue')}</span><Input value={normalized} onChange={(event) => setNormalized(event.target.value)} /></label><label className="space-y-1 text-sm"><span>{i18n.t('baseline.editComment')}</span><Textarea value={editComment} onChange={(event) => setEditComment(event.target.value)} placeholder={i18n.t('baseline.editCommentPlaceholder')} /></label></div><DialogFooter><Button variant="outline" onClick={() => setEditOpen(false)}>{i18n.t('actions.cancel')}</Button><Button disabled={busy !== '' || !normalized.trim()} onClick={() => void updateRequirementValue()}>{i18n.t('baseline.saveValue')}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={supplementOpen} onOpenChange={setSupplementOpen}><DialogContent><DialogHeader><DialogTitle>{i18n.t('baseline.targetedSupplementTitle')}</DialogTitle><DialogDescription>{i18n.t('baseline.targetedSupplementDescription')}</DialogDescription></DialogHeader><div className="space-y-4 py-1"><div className="rounded-lg border bg-muted/20 p-3"><p className="text-sm font-medium">{i18n.t('baseline.supplementTargetsSummary', { count: supplementTargets.length })}</p>{supplementTargets.length > 0 && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground" title={supplementTargets.join(', ')}>{supplementTargets.join(', ')}</p>}</div><label className="space-y-1.5 text-sm"><span>{i18n.t('baseline.supplementGuidance')}</span><Textarea rows={4} maxLength={2000} value={supplementGuidance} onChange={(event) => setSupplementGuidance(event.target.value)} placeholder={i18n.t('baseline.supplementGuidancePlaceholder')} /></label></div><DialogFooter><Button variant="outline" onClick={() => setSupplementOpen(false)}>{i18n.t('actions.cancel')}</Button><Button disabled={busy !== ''} onClick={() => void submitSupplement()}><Icon icon={SparklesIcon} className="size-4" />{i18n.t('baseline.sendToAgent')}</Button></DialogFooter></DialogContent></Dialog>
  </StepWorkspaceShell>
}

function BaselineContextStrip({
  i18n,
  sourceCount,
  total,
  blockers,
  locked,
  readOnly = false,
  baselineId,
  busy,
  agentActive,
  restartRunId,
  canContinueExtraction,
  extraction,
  executions,
  onOpenSources,
  onStartBaseline,
  onRunExtraction,
  onRestartExtraction,
  onOpenExecution
}: Pick<StepWorkspaceProps, 'i18n'> & {
  sourceCount: number
  total: number
  blockers: number
  locked: boolean
  readOnly?: boolean
  baselineId: string
  busy: string
  agentActive: boolean
  restartRunId: string
  canContinueExtraction: boolean
  extraction?: JsonObject
  executions: JsonObject[]
  onOpenSources: () => void
  onStartBaseline: () => void
  onRunExtraction: () => void
  onRestartExtraction: () => void
  onOpenExecution: (execution: JsonObject) => void
}) {
  const latestExecution = executions.find((item) => item['historicalOrphan'] !== true) ?? executions[0]
  const executionStatus = agentStatusLabel(stringValue(latestExecution?.['status']), i18n.t)
  return <section className="grid sm:grid-cols-3" data-testid="baseline-context-strip">
    <div className="flex min-h-20 min-w-0 items-center gap-3 border-b px-4 py-3 sm:border-b-0 sm:border-r">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-blue-500/10 text-blue-700"><Icon icon={FileTextIcon} className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{i18n.t('baseline.guideSources')}</p>
        <button type="button" className="mt-0.5 truncate text-left text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={onOpenSources} data-testid="requirement-case-documents-open">
          {i18n.t('baseline.guideSourceCount', { count: sourceCount })}
        </button>
      </div>
    </div>
    <div className="flex min-h-20 min-w-0 items-center gap-3 border-b px-4 py-3 sm:border-b-0 sm:border-r">
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', agentActive ? 'bg-amber-500/10 text-amber-700' : 'bg-emerald-500/10 text-emerald-700')}><Icon icon={SparklesIcon} className={cn('size-4', agentActive && 'animate-pulse')} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <p className="truncate text-sm font-semibold">{i18n.t('baseline.extractionProcess')}</p>
          <ExtractionDetailsHoverCard i18n={i18n} extraction={extraction} executions={executions} onOpenExecution={onOpenExecution} />
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {agentActive ? i18n.t('baseline.contextLatestRunning') : total ? i18n.t('baseline.contextLatestCompleted', { count: total }) : executionStatus}
        </p>
      </div>
      {!readOnly && (!baselineId ? <Button type="button" size="sm" variant="outline" disabled={busy !== ''} onClick={onStartBaseline}><Icon icon={ListFilterIcon} className="size-3.5" />{i18n.t('baseline.create')}</Button>
        : agentActive && restartRunId ? <AlertDialog>
          <AlertDialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={busy !== ''}><Icon icon={RotateCcwIcon} className="size-3.5" />{i18n.t('baseline.restartAgent')}</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>{i18n.t('baseline.restartAgentTitle')}</AlertDialogTitle><AlertDialogDescription>{i18n.t('baseline.restartAgentDescription')}</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>{i18n.t('actions.cancel')}</AlertDialogCancel><AlertDialogAction onClick={onRestartExtraction}>{i18n.t('baseline.confirmRestartAgent')}</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog> : <Button type="button" size="sm" variant="outline" disabled={busy !== '' || locked || sourceCount === 0} onClick={onRunExtraction}><Icon icon={SparklesIcon} className="size-3.5" />{busy === 'run_inquiry_agent' ? i18n.t('workspace.processing') : canContinueExtraction ? i18n.t('baseline.reextract') : i18n.t('baseline.runAgent')}</Button>)}
    </div>
    <div className="flex min-h-20 min-w-0 items-center gap-3 px-4 py-3">
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', locked ? 'bg-emerald-500/10 text-emerald-700' : 'bg-muted text-muted-foreground')}><Icon icon={LockKeyholeIcon} className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{i18n.t('baseline.baselineState')}</p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{locked ? i18n.t('baseline.lockedStatus') : i18n.t('baseline.unlockedStatus')}</p>
      </div>
      {blockers > 0 && !locked ? <Badge variant="outline" className="border-amber-500/40 bg-amber-500/8 text-amber-700">{i18n.t('baseline.blockerCount', { count: blockers })}</Badge> : <Badge variant="outline" className="border-emerald-500/35 bg-emerald-500/8 text-emerald-700">{i18n.t('workspace.ready')}</Badge>}
    </div>
  </section>
}

function ExtractionDetailsHoverCard({ i18n, extraction, executions, onOpenExecution }: Pick<StepWorkspaceProps, 'i18n'> & {
  extraction?: JsonObject
  executions: JsonObject[]
  onOpenExecution: (execution: JsonObject) => void
}) {
  const run = objectValue(extraction?.['run'])
  const contract = objectValue(run?.['contract'])
  const diagnostics = objectValue(extraction?.['diagnostics'])
  const coverage = Math.max(0, Math.min(1, numberValue(diagnostics?.['fieldCoverage'])))
  const status = stringValue(run?.['status'])
  return <HoverCard openDelay={140} closeDelay={120}>
    <HoverCardTrigger asChild><Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" aria-label={i18n.t('baseline.moreInformation')} data-testid="requirement-extraction-more-information"><Icon icon={InfoIcon} className="size-3.5" />{i18n.t('baseline.moreInformation')}</Button></HoverCardTrigger>
    <HoverCardContent align="start" className="w-[380px] space-y-3 p-4" data-testid="requirement-extraction-details">
      <div className="flex items-center justify-between gap-3">
        <div><p className="text-sm font-semibold">{i18n.t('baseline.contractTitle')}</p><p className="mt-1 text-xs text-muted-foreground">{i18n.t('baseline.contractDescription')}</p></div>
        {status ? <StatusBadge label={extractionStatusLabel(status, i18n.t)} tone={status === 'completed' ? 'success' : status === 'failed' ? 'danger' : 'warning'} /> : null}
      </div>
      {contract || diagnostics ? <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3 text-xs">
        <ContextFact label={i18n.t('baseline.contractVersion')} value={stringValue(contract?.['contractVersion'])} />
        <ContextFact label={i18n.t('baseline.productFamily')} value={stringValue(contract?.['productFamily'])} />
        {contract?.['ontologyVersion'] ? <ContextFact label={i18n.t('baseline.ontologyVersion')} value={stringValue(contract?.['ontologyVersion'])} /> : null}
        <ContextFact label={i18n.t('baseline.fieldCoverage')} value={diagnostics ? i18n.formatPercent(coverage) : ''} />
        <ContextFact label={i18n.t('baseline.observationCount', { count: numberValue(diagnostics?.['observationCount']) })} value={String(numberValue(diagnostics?.['observationCount']))} />
        <ContextFact label={i18n.t('baseline.sourceCoverage', { done: numberValue(diagnostics?.['terminalSourceCount']), total: numberValue(diagnostics?.['governedSourceCount']) })} value={`${numberValue(diagnostics?.['terminalSourceCount'])}/${numberValue(diagnostics?.['governedSourceCount'])}`} />
      </div> : <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">{i18n.t('baseline.executionEmpty')}</p>}
      <div className="border-t pt-3"><p className="mb-2 text-xs font-medium text-muted-foreground">{i18n.t('baseline.extractionHistory')}</p><AgentExecutionHistory i18n={i18n} executions={executions} onOpen={onOpenExecution} /></div>
    </HoverCardContent>
  </HoverCard>
}

function ContextFact({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="truncate text-muted-foreground">{label}</p><p className="mt-1 truncate font-medium text-foreground" title={value || '—'}>{value || '—'}</p></div>
}

function CaseSourceDocumentsDialog({ i18n, open, onOpenChange, sources, total, loading, onOpenDocument }: Pick<StepWorkspaceProps, 'i18n'> & {
  open: boolean
  onOpenChange: (open: boolean) => void
  sources: JsonObject[]
  total: number
  loading: boolean
  onOpenDocument: (source: JsonObject) => void
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-3xl" data-testid="requirement-case-documents-dialog">
      <DialogHeader>
        <DialogTitle>{i18n.t('baseline.caseDocumentsTitle', { count: total })}</DialogTitle>
        <DialogDescription>{i18n.t('baseline.caseDocumentsDescription')}</DialogDescription>
      </DialogHeader>
      {loading ? <LoadingBlock label={i18n.t('state.loading')} /> : sources.length ? <div className="max-h-[480px] overflow-auto rounded-lg border">
        {sources.map((source) => {
          const status = stringValue(source['platformStatus']) || stringValue(source['status'])
          return <div key={stringValue(source['id'])} className="flex items-center gap-3 border-b p-3 last:border-b-0">
            <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground"><Icon icon={FileTextIcon} className="size-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={stringValue(source['name'])}>{stringValue(source['name']) || i18n.t('baseline.drawerUnknownSource')}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{sourceTypeLabel(stringValue(source['sourceType']), i18n)} · {stringValue(source['knowledgeDocumentId']) || stringValue(source['id'])}</p>
            </div>
            <StatusBadge {...documentStatusPresentation(status, i18n)} />
            <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => onOpenDocument(source)}>
              <Icon icon={ExternalLinkIcon} className="size-3.5" />{i18n.t('baseline.openKnowledgeDocument')}
            </Button>
          </div>
        })}
      </div> : <div className="rounded-lg border border-dashed px-6 py-10 text-center">
        <p className="text-sm font-medium">{i18n.t('baseline.noSources')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{i18n.t('baseline.noSourcesDescription')}</p>
      </div>}
      <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{i18n.t('actions.close')}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}

function AgentExecutionHistory({
  i18n, executions, onOpen
}: Pick<StepWorkspaceProps, 'i18n'> & {
  executions: JsonObject[]
  onOpen: (execution: JsonObject) => void
}) {
  const chronological = [...executions].reverse()
  if (!chronological.length) {
    return <span className="text-sm text-muted-foreground" data-testid="requirement-agent-execution-empty">
      {i18n.t('baseline.executionStatus.none')}
    </span>
  }
  return <TooltipProvider delayDuration={150}>
    <div className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto px-1 py-1" data-testid="requirement-agent-executions" role="list">
      {chronological.map((execution, index) => {
        const status = stringValue(execution['status'])
        const conversationId = stringValue(execution['conversationId'])
        const startedAt = formatExecutionTime(stringValue(execution['startedAt']), i18n.locale)
        const completedAt = formatExecutionTime(stringValue(execution['completedAt']), i18n.locale)
        const statusLabel = agentStatusLabel(status, i18n.t)
        const historicalOrphan = execution['historicalOrphan'] === true
        const statusTone = historicalOrphan ? 'historical' : normalizedAgentStatus(status)
        const sequence = index + 1
        const accessibleLabel = i18n.t('baseline.executionIndicatorLabel', { sequence, status: statusLabel, time: startedAt })
        return <span role="listitem" key={stringValue(execution['id']) || `${sequence}-${startedAt}`}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-4 shrink-0 rounded-full p-0"
                aria-label={accessibleLabel}
                aria-disabled={!conversationId}
                data-testid={`requirement-agent-execution-${sequence}`}
                onClick={() => { if (conversationId) onOpen(execution) }}
              >
                <span className={cn(
                  'agent-execution-dot requirement-agent-execution-dot',
                  `agent-execution-dot-${statusTone}`,
                  statusTone === 'running' && 'animate-pulse'
                )} aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-80 space-y-1">
              <p className="font-medium">{i18n.t('baseline.executionSequence', { sequence })} · {statusLabel}</p>
              <p>{i18n.t('baseline.startedAt')}: {startedAt}</p>
              {stringValue(execution['completedAt']) && <p>{i18n.t('baseline.completedAt')}: {completedAt}</p>}
              {stringValue(execution['errorMessage']) && <p className="max-w-72 break-words text-destructive">{stringValue(execution['errorMessage'])}</p>}
              {historicalOrphan && <p className="text-amber-700">{i18n.t('baseline.executionHistoricalOrphan')}</p>}
              <p className="text-muted-foreground">{conversationId ? i18n.t('baseline.openExecutionHint') : i18n.t('baseline.executionNavigationUnavailable')}</p>
            </TooltipContent>
          </Tooltip>
        </span>
      })}
    </div>
  </TooltipProvider>
}

function agentStatusLabel(status: string, t: StepWorkspaceProps['i18n']['t']) {
  if (['queued', 'running', 'succeeded', 'failed', 'interrupted', 'unknown'].includes(status)) {
    return t(`baseline.executionStatus.${status}` as MessageKey)
  }
  return t('baseline.executionStatus.none')
}

function normalizedAgentStatus(status: string) {
  return ['queued', 'running', 'succeeded', 'failed', 'interrupted'].includes(status) ? status : 'unknown'
}

function formatExecutionTime(value: string, locale: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' }).format(date)
}

function extractionStatusLabel(status: string, t: StepWorkspaceProps['i18n']['t']) {
  return ['collecting', 'resolving', 'review_ready', 'completed', 'failed', 'superseded'].includes(status)
    ? t(`baseline.extractionStatus.${status}` as MessageKey)
    : status || '—'
}

function parseValue(original: JsonValue | undefined, input: string): JsonValue {
  if (typeof original === 'number') {
    const parsed = Number(input)
    return Number.isFinite(parsed) ? parsed : input
  }
  if (typeof original === 'boolean') return input.toLowerCase() === 'true'
  if (original !== null && typeof original === 'object') {
    try {
      const parsed: unknown = JSON.parse(input)
      return isJsonValue(parsed) ? parsed : input
    } catch { return input }
  }
  return input
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return true
  if (Array.isArray(value)) return value.every(isJsonValue)
  if (typeof value !== 'object') return false
  return Object.values(value).every(isJsonValue)
}
