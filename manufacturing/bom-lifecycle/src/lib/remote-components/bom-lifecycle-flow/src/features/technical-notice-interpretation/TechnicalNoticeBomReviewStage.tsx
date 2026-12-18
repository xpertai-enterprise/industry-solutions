import * as React from 'react'
import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  GitCompareArrowsIcon,
  InfoIcon,
  Loading02Icon,
  ShieldCheckIcon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, HoverCard, HoverCardContent, HoverCardTrigger, cn } from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, stringValue, type JsonObject } from '../../bridge'
import type { StepWorkspaceProps } from '../../shared/contracts'

type CompositeStageProps = {
  interpretationStatus: string
  blockers: JsonObject[]
  blockerCount: number
  match?: JsonObject
  plan?: JsonObject
  operations: JsonObject[]
  clauses: JsonObject[]
  referenceResolutions: JsonObject[]
  reviewTree?: JsonObject
  busy: string
  i18n: StepWorkspaceProps['i18n']
  onConfirmPlan: () => void
  onOpenNonBom: () => void
  onResolveConflict: (conflict: JsonObject, targetNodeKey: string) => void
  onSelectMaterial: (conflict: JsonObject, materialNo: string) => void
  onMarkNewMaterial: (conflict: JsonObject) => void
  onExcludeConflict: (conflict: JsonObject) => void
}

type CompositeProgressProps = Pick<CompositeStageProps, 'interpretationStatus' | 'match' | 'plan' | 'i18n'>

type CompositeProgressWithBlockersProps = CompositeProgressProps & { blockerCount: number }

