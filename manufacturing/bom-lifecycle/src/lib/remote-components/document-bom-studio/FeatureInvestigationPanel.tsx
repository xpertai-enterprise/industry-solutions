import { RequirementResolution } from './RequirementResolution'
import * as React from 'react'
import { SparklesIcon } from '@hugeicons/core-free-icons'
import { Icon, Button, Dialog, DialogContent, DialogHeader, DialogTitle, Label, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import { text } from '../../document-bom/contracts'
import type { DocumentEvidence } from '../../document-bom/runtime/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { StudioExecution } from '../../document-bom/execution-history'
import type { JsonObject } from '../../domain/types'
import type { StudioI18n } from './i18n'
import { ExecutionHistory } from './ExecutionHistory'

type Product = StudioRuntime['products'][number]
type Props = { product: Product; featureKey?: string; gapId?: string; onResolve?: (input: JsonObject) => Promise<boolean>; runtime: StudioRuntime; executions: StudioExecution[]; busy: boolean; i18n: StudioI18n; error: string; onClose: () => void; onStart: (question: string) => Promise<boolean>; onAdopt: (input: JsonObject) => Promise<boolean>; onManual: () => void; onInspect: (evidence: DocumentEvidence) => void }
const applicabilityLabels = { applies: 'requirementApplies', does_not_apply: 'requirementExcluded', unknown: 'requirementUnknown' } as const
const strengthLabels = { mandatory: 'requirementMandatory', recommended: 'requirementRecommended', optional: 'requirementOptional', unknown: 'requirementUnknown' } as const
const relationLabels = { supplements: 'requirementSupplements', tightens: 'requirementTightens', replaces: 'requirementReplaces', exception: 'requirementException', conflicts: 'requirementConflicts', refers_to: 'requirementRefersTo', standalone: 'requirementStandalone' } as const
const outcomes = { requires_clarification: 'clarificationQualified', found: 'investigationFound', conflict: 'investigationConflict', not_found: 'investigationNotFound', limited: 'investigationLimited' } as const
export function FeatureInvestigationPanel({ product, featureKey, gapId, onResolve, runtime, executions, busy, i18n, error, onClose, onStart, onAdopt, onManual, onInspect }: Props) {
  const [question, setQuestion] = React.useState('')
  const feature = product.featureContract.find(f => f.key === featureKey)
  const gap = runtime.evolution.gaps.find(g => g.id === gapId && g.productLineId === product.id)
  if (!feature && !gap) return null
  const name = gap?.input.label ?? feature!.name
  const reports = product.featureInvestigations.filter(r => (gapId ? r.gapId === gapId : r.featureKey === featureKey && !r.gapId)).slice().reverse()
  const tasks = product.investigationTasks.filter(t => (gapId ? t.gapId === gapId : t.featureKey === featureKey && !t.gapId))
  const attempts = executions.filter(e => tasks.some(t => t.operationId === e.operationId))
  const running = attempts.some(e => ['queued', 'running', 'unknown'].includes(e.status))
  const immutable = ['locked', 'reused'].includes(product.phase)
  const evidenceView = (citations: DocumentEvidence[]) => citations.map((e, index) => <div key={index} className="space-y-1 border-l-2 pl-3 text-xs"><p className="break-words text-muted-foreground">{runtime.sources.find(s => s.id === e.sourceId)?.name ?? e.sourceId}{e.page ? ` · ${e.page}` : ''}</p><blockquote className="whitespace-pre-wrap break-words leading-5">{e.quote}</blockquote><Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => onInspect(e)}>{i18n.t('investigationTrace')}</Button></div>)
  const current = product.observations.filter(o => o.featureKey === featureKey)
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl" data-testid="feature-investigation-panel">
    <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{i18n.t(gapId ? 'requirementInvestigationTitle' : 'investigationTitle')} · {name}</DialogTitle></DialogHeader>
    <div className="min-h-0 min-w-0 w-full flex-1 overflow-y-auto overflow-x-hidden"><div className="min-w-0 space-y-4 px-4 pb-4 pt-1">
      <p className="text-xs leading-6 text-muted-foreground">{i18n.t(gapId ? 'requirementInvestigationHint' : 'investigationHint')}</p>
      <p className="text-sm">{i18n.t('investigationCurrentValue')}：{current.length ? current.map(o => `${typeof o.value === 'string' ? o.value : JSON.stringify(o.value)} ${o.unit ?? ''}`).join(' / ') : i18n.t('featureNotExtracted')}</p>
      <div className="space-y-2"><Label htmlFor="investigation-question">{i18n.t('investigationQuestion')}</Label><Textarea id="investigation-question" maxLength={2000} value={question} onChange={e => setQuestion(e.target.value)} placeholder={i18n.t('investigationQuestionHint')} disabled={busy || immutable} /></div>
      <div className="flex flex-wrap items-center gap-3"><Button disabled={busy || immutable} onClick={() => void onStart(question)}><Icon icon={SparklesIcon} className="size-4" />{i18n.t(attempts.length ? 'investigationAgain' : 'investigationStart')}</Button><ExecutionHistory entries={attempts.map((execution, index) => ({ execution, sequence: index + 1, title: text(name, name) }))} i18n={i18n} /></div>
      {running && <p role="status" className="text-sm text-muted-foreground">{i18n.t('investigationRunning')}</p>}
      {error && <p role="alert" className="whitespace-pre-wrap break-words text-sm text-destructive">{error}</p>}
      <h3 className="text-sm font-semibold">{i18n.t('investigationReports')}</h3>
      {!reports.length && <p className="text-sm text-muted-foreground">{i18n.t('investigationNoReport')}</p>}
      {reports.map(report => <section key={report.id} className="min-w-0 space-y-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{i18n.t(outcomes[report.result.outcome])}</strong><time className="text-xs text-muted-foreground">{new Date(report.createdAt).toLocaleString()}</time></div>
        {!report.current && <p className="text-sm text-amber-700">{i18n.t('investigationStale')}</p>}
        <p className="whitespace-pre-wrap break-words text-sm leading-6">{report.result.summary}</p>
        {report.result.limitations && <div className="rounded-md bg-muted p-3 text-sm"><strong>{i18n.t('investigationLimits')}</strong><p className="mt-1 whitespace-pre-wrap break-words">{report.result.limitations}</p></div>}
        {!gapId && !report.result.requirements.length && !report.result.candidates.length && <p className="text-sm text-muted-foreground">{i18n.t(feature?.required ? 'investigationRequiredAbsent' : 'investigationOptionalAbsent')}</p>}
        {report.result.candidates.map((candidate, index) => <div key={index} className="min-w-0 space-y-2 rounded-md border p-3"><strong className="break-words">{typeof candidate.value === 'string' ? candidate.value : JSON.stringify(candidate.value)} {candidate.unit}</strong><p className="whitespace-pre-wrap break-words text-sm">{candidate.rationale}</p><p className="text-xs font-semibold">{i18n.t('investigationEvidence')}</p>{evidenceView([...candidate.valueEvidence, ...candidate.scopeEvidence])}<Button size="sm" disabled={busy || immutable || !report.current} onClick={() => void onAdopt({ featureKey: featureKey!, investigationId: report.id, reason: candidate.rationale.slice(0, 2000), expectedRevision: product.revision, decision: { mode: 'custom', value: candidate.value, ...(candidate.unit ? { unit: candidate.unit } : {}), evidence: candidate.valueEvidence } }).then(ok => { if (ok) onClose() })}>{i18n.t('investigationAdopt')}</Button></div>)}
        {report.result.requirements.map((requirement, index) => <div key={index} className="space-y-2 rounded-md border p-3">
          <strong className="text-sm">{i18n.t('clarificationConditions')}</strong>
          <p className="whitespace-pre-wrap break-words text-sm">{[requirement.detail.subject, requirement.detail.condition, requirement.detail.constraint, requirement.detail.relatedClause].filter(Boolean).join(' · ')}</p>
          <p className="text-xs text-muted-foreground">{i18n.t(applicabilityLabels[requirement.detail.applicability])} · {i18n.t(strengthLabels[requirement.detail.strength])} · {i18n.t(relationLabels[requirement.detail.relation])}</p>
          {requirement.detail.unresolved.length > 0 && <p className="text-sm text-amber-700">{i18n.t('clarificationUnresolved')}：{requirement.detail.unresolved.join('；')}</p>}
          {evidenceView(requirement.evidence)}
          {gapId && onResolve && runtime.permissions.includes('resolve_requirement_gap') && <RequirementResolution features={product.modelChangeFeatures} productName={product.input.name} report={report} index={index} busy={busy || immutable} i18n={i18n} onResolve={onResolve} />}
        </div>)}
        {evidenceView(report.result.supportingEvidence)}
        <details className="min-w-0 text-xs"><summary className="cursor-pointer font-medium">{i18n.t('investigationSearchScope')}</summary><div className="mt-2 space-y-2 break-words"><p>{i18n.t('investigationScopeCount', { sources: report.sources.length, queries: report.queries.length, reads: report.readReferences.length })}</p>{report.sources.map(s => <p key={s.sourceId}>{runtime.sources.find(source => source.id === s.sourceId)?.name ?? s.sourceId}</p>)}{report.queries.map((q, index) => <div key={index}><p>{index + 1}. {q.query}</p>{q.warnings.map((w, n) => <p className="text-amber-700" key={n}>{w}</p>)}</div>)}</div></details>
      </section>)}
      <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy || immutable || !featureKey} onClick={onManual}>{i18n.t('investigationManual')}</Button><Button variant="ghost" onClick={onClose}>{i18n.t('investigationClose')}</Button></div>
    </div></div>
  </DialogContent></Dialog>
}
