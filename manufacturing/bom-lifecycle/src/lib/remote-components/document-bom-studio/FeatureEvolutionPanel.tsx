import { requirementInbox } from './requirement-inbox'
import * as React from 'react'
import { ExternalLinkIcon, FileSearchIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Dialog, DialogContent, DialogHeader, DialogTitle, Label, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import type { SuperBomFeature } from '../../domain/super-bom-model'
import type { JsonObject } from '../../domain/types'
import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import type { StudioExecution } from '../../document-bom/execution-history'
import { requirementRoute } from '../../document-bom/evolution/requirement-route'
import { activeRequirementGaps, featureEvolutionEditable } from './feature-evolution-state'
import { requirementGuidance, suggestionKey, failedPublicationChecks, failureAdvice, type Gap, type GuidanceAction } from './feature-guidance'
import { FeatureRevisionDialog } from './FeatureRevisionDialog'
import { FeatureChangeDetails } from './FeatureChangeDetails'
import type { StudioI18n } from './i18n'

type Props = { onAnalysisProgress?: () => void; onReextract?: () => void; analysisActive?: boolean; features?: SuperBomFeature[]; onOpenTarget?: (targetId: string) => Promise<void>; onOpenChange?: (changeId: string) => Promise<void>; onEngineering?: () => void; canReview?: boolean; productPhase?: string; actionError?: string; sourceNames?: Record<string, string>; featureNames?: Record<string, string>; evolution: StudioEvolution; executions: StudioExecution[]; i18n: StudioI18n; productLineId: string; busy: boolean; permissions: string[]; history?: boolean; onInvestigateGap?: (gapId: string) => void; onInspect: (key: string) => void; onAction: (action: string, input: JsonObject) => void | Promise<boolean> }
export function FeatureEvolutionPanel({ onAnalysisProgress, onReextract, analysisActive, features = [], onOpenTarget, onOpenChange, onEngineering, canReview = false, productPhase, actionError, evolution, i18n, productLineId, busy, permissions, history, onInspect, onAction, onInvestigateGap, featureNames = {}, sourceNames = {} }: Props) {
  const editable = featureEvolutionEditable(productPhase)
  const [showHistory, setShowHistory] = React.useState(false)
  const [revisionGap, setRevisionGap] = React.useState<Gap>()
  const [form, setForm] = React.useState<{ gap: Gap; kind: 'feedback' | 'business' }>()
  const [reason, setReason] = React.useState('')
  const [attempted, setAttempted] = React.useState(false)
  const [detail, setDetail] = React.useState<{ gapId: string; requestId?: string; action: GuidanceAction }>()
  const current = activeRequirementGaps(evolution, productLineId)
  const inbox = requirementInbox(evolution, productLineId)
  const gaps = evolution.gaps.filter(gap => gap.productLineId === productLineId)
  const archived = gaps.filter(gap => !current.includes(gap) && !inbox.applied.includes(gap))
  const adopted = (requestId?: string) => Boolean(requestId && evolution.adoptions.some(item => item.requestId === requestId && item.productLineId === productLineId))
  const selectedGap = gaps.find(gap => gap.id === detail?.gapId)
  // An open progress dialog follows the gap's current request after retry; history pins the old request.
  const selected = evolution.requests.find(request => request.id === (detail?.requestId ?? selectedGap?.requestId))
  const show = (gap: Gap, action: GuidanceAction, requestId?: string) => { setDetail({ gapId: gap.id, action, requestId }); setAttempted(false) }
  const perform = async (key: string, input: JsonObject) => { setAttempted(true); return onAction(key, input) }
  const permissionFor = (action: GuidanceAction) => action === 'reextract' ? 'put_feature' : action === 'adopt' ? 'adopt_feature_model' : action === 'submit' ? 'retry_feature_draft' : action === 'feedback' ? 'submit_rule_feedback' : action === 'business' ? 'dismiss_requirement_gap' : undefined
  const primary = async (gap: Gap, action: GuidanceAction) => {
    const request = evolution.requests.find(item => item.id === gap.requestId)
    if (action === 'inspectFeature' && gap.featureMapping) { onInspect(gap.featureMapping.featureKey); return }
    if (action === 'ruleProgress' && onOpenTarget) { const targetId = requirementRoute(gap.input.category).targetId; if (targetId) { await onOpenTarget(targetId); return } }
    if (action === 'review' && request?.platformChangeId && onOpenChange) { await onOpenChange(request.platformChangeId); return }
    if (action === 'reextract') { if (analysisActive) onAnalysisProgress?.(); else onReextract?.(); return }
    if (action === 'adopt' && request) { await perform('adopt_feature_model_and_analyze', { requestId: request.id }); return }
    if (action === 'feedback' || action === 'business') { setForm({ gap, kind: action }); setReason(''); setAttempted(false); return }
    if (action === 'clarify' && onInvestigateGap) { onInvestigateGap(gap.id); return }
    if (action === 'engineering' && onEngineering) { onEngineering(); return }
    show(gap, action)
  }
  const actionable = [...inbox.ready, ...inbox.input]
  const renderGap = (gap: Gap, secondary = false) => {
      const request = evolution.requests.find(item => item.id === gap.requestId)
      const historical = !current.includes(gap) && !inbox.applied.includes(gap)
      const guidance = !request && inbox.unavailable.includes(gap)
        ? { action: 'details' as const, hint: 'guidanceNoAutomaticProposal' as const, label: 'guidanceDetailsButton' as const }
        : requirementGuidance({ ...gap, historical }, request, adopted(request?.id), canReview && Boolean(onOpenChange && request?.platformChangeId))
      const permission = permissionFor(guidance.action)
      const denied = Boolean(permission && !permissions.includes(permission)) || (guidance.action === 'adopt' && !permissions.includes('put_feature'))
      const readOnly = Boolean(permission && !editable)
      const failures = request ? failedPublicationChecks(request) : []
      return <article key={gap.id} className="min-w-0 space-y-3 border-b pb-4 last:border-0" data-testid="requirement-guidance">
        <button className="inline-flex max-w-full items-start gap-2 text-left text-sm font-medium hover:underline" onClick={() => onInspect(`gap:${gap.id}`)}><Icon icon={FileSearchIcon} className="mt-0.5 size-4 shrink-0" /><span className="min-w-0 break-words">{i18n.t('guidanceContract', { name: gap.input.label })}</span><Icon icon={ExternalLinkIcon} className="mt-0.5 size-3 shrink-0" /></button>
        {!gap.featureMapping && suggestionKey(gap.input.category) !== guidance.hint && <p className="text-sm">{i18n.t(suggestionKey(gap.input.category), { value: typeof gap.input.value === 'string' ? gap.input.value : JSON.stringify(gap.input.value) })}</p>}
        {gap.featureMapping && <p className="text-sm">{featureNames[gap.featureMapping.featureKey] ?? gap.featureMapping.featureKey}：{typeof gap.input.value === 'string' ? gap.input.value : JSON.stringify(gap.input.value)}</p>}
        {gap.featureMapping?.qualified && <p className="text-sm text-muted-foreground">{i18n.t('guidanceMappingQualification')}</p>}
        {gap.featureMapping && gap.input.detail?.condition && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{gap.input.detail.condition}</p>}
        {gap.featureMapping && gap.input.detail?.constraint && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{gap.input.detail.constraint}</p>}
        {gap.input.suggestion && <p className="text-sm text-muted-foreground">{gap.input.suggestion}</p>}
        <div aria-live="polite" className="space-y-2"><p className="text-sm font-medium">{i18n.t(analysisActive && guidance.action === 'reextract' ? 'analysisReextracting' : guidance.hint)}</p>{guidance.action === 'failure' && <p className="text-sm text-muted-foreground">{i18n.t(failureAdvice(request, gap))}</p>}{failures.length > 0 && <Badge variant="outline">{i18n.t('guidanceFailedCount', { count: failures.length })}</Badge>}{(gap.retryCount ?? 0) > 0 && <p className="text-xs text-muted-foreground">{i18n.t('guidanceRetry', { count: gap.retryCount!, reason: gap.retryReason ?? '' })}</p>}</div>
        {(denied || readOnly) && <p className="text-xs text-muted-foreground">{i18n.t(readOnly ? 'guidanceLocked' : 'guidancePermission')}</p>}
        <Button size="sm" variant={secondary ? "outline" : "default"} disabled={busy || denied || readOnly || (analysisActive && guidance.action === 'adopt')} onClick={() => void primary(gap, guidance.action)}>{i18n.t(analysisActive && guidance.action === 'reextract' ? 'analysisProgress' : guidance.action === 'adopt' ? 'analysisAdopt' : guidance.label)}</Button>
        {gap.resolutionReason && !(gap.retryCount ?? 0) && <p className="text-xs text-muted-foreground">{gap.resolutionReason}</p>}
        <details className="text-xs"><summary className="w-fit cursor-pointer text-muted-foreground">{i18n.t('guidanceMore')}</summary><div className="mt-3 flex flex-wrap gap-2">
          {!historical && features.length > 0 && <Button size="sm" variant="outline" disabled={busy || !editable || !permissions.includes('request_feature_revision')} onClick={() => { setRevisionGap(gap); setAttempted(false) }}>{i18n.t('guidanceAnother')}</Button>}
          <Button size="sm" variant="ghost" onClick={() => show(gap, 'details')}>{i18n.t('guidanceDetailsButton')}</Button>
          {onOpenTarget && requirementRoute(gap.input.category).channel === 'feedback' && <Button size="sm" variant="ghost" onClick={() => { const targetId = requirementRoute(gap.input.category).targetId; if (targetId) void onOpenTarget(targetId) }}>{i18n.t('guidanceRule')}</Button>}
          {!historical && gap.featureMapping?.state === 'available' && <Button size="sm" variant="outline" disabled={busy || !editable || !permissions.includes('submit_rule_feedback')} onClick={() => { setForm({ gap, kind: 'feedback' }); setReason(''); setAttempted(false) }}>{i18n.t('guidanceFeedbackTitle')}</Button>}
        </div></details>
      </article>
    }
  return <section className="space-y-4 border-t pt-4" data-testid="feature-evolution-panel">
    <h3 className="font-medium">{i18n.t('progressRequirementsTitle')}</h3>
    {!history && <p className="text-xs text-muted-foreground">{i18n.t('inboxSummary', { ready: inbox.ready.length, input: inbox.input.length })}</p>}
    {!history && <p className="text-xs text-muted-foreground">{i18n.t('inboxHelp')}</p>}
    {!actionable.length && !history && <p className="text-sm">{i18n.t('inboxEmpty')}</p>}
    {!history && archived.length > 0 && <Button variant="ghost" size="sm" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>{i18n.t('progressHistory', { count: archived.length })}</Button>}
    {!history && inbox.applied.length > 0 && <section className="space-y-4" aria-label={i18n.t('inboxApplied', { count: inbox.applied.length })}><h4 className="text-sm font-medium">{i18n.t('inboxApplied', { count: inbox.applied.length })}</h4>{inbox.applied.map(gap => renderGap(gap, true))}</section>}
    {!history && actionable.map(gap => renderGap(gap))}
    {!history && inbox.background.length > 0 && <details className="border-t pt-3"><summary className="cursor-pointer text-sm">{i18n.t('inboxBackground', { count: inbox.background.length })}</summary><p className="my-3 text-xs text-muted-foreground">{i18n.t('inboxBackgroundHint')}</p><div className="space-y-4">{inbox.background.map(gap => renderGap(gap, true))}</div></details>}
    {!history && inbox.unavailable.length > 0 && <details className="border-t pt-3"><summary className="cursor-pointer text-sm text-muted-foreground">{i18n.t('inboxUnavailable', { count: inbox.unavailable.length })}</summary><p className="my-3 text-sm text-muted-foreground">{i18n.t('inboxUnavailableHint')}</p><div className="space-y-4">{inbox.unavailable.map(gap => renderGap(gap, true))}</div></details>}
    {!history && inbox.reference.length > 0 && <details className="border-t pt-3"><summary className="cursor-pointer text-sm text-muted-foreground">{i18n.t('inboxReference', { count: inbox.reference.length })}</summary><p className="my-3 text-xs text-muted-foreground">{i18n.t('inboxReferenceHint')}</p><div className="space-y-4">{inbox.reference.map(gap => renderGap(gap, true))}</div></details>}
    {!history && showHistory && archived.map(gap => renderGap(gap, true))}
    {history && evolution.requests.filter(request => gaps.some(gap => (gap.mergedGapIds ?? [gap.id]).includes(request.gapId))).map(request => { const gap = gaps.find(item => (item.mergedGapIds ?? [item.id]).includes(request.gapId))!; return <Button key={request.id} variant="outline" onClick={() => show(gap, 'details', request.id)}>{gap.input.label} · {i18n.t('evolutionAttempt', { count: request.attempt + 1 })}</Button> })}
    {selectedGap && detail && <FeatureChangeDetails gap={selectedGap} request={selected} adopted={adopted(selected?.id)} current={!detail.requestId && current.includes(selectedGap)} editable={editable} busy={busy} canRetry={permissions.includes('retry_feature_draft') && (detail.action === 'submit' || canReview)} error={attempted ? actionError : undefined} focusFailure={detail.action === 'failure'} submitting={detail.action === 'submit'} i18n={i18n} sourceNames={sourceNames} featureNames={featureNames} onClose={() => setDetail(undefined)} onInspect={onInspect} onRetry={async reason => { const ok = await perform('retry_feature_draft', { gapId: selectedGap.id, reason }); if (ok) setDetail({ gapId: selectedGap.id, action: 'progress' }); return ok }} />}
    {revisionGap && <FeatureRevisionDialog gap={revisionGap} features={features} i18n={i18n} busy={busy} error={attempted ? actionError : undefined} onClose={() => setRevisionGap(undefined)} onSubmit={(change, reason) => perform('request_feature_revision', { gapId: revisionGap.id, reason, change: JSON.parse(JSON.stringify(change)) })} />}
    {form && <Dialog open onOpenChange={open => { if (!open) setForm(undefined) }}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"><DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{i18n.t(form.kind === 'feedback' ? 'guidanceFeedbackTitle' : 'guidanceBusinessTitle')}</DialogTitle></DialogHeader><div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="min-w-0 max-w-full space-y-3 px-4 pb-4 pt-1">
      <strong>{form.gap.input.label}</strong><p className="text-sm">{i18n.t(form.kind === 'feedback' ? 'guidanceFeedbackHelp' : 'guidanceBusinessHelp')}</p>{form.gap.input.evidence.map((item, index) => <p key={index} className="whitespace-pre-wrap break-words rounded-md border p-3 text-sm">{item.quote}</p>)}<Label htmlFor="requirement-rationale">{i18n.t('guidanceReason')}</Label><Textarea id="requirement-rationale" value={reason} onChange={event => setReason(event.target.value)} placeholder={i18n.t(form.kind === 'feedback' ? 'guidanceFeedbackHelp' : 'guidanceBusinessHelp')} />{attempted && actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
      <div className="flex flex-wrap gap-2">{form.kind === 'business' && <Button variant="outline" disabled={busy || !editable || !reason.trim() || !permissions.includes('promote_requirement_gap')} onClick={async () => { if (await perform('promote_requirement_gap', { gapId: form.gap.id, reason })) setForm(undefined) }}>{i18n.t('guidancePromote')}</Button>}<Button disabled={busy || !editable || reason.trim().length < 3 || !permissions.includes(form.kind === 'feedback' ? 'submit_rule_feedback' : 'dismiss_requirement_gap')} onClick={async () => { if (await perform(form.kind === 'feedback' ? 'submit_rule_feedback' : 'dismiss_requirement_gap', { gapId: form.gap.id, reason })) setForm(undefined) }}>{i18n.t(form.kind === 'feedback' ? 'guidanceSubmitButton' : 'guidanceDismiss')}</Button></div>
    </div></div></DialogContent></Dialog>}
  </section>
}
