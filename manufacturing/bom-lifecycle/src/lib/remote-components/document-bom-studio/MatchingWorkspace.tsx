import { formatFeatureUnit } from '../../domain/feature-value-format'
import { ReferenceMappingBadge, ReferenceMappingEvidence } from './ReferenceMappingEvidence'
import { CandidateComparisonDialog } from './CandidateComparisonDialog'
import { ReferenceStructureSummary, ReferenceStructureDetails } from './ReferenceStructureDetails'
import * as React from 'react'
import {
  AlertCircleIcon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  CogIcon,
  FileTextIcon,
  ListFilterIcon,
  Search01Icon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Input, Label, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioProduct } from '../../document-bom/contracts'
import { summarizeObjectMatch, type ObjectComparison } from '../../domain/pbom-object-comparison'
import { REFERENCE_MATCH_ALGORITHM } from '../../domain/pbom-reference-structure'
import { activeMatchCandidate, canAssessCandidate, candidateAssessmentKey, candidateBlockers, candidateObjectRows, matchObjectGroups, recommendationReasonKey } from './matching-workspace-state'
import type { StudioI18n } from './i18n'

import { PbomReferenceLink } from './PbomReferenceLink'

const statusKeys = { matched: 'matchStatusMatched', case_missing: 'matchStatusInput', reference_missing: 'matchStatusMissing', value_mismatch: 'matchStatusValue', unit_mismatch: 'matchStatusUnit', object_missing: 'matchStatusObject', object_ambiguous: 'matchStatusAmbiguous', condition_unresolved: 'matchStatusCondition', contract_mismatch: 'matchStatusContract', reference_mapping_unresolved: 'matchMappingPending' } as const
function Difference({ row, i18n }: { row: ObjectComparison; i18n: StudioI18n }) {
  return <span className={`inline-flex items-center gap-2 ${row.status === 'matched' ? 'text-muted-foreground' : 'text-[var(--studio-warning)]'}`}>{row.status === 'matched' ? <Icon icon={CheckmarkCircle02Icon} className="size-4 shrink-0" /> : <Icon icon={AlertCircleIcon} className="size-4 shrink-0" />}{i18n.t(statusKeys[row.status])}</span>
}
const valueText = (value: string | null, unit: string | null, i18n: StudioI18n) => value === null ? i18n.t('matchUnknown') : formatFeatureUnit(value, unit)
export function MatchingWorkspace({ product, i18n, candidateId, onCandidateChange, returnViewKey }: { returnViewKey?: string; product: StudioProduct; i18n: StudioI18n; candidateId?: string; onCandidateChange?: (id: string) => void }) {
  const [comparisonOpen, setComparisonOpen] = React.useState(false)
  const [localCandidate, setLocalCandidate] = React.useState<string>()
  const candidate = activeMatchCandidate(product, candidateId ?? localCandidate)
  const [search, setSearch] = React.useState(''), [onlyDifferences, setOnlyDifferences] = React.useState(true), [showSatisfied, setShowSatisfied] = React.useState(false)
  const [expanded, setExpanded] = React.useState(new Set<string>())
  const triggerRef = React.useRef<HTMLElement | null>(null)
  const [panel, setPanel] = React.useState<'basis' | ObjectComparison | null>(null)
  const openPanel = (next: Exclude<typeof panel, null>) => { if (!panel) triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setPanel(next) }
  const rows = React.useMemo(() => candidate ? candidateObjectRows(candidate, product) : [], [candidate, product.features])
  const groups = React.useMemo(() => matchObjectGroups(rows), [rows])
  const summary = rows.length ? summarizeObjectMatch(rows) : candidate?.objectSummary ?? summarizeObjectMatch(rows)
  React.useEffect(() => { setExpanded(new Set(groups.length ? [groups[0].key] : [])); setPanel(null) }, [candidate?.id])
  const choose = (id: string) => { setLocalCandidate(id); onCandidateChange?.(id); setPanel(null) }
  const toggle = (key: string) => setExpanded(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const query = search.trim().toLocaleLowerCase()
  const matches = (row: ObjectComparison) => !query || [row.featureKey, row.featureName, row.objectName, row.nodeKey, row.caseValue, row.referenceValue].some(v => v?.toLocaleLowerCase().includes(query))
  const visible = groups.map(group => ({ ...group, rows: group.rows.filter(matches) })).filter(group => group.rows.length && (!onlyDifferences || showSatisfied || query || group.rows.some(r => r.status !== 'matched')))
  if (!candidate) return <div className="flex min-h-60 items-center justify-center gap-3 text-sm text-muted-foreground" data-testid="matching-empty"><Icon icon={FileTextIcon} className="size-6" />{i18n.t(product.featureSnapshotId ? 'matchNoCandidates' : 'confirmFeaturesBeforeMatch')}</div>
  const reference = `${candidate.code} · ${i18n.t('matchSourceVersion', { version: candidate.version })}`
  const blockers = candidateBlockers(candidate, product)
  const assessable = canAssessCandidate(candidate)
  const assessmentHelp = candidate.admission === 'blocked' || candidate.admission === 'unresolved' ? 'matchBlockedHelp' : !assessable ? candidate.assessment?.reason === 'structure_invalid' ? 'matchUnavailableHelp' : 'matchRematchHelp' : candidate.assessment?.state === 'matched' ? 'matchMatchedHelp' : 'matchAssessmentHelp'
  return <section className="space-y-3" data-testid="matching-workspace">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3">
      <div className="flex min-w-0 items-start gap-3"><Icon icon={FileTextIcon} className="mt-0.5 size-5 shrink-0" /><div className="min-w-0"><div className="flex flex-wrap items-center gap-3"><span className="text-sm font-medium">{i18n.t(candidate.selected ? 'matchAdopted' : assessable && candidate.id === product.candidates[0]?.id ? 'matchRecommended' : 'matchCurrentCandidate')}</span><h2 className="break-words text-sm font-semibold">{reference}</h2>{!candidate.selected && assessable && candidate.id === product.candidates[0]?.id && <Badge variant="outline" className="studio-status" data-tone="info">{i18n.t('matchRecommendedBadge')}</Badge>}</div>
        <p className="mt-1 text-xs text-muted-foreground">{i18n.t(candidateAssessmentKey(candidate))}</p>
        {!candidate.selected && assessable && candidate.id === product.candidates[0]?.id && <p className="mt-1 text-xs text-muted-foreground">{i18n.t(recommendationReasonKey(product))}</p>}
      </div></div><div className="flex flex-wrap gap-2"><PbomReferenceLink rootId={candidate.id} i18n={i18n} returnTo={returnViewKey ? { viewKey: returnViewKey, caseId: product.caseId, productLineId: product.id, candidateId: candidate.id } : undefined}/><Button variant="outline" size="sm" className="text-xs" onClick={() => setComparisonOpen(true)}><Icon icon={ListFilterIcon} className="size-4" />{i18n.t('matchOtherCandidates')}</Button></div>
    </div>
    <section className="rounded-lg border px-4 py-3" aria-label={i18n.t(candidateAssessmentKey(candidate))} data-testid="reference-assessment">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">{candidate.assessment?.state === 'matched' ? <Icon icon={CheckmarkCircle02Icon} className="size-4 text-[var(--studio-success)]"/> : <Icon icon={AlertCircleIcon} className="size-4 text-[var(--studio-warning)]"/>}{i18n.t(candidateAssessmentKey(candidate))}</h3>
        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => openPanel('basis')}>{i18n.t('matchAssessmentDetails')}<Icon icon={ArrowRight01Icon} className="size-4"/></Button>
      </div>
      {rows.length > 0 && <div className="my-2 space-y-1 text-xs text-muted-foreground">
        <p>{summary.core ? i18n.t('matchCoreCoverage', { matched: summary.core.matched, total: summary.core.compared, differences: summary.core.mismatched, unknown: summary.core.unresolved }) : i18n.t('matchCoreNotConfigured')}</p>
        <p>{i18n.t('matchKnownAndUnknown', { matched: summary.matched, total: summary.compared, differences: summary.mismatched ?? summary.compared-summary.matched-summary.unresolved, unknown: summary.unresolved })}</p>
        {blockers.length > 0 && <p className="text-[var(--studio-warning)]">{i18n.t('matchBlockedTitle', { count: blockers.length })}</p>}
      </div>}
      <ReferenceStructureSummary candidate={candidate} i18n={i18n}/>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{i18n.t(product.matchRetrieval?.version === REFERENCE_MATCH_ALGORITHM ? 'matchRankingBasis' : 'matchOldRanking')}</p>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{i18n.t(assessmentHelp)}</p>
    </section>
    <div className="overflow-hidden rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2"><div className="flex flex-wrap items-center gap-3"><h3 className="text-sm font-semibold">{i18n.t('matchDifferences')}</h3><Label className="flex items-center gap-2 text-xs"><Switch checked={onlyDifferences} onCheckedChange={value => { setOnlyDifferences(value); setShowSatisfied(false) }} />{i18n.t('onlyDifferences')}</Label></div><div className="relative w-full max-w-72"><Icon icon={Search01Icon} className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><Input aria-label={i18n.t('matchSearch')} placeholder={i18n.t('matchSearch')} value={search} onChange={e => setSearch(e.target.value)} className="h-8 pl-8 text-xs md:text-xs" /></div></div>
      <Table variant="sm" className="min-w-[760px] table-fixed [&_[data-slot=table-cell]]:whitespace-normal [&_button]:text-xs" aria-label={i18n.t('matchDifferences')}>
        <TableHeader><TableRow className="bg-muted/40"><TableHead className="w-[28%]">{i18n.t('matchObjectFeature')}</TableHead><TableHead className="w-[16%]">{i18n.t('matchOrderValue')}</TableHead><TableHead className="w-[16%]">{i18n.t('matchReferenceValue')}</TableHead><TableHead className="w-[15%]">{i18n.t('matchDifference')}</TableHead><TableHead className="w-[25%]">{i18n.t('matchImpact')}</TableHead></TableRow></TableHeader>
        <TableBody>{visible.map(group => {
          const open = expanded.has(group.key) || Boolean(query), differenceCount = group.rows.filter(r => r.status !== 'matched').length
          const first = group.rows[0], compact = !open && group.rows.length === 1
          return <React.Fragment key={group.key}><TableRow data-testid={`match-object-${group.key}`}><TableCell><Button variant="ghost" className="h-auto w-full justify-start gap-1.5 whitespace-normal p-0 text-left" aria-expanded={open} onClick={() => toggle(group.key)} onKeyDown={e => { if (e.key === 'ArrowRight' && !open || e.key === 'ArrowLeft' && open) { e.preventDefault(); toggle(group.key) } }} style={{ paddingLeft: group.depth * 16 }}><Icon icon={ArrowRight01Icon} className={`size-4 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} /><Icon icon={CogIcon} className="size-4 shrink-0" /><span className="min-w-0"><span className="block font-medium">{group.name}</span><span className="mt-0.5 block break-words text-xs font-normal text-muted-foreground">{group.nodeKey ? i18n.t('matchLocation', { key: group.nodeKey }) : first.ownerRef !== 'root' ? first.ownerRef : ''}{compact ? ` · ${first.featureName}` : ''}</span></span></Button></TableCell>
            <TableCell className="break-words">{compact && valueText(first.caseValue, first.caseUnit, i18n)}</TableCell><TableCell className="break-words">{compact && <>{valueText(first.referenceValue, first.referenceUnit, i18n)}<ReferenceMappingBadge mappings={first.referenceMappings} i18n={i18n}/></>}</TableCell><TableCell>{compact ? <Difference row={first} i18n={i18n} /> : i18n.t('matchCount', { count: differenceCount })}</TableCell><TableCell>{compact && <div className="flex items-center justify-between gap-2"><span>{first.required && first.status !== 'matched' ? i18n.t('matchKeyReview') : first.impacts.length ? i18n.t('matchImpactObjects', { names: first.impacts.join('、') }) : i18n.t('matchScopeOnly')}</span><Button variant="link" className="text-[var(--studio-info)]" size="xs" onClick={() => openPanel(first)}>{i18n.t('matchEvidence')}</Button></div>}</TableCell></TableRow>
            {open && group.rows.filter(r => !onlyDifferences || showSatisfied || Boolean(query) || r.status !== 'matched').map(row => <TableRow key={row.featureKey} data-testid={`match-feature-${row.featureKey}`}><TableCell><span className="block break-words pl-14" style={{ marginLeft: group.depth*16 }}>{row.featureName}</span></TableCell><TableCell className="break-words">{valueText(row.caseValue,row.caseUnit,i18n)}</TableCell><TableCell className="break-words">{valueText(row.referenceValue,row.referenceUnit,i18n)}<ReferenceMappingBadge mappings={row.referenceMappings} i18n={i18n}/></TableCell><TableCell><Difference row={row} i18n={i18n} /></TableCell><TableCell><div className="flex flex-wrap items-center justify-between gap-2"><span>{row.required && row.status !== 'matched' ? i18n.t('matchKeyReview') : row.impacts.length ? i18n.t('matchImpactObjects', { names: row.impacts.join('、') }) : i18n.t('matchScopeOnly')}</span><Button variant="link" className="text-[var(--studio-info)]" size="xs" onClick={() => openPanel(row)}>{i18n.t('matchEvidence')}</Button></div></TableCell></TableRow>)}
          </React.Fragment>
        })}{!visible.length && <TableRow><TableCell colSpan={5} className="p-8 text-center text-muted-foreground">{i18n.t('matchNoRows')}</TableCell></TableRow>}
        {onlyDifferences && !query && summary.satisfiedObjects > 0 && <TableRow><TableCell colSpan={5}><Button variant="ghost" className="h-auto justify-start gap-1.5 p-0 text-left" aria-expanded={showSatisfied} onClick={() => setShowSatisfied(!showSatisfied)}><Icon icon={ArrowRight01Icon} className={`size-4 ${showSatisfied ? 'rotate-90' : ''}`} /><Icon icon={CheckmarkCircle02Icon} className="size-4" /><span><span className="block">{i18n.t('matchSatisfied',{count:summary.satisfiedObjects})}</span><span className="mt-0.5 block text-xs font-normal text-muted-foreground">{i18n.t('matchExpandSatisfied')}</span></span></Button></TableCell></TableRow>}
        </TableBody>
      </Table><div className="border-t px-3 py-2"><Button variant="link" className="h-6 p-0 text-xs text-[var(--studio-info)]" onClick={() => openPanel('basis')}><Icon icon={FileTextIcon} className="size-4" />{i18n.t('matchBasis')}</Button></div>
    </div>
    <CandidateComparisonDialog browsedId={candidate.id} onBrowse={choose} open={comparisonOpen} onOpenChange={setComparisonOpen} query={{ caseId: product.caseId, productLineId: product.id, mode: 'reference' }} i18n={i18n}/>
    <Sheet open={panel !== null} onOpenChange={open => { if (!open) setPanel(null) }}><SheetContent onCloseAutoFocus={e => { e.preventDefault(); triggerRef.current?.focus() }} className="flex w-full min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"><SheetHeader className="shrink-0 border-b px-4 py-3 pr-12"><SheetTitle>{i18n.t('matchBasisTitle')}</SheetTitle><SheetDescription>{reference}</SheetDescription></SheetHeader><div className="min-h-0 flex-1 overflow-auto"><div className="space-y-4 p-4">
      {panel === 'basis' ? <><ReferenceStructureDetails candidate={candidate} product={product} i18n={i18n}/><p className="text-sm">{i18n.t('matchCoverage',{total:summary.compared,matched:summary.matched,unresolved:summary.unresolved})}</p><p className="text-sm leading-6 text-muted-foreground">{i18n.t('matchBasisHint')}</p>{groups.map(g => <div key={g.key} className="border-t pt-3"><p className="font-medium">{g.name}</p><p className="mt-1 break-words text-xs text-muted-foreground">{g.nodeKey ?? g.rows[0].ownerRef}</p>{g.rows.map(r => <Button key={r.featureKey} variant="ghost" className="mt-1 h-auto w-full justify-between gap-3 whitespace-normal text-left" onClick={() => openPanel(r)}>{r.featureName}<Difference row={r} i18n={i18n} /></Button>)}</div>)}</> : panel && <><div><h4 className="font-medium">{panel.objectName} / {panel.featureName}</h4><div className="mt-3"><Difference row={panel} i18n={i18n} /></div></div><section><h4 className="text-sm font-medium">{i18n.t('matchMapping')}</h4><p className="mt-2 break-words text-sm text-muted-foreground">{panel.objectName} · {panel.nodeKey ?? panel.ownerRef}</p>{panel.mappingCandidates.length > 1 && <ul className="mt-2 space-y-1 text-sm">{panel.mappingCandidates.map(n => <li key={n.key}>{n.name} · {n.key}</li>)}</ul>}</section><section><h4 className="text-sm font-medium">{i18n.t('matchRule')}</h4><p className="mt-2 text-sm text-muted-foreground">{i18n.t(({ exact: 'matchExact', set_contains: 'matchSet', numeric_range: 'matchRange', semantic: 'matchSemantic' } as const)[panel.mode as 'exact'] ?? 'matchExact')} · {i18n.t(panel.required ? 'matchCritical' : panel.priority === 'core' ? 'matchCoreVariable' : 'matchVariable')}</p><p className="mt-2 text-sm text-muted-foreground">{panel.impacts.length ? i18n.t('matchImpactObjects',{names:panel.impacts.join('、')}) : i18n.t('matchNoImpact')}</p></section><section><h4 className="text-sm font-medium">{i18n.t('matchSource')}</h4>{panel.evidence.length ? panel.evidence.map((e,index) => <blockquote key={`${e.sourceId}:${index}`} className="mt-3 border-l-2 pl-3 text-sm leading-6"><p className="whitespace-pre-wrap break-words">{e.quote}</p><p className="mt-1 text-xs text-muted-foreground">{e.sourceRevision}{e.page ? ` · ${i18n.t('page')} ${e.page}` : ''}</p></blockquote>) : <p className="mt-2 text-sm text-muted-foreground">{i18n.t('matchMissingEvidence')}</p>}</section><ReferenceMappingEvidence mappings={panel.referenceMappings} i18n={i18n}/><section><h4 className="text-sm font-medium">{i18n.t('matchReferenceSource')}</h4><p className="mt-2 break-words text-sm text-muted-foreground">{reference} · {panel.referenceEvidence ?? i18n.t('matchUnknown')}</p><div className="mt-3"><PbomReferenceLink rootId={candidate.id} i18n={i18n} returnTo={returnViewKey ? { viewKey: returnViewKey, caseId: product.caseId, productLineId: product.id, candidateId: candidate.id } : undefined}/></div></section></>}
    </div></div></SheetContent></Sheet>
  </section>
}
