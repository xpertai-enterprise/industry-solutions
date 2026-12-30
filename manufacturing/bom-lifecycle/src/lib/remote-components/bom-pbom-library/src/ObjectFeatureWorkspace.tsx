import * as React from 'react'
import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  FileTextIcon,
  Folder01Icon,
  InfoIcon,
  MoreHorizontalIcon,
  RotateCcwIcon,
  Search01Icon,
  Settings02Icon,
  UnfoldLessIcon
} from '@hugeicons/core-free-icons'
import { Icon, AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction, Badge, Button, Checkbox, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, objectValue, stringValue, numberValue, publicWorkbenchOnly, remoteBridge, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { semanticCategoryLabel } from '../../../domain/super-bom-labels'
import { PbomExtraction } from './PbomExtraction'
import { PbomClassificationReview } from './PbomClassificationReview'
import { ObjectFeatureInspector } from './ObjectFeatureInspector'
import { PbomComponentMappingReview, type ComponentMappingDraft } from './PbomComponentMappingReview'
import { objectFeatureRows, valueText, featureUsage, type FeatureChange } from './object-feature-model'
import type { createPbomLibraryI18n } from './i18n'
export type WorkspaceControl = { dirty: boolean; count: number; saving: boolean; save: () => Promise<void>; reset: () => void }
export function ObjectFeatureWorkspace({ detail, i18n, onControl, onSaved, onModel }: { detail: JsonObject; i18n: ReturnType<typeof createPbomLibraryI18n>; onControl: (control: WorkspaceControl) => void; onSaved: (id: string) => Promise<void>; onModel: () => void }) {
  const root = objectValue(detail['root']) ?? {}, workspace = objectValue(detail['workspace'])
  const [unapplied, setUnapplied] = React.useState(false)
  const [resetEpoch, setResetEpoch] = React.useState(0)
  const [pendingAction, setPendingAction] = React.useState<(() => void) | null>(null)
  const guard = (action: () => void) => { if (unapplied) setPendingAction(() => action); else action() }
  const [query, setQuery] = React.useState(''), [category, setCategory] = React.useState('all'), [pendingOnly, setPendingOnly] = React.useState(false)
  const [collapsed, setCollapsed] = React.useState(new Set<string>())
  const [selected, setSelected] = React.useState<string | null>(null)
  const [changes, setChanges] = React.useState<Record<string, FeatureChange>>({})
  const [nodeClasses, setNodeClasses] = React.useState<Record<string, string>>({})
  const [nodeMappings, setNodeMappings] = React.useState<Record<string, ComponentMappingDraft>>({})
  const [rejected, setRejected] = React.useState<string[]>([])
  const [saving, setSaving] = React.useState(false), [error, setError] = React.useState('')
  const request = React.useRef({ signature: '', id: crypto.randomUUID() })
  const merged = React.useMemo(() => {
    const componentMapping = objectValue(workspace?.['componentMapping'])
    const targets = objectArray(componentMapping?.['targets'])
    const items = objectArray(componentMapping?.['items']).map(item => {
      const draft = nodeMappings[stringValue(item['nodeKey'])]
      if (!draft) return item
      const target = targets.find(candidate => stringValue(candidate['nodeKey']) === draft.superBomNodeKey)
      return { ...item, status: draft.status, superBomNodeKey: draft.superBomNodeKey ?? '', targetName: stringValue(target?.['name']), evidenceFeatureKeys: draft.evidenceFeatureKeys, reason: draft.reason }
    })
    return { ...detail, workspace: { ...workspace, candidates: objectArray(workspace?.['candidates']).filter(c => !rejected.includes(stringValue(c['id']))), componentMapping: componentMapping ? { ...componentMapping, items } : componentMapping } }
  }, [detail, workspace, rejected, nodeMappings])
  const rows = React.useMemo(() => objectFeatureRows(merged, collapsed, query, category, pendingOnly), [merged, collapsed, query, category, pendingOnly])
  const allRows = React.useMemo(() => objectFeatureRows(merged, new Set(), '', 'all', false), [merged])
  const defaultSelection = allRows.find(r => r.kind === 'feature' && r.candidates.length > 0) ?? allRows.find(r => r.kind === 'feature')
  const activeKey = selected === null ? defaultSelection?.key : selected
  const row = allRows.find(r => r.key === activeKey)
  const ready = workspace?.['modelReady'] === true
  const editable = !publicWorkbenchOnly && root['status'] === 'active' && ready && !saving
  const definitions = objectArray(workspace?.['definitions'])
  const categories = [...new Set(definitions.map(f => stringValue(f['categoryKey'])).filter(Boolean))]
  const count = Object.keys(changes).length + Object.keys(nodeClasses).length + Object.keys(nodeMappings).length + rejected.length
  const reset = React.useCallback(() => { setChanges({}); setNodeClasses({}); setNodeMappings({}); setRejected([]); setError(''); setUnapplied(false); setResetEpoch(v => v + 1) }, [])
  const save = React.useCallback(async () => {
    if (unapplied) { setError('请先将当前输入应用到草稿，再保存为新修订'); return }
    if (!count || saving) return
    const payload = { rootId: stringValue(root['id']), expectedRevision: numberValue(root['revision']), expectedContentHash: stringValue(root['contentHash']), changes: Object.values(changes), nodeClasses: Object.entries(nodeClasses).map(([nodeKey, objectClassRef]) => ({ nodeKey, objectClassRef })), nodeMappings: Object.values(nodeMappings), rejectedCandidateIds: rejected }
    const signature = JSON.stringify(payload)
    if (request.current.signature !== signature) request.current = { signature, id: crypto.randomUUID() }
    setSaving(true); setError('')
    try {
      const response = await remoteBridge.executeAction('save_pbom_object_features', { ...payload, requestId: request.current.id })
      if (response['success'] !== true) throw new Error(stringValue(response['message']) || '保存失败')
      const next = objectValue(objectValue(response['data'])?.['root'])
      if (!next?.['id']) throw new Error('保存结果缺少修订标识，请刷新确认')
      reset(); remoteBridge.notify('success', `已保存为 R${numberValue(next['revision'])}`)
      await onSaved(stringValue(next['id']))
    } catch (e) { setError(e instanceof Error ? e.message : '保存失败，草稿已保留') } finally { setSaving(false) }
  }, [count, unapplied, saving, root, changes, nodeClasses, nodeMappings, rejected, onSaved, reset])
  React.useEffect(() => { onControl({ dirty: count > 0 || unapplied, count, saving, save, reset }) }, [onControl, count, unapplied, saving, save, reset])
  React.useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (count || unapplied) { e.preventDefault(); e.returnValue = '' } }; window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f) }, [count, unapplied])
  const toggle = (key: string, close?: boolean) => setCollapsed(current => { const next = new Set(current); (close ?? !next.has(key)) ? next.add(key) : next.delete(key); return next })
  return <div className="pbom-object-workspace" data-testid="pbom-object-workspace">
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="对象特征树表">
      <div className="pbom-feature-toolbar"><div className="pbom-feature-filters"><div className="pbom-feature-search relative"><Icon icon={Search01Icon} className="absolute left-3 top-2.5 size-4 text-muted-foreground"/><Input aria-label="搜索对象或特征" className="pl-9" placeholder="搜索对象、特征名称或编码" value={query} onChange={e => setQuery(e.target.value)}/></div><Select value={category} onValueChange={setCategory}><SelectTrigger className="w-36" aria-label="特征分类"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">全部特征分类</SelectItem>{categories.map(c => <SelectItem key={c} value={c}>{stringValue(definitions.find(d => d['categoryKey'] === c)?.['categoryName']) || semanticCategoryLabel(c)}</SelectItem>)}</SelectContent></Select><label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-sm"><Checkbox checked={pendingOnly} onCheckedChange={v => setPendingOnly(v === true)}/>仅待复核</label><Button variant="ghost" size="icon" title="折叠或展开全部对象" aria-label="折叠或展开全部对象" onClick={() => setCollapsed(collapsed.size ? new Set() : new Set(objectArray(detail['nodes']).map(n => stringValue(n['nodeKey']))))}><Icon icon={UnfoldLessIcon} className="size-4"/></Button></div>{ready && <PbomExtraction compact root={root} plan={objectValue(workspace?.['extractionPlan'])} hasDraft={count > 0 || unapplied} i18n={i18n} onOpen={id => void onSaved(id)}/>}</div>
      <PbomClassificationReview workspace={workspace} nodeClasses={nodeClasses} editable={editable} onApply={(key, ref) => guard(() => setNodeClasses(c => ({ ...c, [key]: ref })))}/>
      {!ready && <div className="mx-5 mb-3 flex items-start gap-2 rounded-md border border-amber-400/40 bg-amber-500/5 p-3 text-sm"><Icon icon={InfoIcon} className="mt-0.5 size-4 shrink-0"/><p>{stringValue(workspace?.['message']) || '导入草稿尚未提交，当前数据只读。'}</p></div>}
      {error && <p role="alert" className="mx-5 mb-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      <div className="min-h-0 flex-1 overflow-auto px-5" data-testid="pbom-feature-table-scroll"><Table role="treegrid" aria-label="PBOM 对象特征" className="pbom-feature-table"><TableHeader className="sticky top-0 z-10 bg-muted"><TableRow><TableHead className="w-[36%]">对象 / 特征</TableHead><TableHead>特征分类</TableHead><TableHead>本节点取值</TableHead><TableHead>匹配用途</TableHead><TableHead>来源 / 状态</TableHead><TableHead className="w-10"><span className="sr-only">操作</span></TableHead></TableRow></TableHeader><TableBody>{rows.map(item => {
        const feature = item.kind === 'feature' ? item : undefined, draft = changes[item.key], chosen = item.key === activeKey
        const value = draft ? draft.value : feature?.fact?.['normalizedValue']
        const candidate = feature?.candidates[0]
        const source = objectValue(candidate?.['evidence']) ?? objectValue(feature?.fact?.['evidence'])
        const pending = !!candidate && !draft?.candidateId, missing = feature && value == null
        const origin = stringValue(feature?.fact?.['valueSource'])
        const reference = feature?.reference
        const referenceStatus = reference?.['sourceResolved'] !== true ? 'referenceFeature.unresolved' : pending ? 'referenceFeature.pending' : missing ? 'referenceFeature.missing' : 'referenceFeature.saved'
        const mapping = item.kind === 'object' ? item.mapping : undefined, mappingStatus = stringValue(mapping?.['status']), mappingTarget = stringValue(mapping?.['targetName'])
        const mappingLabel = mappingStatus === 'mapped' ? i18n.t('mapping.mapped') : mappingStatus === 'unmodeled' ? i18n.t('mapping.unmodeled') : mappingStatus === 'not_required' ? i18n.t('mapping.notRequired') : mappingStatus ? i18n.t('mapping.unmapped') : ''
        return <TableRow key={item.key} tabIndex={0} aria-level={item.depth + 1} aria-selected={chosen} aria-expanded={item.kind === 'object' ? !collapsed.has(item.key) : undefined} className={`${item.kind === 'object' ? 'pbom-object-row ' : ''}cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${chosen ? 'bg-primary/10 hover:bg-primary/10' : item.kind === 'object' ? 'bg-muted/10' : ''}`} onClick={() => guard(() => setSelected(item.key))} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); guard(() => setSelected(item.key)) } if (item.kind === 'object' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); toggle(item.key, e.key === 'ArrowLeft') } }}>
          <TableCell className="pbom-identity-cell">
            <div className={`flex min-w-0 gap-2 ${item.kind === 'object' ? 'pbom-object-identity' : 'items-center'}`} style={{ paddingLeft: `${Math.min(item.depth, 6) * 20}px` }}>
              {item.kind === 'object' ? <>
                <button type="button" className="pbom-object-toggle shrink-0 rounded focus-visible:ring-2 focus-visible:ring-ring" aria-label={`${collapsed.has(item.key) ? '展开' : '折叠'}${stringValue(item.node['name'])}`} onClick={e => { e.stopPropagation(); toggle(item.key) }}>{collapsed.has(item.key) ? <Icon icon={ArrowRight01Icon} className="size-4"/> : <Icon icon={ArrowDown01Icon} className="size-4"/>}</button>
                {item.root ? <Icon icon={Settings02Icon} className="pbom-object-icon size-4 shrink-0"/> : <Icon icon={Folder01Icon} className="pbom-object-icon size-4 shrink-0"/>}
                <div className="pbom-object-copy">
                  <p className="pbom-object-name" title={stringValue(item.node['name'])}>{stringValue(item.node['name'])}</p>
                  {(stringValue(item.node['itemNumber']) || mappingLabel || nodeClasses[item.key] !== undefined) && <div className="pbom-object-meta">
                    {stringValue(item.node['itemNumber']) && <span className="pbom-object-code text-xs text-muted-foreground" title={stringValue(item.node['itemNumber'])}>{stringValue(item.node['itemNumber'])}</span>}
                    {mappingLabel && <Badge className="pbom-object-badge" title={`${mappingLabel}${mappingTarget && mappingStatus === 'mapped' ? ` · ${mappingTarget}` : ''}`} variant={mappingStatus === 'mapped' ? 'outline' : 'secondary'}><span className="truncate">{mappingLabel}{mappingTarget && mappingStatus === 'mapped' && ` · ${mappingTarget}`}</span></Badge>}
                    {nodeClasses[item.key] !== undefined && <Badge className="pbom-object-badge" variant="outline" title="分类已修改"><span className="truncate">分类已修改</span></Badge>}
                  </div>}
                </div>
              </> : <><Icon icon={FileTextIcon} className="size-4 shrink-0 text-muted-foreground"/><span className="break-words">{stringValue(item.definition['name']) || stringValue(item.definition['key'])}</span>{item.reference && <Badge variant="outline">{i18n.t('referenceFeature.label')}</Badge>}</>}
            </div>
          </TableCell>
          <TableCell className="text-sm">{feature ? stringValue(feature.definition['categoryName']) || semanticCategoryLabel(stringValue(feature.definition['categoryKey'])) || '未分类' : '—'}</TableCell><TableCell>{feature ? <div><span className={`font-medium ${missing ? 'text-muted-foreground' : ''}`}>{valueText(value)} {value != null && stringValue(feature.definition['unit'])}</span>{pending && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">候选 {valueText(candidate['value'])} {stringValue(feature.definition['unit'])}</p>}{draft && <Badge variant="outline" className="mt-1">草稿</Badge>}</div> : '—'}</TableCell><TableCell className="text-sm">{reference ? i18n.t('referenceFeature.label') : feature ? featureUsage(feature.definition) : '—'}</TableCell><TableCell>{feature ? <div className="flex items-center gap-1.5"><span className="max-w-36 truncate text-xs text-muted-foreground" title={stringValue(source?.['sourceFileName'])}>{reference ? (reference['sourceNodeKey'] === '' ? i18n.t('referenceFeature.root') : stringValue(reference['sourceName'])) : stringValue(source?.['sourceFileName']) || (origin === 'manual' ? '人工维护' : origin.startsWith('agent') ? '文档提取' : feature.fact ? '导入数据' : '')}</span><Badge variant="outline" className={pending || feature.orphan ? 'border-amber-500/30 text-amber-700 dark:text-amber-300' : missing ? 'text-muted-foreground' : 'border-emerald-500/30 text-emerald-700 dark:text-emerald-300'}>{reference ? i18n.t(referenceStatus) : feature.orphan ? '归属待修复' : pending ? '待复核' : draft ? '未保存' : missing ? '缺少值' : '已保存'}</Badge></div> : '—'}</TableCell>
          <TableCell><DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="size-7" aria-label={`操作 ${feature ? stringValue(feature.definition['name']) : stringValue(item.node['name'])}`} onClick={e => e.stopPropagation()}><Icon icon={MoreHorizontalIcon} className="size-4"/></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onClick={() => guard(() => setSelected(item.key))}>查看详情</DropdownMenuItem>{draft && <DropdownMenuItem onClick={() => { setChanges(c => { const next = { ...c }; delete next[item.key]; return next }); setResetEpoch(v => v + 1) }}>撤销本项修改</DropdownMenuItem>}{feature?.fact && !reference && <DropdownMenuItem disabled={!editable || feature.definition['required'] === true || feature.orphan} onClick={() => setChanges(c => ({ ...c, [item.key]: { ...(feature.nodeKey ? { nodeKey: feature.nodeKey } : {}), featureKey: stringValue(feature.definition['key']), value: null } }))}>清除本节点取值</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu></TableCell>
        </TableRow>
      })}</TableBody></Table>{!rows.length && <div className="grid min-h-48 place-items-center text-sm text-muted-foreground">没有符合条件的对象或特征</div>}</div>
      <PbomComponentMappingReview key={resetEpoch} root={root} workspace={merged['workspace']} editable={editable && !unapplied} i18n={i18n} onBatch={mappings => guard(() => setNodeMappings(current => ({ ...current, ...Object.fromEntries(mappings.map(mapping => [mapping.nodeKey, mapping])) })))} />
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-5 py-3 text-xs text-muted-foreground"><span>{objectArray(detail['nodes']).length} 个对象 · {allRows.filter(r => r.kind === 'feature' && !r.reference).length} 个对象特征 · {objectArray(detail['features']).length + objectArray(detail['nodeFeatures']).length} 个已保存值 · {i18n.t('referenceFeature.count', { count: allRows.filter(r => r.kind === 'feature' && r.reference).length })}</span>{count > 0 && <Button variant="ghost" size="sm" disabled={saving} onClick={reset}><Icon icon={RotateCcwIcon} className="size-3.5"/>撤销 {count} 项修改</Button>}</div>
    </section>
    {row && <ObjectFeatureInspector key={resetEpoch} row={row} change={changes[row.key]} root={root} editable={editable} classes={objectArray(workspace?.['objectClasses'])} classValue={nodeClasses[row.key]} i18n={i18n} onClose={() => guard(() => setSelected(''))} onDirty={setUnapplied} onApply={change => { setChanges(c => ({ ...c, [row.key]: change })); remoteBridge.notify('success', '已应用到草稿，请保存为新修订') }} onClass={(key, ref) => setNodeClasses(c => ({ ...c, [key]: ref }))} onReject={id => setRejected(ids => [...new Set([...ids, id])])} onModel={onModel} onSource={key => guard(() => { setSelected(key); setQuery(''); setCategory('all'); setPendingOnly(false); setCollapsed(new Set()) })}/>}
    <AlertDialog open={!!pendingAction} onOpenChange={v => { if (!v) setPendingAction(null) }}><AlertDialogContent className="p-0"><AlertDialogHeader className="p-4"><AlertDialogTitle>取值尚未应用</AlertDialogTitle><AlertDialogDescription>当前输入尚未应用到草稿。返回后可点击“应用到草稿”，或丢弃这次输入再切换。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter className="m-0 shrink-0 border-t p-4"><AlertDialogCancel>返回编辑</AlertDialogCancel><AlertDialogAction onClick={() => { const action = pendingAction; setPendingAction(null); setUnapplied(false); setResetEpoch(v => v + 1); action?.() }}>丢弃输入并继续</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}
