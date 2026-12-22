import * as React from 'react'
import { Add01Icon, BoxIcon, CogIcon, Maximize02Icon, MinusSignIcon, Target01Icon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import type { ComparisonStructure } from '../../document-bom/comparison-contracts'
import type { StudioI18n } from './i18n'
import { layoutComparisonCanvas, comparisonFocusBounds, comparisonViewport, pairHasDifference, type ComparisonBounds } from './comparison-state'

export function ComparisonTreeCanvas({data,selected,onSelect,sync,i18n,componentMode=false}: {data:ComparisonStructure;selected:string;onSelect:(key:string)=>void;sync:boolean;i18n:StudioI18n;componentMode?:boolean}) {
  const canvas = React.useMemo(()=>layoutComparisonCanvas(data.targetNodes,data.candidateNodes),[data.targetNodes,data.candidateNodes])
  const {target,candidate,paneWidth,gap,width,height,offsets,laneLeft} = canvas
  const [view,setView] = React.useState({zoom:.85,left:0,top:0}), [activeSide,setActiveSide] = React.useState<'target'|'candidate'>('target')
  const zoom = view.zoom, viewport=React.useRef<HTMLDivElement>(null), fitted=React.useRef(false)
  const selectedPair=data.pairs.find(p=>p.key===selected)
  const targetPos=target.nodes.find(n=>n.node.key===selectedPair?.target), candidatePos=candidate.nodes.find(n=>n.node.key===selectedPair?.candidate)
  const focusedSide = activeSide === 'target' ? (targetPos ? 'target' : 'candidate') : (candidatePos ? 'candidate' : 'target')
  const focusBounds = React.useMemo(()=>comparisonFocusBounds(canvas,selectedPair,sync?undefined:activeSide),[canvas,selectedPair,sync,activeSide])
  const moveView = React.useCallback((bounds:ComparisonBounds,maxZoom:number)=>{
    const el=viewport.current
    if(el?.clientWidth && el.clientHeight)setView(comparisonViewport(canvas,{width:el.clientWidth,height:el.clientHeight},bounds,maxZoom))
  },[canvas])
  const fit = React.useCallback(()=>{fitted.current=true;moveView({x:0,y:0,width,height},1)},[moveView,width,height])
  // Apply scrolling after the scaled dimensions have reached the DOM, including same-zoom selections.
  React.useLayoutEffect(()=>{viewport.current?.scrollTo({left:view.left,top:view.top})},[view])
  React.useEffect(()=>{
    fitted.current=false;moveView(focusBounds,.85)
    const observer=new ResizeObserver(()=>{if(fitted.current)fit();else moveView(focusBounds,.85)})
    if(viewport.current)observer.observe(viewport.current)
    return()=>observer.disconnect()
  },[moveView,focusBounds,fit])
  const changeZoom=(next:number)=>{
    fitted.current=false
    // At readable zoom, focus the active occurrence rather than the empty space between distant trees.
    moveView(comparisonFocusBounds(canvas,selectedPair,activeSide),next)
  }
  const facts = ([['target',targetPos,offsets.target],['candidate',candidatePos,offsets.candidate]] as const).flatMap(([side,position,offset]) => !position ? [] : [
    ...(position.node.materialNo ? [{name:i18n.t(side === 'target' && componentMode ? 'compareOriginalMaterial' : 'compareMaterial'),value:position.node.materialNo,unit:''}] : []), ...position.node.features
  ].slice(0,3).map((fact,index) => ({side,position,offset,hasChildren:(side === 'target' ? target : candidate).nodes.some(n=>n.node.parentKey === position.node.key),fact,left:laneLeft[side]+10+index*142,top:height-120,index})))
  return <section className="flex min-h-[360px] min-w-0 flex-col overflow-hidden" aria-label={i18n.t('compareTreeTitle')}>
    {!data.targetNodes.length && <p className="shrink-0 border-b px-3 py-3 text-xs text-muted-foreground" role="status">{i18n.t('compareNoTargetStructure')}</p>}
    {!data.candidateNodes.length && <p className="shrink-0 border-b px-3 py-3 text-xs text-muted-foreground" role="status">{i18n.t('compareNoStructure')}</p>}
    <div className={`grid shrink-0 border-b text-xs font-medium ${data.targetNodes.length && data.candidateNodes.length?'grid-cols-2':'grid-cols-1'}`}>
      {data.targetNodes.length>0 && <div className="bg-accent/50 px-3 py-3">{i18n.t('compareTargetTree')}</div>}
      {data.candidateNodes.length>0 && <div className="bg-muted/50 px-3 py-3">{i18n.t('compareCandidateTree')}</div>}
    </div>
    <div ref={viewport} className="min-h-0 flex-1 overflow-auto bg-muted/10" data-testid="comparison-tree-viewport">
      <div style={{width:width*zoom,height:height*zoom}} className="relative mx-auto"><div className="relative origin-top-left" style={{width,height,transform:`scale(${zoom})`}}>
        <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden="true">
          {([['target',target,offsets.target],['candidate',candidate,offsets.candidate]] as const).flatMap(([side,layout,offset])=>layout.nodes.flatMap(position=>{
            const parent=layout.nodes.find(n=>n.node.key===position.node.parentKey)
            if(!parent)return []
            const x=parent.x+90+offset, y=parent.y+90, endX=position.x+90+offset, endY=position.y
            return <path key={`${side}:${position.node.key}`} d={`M ${x} ${y} V ${y+25} H ${endX} V ${endY}`} fill="none" stroke="var(--muted-foreground)" strokeWidth="1.5"/>
          }))}
          {sync && selectedPair?.status === 'aligned' && targetPos && candidatePos && <g><path d={`M ${targetPos.x+offsets.target+180} ${targetPos.y+45} C ${paneWidth+gap/2} ${targetPos.y+45}, ${paneWidth+gap/2} ${candidatePos.y+45}, ${candidatePos.x+offsets.candidate} ${candidatePos.y+45}`} fill="none" stroke="var(--studio-info)" strokeWidth="1.5" strokeDasharray="5 5"/><text x={paneWidth+gap/2} y={(targetPos.y+candidatePos.y)/2+33} textAnchor="middle" fill="var(--muted-foreground)" fontSize="12">{i18n.t('compareMapping')}</text></g>}
          {facts.map(({side,position,offset,hasChildren,left,top,index}) => <path key={`fact:${side}:${index}`} d={hasChildren ? `M ${position.x+offset+(side === 'target' ? 0 : 180)} ${position.y+45} H ${side === 'target' ? 10 : width-10} V ${top-18} H ${left+65} V ${top}` : `M ${position.x+offset+90} ${position.y+90} V ${top-18} H ${left+65} V ${top}`} fill="none" stroke="var(--border)" strokeWidth="1.5"/>)}
        </svg>
        {([['target',target,offsets.target],['candidate',candidate,offsets.candidate]] as const).flatMap(([side,layout,offset])=>layout.nodes.map(position=>{
          const pair=data.pairs.find(p=>p[side]===position.node.key), active=pair?.key===selected && (sync || focusedSide===side), changed=pair && pairHasDifference(pair) && !pair.differences.includes('context_only')
          return <Button key={`${side}:${position.node.key}`} variant="outline" className={`absolute h-[90px] w-[180px] justify-start whitespace-normal px-3 text-left shadow-none ${active?'border-[var(--studio-info)] bg-accent ring-1 ring-[var(--studio-info)]':changed?'border-[var(--studio-warning)] bg-background':'bg-background'}`} style={{left:position.x+offset,top:position.y}} onClick={()=>{setActiveSide(side);if(pair)onSelect(pair.key)}} aria-pressed={active} aria-label={`${i18n.t(side==='target'?'compareTargetLabel':'compareCandidateLabel')} · ${position.node.name} · ${position.node.key}`}>
            {active?<Icon icon={Target01Icon} className="size-5 shrink-0"/>:position.node.parentKey?<Icon icon={BoxIcon} className="size-5 shrink-0 text-muted-foreground"/>:<Icon icon={CogIcon} className="size-5 shrink-0 text-muted-foreground"/>}<span className="min-w-0"><span className="block line-clamp-2 text-sm">{position.node.name}</span><span className="mt-1 block truncate text-xs font-normal text-muted-foreground">{position.node.role || position.node.key}</span><span className="mt-1 block text-xs font-normal text-muted-foreground">{position.node.quantity ?? '—'} {position.node.unit}</span></span>
          </Button>
        }))}
        {facts.map(({side,fact,left,top,index}) => <div key={`${side}:${index}`} className="absolute min-h-20 w-32 rounded-md border bg-background p-2 text-center text-xs" style={{left,top}}><p className="truncate text-muted-foreground" title={fact.name}>{fact.name}</p><p className="mt-2 line-clamp-2 break-words font-medium">{fact.value || i18n.t('compareMissingValue')} {fact.unit}</p></div>)}
      </div></div>
    </div>
    <div className="flex shrink-0 items-center gap-1 border-t bg-background px-3 py-2"><Button size="icon" variant="ghost" aria-label={i18n.t('compareZoomOut')} onClick={()=>changeZoom(Math.max(.001,zoom/1.25))}><Icon icon={MinusSignIcon} className="size-4"/></Button><span className="w-12 text-center text-xs tabular-nums">{Math.round(zoom*100)}%</span><Button size="icon" variant="ghost" aria-label={i18n.t('compareZoomIn')} onClick={()=>changeZoom(Math.min(1.75,zoom*1.25))}><Icon icon={Add01Icon} className="size-4"/></Button><Button size="sm" variant="outline" onClick={fit}><Icon icon={Maximize02Icon} className="size-4"/>{i18n.t('compareFit')}</Button></div>
  </section>
}
