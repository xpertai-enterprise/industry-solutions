import * as React from 'react'
import {
  Add01Icon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  CopyPlusIcon,
  Delete02Icon,
  LockKeyholeIcon,
  RefreshCwIcon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Input, Popover, PopoverContent, PopoverTrigger } from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
export type FamilyCommand = 'create'|'rename'|'status'|'delete'
export type VersionCommand = 'create'|'copy'|'renumber'|'delete'
export function FamilyVersionSelector({families,familyId,versionId,busy,onSelect,onFamily,onVersion}:{families:JsonObject[];familyId:string;versionId:string;busy:boolean;onSelect:(familyId:string,versionId:string)=>void;onFamily:(command:FamilyCommand,family?:JsonObject)=>void;onVersion:(command:VersionCommand,family:JsonObject,version?:JsonObject)=>void}) {
  const [open,setOpen]=React.useState(false),[browsing,setBrowsing]=React.useState(familyId),[search,setSearch]=React.useState('')
  const active=families.find(f=>f['id']===familyId),selected=objectArray(active?.['versions']).find(v=>v['id']===versionId),family=families.find(f=>f['id']===browsing)||active
  const versions=objectArray(family?.['versions']),query=search.trim().toLowerCase(),matching=(v:JsonObject)=>`${v['version']}`.toLowerCase().includes(query)
  const familyMatches=(f:JsonObject)=>`${f['name']} ${f['code']}`.toLowerCase().includes(query)
  const choose=(f:JsonObject,v?:JsonObject)=>{setOpen(false);onSelect(stringValue(f['id']),stringValue(v?.['id']))}
  return <Popover open={open} onOpenChange={value=>{setOpen(value);if(value){setBrowsing(familyId);setSearch('')}}}><PopoverTrigger asChild><Button variant="outline" size="sm" disabled={busy} className="bom-context-picker" aria-label="产品族与版本"><span className="min-w-0 truncate">{active?`${active['name']} / ${selected?.['version']||'未选择版本'}`:'选择产品族 / 版本'}</span><Icon icon={ArrowDown01Icon} className="ml-auto size-4 shrink-0"/></Button></PopoverTrigger><PopoverContent align="start" className="bom-cascader p-0" sideOffset={6}>
    <div className="p-3"><Input autoFocus aria-label="搜索产品族或版本" placeholder="搜索产品族或版本" onKeyDown={event=>{if(event.key==='ArrowDown'){event.preventDefault();event.currentTarget.closest('.bom-cascader')?.querySelector<HTMLButtonElement>('[role=option]')?.focus()}}} value={search} onChange={e=>setSearch(e.target.value)}/></div><div className="bom-cascade-columns" onKeyDown={navigateOptions}><section><h3>产品族</h3><div className="bom-cascade-options" role="listbox" aria-label="产品族列表">{families.filter(f=>!query||familyMatches(f)||objectArray(f['versions']).some(matching)).map(f=><button role="option" aria-selected={f['id']===family?.['id']} key={stringValue(f['id'])} className={f['id']===family?.['id']?'selected':''} onClick={()=>setBrowsing(stringValue(f['id']))}><span className="min-w-0 flex-1"><strong className="block truncate">{stringValue(f['name'])}</strong><small>{stringValue(f['code'])} · {f['status']==='active'?'启用':'停用'}</small></span><Icon icon={ArrowRight01Icon} size={15}/></button>)}</div><footer><Button size="sm" variant="outline" onClick={()=>{setOpen(false);onFamily('create')}}><Icon icon={Add01Icon} size={15}/>新建产品族</Button>{family&&<div className="flex flex-wrap gap-3 pt-3"><button onClick={()=>{setOpen(false);onFamily('rename',family)}}>重命名</button><button onClick={()=>{setOpen(false);onFamily('status',family)}}>{family['status']==='active'?'停用':'启用'}</button><button disabled={numberValue(family['totalVersionCount'])>0 || versions.length>0} title={numberValue(family['totalVersionCount'])>0?'仅空产品族可删除':''} onClick={()=>{setOpen(false);onFamily('delete',family)}}>删除</button></div>}</footer></section>
    <section><h3>{family?`${family['name']}的版本`:'选择左侧产品族'}</h3><div className="bom-cascade-options" role="listbox" aria-label="版本列表">{versions.filter(v=>!query||family&&familyMatches(family)||matching(v)).map(v=><div key={stringValue(v['id'])} className={`bom-version-option ${v['id']===versionId?'selected':''}`}><button role="option" aria-selected={v['id']===versionId} className="min-w-0 flex-1" onClick={()=>family&&choose(family,v)}>{v['id']===versionId?<Icon icon={Tick02Icon} size={16}/>:v['status']!=='draft'?<Icon icon={LockKeyholeIcon} size={14}/>:<span className="w-4 shrink-0"/>}<span className="truncate" title={stringValue(v['version'])}>{stringValue(v['version'])}</span><Badge variant="outline">{statusLabel(stringValue(v['status']))}</Badge></button>{v['status']==='draft'&&<><Button variant="ghost" size="icon-sm" title="调整为下一可用版本号" aria-label={`调整版本号 ${v['version']}`} onClick={()=>{setOpen(false);onVersion('renumber',family!,v)}}><Icon icon={RefreshCwIcon} size={15}/></Button><Button variant="ghost" size="icon-sm" disabled={v['hasSourceDataset']===true} title={v['hasSourceDataset']?'来源版本需要保留，可停用产品族':'删除草稿'} aria-label={`删除版本 ${v['version']}`} onClick={()=>{setOpen(false);onVersion('delete',family!,v)}}><Icon icon={Delete02Icon} size={15}/></Button></>}</div>)}{family&&!versions.length&&<div className="p-4 text-sm text-muted-foreground">暂无可用版本。<Button variant="link" onClick={()=>choose(family)}>选中此产品族</Button></div>}</div><footer>{family&&<div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={()=>{setOpen(false);onVersion('create',family)}}><Icon icon={Add01Icon} size={15}/>新建版本</Button><Button variant="ghost" size="sm" disabled={family['id']!==familyId||!selected} onClick={()=>{setOpen(false);onVersion('copy',family,selected)}}><Icon icon={CopyPlusIcon} size={15}/>复制当前版本</Button></div>}</footer></section></div>
  </PopoverContent></Popover>
}
export function statusLabel(value:string) { return ({active:'启用',inactive:'停用',draft:'草稿',published:'已发布',superseded:'已被替代',retired:'已退役'} as Record<string,string>)[value]||value }

function navigateOptions(event:React.KeyboardEvent<HTMLDivElement>) {
  const target=event.target as HTMLElement,list=target.closest('[role=listbox]');if(!list)return
  const options=Array.from(list.querySelectorAll<HTMLButtonElement>('button[role=option]')),index=options.indexOf(target as HTMLButtonElement)
  if(index<0)return
  const next=event.key==='ArrowDown'?(index+1)%options.length:event.key==='ArrowUp'?(index+options.length-1)%options.length:event.key==='Home'?0:event.key==='End'?options.length-1:-1
  if(next>=0){event.preventDefault();options[next]?.focus()}
  if(event.key==='ArrowRight'||event.key==='ArrowLeft'){const section=list.closest('section'),neighbor=event.key==='ArrowRight'?section?.nextElementSibling:section?.previousElementSibling;const option=neighbor?.querySelector<HTMLButtonElement>('button[role=option][aria-selected=true],button[role=option]');if(option){event.preventDefault();option.focus()}}
}
