import type { StudioI18n } from './i18n'
import * as React from 'react'
import { FileSearchIcon, SparklesIcon } from '@hugeicons/core-free-icons'
import { Icon, Button, Badge, Dialog, DialogContent, DialogHeader, DialogTitle, Textarea, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { JsonObject } from '../../domain/types'
const states: Record<string, string> = { needs_evidence: '暂不能决定', prepared: '等待自动测试', tested: '待人工审核', published: '已发布经验', rejected: '已拒绝', failed: '平台评测未通过', unavailable: '待刷新平台状态' }
const checkLabels: Record<string, string> = { traceable_conflicting_evidence: '双方证据可追溯，建议值来自观测', missing_evidence_does_not_match: '证据缺失不适用', single_value_does_not_match: '非冲突情况不适用', unobserved_choice_rejected: '未观测取值不可采用' }
type Props = { i18n: StudioI18n; onEditFeature?: (key: string) => void; runtime: StudioRuntime; product: StudioRuntime['products'][number]; busy: boolean; error?: string; history?: boolean; onInspect: (key: string) => void; onAction: (key: string, input: JsonObject) => void }
export function ConflictReviewPanel({ runtime, product, busy, error, history, onInspect, onAction, i18n, onEditFeature }: Props) {
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [showHistory, setShowHistory] = React.useState(false)
  const [reason, setReason] = React.useState('')
  const rows = runtime.conflictExperiences.filter(r => r.productLineId === product.id)
  const selected = rows.find(r => r.id === selectedId)
  const keys = [...new Set(product.observations.map(o => o.featureKey))].filter(key => new Set(product.observations.filter(o => o.featureKey === key).map(o => JSON.stringify([o.value, o.unit ?? '']))).size > 1)
  const currentRows = rows.filter((r, i) => keys.includes(r.candidate.featureKey) && !rows.slice(0, i).some(prior => prior.candidate.featureKey === r.candidate.featureKey))
  const archivedRows = rows.filter(r => !currentRows.includes(r))
  const relatedOnly = !history && currentRows.length === 0
  const selectedCurrent = selected && currentRows.includes(selected)
  if (!keys.length && !rows.length) return null
  return <section className="space-y-3 border-t pt-4" data-testid="conflict-experience-panel"><h3 className="font-medium">{history ? '冲突经验与采用追溯' : '特征证据冲突'}</h3><p className="text-xs leading-6 text-muted-foreground">{i18n.t('manualConflictHint')}</p>
    {!history && keys.map(key => <div key={key} className="space-y-2 rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{product.featureContract.find(f => f.key === key)?.name ?? key}</strong><div className="flex flex-wrap gap-2">{onEditFeature && <Button size="sm" disabled={busy} onClick={() => onEditFeature(key)}>{i18n.t('manualFeatureTitle')}</Button>}<Button size="sm" variant="outline" disabled={busy || !runtime.permissions.includes('submit_conflict_analysis')} onClick={() => onAction('run_document_node', { nodeKey: 'product-feature-conflict', featureKey: key })}><Icon icon={SparklesIcon} className="size-4" />让 Agent 专项分析</Button></div></div>
      {product.observations.map((o, index) => o.featureKey !== key ? null : <div key={index} className="space-y-1 text-xs"><strong>{JSON.stringify(o.value)} {o.unit}</strong>{o.evidence.map((e, n) => <button key={n} className="flex w-full items-start gap-2 rounded-md px-1 py-1 text-left leading-5 text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2" onClick={() => onInspect(`conflict:${index}:${n}`)}><Icon icon={FileSearchIcon} className="mt-0.5 size-3 shrink-0" /><span className="line-clamp-3">{e.quote}</span></button>)}</div>)}
    </div>)}
    {!history && archivedRows.length > 0 && <Button variant="ghost" size="sm" className={cn('self-start', relatedOnly && 'text-muted-foreground')} aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>{i18n.t(relatedOnly ? 'conflictRelatedTitle' : 'progressHistory', { count: archivedRows.length })}</Button>}
    {!history && showHistory && <p className="text-xs text-muted-foreground">{i18n.t(relatedOnly ? 'conflictRelatedHint' : 'progressHistoryHint')}</p>}
    <div className="flex flex-col gap-2">{(history ? rows : [...currentRows, ...(showHistory ? archivedRows : [])]).map(row => {
      const origin = row.origin && !row.origin.sameCase ? row.origin : null
      const recommended = row.candidate.outcome === 'recommendation' ? JSON.stringify(row.candidate.selectedValue) : null
      const values = [...new Set(row.candidate.signals.map(signal => JSON.stringify(signal.value)))]
      return <div key={row.id} className="space-y-2 rounded-lg border bg-card p-3" data-testid="conflict-experience-card">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <button className="break-words text-left text-sm font-medium hover:underline" onClick={() => { setSelectedId(row.id); setReason('') }}>{product.featureContract.find(f => f.key === row.candidate.featureKey)?.name ?? row.candidate.featureKey}</button>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {values.length ? values.map((value, index) => <span key={index} className={cn('rounded px-1.5 py-0.5 font-mono text-xs', value === recommended ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>{JSON.parse(value)}{value === recommended ? ` · ${i18n.t('conflictRecommended')}` : ''}</span>) : <span className="text-xs text-muted-foreground">{i18n.t('conflictNoRecommendation')}</span>}
            </div>
          </div>
          <Badge variant="outline" className="shrink-0">{!history && archivedRows.includes(row) ? i18n.t('progressHistorical') : states[row.status] ?? row.status}</Badge>
        </div>
        {origin && <p className="text-xs leading-5 text-muted-foreground">{i18n.t('conflictOriginLine', { case: row.origin!.caseNo || row.origin!.caseTitle || row.origin!.caseId, product: row.origin!.productName ?? '—', relation: i18n.t(row.origin!.sameCustomer ? 'conflictOriginSameCustomer' : 'conflictOriginOtherCustomer') })}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => { setSelectedId(row.id); setReason('') }}>{i18n.t('conflictViewAnalysis')}</Button>
          {currentRows.includes(row) && row.status === 'published' && <Button size="sm" disabled={busy || !row.applicable || !runtime.permissions.includes('apply_conflict_experience')} title={row.applicable ? '采用已人工发布且满足条件的经验' : '当前冲突不满足适用条件，或已处理'} onClick={() => onAction('apply_conflict_experience', { requestId: row.id })}>用于当前冲突</Button>}
        </div>
      </div>
    })}</div>
    <Dialog open={Boolean(selected)} onOpenChange={open => { if (!open) setSelectedId(null) }}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"><DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>冲突处理经验审查</DialogTitle></DialogHeader><div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="min-w-0 max-w-full space-y-4 break-words px-4 pb-4 pt-1">{selected && <>
      {error && <p role="alert" className="rounded-md border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
      {selected.origin && !selected.origin.sameCase && <p className="text-xs text-muted-foreground" data-testid="conflict-experience-origin">{i18n.t('conflictOriginLine', { case: selected.origin.caseNo || selected.origin.caseTitle || selected.origin.caseId, product: selected.origin.productName ?? '—', relation: i18n.t(selected.origin.sameCustomer ? 'conflictOriginSameCustomer' : 'conflictOriginOtherCustomer') })}</p>}
      {selected.failureReasons.length > 0 && <p role="alert" className="text-sm text-destructive">平台评测未就绪：{selected.failureReasons.join("；")}。请重新专项分析或刷新平台状态。</p>}
      <p className="text-sm">{selected.candidate.outcome === 'undecidable' ? '调查结论：暂不能决定' : '建议取值：'}<strong>{selected.candidate.outcome === 'undecidable' ? '' : JSON.stringify(selected.candidate.selectedValue)}</strong></p><p className="whitespace-pre-wrap text-sm leading-6">{selected.candidate.rationale}</p><div className="rounded-lg bg-muted p-3 text-sm"><strong>适用限制</strong><p className="mt-1 whitespace-pre-wrap leading-6">{selected.candidate.limitations}</p></div>
      {selected.research && <div className="space-y-3 text-sm"><strong>本次原文调查</strong>{selected.research.findings.map((f, i) => <div key={i} className="space-y-2 rounded-lg border p-3"><p>{JSON.stringify(f.value)} · {{ applicable: '适用', not_applicable: '不适用', unclear: '适用性未明确' }[f.applicability]}</p><p>{f.scopeReason}</p>{([['取值依据', f.valueEvidence], ['适用范围依据', f.scopeEvidence]] as const).map(([label, refs]) => <div key={label}><strong>{label}</strong>{refs.length ? refs.map((e, n) => <p key={n} className="whitespace-pre-wrap break-words border-l-2 pl-2 text-xs leading-6">{runtime.sources.find(s => s.id === e.sourceId)?.name ?? '来源文档'}{e.page ? ` · 第 ${e.page} 页` : ''}：{e.quote}</p>) : <p className="text-xs text-muted-foreground">尚无明确依据</p>}</div>)}</div>)}</div>}
      <div className="space-y-2 text-xs"><strong>必须同时匹配的原文条件</strong>{selected.candidate.signals.map((signal, i) => <p key={i} className="border-l-2 pl-2 leading-6">{JSON.stringify(signal.value)}：{signal.quoteContains}</p>)}</div>
      <p className="text-xs leading-6 text-muted-foreground">自动检查只验证证据和适用边界，不证明建议值的工程正确性。请核对双方原文及选择依据。调查经验还要求本产品已审核的原文范围保持一致；其他产品需核对自己的适用条件。未匹配时保留冲突。</p>
      {selected.evaluation ? <ul className="space-y-2 text-xs">{selected.evaluation.checks.map(c => <li key={c.checkId}>{c.passed ? '✓' : '×'} {checkLabels[c.checkId] ?? c.checkId}</li>)}</ul> : <p className="text-sm">{selected.candidate.outcome === 'undecidable' ? '调查证据已保存，请补充适用条件或人工处理当前特征。此结果不会发布为取值经验。' : '自动测试尚未完成，稍后刷新。'}</p>}
      {selectedCurrent && selected.evaluation && selected.status === 'tested' && <div className="space-y-3 border-t pt-3"><Textarea aria-label="冲突经验审核依据" value={reason} onChange={e => setReason(e.target.value)} placeholder="说明原文核对结果、选择依据和适用边界（至少 10 个字符）" /><div className="flex flex-wrap justify-end gap-2">{(['rejected', 'approved'] as const).map(decision => <Button key={decision} variant={decision === 'approved' ? 'default' : 'outline'} disabled={busy || reason.trim().length < 10 || !runtime.permissions.includes('review_conflict_experience') || (decision === 'approved' && !selected.evaluation?.passed)} onClick={() => onAction('review_conflict_experience', { requestId: selected.id, candidateHash: selected.candidateHash, evaluationRunId: selected.evaluation!.runId, reason, decision })}>{decision === 'approved' ? '确认发布经验' : '拒绝此建议'}</Button>)}</div></div>}
      {selected.receiptId && <p className="break-all text-xs text-muted-foreground">写入回执：{selected.receiptId}</p>}
    </>}</div></div></DialogContent></Dialog>
  </section>
}
