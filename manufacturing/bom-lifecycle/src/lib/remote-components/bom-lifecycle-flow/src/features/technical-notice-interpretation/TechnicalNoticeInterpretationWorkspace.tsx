import * as React from 'react'
import {
  AlertCircleIcon,
  ArrowRight02Icon,
  BotIcon,
  CheckmarkCircle02Icon,
  ExternalLinkIcon,
  FileCheckIcon,
  FileSearchCornerIcon,
  FileTextIcon,
  Loading02Icon,
  MoreHorizontalIcon,
  PackageIcon,
  PencilIcon,
  ShieldAlertIcon,
  SparklesIcon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  Badge, Button, Card, CardContent, Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger, HoverCard, HoverCardContent, HoverCardTrigger,
  Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Separator,
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Table, TableBody, TableCell,
  TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger, Textarea, cn
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bridge'
import type { MessageKey } from '../../i18n'
import { agentExecutionNavigation, knowledgeEvidenceNavigation } from '../../navigation'
import type { StepWorkspaceProps } from '../../shared/contracts'
import { actionSucceeded, requestAllTable, requestItem, uniqueKey, uuidKey } from '../../shared/data'
import { useRemoteTable } from '../../shared/use-remote-table'
import { StepWorkspaceShell } from '../../step-shell/StepWorkspaceShell'
import { TechnicalNoticeBomReviewProgress, TechnicalNoticeBomReviewStage } from './TechnicalNoticeBomReviewStage'
import { TechnicalNoticeReviewTree } from './TechnicalNoticeReviewTree'
import {
  noticePreparationFailureFromAction,
  noticePreparationFailureFromNode,
  type NoticePreparationFailure
} from './notice-preparation-state'

type ClauseDraft = {
  operationType: string
  targetMaterial: string
  targetRole: string
  parentMaterial: string
  replacementNumber: string
  replacementName: string
  featureKey: string
  newValue: string
  quantity: string
  unit: string
  rawText: string
}

export function TechnicalNoticeInterpretationWorkspace(props: StepWorkspaceProps) {
  const { i18n } = props
  const composite = props.nodeKey === 'technical-notice-bom-review'
  const runtimePreparationFailure = noticePreparationFailureFromNode(props.flow.nodes.find((node) => node.id === props.nodeKey))
  const agentExecutions = useRemoteTable('agent_executions', props.caseId, 10, { nodeKey: props.nodeKey })
  const revision = numberValue(props.overview['revision'])
  const routeRevision = numberValue(objectValue(props.overview['flow'])?.['routeRevision'])
  const [interpretation, setInterpretation] = React.useState<JsonObject>()
  const [features, setFeatures] = React.useState<JsonObject[]>([])
  const [clauses, setClauses] = React.useState<JsonObject[]>([])
  const [diagnostics, setDiagnostics] = React.useState<JsonObject[]>([])
  const [reviewTree, setReviewTree] = React.useState<JsonObject>()
  const [pbomMatch, setPbomMatch] = React.useState<JsonObject>()
  const [bomChangePlan, setBomChangePlan] = React.useState<JsonObject>()
  const [planOperations, setPlanOperations] = React.useState<JsonObject[]>([])
  const [referenceResolutions, setReferenceResolutions] = React.useState<JsonObject[]>([])
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState('')
  const [actionPreparationFailure, setActionPreparationFailure] = React.useState<NoticePreparationFailure>()
  const [diagnosticsOpen, setDiagnosticsOpen] = React.useState(false)
  const [editingClause, setEditingClause] = React.useState<JsonObject>()
  const [draft, setDraft] = React.useState<ClauseDraft>(emptyClauseDraft())
  const [confirmPlanOpen, setConfirmPlanOpen] = React.useState(false)
  const [compositeTab, setCompositeTab] = React.useState('bom_changes')
  const stageRef = React.useRef<HTMLDivElement>(null)
  const ensureAttemptRef = React.useRef('')

  React.useEffect(() => { setActionPreparationFailure(undefined) }, [props.caseId])

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const [current, nextMatch, nextPlan] = await Promise.all([
        requestItem('technical_notice_interpretation', props.caseId),
        composite ? requestItem('pbom_match', props.caseId) : Promise.resolve(undefined),
        composite ? requestItem('bom_change_plan', props.caseId) : Promise.resolve(undefined)
      ])
      const operationPage = composite && nextPlan
        ? await requestAllTable('bom_change_operations', props.caseId, {})
        : { items: [] }
      const resolutionPage = composite && nextPlan
        ? await requestAllTable('notice_reference_resolutions', props.caseId, {})
        : { items: [] }
      setInterpretation(current)
      setPbomMatch(nextMatch)
      setBomChangePlan(nextPlan)
      setPlanOperations(operationPage.items)
      setReferenceResolutions(resolutionPage.items)
      const targetId = interpretationTargetId(current)
      if (!targetId) {
        setFeatures([]); setClauses([]); setDiagnostics([]); setReviewTree(undefined)
        return
      }
      const [featurePage, clausePage, diagnosticsPage, reviewTreeProjection] = await Promise.all([
        requestAllTable('technical_notice_items', props.caseId, { targetId, kind: 'features' }),
        requestAllTable('technical_notice_items', props.caseId, { targetId, kind: 'clauses' }),
        requestAllTable('technical_notice_items', props.caseId, { targetId, kind: 'diagnostics' }),
        requestItem('technical_notice_review_tree', props.caseId)
      ])
      setFeatures(featurePage.items); setClauses(clausePage.items); setDiagnostics(diagnosticsPage.items)
      setReviewTree(reviewTreeProjection)
    } finally { setLoading(false) }
  }, [composite, props.caseId])

  React.useEffect(() => { void load() }, [load, revision])

  const activate = async () => {
    setBusy('activate')
    try {
      const result = await remoteBridge.executeAction('activate_notice_interpretation', {
        caseId: props.caseId, expectedCaseRevision: revision, operationId: uniqueKey('notice-activate')
      })
      if (!actionSucceeded(result)) throw new Error('activate_notice_interpretation')
      await props.onRefreshOverview(); await load()
    } catch { remoteBridge.notify('error', i18n.t('notice.activateFailed')) } finally { setBusy('') }
  }

  const runAgent = async () => {
    const targetId = interpretationTargetId(interpretation)
    if (!targetId) return
    setBusy('agent')
    try {
      const result = await remoteBridge.executeAction('run_flow_node_agent', {
        caseId: props.caseId, nodeKey: props.nodeKey, expectedCaseRevision: revision,
        flowRouteRevision: routeRevision, operationId: uuidKey(), artifactIds: [targetId],
        userGuidance: i18n.t('notice.agentGuidance')
      })
      if (!actionSucceeded(result)) throw new Error('run_flow_node_agent')
      remoteBridge.notify('success', i18n.t('notice.agentStarted'))
      await Promise.all([props.onRefreshOverview(), agentExecutions.refresh()])
    } catch { remoteBridge.notify('error', i18n.t('notice.agentFailed')) } finally { setBusy('') }
  }

  const openAgentExecution = async (execution: JsonObject) => {
    try {
      const navigation = agentExecutionNavigation(execution)
      const result = await remoteBridge.invokeClientCommand(navigation.commandKey, navigation.payload)
      if (result['success'] === false) throw new Error(stringValue(result['message']))
    } catch { remoteBridge.notify('error', i18n.t('agentExecution.openFailed')) }
  }

  const reviewClause = async (item: JsonObject, correctedItem?: JsonObject) => {
    const targetId = interpretationTargetId(interpretation)
    if (!targetId) return
    const itemId = stringValue(item['id'])
    setBusy(`review:${itemId}`)
    try {
      const result = await remoteBridge.executeAction('review_notice_interpretation_item', {
        caseId: props.caseId, targetId, itemId,
        expectedRevision: numberValue(interpretation?.['revision']),
        expectedItemRevision: numberValue(item['revision']), operationId: uuidKey(),
        decision: 'accepted', ...(correctedItem ? { correctedItem } : {})
      })
      if (!actionSucceeded(result)) throw new Error('review_notice_interpretation_item')
      remoteBridge.notify('success', correctedItem ? i18n.t('notice.corrected') : i18n.t('notice.accepted'))
      setEditingClause(undefined)
      await load(); await props.onRefreshOverview()
    } catch { remoteBridge.notify('error', i18n.t('notice.reviewFailed')) } finally { setBusy('') }
  }

  const batchReviewClauses = async (items: JsonObject[]) => {
    const targetId = interpretationTargetId(interpretation)
    if (!targetId || !items.length) return
    setBusy('batch-review')
    let expectedRevision = numberValue(interpretation?.['revision'])
    try {
      for (const item of items) {
        const result = await remoteBridge.executeAction('review_notice_interpretation_item', {
          caseId: props.caseId, targetId, itemId: stringValue(item['id']), expectedRevision,
          expectedItemRevision: numberValue(item['revision']), operationId: uuidKey(), decision: 'accepted'
        })
        if (!actionSucceeded(result)) throw new Error('review_notice_interpretation_item')
        const receipt = objectValue(objectValue(result['data'])?.['receipt'])
        expectedRevision = numberValue(receipt?.['revision']) || expectedRevision + 1
      }
      remoteBridge.notify('success', i18n.t('notice.tree.batchAccepted', { count: items.length }))
      await load(); await props.onRefreshOverview()
    } catch { remoteBridge.notify('error', i18n.t('notice.reviewFailed')) } finally { setBusy('') }
  }

  const confirm = async () => {
    const targetId = interpretationTargetId(interpretation)
    if (!targetId) return
    setBusy('confirm')
    try {
      const result = await remoteBridge.executeAction('confirm_notice_interpretation', {
        caseId: props.caseId, targetId, expectedRevision: numberValue(interpretation?.['revision']),
        expectedCaseRevision: revision, operationId: uniqueKey('notice-confirm'), reason: i18n.t('notice.confirmReason')
      })
      if (!actionSucceeded(result)) throw new Error('confirm_notice_interpretation')
      await props.onRefreshOverview(); await load()
      if (!composite) props.onNavigate('pbom-selection')
    } catch { remoteBridge.notify('error', i18n.t('notice.confirmFailed')) } finally { setBusy('') }
  }

  const ensureBomReview = React.useCallback(async (mode: 'ensure' | 'retry' | 'reparse' = 'ensure') => {
    setBusy(mode === 'ensure' ? 'ensure' : mode)
    let dispatchAccepted = false
    try {
      const actionKey = mode === 'ensure' ? 'ensure_notice_change_review' : mode === 'retry' ? 'retry_notice_change_review' : 'reparse_notice_change_review'
      const result = await remoteBridge.executeAction(actionKey, {
        caseId: props.caseId,
        expectedCaseRevision: revision,
        flowRouteRevision: routeRevision,
        ...(mode === 'ensure' ? {} : { retryToken: uuidKey() })
      })
      const preparationFailure = noticePreparationFailureFromAction(result)
      if (preparationFailure) {
        setActionPreparationFailure(preparationFailure)
        remoteBridge.notify('error', i18n.t('notice.composite.preparationDispatchFailed', { reason: preparationFailure.code }))
        await Promise.all([props.onRefreshOverview(), agentExecutions.refresh()]); await load()
        return
      }
      if (!actionSucceeded(result)) throw new Error(actionKey)
      dispatchAccepted = true
      setActionPreparationFailure(undefined)
      if (mode !== 'ensure') remoteBridge.notify('success', i18n.t(mode === 'reparse' ? 'notice.composite.reparseStarted' : 'notice.agentStarted'))
      await Promise.all([props.onRefreshOverview(), agentExecutions.refresh()]); await load()
    } catch {
      if (!dispatchAccepted) setActionPreparationFailure({ code: 'preparation_action_failed', state: 'blocked' })
      remoteBridge.notify('error', i18n.t('workspace.actionFailed'))
    } finally { setBusy('') }
  }, [agentExecutions, i18n, load, props, revision, routeRevision])

  React.useEffect(() => {
    if (props.readOnly || !composite || bomChangePlan || loading || runtimePreparationFailure) return
    const signature = `${props.caseId}:${revision}:${routeRevision}`
    if (ensureAttemptRef.current === signature) return
    ensureAttemptRef.current = signature
    void ensureBomReview('ensure')
  }, [bomChangePlan, composite, ensureBomReview, loading, props.caseId, revision, routeRevision, runtimePreparationFailure])

  const confirmBomChangePlan = async () => {
    if (!bomChangePlan) return
    setBusy('confirm-plan')
    try {
      const result = await remoteBridge.executeAction('plan_confirm', {
        caseId: props.caseId,
        planId: stringValue(bomChangePlan['id']),
        expectedPlanRevision: numberValue(bomChangePlan['revision']),
        expectedCaseRevision: revision,
        operationId: uniqueKey('notice-plan-confirm'),
        reason: i18n.t('notice.composite.planConfirmReason')
      })
      if (!actionSucceeded(result)) throw new Error('plan_confirm')
      remoteBridge.notify('success', i18n.t('notice.composite.planConfirmed'))
      await props.onRefreshOverview(); await load()
    } catch { remoteBridge.notify('error', i18n.t('workspace.actionFailed')) } finally { setBusy('') }
  }

  const updateBomChangePlan = async (conflict: JsonObject, resolution?: { targetNodeKey?: string; formalMaterialNo?: string; markNewMaterial?: boolean }) => {
    if (!bomChangePlan) return
    setBusy(`plan-update:${stringValue(conflict['conflictKey'])}`)
    try {
      const result = await remoteBridge.executeAction('plan_update', {
        caseId: props.caseId,
        planId: stringValue(bomChangePlan['id']),
        expectedPlanRevision: numberValue(bomChangePlan['revision']),
        expectedCaseRevision: revision,
        operationId: uniqueKey('notice-plan-update'),
        ...(resolution?.targetNodeKey ? { command: stringValue(conflict['code']).startsWith('destination_parent') ? 'select_destination_parent' : 'select_source_node', conflictKey: stringValue(conflict['conflictKey']), targetNodeKey: resolution.targetNodeKey }
          : resolution?.formalMaterialNo ? { command: 'select_replacement_material', conflictKey: stringValue(conflict['conflictKey']), formalMaterialNo: resolution.formalMaterialNo }
            : resolution?.markNewMaterial ? { command: 'mark_new_material_required', conflictKey: stringValue(conflict['conflictKey']) }
              : { command: 'exclude_operation', conflictKey: stringValue(conflict['conflictKey']) }),
        reason: resolution ? i18n.t('notice.composite.resolveConflictReason') : i18n.t('notice.composite.excludeConflictReason')
      })
      if (!actionSucceeded(result)) throw new Error('plan_update')
      await props.onRefreshOverview(); await load()
    } catch { remoteBridge.notify('error', i18n.t('workspace.actionFailed')) } finally { setBusy('') }
  }

  const openEditor = (item: JsonObject) => {
    setEditingClause(item)
    setDraft(clauseDraft(item))
  }

  const status = stringValue(interpretation?.['status']) || 'not_started'
  const counts = objectValue(interpretation?.['counts'])
  const blockers = objectArray(interpretation?.['blockers'])
  const contracts = features.filter((item) => stringValue(item['kind']) === 'contract_feature')
  const extractedByKey = new Map(features
    .filter((item) => stringValue(item['kind']) === 'feature')
    .map((item) => [stringValue(payloadValue(item)?.['featureKey']), item] as const))
  const featureRows = contracts.map((contract) => ({ contract, extracted: extractedByKey.get(stringValue(objectValue(contract['payload'])?.['featureKey'])) }))
  const orphanFeatures = features.filter((item) => stringValue(item['kind']) === 'feature' && !contracts.some((contract) => stringValue(objectValue(contract['payload'])?.['featureKey']) === stringValue(payloadValue(item)?.['featureKey'])))
  const recognizedCount = Math.max(numberValue(counts?.['features']), featureRows.filter((row) => row.extracted).length + orphanFeatures.length)
  const dynamicFeatureCount = Math.max(numberValue(counts?.['dynamicFeatures']), contracts.length)
  const changeClauses = clauses.filter((item) => stringValue(item['kind']) === 'clause')
  const pendingChanges = changeClauses.filter((item) => stringValue(item['reviewStatus']) !== 'accepted').length
  const blockerCount = Math.max(numberValue(counts?.['blockers']), blockers.length)
  const canConfirm = status === 'review_ready' && pendingChanges === 0 && blockerCount === 0
  const pbomRun = objectValue(pbomMatch?.['run'])
  const pbomSelection = objectValue(pbomMatch?.['selection'])
  const latestAgentExecutionStatus = stringValue(agentExecutions.items[0]?.['status'])
  const agentExecutionTerminal = ['succeeded', 'failed', 'interrupted'].includes(latestAgentExecutionStatus)
  const agentExecutionRunning = Boolean(latestAgentExecutionStatus) && !agentExecutionTerminal
  const preparationFailure = actionPreparationFailure ?? runtimePreparationFailure
  const dispatchPreparationBlocked = composite && !bomChangePlan && Boolean(preparationFailure)
  const extractionBlocked = composite && !bomChangePlan && blockerCount > 0 && !agentExecutionRunning
  const agentExecutionFailed = composite && !bomChangePlan && ['failed', 'interrupted'].includes(latestAgentExecutionStatus)
  const pbomPreparationBlocked = composite && !bomChangePlan && Boolean(pbomRun && !pbomSelection)
  const preparationBlocked = dispatchPreparationBlocked || extractionBlocked || agentExecutionFailed || pbomPreparationBlocked
  const planStatus = stringValue(bomChangePlan?.['status']) || 'not_started'
  const planConflictCount = numberValue(bomChangePlan?.['conflictCount'])
  const planPendingReviewCount = planOperations.filter((operation) => !['auto_validated', 'accepted'].includes(stringValue(operation['reviewStatus']))).length
  const noEffectiveChange = planStatus === 'no_effective_change'
  const compositeCompleted = composite && ['confirmed', 'materialized', 'no_effective_change'].includes(planStatus)
  const workspaceStatus = composite
    ? compositeCompleted ? 'confirmed' : planConflictCount || preparationBlocked ? 'blocked' : 'review_ready'
    : status
  const workspaceVersion = composite
    ? `TNI R${numberValue(interpretation?.['revision'])} · BCP R${numberValue(bomChangePlan?.['revision'])}`
    : `R${numberValue(interpretation?.['revision'])}`

  const compositePrimaryAction = composite ? (() => {
    if (!bomChangePlan && dispatchPreparationBlocked) return <Button size="sm" onClick={() => void ensureBomReview('retry')} disabled={busy !== ''}><Icon icon={BotIcon} className="size-4" />{i18n.t('notice.composite.retryPrepare')}</Button>
    if (!bomChangePlan && extractionBlocked) return <Button size="sm" onClick={() => void ensureBomReview('reparse')} disabled={busy !== ''}><Icon icon={FileSearchCornerIcon} className="size-4" />{i18n.t('notice.composite.reparse')}</Button>
    if (!bomChangePlan && pbomPreparationBlocked) return <Button size="sm" onClick={() => void ensureBomReview('reparse')} disabled={busy !== ''}><Icon icon={FileSearchCornerIcon} className="size-4" />{i18n.t('notice.composite.reparse')}</Button>
    if (!bomChangePlan && agentExecutionFailed) return <Button size="sm" onClick={() => void ensureBomReview('retry')} disabled={busy !== ''}><Icon icon={BotIcon} className="size-4" />{i18n.t('notice.composite.retryPrepare')}</Button>
    if (!bomChangePlan) return <Button size="sm" variant="outline" disabled><Icon icon={Loading02Icon} className="size-4 animate-spin" />{i18n.t('notice.composite.preparationRunningBadge')}</Button>
    if (!compositeCompleted && bomChangePlan) return <Button size="sm" onClick={() => planPendingReviewCount || planConflictCount ? stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) : setConfirmPlanOpen(true)} disabled={planStatus !== 'review_ready' || busy !== ''}><Icon icon={CheckmarkCircle02Icon} className="size-4" />{i18n.t(planPendingReviewCount || planConflictCount ? 'notice.composite.reviewPlan' : 'notice.composite.confirmPlan')}</Button>
    if (noEffectiveChange) return <Button size="sm" variant="outline" onClick={props.onBack}>{i18n.t('notice.composite.returnToFlow')}</Button>
    return <Button size="sm" onClick={() => props.onNavigate('technical-bom')}><Icon icon={ArrowRight02Icon} className="size-4" />{i18n.t('notice.composite.openTechnicalBom')}</Button>
  })() : null

  return <StepWorkspaceShell
    studio compact title={composite ? i18n.t('notice.composite.title') : i18n.t('notice.title')} subtitle={composite ? i18n.t('notice.composite.subtitle') : i18n.t('notice.subtitle')}
    titleIcon={<Icon icon={FileTextIcon} className="size-4" />}
    titleBadge={(composite ? compositeCompleted : status === 'confirmed')
      ? <Badge variant="outline" className="border-emerald-500/35 bg-emerald-500/10 text-emerald-700">{i18n.t('notice.confirmed')}</Badge>
      : composite && dispatchPreparationBlocked
        ? <Badge variant="outline" className="border-destructive/40 text-destructive"><Icon icon={AlertCircleIcon} className="size-3" />{i18n.t('notice.composite.preparationUnavailableBadge')}</Badge>
        : composite && extractionBlocked
        ? <Badge variant="outline" className="border-destructive/40 text-destructive"><Icon icon={AlertCircleIcon} className="size-3" />{i18n.t('notice.composite.extractionBlockedBadge')}</Badge>
        : composite && preparationBlocked
          ? <Badge variant="outline" className="border-destructive/40 text-destructive"><Icon icon={AlertCircleIcon} className="size-3" />{i18n.t('notice.composite.preparationBlockedBadge')}</Badge>
          : composite && !bomChangePlan
            ? <Badge variant="outline"><Icon icon={Loading02Icon} className="size-3 animate-spin" />{i18n.t('notice.composite.preparationRunningBadge')}</Badge>
        : <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-700"><Icon icon={AlertCircleIcon} className="size-3" />{i18n.t('notice.awaitingHuman')}</Badge>}
    role={i18n.t('notice.role')} status={workspaceStatus} version={workspaceVersion}
    overview={props.overview} i18n={i18n} readOnly={props.readOnly} onBack={props.onBack} refreshing={loading || agentExecutions.loading} onRefresh={() => { void load(); void agentExecutions.refresh() }}
    refreshIconOnly summaryMode="full" summaryChrome="plain"
    summary={<ReviewSummary
      recognized={recognizedCount}
      total={dynamicFeatureCount}
      changes={changeClauses.length}
      blockers={blockerCount}
      autoValidated={composite ? numberValue(bomChangePlan?.['autoValidatedOperationCount']) : undefined}
      pending={composite ? planConflictCount + planPendingReviewCount : undefined}
      nonBom={composite ? clauses.filter((item) => stringValue(item['kind']) === 'non_bom').length : undefined}
      i18n={i18n}
      progress={composite ? <TechnicalNoticeBomReviewProgress interpretationStatus={status} blockerCount={blockerCount} match={pbomMatch} plan={bomChangePlan} i18n={i18n} /> : undefined}
    />}
    actions={<>
      <NoticeExecutionHistory executions={agentExecutions.items} i18n={i18n} onOpen={(execution) => void openAgentExecution(execution)} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button type="button" variant="outline" size="icon-sm" aria-label={i18n.t('notice.moreActions')}><Icon icon={MoreHorizontalIcon} className="size-4" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!interpretation && !composite ? <DropdownMenuItem disabled={busy !== ''} onSelect={() => void activate()}><Icon icon={FileSearchCornerIcon} className="size-4" />{i18n.t('notice.activate')}</DropdownMenuItem> : null}
          {interpretation && status !== 'confirmed' && !composite ? <DropdownMenuItem disabled={busy !== ''} onSelect={() => void runAgent()}><Icon icon={BotIcon} className="size-4" />{i18n.t('notice.runAgent')}</DropdownMenuItem> : null}
          {composite ? <DropdownMenuItem disabled={busy !== ''} onSelect={() => void ensureBomReview('retry')}><Icon icon={BotIcon} className="size-4" />{i18n.t('notice.composite.retryPrepare')}</DropdownMenuItem> : null}
          {composite ? <DropdownMenuItem disabled={busy !== '' || compositeCompleted} onSelect={() => void ensureBomReview('reparse')}><Icon icon={FileSearchCornerIcon} className="size-4" />{i18n.t('notice.composite.reparse')}</DropdownMenuItem> : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDiagnosticsOpen(true)}><Icon icon={ShieldAlertIcon} className="size-4" />{i18n.t('notice.openDiagnostics')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {composite ? compositePrimaryAction : status !== 'confirmed' ? <Button size="sm" onClick={() => void confirm()} disabled={!canConfirm || busy !== ''} title={!canConfirm ? i18n.t('notice.confirmDisabled') : undefined}>
        {busy === 'confirm' ? <Icon icon={Loading02Icon} className="size-4 animate-spin" /> : <Icon icon={CheckmarkCircle02Icon} className="size-4" />}{i18n.t('notice.confirmContinue')}
      </Button> : null}
    </>}
  >
    {dispatchPreparationBlocked && preparationFailure
      ? <PreparationFailureState failure={preparationFailure} i18n={i18n} busy={busy !== ''} onRetry={() => void ensureBomReview('retry')} />
      : loading && !interpretation ? <div className="grid h-72 place-items-center"><Icon icon={Loading02Icon} className="size-6 animate-spin" /></div>
      : !interpretation ? composite
        ? <AutomaticEmptyState i18n={i18n} />
        : <EmptyState i18n={i18n} onActivate={() => void activate()} busy={busy !== ''} />
        : <div className={cn('min-w-0', !composite && 'overflow-hidden rounded-lg border bg-background shadow-sm')}>
          {composite ? <Tabs value={compositeTab} onValueChange={setCompositeTab}><div className="border-b px-1 pb-2"><TabsList><TabsTrigger value="bom_changes">{i18n.t('notice.composite.bomChangesTab')}</TabsTrigger><TabsTrigger value="non_bom">{i18n.t('notice.composite.nonBomTab')} <Badge variant="secondary">{clauses.filter((item) => stringValue(item['kind']) === 'non_bom').length}</Badge></TabsTrigger><TabsTrigger value="audit">{i18n.t('notice.composite.auditTab')}</TabsTrigger></TabsList></div><TabsContent value="bom_changes" className="m-0"><div ref={stageRef}><TechnicalNoticeBomReviewStage
            interpretationStatus={status}
            blockers={blockers}
            blockerCount={blockerCount}
            match={pbomMatch}
            plan={bomChangePlan}
            operations={planOperations}
            clauses={clauses}
            referenceResolutions={referenceResolutions}
            reviewTree={reviewTree}
            busy={busy}
            i18n={i18n}
            onOpenNonBom={() => setCompositeTab('non_bom')}
            onConfirmPlan={() => { if (!props.readOnly) setConfirmPlanOpen(true) }}
            onResolveConflict={(conflict, targetNodeKey) => { if (!props.readOnly) void updateBomChangePlan(conflict, { targetNodeKey }) }}
            onSelectMaterial={(conflict, formalMaterialNo) => { if (!props.readOnly) void updateBomChangePlan(conflict, { formalMaterialNo }) }}
            onMarkNewMaterial={(conflict) => { if (!props.readOnly) void updateBomChangePlan(conflict, { markNewMaterial: true }) }}
            onExcludeConflict={(conflict) => { if (!props.readOnly) void updateBomChangePlan(conflict) }}
          /></div><TechnicalNoticeReviewTree
            projection={reviewTree} busy={busy} i18n={i18n}
            embedded
            pbomSelectionIntegrated
            reviewActionsEnabled={false}
            onAccept={(item) => void reviewClause(item)}
            onBatchAccept={(items) => void batchReviewClauses(items)}
            onEdit={openEditor}
            onOpenDiagnostics={() => setDiagnosticsOpen(true)}
            onNavigateToPbomSelection={() => stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          /></TabsContent><TabsContent value="non_bom" className="m-0 p-4"><div className="divide-y rounded-lg border">{clauses.filter((item) => stringValue(item['kind']) === 'non_bom').map((item) => <div key={stringValue(item['id'])} className="grid gap-2 p-3 md:grid-cols-[160px_minmax(0,1fr)_80px]"><Badge variant="outline" className="w-fit">{stringValue(payloadValue(item)?.['category'])}</Badge><div><p className="text-sm">{stringValue(payloadValue(item)?.['rawText'])}</p><p className="mt-1 text-xs text-muted-foreground">{stringValue(payloadValue(item)?.['disposition'])}</p></div><EvidenceHover item={item} i18n={i18n}/></div>)}{!clauses.some((item) => stringValue(item['kind']) === 'non_bom') ? <p className="p-8 text-center text-sm text-muted-foreground">{i18n.t('notice.none')}</p> : null}</div></TabsContent><TabsContent value="audit" className="m-0 p-4"><div className="grid gap-3 md:grid-cols-2"><DiagnosticGroup title={i18n.t('notice.parserDiagnostics')} items={diagnostics.map((item) => ({ title: stringValue(item['itemKey']) || stringValue(item['code']), detail: stringValue(objectValue(item['payload'])?.['message']) || stringValue(item['message']) }))} empty={i18n.t('notice.none')}/><DiagnosticGroup title={i18n.t('notice.composite.referenceAudit')} items={referenceResolutions.map((item) => ({ title: `${stringValue(item['clauseId'])} · ${stringValue(item['referenceRole'])}`, detail: `${stringValue(item['status'])} · ${stringValue(item['matchMethod']) || '—'} · ${stringValue(item['selectedNodeKey']) || stringValue(item['selectedMaterialNo']) || '—'}` }))} empty={i18n.t('notice.none')}/></div></TabsContent></Tabs> : <TechnicalNoticeReviewTree
            projection={reviewTree} busy={busy} i18n={i18n} embedded reviewActionsEnabled={!props.readOnly}
            onAccept={(item) => void reviewClause(item)} onBatchAccept={(items) => void batchReviewClauses(items)} onEdit={openEditor}
            onOpenDiagnostics={() => setDiagnosticsOpen(true)} onNavigateToPbomSelection={() => props.onNavigate('pbom-selection')}
          />}
        </div>}

    <ClauseEditor open={Boolean(editingClause)} draft={draft} busy={busy !== ''} i18n={i18n} onOpenChange={(open) => !open && setEditingClause(undefined)} onChange={setDraft} onSave={() => editingClause && void reviewClause(editingClause, correctedClause(editingClause, draft))} />
    <DiagnosticsSheet open={diagnosticsOpen} onOpenChange={setDiagnosticsOpen} diagnostics={diagnostics.length ? diagnostics : blockers} missing={featureRows.filter((row) => !row.extracted)} nonBom={clauses.filter((item) => stringValue(item['kind']) === 'non_bom')} i18n={i18n} />
    <AlertDialog open={confirmPlanOpen} onOpenChange={setConfirmPlanOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t('notice.composite.confirmDialogTitle')}</AlertDialogTitle><AlertDialogDescription>{i18n.t('notice.composite.confirmDialogDescription')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{i18n.t('actions.cancel')}</AlertDialogCancel><AlertDialogAction onClick={() => { setConfirmPlanOpen(false); void confirmBomChangePlan() }}>{i18n.t('notice.composite.confirmPlan')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </StepWorkspaceShell>
}

function NoticeExecutionHistory({ executions, i18n, onOpen }: {
  executions: JsonObject[]
  i18n: StepWorkspaceProps['i18n']
  onOpen: (execution: JsonObject) => void
}) {
  const chronological = [...executions].slice(0, 10).reverse()
  if (!chronological.length) return null
  return <div className="flex h-8 items-center gap-1 rounded-md border bg-background px-2" role="list" aria-label={i18n.t('notice.executionHistory')} data-testid="notice-agent-executions">
    <Icon icon={BotIcon} className="mr-0.5 size-3.5 text-muted-foreground" aria-hidden="true" />
    {chronological.map((execution, index) => {
      const status = normalizedExecutionStatus(stringValue(execution['status']))
      const conversationId = stringValue(execution['conversationId'])
      const assistant = stringValue(execution['executorAssistantTitle']) || stringValue(execution['assistantTitle']) || i18n.t('agentExecution.unknownAssistant')
      const agent = stringValue(execution['agentKey']) || stringValue(execution['executorAgentKey']) || '—'
      const startedAt = executionTime(stringValue(execution['startedAt']), i18n)
      const updatedAt = executionTime(stringValue(execution['completedAt']) || stringValue(execution['updatedAt']), i18n)
      const sequence = index + 1
      return <HoverCard key={stringValue(execution['id']) || `${sequence}-${startedAt}`} openDelay={120} closeDelay={80}>
        <HoverCardTrigger asChild><Button type="button" size="icon-sm" variant="ghost" className="size-4 rounded-full p-0" aria-disabled={!conversationId} onClick={() => conversationId && onOpen(execution)} aria-label={`${i18n.t('notice.executionSequence', { sequence })} · ${executionStatusLabel(status, i18n)}`}>
          <span className={cn('agent-execution-dot', `agent-execution-dot-${status}`, status === 'running' && 'animate-pulse')} aria-hidden="true" />
        </Button></HoverCardTrigger>
        <HoverCardContent align="end" side="bottom" className="w-80 space-y-2 p-3 text-xs">
          <div className="flex items-center justify-between gap-3"><p className="font-medium">{i18n.t('notice.executionSequence', { sequence })}</p><Badge variant="outline">{executionStatusLabel(status, i18n)}</Badge></div>
          <dl className="grid grid-cols-[90px_1fr] gap-x-3 gap-y-1.5"><dt className="text-muted-foreground">Assistant</dt><dd className="min-w-0 truncate font-medium">{assistant}</dd><dt className="text-muted-foreground">{i18n.t('agentExecution.hover.agent')}</dt><dd className="min-w-0 truncate font-medium">{agent}</dd><dt className="text-muted-foreground">{i18n.t('agentExecution.hover.started')}</dt><dd>{startedAt}</dd><dt className="text-muted-foreground">{i18n.t('agentExecution.hover.updated')}</dt><dd>{updatedAt}</dd></dl>
          {stringValue(execution['errorMessage']) ? <p className="line-clamp-3 text-destructive">{stringValue(execution['errorMessage'])}</p> : null}
          <p className="text-muted-foreground">{conversationId ? i18n.t('agentExecution.hover.openHint') : i18n.t('agentExecution.hover.noConversation')}</p>
        </HoverCardContent>
      </HoverCard>
    })}
  </div>
}

function normalizedExecutionStatus(status: string) {
  return ['queued', 'running', 'succeeded', 'failed', 'interrupted'].includes(status) ? status : 'unknown'
}

function executionStatusLabel(status: string, i18n: StepWorkspaceProps['i18n']) {
  return i18n.t(`agentExecution.status.${status}` as MessageKey)
}

function executionTime(value: string, i18n: StepWorkspaceProps['i18n']) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : i18n.formatDate(value, { dateStyle: 'short', timeStyle: 'short' })
}

function ReviewSummary({ recognized, total, changes, blockers, autoValidated, pending, nonBom, i18n, progress }: {
  recognized: number
  total: number
  changes: number
  blockers: number
  autoValidated?: number
  pending?: number
  nonBom?: number
  i18n: StepWorkspaceProps['i18n']
  progress?: React.ReactNode
}) {
  return <div className="flex min-h-8 w-full flex-wrap items-center gap-x-4 gap-y-1 px-1 text-sm text-muted-foreground">
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1">
      {autoValidated === undefined ? <><span>{i18n.t('notice.recognized')} <span className="font-medium text-primary underline decoration-dashed underline-offset-4">{recognized} / {total}</span> {i18n.t('notice.featureUnit')}</span><span aria-hidden>·</span><span>{i18n.t('notice.changeCount', { count: changes })}</span></> : <><span>{i18n.t('notice.composite.autoValidatedCount', { count: autoValidated })}</span><span aria-hidden>·</span><span>{i18n.t('notice.composite.pendingExceptionCount', { count: pending ?? 0 })}</span><span aria-hidden>·</span><span>{i18n.t('notice.composite.nonBomCount', { count: nonBom ?? 0 })}</span></>}
      <span aria-hidden>·</span><span className={blockers ? 'text-destructive' : ''}>{autoValidated === undefined
        ? blockers ? i18n.t('notice.blockerCount', { count: blockers }) : i18n.t('notice.noBlockers')
        : blockers ? i18n.t('notice.composite.extractionBlockerCount', { count: blockers }) : i18n.t('notice.composite.noExtractionBlockers')}</span>
    </div>
    {progress ? <div className="ml-auto min-w-0 max-w-full">{progress}</div> : null}
  </div>
}

function PendingChangesSection({ items, busy, i18n, onAccept, onEdit }: { items: JsonObject[]; busy: string; i18n: StepWorkspaceProps['i18n']; onAccept: (item: JsonObject) => void; onEdit: (item: JsonObject) => void }) {
  const pending = items.filter((item) => stringValue(item['reviewStatus']) !== 'accepted').length
  return <section aria-labelledby="pending-changes-title">
    <div className="flex items-center gap-2 px-5 pb-2 pt-5"><Icon icon={FileTextIcon} className="size-4" /><h2 id="pending-changes-title" className="font-semibold">{i18n.t('notice.pendingTitle')}</h2><Badge variant="secondary">{pending}</Badge></div>
    {items.length ? <div className="divide-y px-5">{items.map((item) => {
      const value = payloadValue(item)
      const accepted = stringValue(item['reviewStatus']) === 'accepted'
      const working = busy === `review:${stringValue(item['id'])}`
      return <div key={stringValue(item['id'])} className="grid gap-4 py-4 lg:grid-cols-[minmax(260px,1.1fr)_120px_minmax(180px,.8fr)_90px_190px] lg:items-center">
        <ChangeIdentity value={value} />
        <div><p className="text-xs text-muted-foreground">{i18n.t('notice.operation')}</p><p className="mt-1 text-sm font-medium">{operationLabel(stringValue(value?.['operationType']), i18n)}</p></div>
        <div><p className="text-xs text-muted-foreground">{i18n.t('notice.targetComponent')}</p><p className="mt-1 truncate text-sm font-medium" title={targetLabel(value)}>{targetLabel(value)}</p></div>
        <EvidenceHover item={item} i18n={i18n} />
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant={accepted ? 'outline' : 'secondary'} className={cn(!accepted && 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15')} disabled={accepted || working} onClick={() => onAccept(item)}>
            {working ? <Icon icon={Loading02Icon} className="size-4 animate-spin" /> : <Icon icon={Tick02Icon} className="size-4" />}{accepted ? i18n.t('notice.accepted') : i18n.t('notice.accept')}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={working} onClick={() => onEdit(item)}><Icon icon={PencilIcon} className="size-4" />{i18n.t('notice.correct')}</Button>
        </div>
      </div>
    })}</div> : <div className="mx-5 mb-5 rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{i18n.t('notice.noChanges')}</div>}
  </section>
}

function ChangeIdentity({ value }: { value?: JsonObject }) {
  const target = targetLabel(value)
  const replacement = replacementLabel(value)
  return <div className="flex min-w-0 items-center gap-3"><ComponentToken label={target} />{replacement ? <><Icon icon={ArrowRight02Icon} className="size-4 shrink-0 text-muted-foreground" /><ComponentToken label={replacement} accent /></> : null}</div>
}

function ComponentToken({ label, accent = false }: { label: string; accent?: boolean }) {
  return <div className="flex min-w-0 items-center gap-2"><span className={cn('grid size-10 shrink-0 place-items-center rounded-md border bg-muted/35', accent && 'border-emerald-500/40 bg-emerald-500/10')}><Icon icon={PackageIcon} className="size-5" /></span><span className="line-clamp-2 text-sm font-medium" title={label}>{label}</span></div>
}

function FeatureReviewTable({ rows, orphanFeatures, i18n }: { rows: Array<{ contract: JsonObject; extracted?: JsonObject }>; orphanFeatures: JsonObject[]; i18n: StepWorkspaceProps['i18n'] }) {
  const allRows = [...rows.filter((row) => row.extracted), ...orphanFeatures.map((extracted) => ({ contract: { payload: { featureKey: stringValue(payloadValue(extracted)?.['featureKey']), name: stringValue(payloadValue(extracted)?.['featureKey']) } } as JsonObject, extracted }))]
  return <section aria-labelledby="recognized-features-title">
    <div className="flex items-center gap-2 px-5 pb-2 pt-5"><Icon icon={FileCheckIcon} className="size-4" /><h2 id="recognized-features-title" className="font-semibold">{i18n.t('notice.featuresTitle')}</h2></div>
    <div className="overflow-x-auto px-5 pb-4"><Table>
      <TableHeader><TableRow><TableHead className="w-[24%]">{i18n.t('notice.attribute')}</TableHead><TableHead>{i18n.t('notice.recognizedValue')}</TableHead><TableHead className="w-24">{i18n.t('notice.evidence')}</TableHead><TableHead className="w-32">{i18n.t('notice.status')}</TableHead></TableRow></TableHeader>
      <TableBody>{allRows.map(({ contract, extracted }, index) => {
        const contractPayload = objectValue(contract['payload'])
        const value = payloadValue(extracted)
        return <TableRow key={`${stringValue(contractPayload?.['featureKey'])}-${index}`}><TableCell className="font-medium">{stringValue(contractPayload?.['name']) || stringValue(contractPayload?.['featureKey'])}</TableCell><TableCell>{displayValue(value?.['normalizedValue'], stringValue(value?.['unit']) || stringValue(contractPayload?.['unit']))}</TableCell><TableCell>{extracted ? <EvidenceHover item={extracted} i18n={i18n} iconOnly /> : '—'}</TableCell><TableCell><span className="inline-flex items-center gap-2 text-sm"><span className="size-2 rounded-full bg-emerald-500" />{i18n.t('notice.reviewed')}</span></TableCell></TableRow>
      })}</TableBody>
    </Table>{!allRows.length ? <div className="grid h-32 place-items-center text-sm text-muted-foreground">{i18n.t('notice.noFeatures')}</div> : null}</div>
  </section>
}

function EvidenceHover({ item, i18n, iconOnly = false }: { item: JsonObject; i18n: StepWorkspaceProps['i18n']; iconOnly?: boolean }) {
  const evidence = objectArray(item['evidence'])
  const count = numberValue(item['evidenceCount'])
  const first = evidence[0]
  const openSource = async () => {
    if (!first) return
    try {
      const navigation = knowledgeEvidenceNavigation(first)
      const result = await remoteBridge.invokeClientCommand(navigation.commandKey, navigation.payload)
      if (result['success'] === false) throw new Error(stringValue(result['message']))
    } catch { remoteBridge.notify('error', i18n.t('notice.openSourceFailed')) }
  }
  return <HoverCard openDelay={120} closeDelay={100}><HoverCardTrigger asChild><Button type="button" variant="ghost" size={iconOnly ? 'icon-sm' : 'sm'} className="text-muted-foreground" disabled={!count} aria-label={i18n.t('notice.evidenceCount', { count })}><Icon icon={FileSearchCornerIcon} className="size-4" />{iconOnly ? null : count}</Button></HoverCardTrigger><HoverCardContent align="end" side="top" className="w-[380px] space-y-3 p-4">
    {first ? <><div className="flex items-start gap-2"><Icon icon={FileTextIcon} className="mt-0.5 size-4 shrink-0" /><div className="min-w-0"><p className="truncate text-sm font-medium" title={stringValue(first['sourceName'])}>{stringValue(first['sourceName']) || i18n.t('notice.unknownSource')}</p><p className="mt-1 text-xs text-muted-foreground">{evidenceLocator(first, i18n)}</p></div></div><div><p className="text-xs text-muted-foreground">{i18n.t('notice.evidenceExcerpt')}</p><p className="mt-1 line-clamp-4 text-sm leading-6">“{stringValue(first['evidenceText'])}”</p></div><div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">{i18n.t('notice.confidence')}</span><Badge variant="secondary">{numberValue(first['confidence']) ? i18n.formatPercent(numberValue(first['confidence'])) : '—'}</Badge></div><div className="border-t pt-2"><Button type="button" variant="link" size="sm" className="h-auto px-0" disabled={!stringValue(first['knowledgebaseId']) || !stringValue(first['knowledgeDocumentId'])} onClick={() => void openSource()}>{i18n.t('notice.viewSource')}<Icon icon={ExternalLinkIcon} className="size-3.5" /></Button></div>{count > 1 ? <p className="text-xs text-muted-foreground">{i18n.t('notice.moreEvidence', { count: count - 1 })}</p> : null}</> : <p className="text-sm text-muted-foreground">{i18n.t('notice.evidenceUnavailable')}</p>}
  </HoverCardContent></HoverCard>
}

function ClauseEditor({ open, draft, busy, i18n, onOpenChange, onChange, onSave }: { open: boolean; draft: ClauseDraft; busy: boolean; i18n: StepWorkspaceProps['i18n']; onOpenChange: (open: boolean) => void; onChange: (value: ClauseDraft) => void; onSave: () => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="sm:max-w-2xl"><DialogHeader><DialogTitle>{i18n.t('notice.correctTitle')}</DialogTitle><DialogDescription>{i18n.t('notice.correctDescription')}</DialogDescription></DialogHeader><div className="grid max-h-[62vh] gap-4 overflow-y-auto py-1 sm:grid-cols-2">
    <Field label={i18n.t('notice.operation')}><Select value={draft.operationType} onValueChange={(value) => onChange({ ...draft, operationType: value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{OPERATION_TYPES.map((value) => <SelectItem key={value} value={value}>{operationLabel(value, i18n)}</SelectItem>)}</SelectContent></Select></Field>
    <Field label={i18n.t('notice.targetMaterial')}><Input value={draft.targetMaterial} onChange={(event) => onChange({ ...draft, targetMaterial: event.target.value })} /></Field>
    <Field label={i18n.t('notice.componentRole')}><Input value={draft.targetRole} onChange={(event) => onChange({ ...draft, targetRole: event.target.value })} /></Field>
    <Field label={i18n.t('notice.parentMaterial')}><Input value={draft.parentMaterial} onChange={(event) => onChange({ ...draft, parentMaterial: event.target.value })} /></Field>
    <Field label={i18n.t('notice.replacementNumber')}><Input value={draft.replacementNumber} onChange={(event) => onChange({ ...draft, replacementNumber: event.target.value })} /></Field>
    <Field label={i18n.t('notice.replacementName')}><Input value={draft.replacementName} onChange={(event) => onChange({ ...draft, replacementName: event.target.value })} /></Field>
    <Field label={i18n.t('notice.featureKey')}><Input value={draft.featureKey} onChange={(event) => onChange({ ...draft, featureKey: event.target.value })} /></Field>
    <Field label={i18n.t('notice.newValue')}><Input value={draft.newValue} onChange={(event) => onChange({ ...draft, newValue: event.target.value })} /></Field>
    <Field label={i18n.t('notice.quantity')}><Input type="number" min="0" value={draft.quantity} onChange={(event) => onChange({ ...draft, quantity: event.target.value })} /></Field>
    <Field label={i18n.t('notice.unit')}><Input value={draft.unit} onChange={(event) => onChange({ ...draft, unit: event.target.value })} /></Field>
    <div className="sm:col-span-2"><Field label={i18n.t('notice.rawClause')}><Textarea rows={4} value={draft.rawText} onChange={(event) => onChange({ ...draft, rawText: event.target.value })} /></Field></div>
  </div><DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>{i18n.t('actions.cancel')}</Button><Button disabled={busy || !draft.rawText.trim()} onClick={onSave}>{busy && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}{i18n.t('notice.saveCorrection')}</Button></DialogFooter></DialogContent></Dialog>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="space-y-2"><Label>{label}</Label>{children}</div> }

function DiagnosticsSheet({ open, onOpenChange, diagnostics, missing, nonBom, i18n }: { open: boolean; onOpenChange: (open: boolean) => void; diagnostics: JsonObject[]; missing: Array<{ contract: JsonObject; extracted?: JsonObject }>; nonBom: JsonObject[]; i18n: StepWorkspaceProps['i18n'] }) {
  return <Sheet open={open} onOpenChange={onOpenChange}><SheetContent className="w-full overflow-y-auto sm:max-w-xl"><SheetHeader><SheetTitle>{i18n.t('notice.diagnosticsTitle')}</SheetTitle><SheetDescription>{i18n.t('notice.diagnosticsDescription')}</SheetDescription></SheetHeader><div className="space-y-6 px-4 pb-6"><DiagnosticGroup title={i18n.t('notice.missingFeatures')} items={missing.map(({ contract }) => ({ title: stringValue(objectValue(contract['payload'])?.['name']) || stringValue(contract['itemKey']), detail: stringValue(objectValue(contract['payload'])?.['description']) }))} empty={i18n.t('notice.none')} /><DiagnosticGroup title={i18n.t('notice.parserDiagnostics')} items={diagnostics.map((item) => ({ title: stringValue(item['itemKey']) || stringValue(item['code']), detail: stringValue(objectValue(item['payload'])?.['message']) || stringValue(item['message']) }))} empty={i18n.t('notice.none')} /><DiagnosticGroup title={i18n.t('notice.nonBomClauses')} items={nonBom.map((item) => ({ title: stringValue(payloadValue(item)?.['category']), detail: stringValue(payloadValue(item)?.['rawText']) }))} empty={i18n.t('notice.none')} /></div></SheetContent></Sheet>
}

function DiagnosticGroup({ title, items, empty }: { title: string; items: Array<{ title: string; detail: string }>; empty: string }) {
  return <section><h3 className="mb-2 text-sm font-semibold">{title} <Badge variant="secondary">{items.length}</Badge></h3>{items.length ? <div className="divide-y rounded-lg border">{items.map((item, index) => <div key={`${item.title}-${index}`} className="p-3"><p className="text-sm font-medium">{item.title || '—'}</p>{item.detail ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.detail}</p> : null}</div>)}</div> : <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{empty}</div>}</section>
}

function EmptyState({ i18n, onActivate, busy }: { i18n: StepWorkspaceProps['i18n']; onActivate: () => void; busy: boolean }) {
  return <Card><CardContent className="grid min-h-64 place-items-center text-center"><div><Icon icon={FileSearchCornerIcon} className="mx-auto mb-3 size-8 text-muted-foreground" /><p className="font-medium">{i18n.t('notice.emptyTitle')}</p><p className="mt-1 max-w-lg text-sm text-muted-foreground">{i18n.t('notice.emptyDescription')}</p><Button className="mt-4" disabled={busy} onClick={onActivate}>{busy ? <Icon icon={Loading02Icon} className="size-4 animate-spin" /> : <Icon icon={SparklesIcon} className="size-4" />}{i18n.t('notice.activate')}</Button></div></CardContent></Card>
}

function AutomaticEmptyState({ i18n }: { i18n: StepWorkspaceProps['i18n'] }) {
  return <Card><CardContent className="grid min-h-64 place-items-center text-center"><div><Icon icon={Loading02Icon} className="mx-auto mb-3 size-8 animate-spin text-primary" /><p className="font-medium">{i18n.t('notice.composite.preparationPendingBadge')}</p><p className="mt-1 max-w-lg text-sm text-muted-foreground">{i18n.t('notice.composite.subtitle')}</p></div></CardContent></Card>
}

function PreparationFailureState({ failure, i18n, busy, onRetry }: {
  failure: NoticePreparationFailure
  i18n: StepWorkspaceProps['i18n']
  busy: boolean
  onRetry: () => void
}) {
  const bindingFailure = failure.code.startsWith('assistant_binding_') || failure.code === 'assistant_unpublished'
  return <Card className="border-destructive/40" data-testid="notice-preparation-blocked">
    <CardContent className="grid min-h-64 place-items-center text-center">
      <div className="max-w-xl">
        <Icon icon={AlertCircleIcon} className="mx-auto mb-3 size-8 text-destructive" aria-hidden="true" />
        <Badge variant="outline" className="mb-3 border-destructive/40 font-mono text-destructive">{failure.code}</Badge>
        <p className="font-medium">{i18n.t('notice.composite.preparationUnavailableTitle')}</p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {i18n.t(bindingFailure ? 'notice.composite.preparationBindingUnavailableDescription' : 'notice.composite.preparationUnavailableDescription', { reason: failure.code })}
        </p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{i18n.t('notice.composite.preparationRecoveryHint')}</p>
        <Button className="mt-4" disabled={busy} onClick={onRetry}>
          {busy ? <Icon icon={Loading02Icon} className="size-4 animate-spin" /> : <Icon icon={BotIcon} className="size-4" />}
          {i18n.t('notice.composite.retryPrepare')}
        </Button>
      </div>
    </CardContent>
  </Card>
}

const OPERATION_TYPES = ['add_component', 'remove_component', 'replace_component', 'update_quantity', 'update_component_attribute', 'update_root_attribute', 'move_component'] as const

function payloadValue(item?: JsonObject) { return objectValue(objectValue(item?.['payload'])?.['value']) }
function targetLabel(value?: JsonObject) { const reference = objectValue(value?.['sourceComponent']) ?? objectValue(value?.['destinationParent']); return stringValue(reference?.['materialNumber']) || stringValue(reference?.['componentRole']) || stringValue(reference?.['nodeType']) || '—' }
function replacementLabel(value?: JsonObject) { const replacement = objectValue(value?.['replacementMaterial']); return stringValue(replacement?.['materialName']) || stringValue(replacement?.['materialNumber']) }
function operationLabel(value: string, i18n: StepWorkspaceProps['i18n']) { const key = OPERATION_TYPES.includes(value as typeof OPERATION_TYPES[number]) ? value : 'replace_component'; return i18n.t(`notice.operation.${key}` as never) }
function displayValue(value: unknown, unit: string) { const text = value === undefined || value === null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value); return unit && text !== '—' ? `${text} ${unit}` : text }
function evidenceLocator(evidence: JsonObject, i18n: StepWorkspaceProps['i18n']) { if (numberValue(evidence['page'])) return i18n.t('notice.pageLocator', { page: numberValue(evidence['page']) }); if (stringValue(evidence['sheet'])) return i18n.t('notice.sheetLocator', { sheet: stringValue(evidence['sheet']) }); return i18n.t('notice.documentLocator') }
function emptyClauseDraft(): ClauseDraft { return { operationType: 'replace_component', targetMaterial: '', targetRole: '', parentMaterial: '', replacementNumber: '', replacementName: '', featureKey: '', newValue: '', quantity: '', unit: '', rawText: '' } }

function clauseDraft(item: JsonObject): ClauseDraft {
  const value = payloadValue(item)
  const source = objectValue(value?.['sourceComponent'])
  const destination = objectValue(value?.['destinationParent'])
  const replacement = objectValue(value?.['replacementMaterial'])
  return { operationType: stringValue(value?.['operationType']) || 'replace_component', targetMaterial: stringValue(source?.['materialNumber']), targetRole: stringValue(source?.['componentRole']) || stringValue(replacement?.['componentRole']), parentMaterial: stringValue(destination?.['materialNumber']) || stringValue(source?.['parentMaterialNumber']), replacementNumber: stringValue(replacement?.['materialNumber']), replacementName: stringValue(replacement?.['materialName']), featureKey: stringValue(value?.['featureKey']), newValue: value?.['newValue'] === undefined ? '' : String(value['newValue']), quantity: value?.['quantity'] === undefined ? '' : String(value['quantity']), unit: stringValue(value?.['unit']), rawText: stringValue(value?.['rawText']) }
}

function correctedClause(item: JsonObject, draft: ClauseDraft): JsonObject {
  const previous = payloadValue(item) ?? {}
  const previousSource = objectValue(previous['sourceComponent'])
  const previousDestination = objectValue(previous['destinationParent'])
  const previousReplacement = objectValue(previous['replacementMaterial'])
  const sourceComponent: JsonObject = {
    ...(draft.targetMaterial.trim() ? { materialNumber: draft.targetMaterial.trim() } : {}),
    ...(draft.targetRole.trim() ? { componentRole: draft.targetRole.trim() } : {}),
    ...(stringValue(previousSource?.['nodeType']) ? { nodeType: stringValue(previousSource?.['nodeType']) } : {}),
    ...(!['add_component', 'move_component'].includes(draft.operationType) && draft.parentMaterial.trim() ? { parentMaterialNumber: draft.parentMaterial.trim() } : {}),
    ...(stringValue(previousSource?.['parentComponentRole']) ? { parentComponentRole: stringValue(previousSource?.['parentComponentRole']) } : {})
  }
  const destinationParent: JsonObject = {
    ...(draft.parentMaterial.trim() ? { materialNumber: draft.parentMaterial.trim() } : {}),
    ...(stringValue(previousDestination?.['componentRole']) ? { componentRole: stringValue(previousDestination?.['componentRole']) } : {}),
    ...(stringValue(previousDestination?.['nodeType']) ? { nodeType: stringValue(previousDestination?.['nodeType']) } : {})
  }
  const replacementMaterial: JsonObject = {
    ...(draft.replacementNumber.trim() ? { materialNumber: draft.replacementNumber.trim() } : {}),
    ...(draft.replacementName.trim() ? { materialName: draft.replacementName.trim() } : {}),
    ...(draft.operationType === 'add_component' && draft.targetRole.trim() ? { componentRole: draft.targetRole.trim() } : {}),
    ...(stringValue(previousReplacement?.['materialClass']) ? { materialClass: stringValue(previousReplacement?.['materialClass']) } : {})
  }
  const needsSource = ['remove_component', 'replace_component', 'update_quantity', 'update_component_attribute', 'move_component'].includes(draft.operationType)
  const needsDestination = ['add_component', 'move_component'].includes(draft.operationType)
  const needsReplacement = ['add_component', 'replace_component'].includes(draft.operationType)
  const value: JsonObject = { ...(stringValue(previous['clauseId']) ? { clauseId: stringValue(previous['clauseId']) } : {}), rawText: draft.rawText.trim(), operationType: draft.operationType, ...(needsSource ? { sourceComponent } : {}), ...(needsDestination ? { destinationParent } : {}), ...(needsReplacement ? { replacementMaterial } : {}), ...(draft.featureKey.trim() ? { featureKey: draft.featureKey.trim() } : {}), ...(draft.newValue.trim() ? { newValue: draft.newValue.trim() } : {}), ...(draft.quantity.trim() ? { quantity: Number(draft.quantity) } : {}), ...(draft.unit.trim() ? { unit: draft.unit.trim() } : {}), ...(previous['oldValue'] !== undefined ? { oldValue: previous['oldValue'] } : {}), ...(previous['confidence'] !== undefined ? { confidence: previous['confidence'] } : {}) }
  return { kind: 'clause', value }
}

function interpretationTargetId(interpretation?: JsonObject) { return stringValue(interpretation?.['targetId']) }