/** Renders the three checkpoints without adding an acknowledgement-only PBOM gate. */
export function TechnicalNoticeBomReviewProgress({ interpretationStatus, match, plan, blockerCount, i18n }: CompositeProgressWithBlockersProps) {
  const review = compositeReviewState(interpretationStatus, match, plan, blockerCount)
  const stages: Array<{
    index: string
    title: string
    detail: string
    state: 'pending' | 'active' | 'completed' | 'blocked'
    statusLabel: string
    hoverContent?: React.ReactNode
  }> = [
    {
      index: '1',
      title: i18n.t('notice.composite.pbom'),
      detail: review.selection
        ? i18n.t('notice.composite.pbomDone')
        : review.run && !review.selection ? i18n.t('notice.composite.pbomAutoBlocked') : i18n.t('notice.composite.pbomMatchPending'),
      state: review.selection ? 'completed' : review.run && !review.selection ? 'blocked' : 'active',
      statusLabel: i18n.t(review.selection
        ? 'notice.composite.stateCompleted'
        : review.run && !review.selection ? 'notice.composite.stateBlocked'
          : 'notice.composite.stateCurrent'),
      hoverContent: review.selection ? <ReferencePbomDetails match={match} i18n={i18n} /> : undefined
    },
    {
      index: '2',
      title: i18n.t('notice.composite.interpretation'),
      detail: review.extractionBlocked
        ? i18n.t('notice.composite.extractionBlockedDescription', { count: blockerCount })
        : review.interpretationReady ? i18n.t('notice.composite.interpretationDone') : i18n.t('notice.composite.interpretationPending'),
      state: review.extractionBlocked ? 'blocked' : review.interpretationReady ? 'completed' : review.selection ? 'active' : 'pending',
      statusLabel: i18n.t(review.extractionBlocked
        ? 'notice.composite.stateBlocked'
        : review.interpretationReady ? 'notice.composite.stateCompleted'
          : review.selection ? 'notice.composite.stateCurrent' : 'notice.composite.statePending')
    },
    {
      index: '3',
      title: i18n.t('notice.composite.plan'),
      detail: review.planDone
        ? i18n.t('notice.composite.planDone')
        : plan ? i18n.t('notice.composite.planReviewDetailed', {
            operations: numberValue(plan['operationCount']),
            pending: numberValue(plan['pendingReviewCount']),
            conflicts: review.conflictCount
          }) : i18n.t('notice.composite.planPending'),
      state: review.planDone ? 'completed' : review.preparationDone ? (review.conflictCount ? 'blocked' : 'active') : 'pending',
      statusLabel: i18n.t(review.planDone ? 'notice.composite.stateCompleted' : review.preparationDone ? (review.conflictCount ? 'notice.composite.stateBlocked' : 'notice.composite.stateCurrent') : 'notice.composite.statePending')
    }
  ]

  return <nav className="flex min-w-0 items-center gap-1 overflow-x-auto" aria-label={i18n.t('notice.composite.progress')}>
    {stages.map((stage, index) => <React.Fragment key={stage.index}>
      {index ? <Icon icon={ArrowRight01Icon} className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" /> : null}
      <CompactStageItem {...stage} />
    </React.Fragment>)}
  </nav>
}

/** Keeps automatic preparation informational and makes only BOM operations reviewable. */
export function TechnicalNoticeBomReviewStage({
  interpretationStatus,
  blockers,
  blockerCount,
  match,
  plan,
  operations,
  clauses,
  referenceResolutions,
  reviewTree,
  busy,
  i18n,
  onConfirmPlan,
  onOpenNonBom,
  onResolveConflict,
  onSelectMaterial,
  onMarkNewMaterial,
  onExcludeConflict
}: CompositeStageProps) {
  const review = compositeReviewState(interpretationStatus, match, plan, blockerCount)
  const { run, selection, planStatus, interpretationReady, extractionBlocked, preparationDone, planDone, conflictCount } = review
  const pendingOperations = operations.filter((operation) => !['auto_validated', 'accepted'].includes(stringValue(operation['reviewStatus'])))
  const excludedClauses = objectArray(plan?.['excludedClauses'])
  const conflicts = objectArray(plan?.['conflicts'])
  const [activeConflictIndex, setActiveConflictIndex] = React.useState(0)

  React.useEffect(() => {
    setActiveConflictIndex((current) => Math.min(current, Math.max(0, conflicts.length - 1)))
  }, [conflicts.length])

  const activeConflict = conflicts[activeConflictIndex]

  const blockerTargets = blockers
    .map((blocker) => stringValue(blocker['target']) || stringValue(blocker['code']))
    .filter(Boolean)
    .slice(0, 6)
    .join(' · ')

  if (!interpretationReady && !run && !plan && !extractionBlocked) return null

  return <section className="space-y-2 border-b bg-muted/[0.025] px-3 py-2" aria-label={i18n.t('notice.composite.currentAction')}>
    {extractionBlocked && !plan ? <div className="rounded-md border border-destructive/40 bg-destructive/[0.04] px-3 py-2.5" role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium"><Icon icon={AlertCircleIcon} className="size-4 text-destructive" />{i18n.t('notice.composite.extractionBlockedTitle')}</p>
        <Badge variant="outline" className="border-destructive/40 text-destructive">{i18n.t('notice.composite.extractionBlockedBadge')}</Badge>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{i18n.t('notice.composite.extractionBlockedDescription', { count: blockerCount })}</p>
      {blockerTargets ? <p className="mt-1 break-words font-mono text-[11px] text-muted-foreground">{i18n.t('notice.composite.extractionBlockedTargets', { targets: blockerTargets })}</p> : null}
    </div> : null}

    {interpretationReady && !plan ? <div className={cn('flex flex-wrap items-center justify-between gap-3 rounded-md border bg-background px-3 py-2.5', run && !selection && 'border-destructive/40')}>
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-medium">{run && !selection ? <Icon icon={AlertCircleIcon} className="size-4 text-destructive" /> : <Icon icon={GitCompareArrowsIcon} className="size-4 text-primary" />}{i18n.t(run && !selection ? 'notice.composite.pbomAutoBlockedTitle' : 'notice.composite.prepareTitle')}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{i18n.t(run && !selection ? 'notice.composite.pbomAutoBlockedDescription' : 'notice.composite.prepareDescription')}</p>
      </div>
      <Badge variant="outline">{busy === 'ensure' ? <Icon icon={Loading02Icon} className="size-3 animate-spin" /> : <Icon icon={GitCompareArrowsIcon} className="size-3" />}{i18n.t('notice.composite.preparationPendingBadge')}</Badge>
    </div> : null}

    {planStatus === 'no_effective_change' ? <div className="rounded-md border border-emerald-500/35 bg-emerald-500/[0.06] px-3 py-2.5">
      <p className="flex items-center gap-2 text-sm font-medium text-emerald-800"><Icon icon={ShieldCheckIcon} className="size-4" />{i18n.t('notice.composite.noEffectiveChangeTitle')}</p>
      <p className="mt-1 text-xs text-muted-foreground">{i18n.t('notice.composite.noEffectiveChangeDescription')}</p>
    </div> : null}

    {preparationDone && plan && !planDone ? <div className={cn('rounded-md border bg-background', conflictCount && 'border-destructive/40')}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
        <div className="min-w-0"><p className="flex items-center gap-2 text-sm font-medium">{conflictCount ? <Icon icon={AlertCircleIcon} className="size-4 text-destructive" /> : <Icon icon={ShieldCheckIcon} className="size-4 text-primary" />}{i18n.t('notice.composite.planReviewTitle')}</p><p className="mt-0.5 text-xs text-muted-foreground">{i18n.t('notice.composite.planReviewDetailed', { operations: numberValue(plan['operationCount']), pending: pendingOperations.length, conflicts: conflictCount })}</p></div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={planStatus !== 'review_ready' || conflictCount > 0 || pendingOperations.length > 0 || busy !== ''} onClick={onConfirmPlan}>
            {busy === 'confirm-plan' ? <Icon icon={Loading02Icon} className="size-4 animate-spin" /> : <Icon icon={CheckmarkCircle02Icon} className="size-4" />}{i18n.t('notice.composite.confirmPlan')}
          </Button>
        </div>
      </div>
    </div> : null}

    {plan && excludedClauses.length ? <div className="flex flex-wrap items-center justify-between gap-2 px-1 py-1 text-xs text-muted-foreground">
      <p>{i18n.t('notice.composite.nonBomSummary', { count: excludedClauses.length })}</p>
      <Button type="button" variant="ghost" size="sm" onClick={onOpenNonBom}>{i18n.t('notice.composite.openNonBom')}<Icon icon={ArrowRight01Icon} className="size-3.5" /></Button>
    </div> : null}

    {plan && activeConflict ? <ConflictReview
      conflicts={conflicts}
      activeIndex={activeConflictIndex}
      clauses={clauses}
      referenceResolutions={referenceResolutions}
      reviewTree={reviewTree}
      busy={busy}
      i18n={i18n}
      onSelect={setActiveConflictIndex}
      onPrevious={() => setActiveConflictIndex((current) => Math.max(0, current - 1))}
      onNext={() => setActiveConflictIndex((current) => Math.min(conflicts.length - 1, current + 1))}
      onResolveConflict={onResolveConflict}
      onSelectMaterial={onSelectMaterial}
      onMarkNewMaterial={onMarkNewMaterial}
      onExcludeConflict={onExcludeConflict}
    /> : null}
  </section>
}

function ConflictReview({ conflicts, activeIndex, clauses, referenceResolutions, reviewTree, busy, i18n, onSelect, onPrevious, onNext, onResolveConflict, onSelectMaterial, onMarkNewMaterial, onExcludeConflict }: {
  conflicts: JsonObject[]
  activeIndex: number
  clauses: JsonObject[]
  referenceResolutions: JsonObject[]
  reviewTree?: JsonObject
  busy: string
  i18n: StepWorkspaceProps['i18n']
  onSelect: (index: number) => void
  onPrevious: () => void
  onNext: () => void
  onResolveConflict: (conflict: JsonObject, targetNodeKey: string) => void
  onSelectMaterial: (conflict: JsonObject, materialNo: string) => void
  onMarkNewMaterial: (conflict: JsonObject) => void
  onExcludeConflict: (conflict: JsonObject) => void
}) {
  const conflict = conflicts[activeIndex]
  const current = activeIndex + 1
  const total = conflicts.length
  const candidateKeys = stringArray(conflict['candidateNodeKeys'])
  const materialCandidates = objectArray(conflict['candidates'])
  const disabled = busy !== ''
  const activeDetails = conflictDetails(conflict, clauses, referenceResolutions, reviewTree, i18n)
  return <div className="rounded-md border border-destructive/35 bg-background" data-testid="notice-active-conflict">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
      <p className="text-sm font-medium">{i18n.t('notice.composite.exceptionsToHandle', { count: total })}</p>
      <div className="flex items-center gap-1"><span className="mr-1 text-xs tabular-nums text-muted-foreground">{i18n.t('notice.composite.exceptionQueue', { current, total })}</span><Button type="button" variant="ghost" size="icon-sm" disabled={current <= 1} onClick={onPrevious} aria-label={i18n.t('notice.composite.previousException')}><Icon icon={ArrowLeft01Icon} className="size-4" /></Button><Button type="button" variant="ghost" size="icon-sm" disabled={current >= total} onClick={onNext} aria-label={i18n.t('notice.composite.nextException')}><Icon icon={ArrowRight01Icon} className="size-4" /></Button></div>
    </div>
    <div className="grid min-h-0 lg:grid-cols-[minmax(280px,.9fr)_minmax(0,1.6fr)]">
      <div className="max-h-72 overflow-y-auto border-b p-1.5 lg:border-b-0 lg:border-r" role="list" aria-label={i18n.t('notice.composite.exceptionList')}>
        {conflicts.map((item, index) => {
          const details = conflictDetails(item, clauses, referenceResolutions, reviewTree, i18n)
          return <HoverCard key={stringValue(item['conflictKey']) || index} openDelay={180} closeDelay={100}>
            <HoverCardTrigger asChild><Button type="button" variant="ghost" className={cn('h-auto w-full justify-start gap-2 px-2.5 py-2 text-left', index === activeIndex && 'bg-primary/[0.07] text-foreground')} onClick={() => onSelect(index)} aria-current={index === activeIndex ? 'true' : undefined}>
              <span className="grid size-5 shrink-0 place-items-center rounded-full border text-[10px] tabular-nums text-muted-foreground">{index + 1}</span>
              <span className="line-clamp-2 min-w-0 text-xs font-medium leading-5">{details.title}</span>
            </Button></HoverCardTrigger>
            <HoverCardContent side="right" align="start" className="w-[440px] max-w-[calc(100vw-2rem)] p-0"><ConflictDetails details={details} i18n={i18n} /></HoverCardContent>
          </HoverCard>
        })}
      </div>
      <div className="flex min-w-0 flex-col justify-between gap-4 px-3 py-3">
        <div className="min-w-0"><p className="text-sm font-semibold leading-6">{activeDetails.title}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{activeDetails.summary}</p></div>
        <div className="flex flex-wrap justify-end gap-1.5">{candidateKeys.map((candidate) => <Button key={candidate} type="button" variant="outline" size="sm" disabled={disabled} title={candidate} onClick={() => onResolveConflict(conflict, candidate)}>{i18n.t('notice.composite.useCandidate', { candidate: candidateNodeLabel(candidate, referenceResolutions, reviewTree, stringValue(conflict['clauseId'])) })}</Button>)}{materialCandidates.map((candidate) => { const materialNo = stringValue(candidate['materialNo']); return <Button key={materialNo} type="button" variant="outline" size="sm" disabled={!materialNo || disabled} onClick={() => onSelectMaterial(conflict, materialNo)}>{materialNo}</Button> })}{stringValue(conflict['referenceRole']) === 'replacement_material' && stringValue(conflict['code']) === 'replacement_material_not_found' ? <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => onMarkNewMaterial(conflict)}>{i18n.t('notice.composite.newMaterialRequired')}</Button> : null}<Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onExcludeConflict(conflict)}>{i18n.t('notice.composite.excludeClause')}</Button></div>
      </div>
    </div>
  </div>
}

