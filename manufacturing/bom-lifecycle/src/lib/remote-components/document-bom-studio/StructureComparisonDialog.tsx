import * as React from 'react'
import { z } from 'zod/v3'
import { AlertCircleIcon, ArrowLeft02Icon, Loading03Icon } from '@hugeicons/core-free-icons'
import { Icon, Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, Checkbox, Label } from '@xpert-ai/plugin-shadcn-ui'
import { comparisonStructureSchema, type ComparisonQuery, type ComparisonStructure, type ComparisonNode } from '../../document-bom/comparison-contracts'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import type { StudioI18n } from './i18n'
import { comparisonRequest } from './comparison-gateway'
import { differenceMessage, pairHasDifference } from './comparison-state'
import { ComparisonTreeCanvas } from './ComparisonTreeCanvas'
import { GraphEvidenceDetails } from './GraphEvidenceDetails'

export function StructureComparisonDialog({candidateId,query,i18n,onClose,onReturnFocus}: {candidateId?:string;query:ComparisonQuery;i18n:StudioI18n;onClose:()=>void;onReturnFocus:()=>void}) {
  const [data,setData] = React.useState<ComparisonStructure>(), [busy,setBusy] = React.useState(false), [failed,setFailed] = React.useState(false)
  const [retry,setRetry] = React.useState(0), [selected,setSelected] = React.useState(''), [sync,setSync] = React.useState(true)
  React.useEffect(()=>{
    if (!candidateId) return
    let active = true; setBusy(true); setFailed(false); setData(undefined)
    void remoteBridge.requestData(comparisonRequest(query,'candidate_structure',1,candidateId)).then(value=>{
      const next = z.object({item:comparisonStructureSchema}).parse(value).item
      if (active) { setData(next); setSelected((next.pairs.find(p=>p.differences.length && !p.differences.includes('context_only')) ?? next.pairs.find(p=>p.status === 'aligned') ?? next.pairs[0])?.key ?? '') }
    }).catch(()=>{if(active)setFailed(true)}).finally(()=>{if(active)setBusy(false)})
    return ()=>{active=false}
  },[candidateId,query.caseId,query.productLineId,query.mode,query.searchId,retry])
  const pair = data?.pairs.find(p=>p.key===selected)
  const target = data?.targetNodes.find(n=>n.key===pair?.target), candidate = data?.candidateNodes.find(n=>n.key===pair?.candidate)
  const differences = data?.pairs.filter(p=>pairHasDifference(p) && !p.differences.includes('context_only')) ?? []
  return <Dialog open={Boolean(candidateId)} onOpenChange={open=>{if(!open)onClose()}}><DialogContent className="flex h-[min(90dvh,940px)] w-[96vw] max-w-[1440px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1440px]" data-testid="structure-comparison-dialog" onCloseAutoFocus={event=>{event.preventDefault();onReturnFocus()}}>
    <DialogHeader className="shrink-0 border-b p-5 pr-12"><DialogTitle>{i18n.t('compareTreeTitle')}{data ? ` · ${data.title}` : ''}</DialogTitle><DialogDescription>{i18n.t('compareStructureScore')} {data?.structureScore === null || data?.structureScore === undefined ? '—' : `${data.structureScore}%`} · {i18n.t(query.mode==='reference'?'compareFeatureScore':'compareConstraintScore')} {data?.featureScore === null || data?.featureScore === undefined ? '—' : `${data.featureScore}%`}</DialogDescription></DialogHeader>
    <div className="flex shrink-0 items-center justify-between px-5 py-2"><Button variant="link" className="px-0" onClick={onClose}><Icon icon={ArrowLeft02Icon} className="size-4"/>{i18n.t('compareBack')}</Button><Label className="flex items-center gap-2"><Checkbox checked={sync} onCheckedChange={v=>setSync(v===true)}/>{i18n.t('compareSync')}</Label></div>
    {busy ? <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><Icon icon={Loading03Icon} className="size-4 animate-spin"/>{i18n.t('compareLoading')}</div> : failed ? <div role="alert" className="grid flex-1 place-content-center gap-3 text-center text-sm"><p>{i18n.t('compareError')}</p><Button variant="outline" onClick={()=>setRetry(v=>v+1)}>{i18n.t('compareRetry')}</Button></div> : data && <>
      {data.stale && <p role="status" className="mx-5 mb-2 text-sm text-[var(--studio-warning)]">{i18n.t('compareStale')}</p>}
      <div className="mx-5 grid min-h-0 flex-1 grid-cols-1 overflow-auto rounded-lg border lg:grid-cols-[minmax(0,1fr)_300px] lg:overflow-hidden">
        <ComparisonTreeCanvas data={data} selected={selected} onSelect={setSelected} sync={sync} i18n={i18n} componentMode={query.mode === 'component'}/>
        <aside className="space-y-5 overflow-y-auto border-t p-4 lg:border-l lg:border-t-0" aria-label={i18n.t('compareDiffList')}>
          <section><h3 className="text-sm font-semibold">{i18n.t('compareDiffList')} · {differences.length}</h3><div className="mt-3 max-h-44 space-y-2 overflow-auto">{differences.length ? differences.map(p=>{
            const node = data.targetNodes.find(n=>n.key===p.target) ?? data.candidateNodes.find(n=>n.key===p.candidate)
            return <Button key={p.key} variant={selected===p.key?'secondary':'ghost'} className="h-auto w-full justify-start whitespace-normal text-left text-xs" onClick={()=>setSelected(p.key)} aria-pressed={selected===p.key}><Icon icon={AlertCircleIcon} className="size-4 shrink-0 text-[var(--studio-warning)]"/><span>{node?.name ?? p.target ?? p.candidate}<span className="mt-1 block font-normal text-muted-foreground">{i18n.t(differenceMessage(p.differences[0] ?? 'occurrence_unresolved'))}</span></span></Button>
          }) : <p className="text-xs text-muted-foreground">{i18n.t('compareNoDiff')}</p>}</div></section>
          <section className="border-t pt-4"><h3 className="text-sm font-semibold">{i18n.t('compareIdentity')}</h3><div className="mt-3 space-y-3"><NodeDetails title={i18n.t('compareTargetLabel')} node={target} nodes={data.targetNodes} i18n={i18n} original={query.mode === 'component'}/><NodeDetails title={i18n.t('compareCandidateLabel')} node={candidate} nodes={data.candidateNodes} i18n={i18n}/></div>{pair?.differences.map(d=><p className="mt-2 break-words text-xs text-[var(--studio-warning)]" key={d}>{i18n.t(differenceMessage(d))}{d.includes(':') ? ` · ${d.slice(d.indexOf(':')+1)}` : ''}</p>)}</section>
          <section className="border-t pt-4"><h3 className="text-sm font-semibold">{i18n.t('compareSource')}</h3><p className="mt-2 break-words text-xs text-muted-foreground">{i18n.t('compareModel',{version:data.targetTitle})}</p><p className="mt-2 break-words text-xs text-muted-foreground">{data.candidateTitle}</p>{data.warnings.includes('ancestor_mapping_unverified') && <p className="mt-3 text-xs leading-5 text-muted-foreground">{i18n.t('compareAncestorUnknown')}</p>}</section>
        </aside>
      </div>
      <div className="max-h-36 shrink-0 space-y-2 overflow-auto px-5 py-3 text-xs text-muted-foreground"><p>{i18n.t('compareBounds',{target:data.targetNodes.length,targetTotal:data.targetTotal,candidate:data.candidateNodes.length,candidateTotal:data.candidateTotal})}</p>{!data.complete && <p>{i18n.t('compareWindow')}</p>}<p>{i18n.t('compareTreeEvidence')}</p>{data.graph ? <><p>{i18n.t('compareSavedGraph')}</p><GraphEvidenceDetails graph={data.graph} i18n={i18n}/></> : <p>{i18n.t('compareNoGraph')}</p>}</div>
    </>}
  </DialogContent></Dialog>
}
function NodeDetails({title,node,nodes,i18n,original=false}: {title:string;node?:ComparisonNode;nodes:ComparisonNode[];i18n:StudioI18n;original?:boolean}) {
  if (!node) return <p className="text-xs text-muted-foreground">{title}：{i18n.t('compareMappingUnknown')}</p>
  const values = [ ['compareNode',`${node.name} · ${node.key}`], ['compareParent',nodes.find(n=>n.key===node.parentKey)?.name ?? node.parentKey ?? '—'],
    [original ? 'compareOriginalMaterial' : 'compareMaterial',node.materialNo || '—'], ['compareRole',node.role || '—'], ['compareClass',node.materialClass || '—'],
    ['comparePosition',node.position || '—'], ['compareQuantity',node.quantity === null ? '—' : `${node.quantity} ${node.unit}`] ] as const
  return <div><p className="mb-2 text-xs font-medium">{title}</p><dl className="space-y-1.5 text-xs">{values.map(([label,value])=><div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2" key={label}><dt className="text-muted-foreground">{i18n.t(label)}</dt><dd className="break-words">{value}</dd></div>)}{node.features.map((f,index)=><div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2" key={`${f.name}:${index}`}><dt className="break-words text-muted-foreground">{f.name}</dt><dd className="break-words">{f.value || i18n.t('compareMissingValue')} {f.unit}</dd></div>)}</dl></div>
}
