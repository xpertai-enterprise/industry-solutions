import { formatFeatureUnit } from '../../domain/feature-value-format'
import { ReferenceMappingBadge, ReferenceMappingEvidence } from './ReferenceMappingEvidence'
import * as React from 'react'
import { z } from 'zod/v3'
import {
  AlertCircleIcon,
  BoxIcon,
  CheckmarkCircle02Icon,
  HelpCircleIcon,
  Loading03Icon,
  MinusSignIcon,
  NetworkIcon,
  Search01Icon,
  Target01Icon
} from '@hugeicons/core-free-icons'
import { Icon, Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, Input, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Popover, PopoverTrigger, PopoverContent } from '@xpert-ai/plugin-shadcn-ui'
import { comparisonMatrixSchema, type ComparisonQuery, type ComparisonMatrix, type ComparisonCell, type ComparisonRow } from '../../document-bom/comparison-contracts'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import type { StudioI18n } from './i18n'
import { filteredComparisonColumns, admissionMessage, cellMessage, cellTone } from './comparison-state'
import { comparisonRequest } from './comparison-gateway'
import { StructureComparisonDialog } from './StructureComparisonDialog'
import { REFERENCE_MATCH_ALGORITHM } from '../../domain/pbom-reference-structure'

export function CandidateComparisonDialog({ open, onOpenChange, query, i18n, browsedId, onBrowse }: { browsedId?: string; onBrowse?: (id: string) => void; open: boolean; onOpenChange: (open: boolean) => void; query: ComparisonQuery; i18n: StudioI18n }) {
  const [matrix,setMatrix] = React.useState<ComparisonMatrix>(), [page,setPage] = React.useState(1), [retry,setRetry] = React.useState(0)
  const [search,setSearch] = React.useState(''), [differences,setDifferences] = React.useState(false), [showExcluded,setShowExcluded] = React.useState(false)
  const [busy,setBusy] = React.useState(false), [failed,setFailed] = React.useState(false), [candidate,setCandidate] = React.useState<string>()
  const trigger = React.useRef<HTMLElement | null>(null)
  React.useEffect(() => { setPage(1); setMatrix(undefined); setSearch(''); setDifferences(false); setCandidate(undefined) }, [query.caseId,query.productLineId,query.mode,query.searchId])
  React.useEffect(() => {
    if (!open) return
    let active = true; setBusy(true); setFailed(false)
    void remoteBridge.requestData(comparisonRequest(query,'candidate_comparison',page)).then(value => {
      const result = z.object({ item: comparisonMatrixSchema }).parse(value)
      if (active) setMatrix(result.item)
    }).catch(() => { if (active) setFailed(true) }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [open,query.caseId,query.productLineId,query.mode,query.searchId,page,retry])
  const columns = matrix ? filteredComparisonColumns(matrix,search,differences) : []
  const tableHost = React.useRef<HTMLDivElement>(null), [headerHeight,setHeaderHeight] = React.useState(80)
  React.useEffect(()=>{ const header=tableHost.current?.querySelector('thead'); if(!header)return; const observer=new ResizeObserver(()=>setHeaderHeight(header.getBoundingClientRect().height)); observer.observe(header); return ()=>observer.disconnect() },[matrix,columns.length,busy])
  const groups: { key: string; size: number }[] = []
  for (const column of columns) { const last = groups.at(-1); if (last?.key === column.group) last.size++; else groups.push({key:column.group,size:1}) }
  const structure = (id: string) => { trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setCandidate(id) }
  const score = (value: number | null) => value === null ? '—' : `${value}%`
  const identity = 'sticky left-0 z-10 min-w-60 max-w-72 bg-background'
  const renderRow = (row: ComparisonRow, baseline = false) => <TableRow key={row.id} data-state={browsedId === row.id ? 'selected' : undefined} data-testid={`comparison-row-${row.id}`}>
    <TableCell className={identity}><div className="flex items-start gap-2"><Icon icon={BoxIcon} className="mt-0.5 size-4 shrink-0 text-muted-foreground"/><div>{onBrowse && !baseline ? <Button variant="link" size="sm" className="h-auto p-0 text-left font-medium" aria-pressed={browsedId === row.id} aria-label={`${i18n.t('matchBrowse')} ${row.code}`} onClick={()=>onBrowse(row.id)}>{row.code}</Button> : <span className="font-medium">{baseline ? `${i18n.t('compareOriginal')} · ` : ''}{row.code}</span>}{row.version && <span className="ml-2 text-muted-foreground">{row.version}</span>}<p className="mt-1 max-w-60 truncate text-xs text-muted-foreground" title={row.name}>{row.name}</p>{row.referenceSummary && <div className="mt-1 max-w-60 space-y-1 whitespace-normal text-xs text-muted-foreground"><p>{i18n.t('matchKnownAndUnknown', { matched: row.referenceSummary.matched, total: row.referenceSummary.compared, differences: row.referenceSummary.mismatched ?? row.referenceSummary.compared-row.referenceSummary.matched-row.referenceSummary.unresolved, unknown: row.referenceSummary.unresolved })}</p>{row.referenceSummary.core && <p>{i18n.t('matchCoreCoverage', { matched: row.referenceSummary.core.matched, total: row.referenceSummary.core.compared, differences: row.referenceSummary.core.mismatched, unknown: row.referenceSummary.core.unresolved })}</p>}</div>}</div></div></TableCell>
    <TableCell><span className={row.admission === 'blocked' ? 'text-[var(--studio-danger)]' : row.admission === 'unresolved' || row.referenceSummary?.required === 0 ? 'text-muted-foreground' : 'text-[var(--studio-success)]'}>{i18n.t(row.admission === 'passed' && row.referenceSummary?.required === 0 ? 'compareNoMandatory' : admissionMessage[row.admission])}</span></TableCell>
    {columns.map(column => <TableCell key={column.key} className={cellTone(row.cells[column.key]?.status ?? 'unassessed')}><ComparisonValue cell={row.cells[column.key]} name={column.name} i18n={i18n}/></TableCell>)}
    <TableCell className="tabular-nums">{baseline ? '—' : score(row.featureScore)}</TableCell><TableCell className="tabular-nums">{baseline ? '—' : row.structureScore === null && query.mode === 'reference' ? i18n.t('compareStructureUnassessed') : score(row.structureScore)}</TableCell>
    <TableCell className="sticky right-0 z-10 bg-background">{!baseline && <Button size="sm" variant="link" onClick={() => structure(row.id)} className="whitespace-nowrap text-[var(--studio-info)]"><Icon icon={NetworkIcon} className="size-4"/>{i18n.t('compareStructure')}</Button>}</TableCell>
  </TableRow>
  return <Dialog open={open} onOpenChange={value => { if (!value) setCandidate(undefined); onOpenChange(value) }}><DialogContent className="flex h-[min(88dvh,900px)] w-[96vw] max-w-[1440px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1440px]" data-testid="candidate-comparison-dialog">
    <DialogHeader className="shrink-0 border-b p-5 pr-12"><DialogTitle>{i18n.t(query.mode === 'reference' ? 'compareReferences' : 'compareMaterials')}</DialogTitle><DialogDescription>{matrix?.targetName} {matrix && `· ${i18n.t('compareModel',{version:matrix.context})}`}</DialogDescription></DialogHeader>
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-5 py-3"><div className="flex flex-wrap items-center gap-3"><div className="inline-flex rounded-md border p-0.5"><Button size="sm" variant={!differences ? 'secondary' : 'ghost'} aria-pressed={!differences} onClick={() => setDifferences(false)}>{i18n.t('compareAll')}</Button><Button size="sm" variant={differences ? 'secondary' : 'ghost'} aria-pressed={differences} onClick={() => setDifferences(true)}>{i18n.t('compareDifferences')}</Button></div><div className="relative"><Icon icon={Search01Icon} className="absolute left-2.5 top-2.5 size-4 text-muted-foreground"/><Input className="w-56 pl-9" value={search} onChange={e => setSearch(e.target.value)} placeholder={i18n.t('compareSearch')} aria-label={i18n.t('compareSearch')}/></div></div><p className="text-xs text-muted-foreground">{i18n.t(query.mode === 'reference' ? matrix?.orderingVersion === REFERENCE_MATCH_ALGORITHM ? 'compareReferenceOrder' : 'compareOldReferenceOrder' : 'compareSelectionOrder')}</p></div>
    {matrix?.stale && <p role="status" className="mx-5 mb-2 text-sm text-[var(--studio-warning)]">{i18n.t('compareStale')}</p>}
    {failed ? <div role="alert" className="grid flex-1 place-content-center gap-3 text-center text-sm"><p>{i18n.t('compareError')}</p><Button variant="outline" onClick={() => setRetry(x=>x+1)}>{i18n.t('compareRetry')}</Button></div> : busy ? <div role="status" className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"><Icon icon={Loading03Icon} className="size-4 animate-spin"/>{i18n.t('compareLoading')}</div> : matrix ? <>
      <div ref={tableHost} className="min-h-0 w-full flex-1 overflow-auto border-y [&_[data-slot=table-container]]:overflow-visible" data-testid="comparison-scroll"><div className="w-max min-w-full px-4">
        <Table className="min-w-full [&_th]:whitespace-nowrap [&_td]:whitespace-nowrap"><TableHeader className="sticky top-0 z-30 bg-muted"><TableRow><TableHead colSpan={2}>{i18n.t('compareObject')}</TableHead>{groups.map((group,index)=><TableHead key={`${group.key}:${index}`} colSpan={group.size} className="border-l">{group.key === 'engineering_constraints' ? i18n.t('compareConstraintsGroup') : group.key}</TableHead>)}<TableHead colSpan={3} className="border-l">{i18n.t('compareScoresHint')}</TableHead></TableRow>
          <TableRow><TableHead className="sticky left-0 z-30 bg-muted">{i18n.t('compareObject')}</TableHead><TableHead>{i18n.t('compareAdmission')}</TableHead>{columns.map(c=><TableHead key={c.key} className="min-w-36"><span>{c.name}{c.unit ? ` (${c.unit})` : ''}</span>{(c.required || c.priority === 'core') && <span className="mt-1 block text-xs font-normal text-muted-foreground">{i18n.t(c.required ? 'compareRequired' : 'matchCoreFeature')}</span>}</TableHead>)}<TableHead>{i18n.t(query.mode === 'reference' ? 'compareFeatureScore' : 'compareConstraintScore')}</TableHead><TableHead>{i18n.t('compareStructureScore')}</TableHead><TableHead className="sticky right-0 bg-muted">{i18n.t('compareActions')}</TableHead></TableRow>
        </TableHeader><TableBody>
          <TableRow style={{top:headerHeight}} className="sticky z-20 bg-accent" data-testid="comparison-target"><TableCell className="sticky left-0 z-20 bg-accent font-medium"><span className="flex items-center gap-2"><Icon icon={Target01Icon} className="size-4"/>{i18n.t(query.mode === 'reference' ? 'compareTarget' : 'compareComponentTarget')}</span></TableCell><TableCell>—</TableCell>{columns.map(c=><TableCell key={c.key}><span title={c.source}>{c.target === null ? i18n.t('compareMissingValue') : formatFeatureUnit(c.target, c.unit)}</span></TableCell>)}<TableCell>—</TableCell><TableCell>—</TableCell><TableCell className="sticky right-0 bg-accent">—</TableCell></TableRow>
          {matrix.baseline && renderRow(matrix.baseline,true)}{matrix.rows.filter(row=>row.admission !== 'blocked').map(row=>renderRow(row))}
          {matrix.rows.some(row=>row.admission === 'blocked') && <TableRow><TableCell colSpan={columns.length+5}><Button variant="ghost" className="w-full justify-start" aria-expanded={showExcluded} onClick={()=>setShowExcluded(v=>!v)}>{i18n.t('compareExcluded',{count:matrix.rows.filter(row=>row.admission === 'blocked').length})}</Button></TableCell></TableRow>}
          {showExcluded && matrix.rows.filter(row=>row.admission === 'blocked').map(row=>renderRow(row))}
          {!matrix.rows.length && <TableRow><TableCell colSpan={columns.length+5} className="h-32 text-center text-muted-foreground">{i18n.t('compareEmpty')}</TableCell></TableRow>}
        </TableBody></Table>
      </div></div>
      {!columns.length && <p className="px-5 pt-2 text-xs text-muted-foreground">{i18n.t('compareNoColumns')}</p>}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"><div className="flex flex-wrap gap-4">{(['matched','different','blocked','unknown'] as const).map(status=><span key={status} className={`inline-flex items-center gap-1 ${cellTone(status)}`}><CellIcon status={status}/>{i18n.t(cellMessage[status])}</span>)}</div><span className="text-muted-foreground">{i18n.t('compareCoverage',{scanned:matrix.scanned ?? '—',count:matrix.rows.length})}</span></div>
    </> : null}
    <DialogFooter className="mx-0 mb-0 flex shrink-0 flex-row flex-wrap items-center justify-between gap-3 border-t px-5 py-3 sm:justify-between"><div className="space-y-1 text-xs text-muted-foreground"><p>{i18n.t('compareReviewOnly')}</p>{matrix && !matrix.complete && <p>{i18n.t('comparePartial')}</p>}</div><div className="flex items-center gap-3"><Button size="sm" variant="outline" disabled={busy || page<=1} onClick={()=>setPage(p=>p-1)}>{i18n.t('selectionPrevious')}</Button><span className="text-xs tabular-nums">{i18n.t('comparePage',{total:matrix?.total ?? 0,page,pages:Math.max(1,Math.ceil((matrix?.total ?? 0)/20))})}</span><Button size="sm" variant="outline" disabled={busy || page*20 >= (matrix?.total ?? 0)} onClick={()=>setPage(p=>p+1)}>{i18n.t('selectionNext')}</Button><Button onClick={()=>onOpenChange(false)}>{i18n.t('compareDone')}</Button></div></DialogFooter>
    <StructureComparisonDialog candidateId={candidate} query={query} i18n={i18n} onClose={()=>setCandidate(undefined)} onReturnFocus={()=>trigger.current?.focus()}/>
  </DialogContent></Dialog>
}
function CellIcon({status}: {status:ComparisonCell['status']}) { const icon = status === 'matched' ? CheckmarkCircle02Icon : status === 'different' || status === 'blocked' ? AlertCircleIcon : status === 'unknown' ? HelpCircleIcon : MinusSignIcon; return <Icon icon={icon} className="size-3.5 shrink-0"/> }
function ComparisonValue({cell,name,i18n}: {cell?:ComparisonCell;name:string;i18n:StudioI18n}) {
  const actual = cell ?? {value:null,unit:'',status:'unassessed' as const}
  return <Popover><PopoverTrigger asChild><Button variant="ghost" size="sm" className="h-auto max-w-60 justify-start whitespace-normal px-0 py-1 text-left font-normal text-inherit" aria-label={`${name}: ${actual.value ?? i18n.t('compareMissingValue')} · ${i18n.t(cellMessage[actual.status])}`}><span>{actual.value === null ? i18n.t('compareMissingValue') : formatFeatureUnit(actual.value, actual.unit)}</span><ReferenceMappingBadge mappings={actual.referenceMappings} i18n={i18n}/>{actual.status !== 'matched' && <CellIcon status={actual.status}/>}</Button></PopoverTrigger><PopoverContent className="max-h-72 overflow-auto text-sm"><p className="font-medium">{name} · {i18n.t(cellMessage[actual.status])}</p><p className="mt-2 whitespace-pre-wrap break-words">{actual.value === null ? i18n.t('compareMissingValue') : formatFeatureUnit(actual.value, actual.unit)}</p>{actual.evidence && <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted-foreground">{i18n.t('compareSource')}：{actual.evidence}</p>}<ReferenceMappingEvidence mappings={actual.referenceMappings} i18n={i18n}/></PopoverContent></Popover>
}