function ReferencePbomDetails({ match, i18n }: { match?: JsonObject; i18n: StepWorkspaceProps['i18n'] }) {
  const selection = objectValue(match?.['selection'])
  const selectedCandidate = objectArray(match?.['candidates']).find((candidate) => stringValue(candidate['id']) === stringValue(selection?.['candidateId']))
  const root = objectValue(selectedCandidate?.['root'])
  if (!selection || !root) return <p className="p-4 text-sm text-muted-foreground">{i18n.t('notice.composite.pbomDone')}</p>
  const contentHash = stringValue(selection['rootContentHash']) || stringValue(root['contentHash'])
  return <div data-testid="automatic-pbom-selection">
    <div className="border-b px-4 py-3">
      <div className="flex items-center gap-2"><Badge variant="outline" className="border-emerald-500/35 bg-emerald-500/10 text-emerald-700">{i18n.t('notice.composite.autoSelected')}</Badge><span className="text-sm font-semibold">{stringValue(root['itemNumber'])}</span></div>
      <p className="mt-1 text-sm leading-5 text-muted-foreground">{stringValue(root['name']) || '—'}</p>
    </div>
    <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-2 px-4 py-3 text-xs">
      <dt className="text-muted-foreground">{i18n.t('notice.composite.pbomVersionRevision')}</dt><dd className="font-medium">v{stringValue(root['version']) || '—'} · R{numberValue(root['revision'])}</dd>
      <dt className="text-muted-foreground">{i18n.t('notice.composite.pbomRankScore')}</dt><dd className="font-medium">#{numberValue(selectedCandidate?.['rank']) || 1} · {i18n.formatPercent(numberValue(selectedCandidate?.['score']))} · {i18n.t('notice.confidence')} {i18n.formatPercent(numberValue(selectedCandidate?.['confidence']))}</dd>
      <dt className="text-muted-foreground">{i18n.t('notice.composite.pbomSelectionPolicy')}</dt><dd className="break-words font-medium">{stringValue(selection['selectionPolicyVersion']) || '—'}</dd>
      <dt className="text-muted-foreground">{i18n.t('notice.composite.pbomContentHash')}</dt><dd className="break-all font-mono text-[10px]">{contentHash || '—'}</dd>
    </dl>
    <div className="border-t px-4 py-3"><p className="text-xs text-muted-foreground">{i18n.t('notice.composite.pbomSelectionReason')}</p><p className="mt-1 text-sm leading-5">{stringValue(selection['justification']) || i18n.t('notice.composite.autoSelectionExplanation')}</p></div>
  </div>
}

