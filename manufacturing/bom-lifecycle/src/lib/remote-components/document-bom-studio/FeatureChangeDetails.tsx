import { EvolutionConversationButton } from './EvolutionConversationButton'
import { evolutionRunStages } from './evolution-execution-history'
import * as React from 'react'
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Label, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import { featureChangeCandidateSchema } from '../../document-bom/evolution/contracts'
import type { StudioI18n } from './i18n'
import { failedPublicationChecks, failureAdvice, type Gap, type Request } from './feature-guidance'

type Props = { readOnly?: boolean; gap: Gap; request?: Request; adopted: boolean; current: boolean; editable: boolean; busy: boolean; canRetry: boolean; error?: string; focusFailure: boolean; submitting: boolean; i18n: StudioI18n; sourceNames: Record<string, string>; featureNames: Record<string, string>; onClose: () => void; onInspect: (key: string) => void; onRetry: (reason: string) => Promise<boolean | void> }
export function FeatureChangeDetails({ readOnly = false, gap, request, adopted, current, editable, busy, canRetry, error, focusFailure, submitting, i18n, sourceNames, featureNames, onClose, onInspect, onRetry }: Props) {
  const [retryOpen, setRetryOpen] = React.useState(submitting)
  const [reason, setReason] = React.useState('')
  const failureRef = React.useRef<HTMLDivElement>(null)
  const failureChecks = request ? failedPublicationChecks(request) : []
  const failed = request ? ['failed', 'test_failed', 'stale', 'rejected'].includes(request.status) || request.evaluation?.passed === false : gap.taskStatus === 'failed'
  const reasons = request ? request.failureReasons : gap.taskError ? [gap.taskError] : []
  const proposal = request?.proposal ?? gap.input
  const candidate = React.useMemo(() => { try { const result = featureChangeCandidateSchema.safeParse(request?.candidate ? JSON.parse(request.candidate) : null); return result.success ? result.data : undefined } catch { return undefined } }, [request?.candidate])
  React.useEffect(() => { if (focusFailure && failed) failureRef.current?.focus({ preventScroll: true }) }, [focusFailure, failed, request?.id])
  const showCheck = (check: NonNullable<Request['evaluation']>['checks'][number], index: number) => <div key={check.checkId} className="min-w-0 space-y-2 border-b py-3 text-sm last:border-0">
    <strong>{i18n.t(check.passed ? 'guidancePassed' : 'guidanceFailureItem', { count: index + 1 })}{` · ${check.featureName ?? check.title}`} </strong>
    {check.releaseScope && <p className="text-muted-foreground">{i18n.t(check.releaseScope === 'unchanged_feature' ? 'checkUnchanged' : 'checkIndependent')}</p>}
    {check.summary && <p>{i18n.localize(check.summary)}</p>}
    <details><summary className="cursor-pointer text-xs text-muted-foreground">{i18n.t('guidanceRawCheck')}</summary><p className="mt-2 whitespace-pre-wrap break-words text-xs">{check.details}</p><p className="mt-2 break-all text-xs text-muted-foreground">{check.checkId}</p>{check.evidenceRefs.map(ref => <p key={ref} className="break-all text-xs text-muted-foreground">{ref}</p>)}</details>
  </div>
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl" data-testid="feature-change-review-dialog" onOpenAutoFocus={event => { if (focusFailure && failureRef.current) { event.preventDefault(); failureRef.current.focus() } }}>
    <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{i18n.t('guidanceDetailTitle')}</DialogTitle></DialogHeader>
    <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto" data-testid="feature-change-review-scroll"><div className="min-w-0 max-w-full space-y-5 px-4 pb-4 pt-1 [overflow-wrap:anywhere]">
      <strong>{i18n.t('guidanceContract', { name: proposal.label })}</strong>
      {request?.executionConversation && <EvolutionConversationButton conversation={request.executionConversation} i18n={i18n} />}
      {request?.statusError && <p role="status" className="text-sm">{i18n.t('analysisStatusUnavailable')}<span className="block text-xs text-muted-foreground">{request.statusError}</span></p>}
      {error && <p role="alert" className="text-sm text-destructive">{i18n.t('guidanceActionError')}：{error}</p>}
      {failed && <div ref={failureRef} tabIndex={-1} role="region" aria-label={i18n.t('guidanceFailureButton')} className="space-y-3 rounded-md border border-destructive/40 p-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" data-testid="evolution-failures">
        <h3 className="font-medium text-destructive">{failureChecks.length ? i18n.t('guidanceFailedCount', { count: failureChecks.length }) : i18n.t(!request && gap.taskStatus === 'failed' ? 'guidanceStartupFailed' : 'guidanceFailed')}</h3>
        <p className="text-sm">{i18n.t(failureAdvice(request, gap))}</p>
        {(['business_evidence', 'maintained_regression', 'other'] as const).map(origin => {
          const checks = failureChecks.filter(check => origin === 'other' ? !['business_evidence', 'maintained_regression'].includes(check.origin) : check.origin === origin)
          return checks.length ? <section key={origin}><h4 className="font-medium">{i18n.t(origin === 'business_evidence' ? 'analysisRequestedCheck' : origin === 'maintained_regression' ? 'analysisRegression' : 'analysisOtherChecks')}</h4>{origin === 'maintained_regression' && <p className="text-xs text-muted-foreground">{i18n.t('analysisRegressionHelp')}</p>}{checks.map(showCheck)}</section> : null
        })}
        {reasons.map((item, index) => <p key={index} className="whitespace-pre-wrap break-words text-sm">{item}</p>)}
        {!failureChecks.length && !reasons.length && <p className="text-sm">{i18n.t('guidanceNoReason')}</p>}
      </div>}
      {!request && gap.taskStatus === 'queued' && <p role="status">{i18n.t('analysisQueue')}</p>}
      {(request || gap.taskStatus) && <section className="space-y-3" aria-live="polite"><h3 className="font-medium">{i18n.t('guidanceProgress')}</h3>{request && <p className="text-xs text-muted-foreground">{i18n.t('evolutionAttempt', { count: request.attempt + 1 })}</p>}<ol className="grid grid-cols-1 gap-3 sm:grid-cols-5">{evolutionRunStages({ request, gap, adopted }).map(step => <li key={step.label} className="space-y-1 border-l-2 pl-3 text-xs"><strong>{i18n.t(step.label)}</strong><p>{i18n.t(step.state)}</p>{failed && step.state === 'guidanceNotStarted' && <p className="text-muted-foreground">{i18n.t('guidanceBlocked')}</p>}</li>)}</ol></section>}
      <section className="space-y-2 border-t pt-4"><h3 className="font-medium">{i18n.t('guidanceEvidence')}</h3><p className="text-sm">{proposal.explanation}</p>{proposal.evidence.length ? proposal.evidence.map((item, index) => <button key={index} className="block w-full rounded-md border p-3 text-left text-sm hover:bg-muted/50" disabled={!current || !gap.input.evidence.some(e => e.sourceId === item.sourceId && e.sourceRevision === item.sourceRevision && e.chunkId === item.chunkId && e.quote === item.quote)} onClick={() => { const match = gap.input.evidence.findIndex(e => e.sourceId === item.sourceId && e.sourceRevision === item.sourceRevision && e.chunkId === item.chunkId && e.quote === item.quote); if (match >= 0) { onInspect(`gap:${gap.id}:${match}`); onClose() } }}><span className="font-medium">{sourceNames[item.sourceId] ?? i18n.t('requirementEvidenceIndex', { count: index + 1 })}{item.page ? ` · ${i18n.t('requirementEvidencePage', { count: item.page })}` : ''}</span><span className="mt-2 block whitespace-pre-wrap break-words">{item.quote}</span></button>) : <p>{i18n.t('guidanceNoEvidence')}</p>}</section>
      <section className="space-y-2 border-t pt-4"><h3 className="font-medium">{i18n.t(candidate ? 'guidanceDraft' : 'guidanceOriginal')}</h3>
        {candidate ? <p className="text-sm">{candidate.kind === 'new_feature' ? i18n.t('guidanceAddFeature', { name: candidate.feature.name }) : candidate.kind === 'enum_extension' ? i18n.t('guidanceAddOptions', { name: featureNames[candidate.featureKey] ?? candidate.featureKey, value: candidate.options.map(o => o.label).join(', ') }) : i18n.t('guidanceChangeFeature', { name: featureNames[candidate.featureKey] ?? candidate.featureKey })}</p> : <p className="text-sm">{proposal.suggestion || i18n.t('guidanceNoProposal')}</p>}
        {candidate && proposal.suggestion && <p className="text-sm text-muted-foreground">{i18n.t('guidanceOriginal')}：{proposal.suggestion}</p>}
        <p className="text-xs text-muted-foreground">{request?.receipt ? i18n.t('guidancePublishedVersion', { version: request.receipt.resource.version }) : i18n.t('guidanceNotEffective')}</p><p className="text-xs text-muted-foreground">{i18n.t('guidanceScope')}</p>
      </section>
      {request?.evaluation && <details className="border-t pt-4"><summary className="cursor-pointer font-medium">{i18n.t('guidanceChecks')}</summary><p className="my-3 text-xs text-muted-foreground">{i18n.t('guidanceCheckHint')}</p>{(['publication', 'diagnostic', 'engineering'] as const).map(group => {
        const checks = request.evaluation?.checks.filter(check => group === 'publication' ? check.blocking : !check.blocking && (group === 'diagnostic' ? Boolean(check.releaseScope) : !check.releaseScope)) ?? []
        return checks.length ? <section key={group} className="mt-4"><h4 className="text-sm font-medium">{i18n.t(group === 'publication' ? 'guidancePublicationChecks' : group === 'diagnostic' ? 'guidanceDiagnosticChecks' : 'guidanceEngineeringChecks')}</h4>{checks.map(showCheck)}</section> : null
      })}</details>}
      {!editable && !readOnly && <p className="text-sm">{i18n.t('guidanceLocked')}</p>}
      {current && canRetry && !request?.receipt && (!request || ['failed', 'stale', 'test_failed', 'rejected', 'pending_approval'].includes(request.status)) && <section className="space-y-3 border-t pt-4">
        {!retryOpen ? <Button variant="outline" disabled={busy || !editable} onClick={() => setRetryOpen(true)}>{i18n.t('guidanceRetryOpen')}</Button> : <form className="grid min-w-0 gap-3" onSubmit={async event => { event.preventDefault(); if (await onRetry(reason)) { setRetryOpen(false); setReason('') } }}>
          <p className="text-sm">{i18n.t(submitting ? 'guidanceSubmitHelp' : 'guidanceRetryHelp')}</p><Label htmlFor="evolution-retry-reason">{i18n.t('guidanceReason')}</Label><Textarea id="evolution-retry-reason" required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} placeholder={i18n.t('guidanceReasonPlaceholder')} /><Button type="submit" disabled={busy || !editable || !reason.trim()}>{i18n.t(submitting ? 'guidanceSubmitButton' : 'guidanceRetryButton')}</Button>
        </form>}
      </section>}
      {request && <details className="border-t pt-4"><summary className="cursor-pointer text-sm">{i18n.t('guidanceAudit')}</summary><p className="my-2 text-xs">{i18n.t('guidanceBaseline', { version: request.baselineVersion })}</p><pre className="max-w-full whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">{JSON.stringify({ requestId: request.id, changeId: request.platformChangeId, generation: request.generation, candidate, evaluation: request.evaluation, approval: request.approval, receipt: request.receipt }, null, 2)}</pre></details>}
    </div></div>
  </DialogContent></Dialog>
}