type ConflictDetailsModel = {
  title: string
  rawText: string
  sourcePath: string
  targetMaterial: string
  summary: string
  diagnosis: string
}

function ConflictDetails({ details, i18n }: { details: ConflictDetailsModel; i18n: StepWorkspaceProps['i18n'] }) {
  return <div>
    <p className="border-b px-4 py-3 text-sm font-semibold leading-5">{details.title}</p>
    <dl className="divide-y text-xs">
      <ConflictDetailRow label={i18n.t('notice.composite.originalText')} value={details.rawText} />
      <ConflictDetailRow label={i18n.t('notice.composite.sourceAndPath')} value={details.sourcePath} />
      <ConflictDetailRow label={i18n.t('notice.composite.targetMaterialDetail')} value={details.targetMaterial} />
      <ConflictDetailRow label={i18n.t('notice.composite.matchDiagnosis')} value={details.diagnosis} />
    </dl>
  </div>
}

function ConflictDetailRow({ label, value }: { label: string; value: string }) {
  return <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 px-4 py-2.5"><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-line break-words leading-5">{value || '—'}</dd></div>
}

function conflictDetails(
  conflict: JsonObject,
  clauses: JsonObject[],
  referenceResolutions: JsonObject[],
  reviewTree: JsonObject | undefined,
  i18n: StepWorkspaceProps['i18n']
): ConflictDetailsModel {
  const clauseId = stringValue(conflict['clauseId'])
  const clause = clauses.find((item) => {
    const value = payloadValue(item)
    return stringValue(value?.['clauseId']) === clauseId || stringValue(item['itemKey']) === clauseId
  })
  const clauseValue = payloadValue(clause)
  const proposed = objectValue(conflict['proposedOperation']) ?? objectValue(conflict['pendingConflict']) ?? {}
  const operationType = stringValue(clauseValue?.['operationType']) || stringValue(proposed['type']) || 'replace_component'
  const source = objectValue(conflict['sourceComponent']) ?? objectValue(clauseValue?.['sourceComponent']) ?? objectValue(proposed['sourceComponent'])
  const destination = objectValue(conflict['destinationParent']) ?? objectValue(clauseValue?.['destinationParent']) ?? objectValue(proposed['destinationParent'])
  const replacement = objectValue(conflict['replacementMaterial']) ?? objectValue(conflict['materialIntent']) ?? objectValue(clauseValue?.['replacementMaterial']) ?? objectValue(proposed['replacementMaterial'])
  const sourceLabel = referenceLabel(source) || referenceLabel(destination) || i18n.t('notice.composite.pbomRoot')
  const parentLabel = referenceLabel(destination) || i18n.t('notice.composite.pbomRoot')
  const replacementResolution = resolutionFor(referenceResolutions, clauseId, 'replacement_material')
  const sourceResolution = resolutionFor(referenceResolutions, clauseId, 'source_component') ?? resolutionFor(referenceResolutions, clauseId, 'destination_parent')
  const targetLabel = resolvedMaterialLabel(replacementResolution) || referenceLabel(replacement) || '—'
  const rawText = stringValue(clauseValue?.['rawText'])
    || stringValue(objectArray(clause?.['evidence'])[0]?.['evidenceText'])
    || stringValue(objectArray(conflict['evidence'])[0]?.['evidenceText'])
    || '—'
  const title = businessTitle(operationType, sourceLabel, parentLabel, targetLabel, clauseValue, proposed, i18n)
  const pbomPath = resolutionPath(sourceResolution, conflict, reviewTree)
  const sourcePath = pbomPath ? `${sourceLabel}\n${pbomPath}` : sourceLabel
  const resolution = stringValue(replacementResolution?.['status']) || stringValue(sourceResolution?.['status'])
  const matchMethod = stringValue(replacementResolution?.['matchMethod']) || stringValue(sourceResolution?.['matchMethod'])
  const candidateCount = Math.max(
    objectArray(replacementResolution?.['candidates']).length,
    objectArray(sourceResolution?.['candidates']).length,
    objectArray(conflict['candidates']).length,
    stringArray(conflict['candidateNodeKeys']).length
  )
  const diagnosisText = stringValue(conflict['message']) || stringValue(conflict['reason']) || i18n.t('notice.composite.conflictDescription')
  const audit = [stringValue(conflict['code']), resolution, matchMethod, candidateCount ? i18n.t('notice.composite.candidateCount', { count: candidateCount }) : ''].filter(Boolean).join(' · ')
  return { title, rawText, sourcePath, targetMaterial: targetLabel, summary: diagnosisText, diagnosis: audit ? `${diagnosisText}\n${audit}` : diagnosisText }
}

function businessTitle(operationType: string, source: string, parent: string, target: string, clauseValue: JsonObject | undefined, proposed: JsonObject, i18n: StepWorkspaceProps['i18n']) {
  const quantity = numberValue(clauseValue?.['quantity']) || numberValue(proposed['quantity'])
  const unit = stringValue(clauseValue?.['unit']) || stringValue(proposed['unit'])
  const feature = stringValue(clauseValue?.['featureKey']) || stringValue(proposed['featureKey'])
  const nextValue = displayValue(clauseValue?.['newValue'] ?? proposed['newValue'], unit)
  switch (operationType) {
    case 'add_component': return i18n.t('notice.composite.title.add', { target, parent })
    case 'remove_component': return i18n.t('notice.composite.title.remove', { source })
    case 'replace_component': return i18n.t('notice.composite.title.replace', { source, target })
    case 'update_quantity': return i18n.t('notice.composite.title.quantity', { source, quantity: quantity || '—', unit })
    case 'update_component_attribute': return i18n.t('notice.composite.title.componentAttribute', { source, feature: feature || '—', value: nextValue })
    case 'update_root_attribute': return i18n.t('notice.composite.title.rootAttribute', { feature: feature || '—', value: nextValue })
    case 'move_component': return i18n.t('notice.composite.title.move', { source, parent })
    default: return i18n.t('notice.composite.title.review', { source })
  }
}

function payloadValue(item?: JsonObject) { return objectValue(objectValue(item?.['payload'])?.['value']) }

function referenceLabel(reference?: JsonObject) {
  if (!reference) return ''
  const number = stringValue(reference['materialNumber']) || stringValue(reference['materialNo'])
  const name = stringValue(reference['materialName']) || stringValue(reference['name'])
  if (name && number) return `${name} (${number})`
  return name || number || stringValue(reference['componentRole']) || stringValue(reference['nodeType'])
}

function resolvedMaterialLabel(resolution?: JsonObject) {
  if (!resolution) return ''
  const number = stringValue(resolution['selectedMaterialNo'])
  const name = stringValue(resolution['selectedMaterialName'])
  if (name && number) return `${name} (${number})`
  if (name || number) return name || number
  return objectArray(resolution['candidates']).map(referenceLabel).filter(Boolean).slice(0, 3).join(' / ')
}

function resolutionFor(resolutions: JsonObject[], clauseId: string, role: string) {
  return resolutions.find((item) => stringValue(item['clauseId']) === clauseId && stringValue(item['referenceRole']) === role)
}

function resolutionPath(resolution: JsonObject | undefined, conflict: JsonObject, reviewTree?: JsonObject) {
  const nodeKey = stringValue(resolution?.['selectedNodeKey'])
    || stringValue(objectArray(resolution?.['candidates'])[0]?.['nodeKey'])
    || stringArray(conflict['candidateNodeKeys'])[0]
  if (!nodeKey) return ''
  const nodes = objectArray(reviewTree?.['nodes'])
  const byKey = new Map(nodes.map((node) => [stringValue(node['nodeKey']), node] as const))
  const path: string[] = []
  const visited = new Set<string>()
  let current = byKey.get(nodeKey)
  while (current && !visited.has(stringValue(current['nodeKey']))) {
    const key = stringValue(current['nodeKey'])
    visited.add(key)
    path.unshift(stringValue(current['description']) || stringValue(current['specification']) || key)
    current = byKey.get(stringValue(current['parentNodeKey']))
  }
  return path.length ? path.join(' / ') : nodeKey
}

function candidateNodeLabel(nodeKey: string, resolutions: JsonObject[], reviewTree: JsonObject | undefined, clauseId: string) {
  const fromResolution = resolutions
    .filter((item) => stringValue(item['clauseId']) === clauseId)
    .flatMap((item) => objectArray(item['candidates']))
    .find((candidate) => stringValue(candidate['nodeKey']) === nodeKey)
  const governed = referenceLabel(fromResolution)
  if (governed) return governed
  const node = objectArray(reviewTree?.['nodes']).find((item) => stringValue(item['nodeKey']) === nodeKey)
  return stringValue(node?.['description']) || nodeKey
}

function displayValue(value: JsonObject[string], unit: string) {
  const text = value === undefined || value === null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return unit && text !== '—' ? `${text} ${unit}` : text
}

function CompactStageItem({ index, title, detail, state, statusLabel, hoverContent }: {
  index: string
  title: string
  detail: string
  state: 'pending' | 'active' | 'completed' | 'blocked'
  statusLabel: string
  hoverContent?: React.ReactNode
}) {
  return <div className={cn('flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5', state === 'active' && 'bg-primary/[0.06]', state === 'blocked' && 'bg-destructive/[0.06]')} aria-current={state === 'active' ? 'step' : undefined}>
    <span className={cn('grid size-5 shrink-0 place-items-center rounded-full border text-[10px] font-semibold text-muted-foreground', state === 'completed' && 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700', state === 'active' && 'border-primary/40 bg-primary/10 text-primary', state === 'blocked' && 'border-destructive/40 bg-destructive/10 text-destructive')}>{state === 'completed' ? <Icon icon={Tick02Icon} className="size-3" /> : index}</span>
    <span className="whitespace-nowrap text-xs font-medium">{title}</span>
    <HoverCard openDelay={150} closeDelay={100}><HoverCardTrigger asChild><Button type="button" size="icon-sm" variant="ghost" className="size-5 shrink-0 text-muted-foreground" aria-label={detail}><Icon icon={InfoIcon} className="size-3" /></Button></HoverCardTrigger><HoverCardContent side="bottom" className={cn('w-80', hoverContent && 'w-[440px] max-w-[calc(100vw-2rem)] p-0')}>{hoverContent ?? <p className="text-sm text-muted-foreground">{detail}</p>}</HoverCardContent></HoverCard>
    <Badge variant="outline" className={cn('h-5 shrink-0 px-1.5 text-[10px]', state === 'completed' && 'border-emerald-500/35 text-emerald-700', state === 'blocked' && 'border-destructive/35 text-destructive')}>{statusLabel}</Badge>
  </div>
}

function compositeReviewState(interpretationStatus: string, match?: JsonObject, plan?: JsonObject, blockerCount = 0) {
  const run = objectValue(match?.['run'])
  const selection = objectValue(match?.['selection'])
  const planStatus = stringValue(plan?.['status']) || 'not_started'
  return {
    run,
    selection,
    planStatus,
    interpretationReady: ['review_ready', 'confirmed'].includes(interpretationStatus),
    extractionBlocked: blockerCount > 0 && !['review_ready', 'confirmed'].includes(interpretationStatus),
    preparationDone: Boolean(selection && plan),
    planDone: ['confirmed', 'materialized', 'no_effective_change'].includes(planStatus),
    conflictCount: numberValue(plan?.['conflictCount'])
  }
}

function stringArray(value: JsonObject[string]) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 20) : []
}
