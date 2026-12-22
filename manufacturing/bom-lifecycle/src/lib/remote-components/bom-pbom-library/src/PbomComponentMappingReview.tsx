import * as React from 'react'
import { Link02Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Checkbox, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, objectValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import type { createPbomLibraryI18n } from './i18n'
import { confirmedMappingBatch, mappingReady, prepareMappingDraft, type ComponentMappingDraft } from './component-mapping-draft'
import { usePbomMappingAgent } from './PbomMappingAgent'
export type { ComponentMappingDraft } from './component-mapping-draft'

export function PbomComponentMappingReview({ root, workspace, editable, i18n, onBatch }: {
  root: JsonObject; workspace?: JsonObject; editable: boolean; i18n: ReturnType<typeof createPbomLibraryI18n>; onBatch: (mappings: ComponentMappingDraft[]) => void
}) {
  const mapping = objectValue(workspace?.['componentMapping']), items = objectArray(mapping?.['items']), targets = objectArray(mapping?.['targets'])
  const [open, setOpen] = React.useState(false), [query, setQuery] = React.useState(''), [filter, setFilter] = React.useState('pending')
  const [selected, setSelected] = React.useState(new Set<string>()), [choices, setChoices] = React.useState<Record<string, ComponentMappingDraft>>({})
  const [agentBusy, setAgentBusy] = React.useState(false), [notice, setNotice] = React.useState('')
  const [visibleLimit, setVisibleLimit] = React.useState(20)
  const mapped = items.filter(i => i['status'] === 'mapped').length, pending = items.length - mapped
  const filtered = items.filter(item => (filter === 'all' || (filter === 'pending' ? item['status'] !== 'mapped' : item['status'] === filter)) && `${stringValue(item['name'])} ${stringValue(item['itemNumber'])} ${stringValue(item['nodeKey'])}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  React.useEffect(() => setVisibleLimit(20), [filter, query])
  const visible = filtered.slice(0, visibleLimit)
  const keyOf = (item: JsonObject) => stringValue(item['nodeKey'])
  const draftOf = (item: JsonObject) => choices[keyOf(item)] ?? prepareMappingDraft(item, targets)
  const available = filtered.filter(item => item['status'] !== 'mapped' || !!choices[keyOf(item)])
  const allBatch = confirmedMappingBatch(available, choices, targets, new Set(available.map(keyOf)))
  const selectedBatch = confirmedMappingBatch(items.filter(item => item['status'] !== 'mapped' || !!choices[keyOf(item)]), choices, targets, selected)
  const agentKeys = filtered.filter(item => item['status'] === 'unmapped' && !choices[keyOf(item)] && (!selected.size || selected.has(keyOf(item)))).map(keyOf)
  const change = (draft: ComponentMappingDraft) => setChoices(current => ({ ...current, [draft.nodeKey]: draft }))
  const apply = (batch: ComponentMappingDraft[]) => {
    if (!batch.length) return
    onBatch(batch)
    const keys = new Set(batch.map(d => d.nodeKey))
    setChoices(current => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.has(key))))
    setSelected(current => new Set([...current].filter(key => !keys.has(key))))
    setNotice(i18n.t('mapping.applied', { count: batch.length }))
  }
  const agentControls = usePbomMappingAgent({ root, nodeKeys: agentKeys, disabled: !editable, i18n, onBusy: setAgentBusy, onBatch: apply })
  if (!items.length) return null
  return <>
    <section className="mx-5 mb-3 flex shrink-0 flex-wrap items-center gap-3 border-t pt-3" aria-label={i18n.t('mapping.queueTitle')}>
      <Icon icon={Link02Icon} className="size-4 text-muted-foreground"/><span className="text-sm font-medium">{i18n.t('mapping.queueTitle')} <Badge variant="secondary">{pending}</Badge></span>
      <span className="flex-1 text-xs text-muted-foreground">{i18n.t('mapping.summary', { mapped, total: items.length })}</span>
      <Button variant="outline" size="sm" onClick={() => { if (!pending) setFilter('all'); setOpen(true) }}>{i18n.t(pending ? 'mapping.open' : 'mapping.manage')}</Button>
    </section>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[88dvh] w-[calc(100vw-2rem)] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-[1120px]" data-testid="pbom-mapping-dialog">
        <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{i18n.t('mapping.queueTitle')}</DialogTitle><DialogDescription>{i18n.t('mapping.dialogDescription')}</DialogDescription></DialogHeader>
        <div className="shrink-0 space-y-3 border-y px-4 py-3">
          <div className="flex flex-wrap items-center gap-2"><div className="relative min-w-20 flex-1"><Icon icon={Search01Icon} className="absolute left-2.5 top-2.5 size-4 text-muted-foreground"/><Input aria-label={i18n.t('mapping.search')} className="pl-8" placeholder={i18n.t('mapping.search')} value={query} onChange={e => setQuery(e.target.value)}/></div>
            <Select value={filter} onValueChange={setFilter}><SelectTrigger className="w-36" aria-label={i18n.t('mapping.filter')}><SelectValue/></SelectTrigger><SelectContent>{(['pending', 'all', 'unmapped', 'mapped', 'unmodeled', 'not_required'] as const).map(value => <SelectItem key={value} value={value}>{i18n.t(value === 'pending' ? 'mapping.pendingFilter' : value === 'all' ? 'mapping.allFilter' : value === 'not_required' ? 'mapping.notRequired' : `mapping.${value}`)}</SelectItem>)}</SelectContent></Select>
          </div>
          {agentControls}
        </div>
        <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto" data-testid="pbom-mapping-scroll">
          <div className="min-w-0 max-w-full px-4 pb-4 pt-1">
            <table className="w-full table-fixed text-sm" aria-label={i18n.t('mapping.title')}><thead className="sticky top-0 z-10 bg-background text-left text-xs text-muted-foreground"><tr>
              <th className="w-9 py-3"><Checkbox aria-label={i18n.t('mapping.selectVisible')} checked={visible.length > 0 && visible.every(i => selected.has(keyOf(i))) ? true : visible.some(i => selected.has(keyOf(i))) ? 'indeterminate' : false} disabled={!editable || agentBusy || !visible.length} onCheckedChange={v => setSelected(current => { const next = new Set(current); visible.forEach(i => v === true ? next.add(keyOf(i)) : next.delete(keyOf(i))); return next })}/></th>
              <th className="w-[25%] px-2 py-3">{i18n.t('mapping.component')}</th><th className="w-[29%] px-2 py-3">{i18n.t('mapping.target')}</th><th className="px-2 py-3">{i18n.t('mapping.evidence')}</th><th className="w-[19%] px-2 py-3">{i18n.t('mapping.status')}</th>
            </tr></thead><tbody>{visible.map(item => {
              const key = keyOf(item), draft = draftOf(item), refs = objectArray(targets.find(t => t['nodeKey'] === draft.superBomNodeKey)?.['rootReferences'])
              const canEdit = editable && !agentBusy
              return <tr key={key} className="border-t align-top" data-testid={`mapping-row-${key}`}>
                <td className="py-3"><Checkbox aria-label={i18n.t('mapping.selectRow', { name: stringValue(item['name']) })} checked={selected.has(key)} disabled={!canEdit} onCheckedChange={v => setSelected(current => { const next = new Set(current); v === true ? next.add(key) : next.delete(key); return next })}/></td>
                <td className="break-words px-2 py-3"><p className="font-medium">{stringValue(item['name'])}</p><p className="mt-1 break-all text-xs text-muted-foreground">{stringValue(item['itemNumber']) || key}</p>{!choices[key] && item['status'] === 'unmapped' && <p className="mt-1 text-xs text-muted-foreground">{i18n.t(draft.superBomNodeKey ? 'mapping.uniqueCandidate' : 'mapping.chooseRequired')}</p>}</td>
                <td className="min-w-0 px-2 py-3"><Select value={draft.superBomNodeKey || '__none__'} disabled={!canEdit} onValueChange={value => change({ ...draft, status: value === '__none__' ? 'unmapped' : 'mapped', superBomNodeKey: value === '__none__' ? undefined : value, evidenceFeatureKeys: [], reason: '' })}>
                  <SelectTrigger className="h-auto min-h-9 w-full [&>span]:whitespace-normal [&>span]:break-words" aria-label={i18n.t('mapping.target')}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="__none__">{i18n.t('mapping.chooseTarget')}</SelectItem>{targets.map(t => <SelectItem key={stringValue(t['nodeKey'])} value={stringValue(t['nodeKey'])}>{stringValue(t['path']) || stringValue(t['name'])}</SelectItem>)}</SelectContent></Select>
                  {draft.reason && draft.status === 'mapped' && <p className="mt-2 break-words text-xs text-muted-foreground">{draft.reason}</p>}
                </td>
                <td className="px-2 py-3">{draft.status === 'mapped' && refs.length ? <div className="space-y-2">{refs.map(ref => { const featureKey = stringValue(ref['featureKey']); return <label key={featureKey} className="flex items-start gap-2 break-words text-xs"><Checkbox checked={draft.evidenceFeatureKeys.includes(featureKey)} disabled={!canEdit} onCheckedChange={v => change({ ...draft, evidenceFeatureKeys: v === true ? [...new Set([...draft.evidenceFeatureKeys, featureKey])] : draft.evidenceFeatureKeys.filter(k => k !== featureKey) })}/><span>{stringValue(ref['name'])}</span></label> })}</div> : <span className="text-xs text-muted-foreground">—</span>}</td>
                <td className="space-y-2 px-2 py-3"><Select value={draft.status} disabled={!canEdit} onValueChange={value => change({ ...draft, status: value as ComponentMappingDraft['status'], ...(value === 'mapped' ? {} : { superBomNodeKey: undefined, evidenceFeatureKeys: [] }) })}><SelectTrigger className="w-full text-xs" aria-label={i18n.t('mapping.status')}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="mapped" disabled={!draft.superBomNodeKey}>{i18n.t('mapping.mapped')}</SelectItem><SelectItem value="unmapped">{i18n.t('mapping.unmapped')}</SelectItem><SelectItem value="unmodeled">{i18n.t('mapping.unmodeled')}</SelectItem><SelectItem value="not_required">{i18n.t('mapping.notRequired')}</SelectItem></SelectContent></Select>
                  {['unmodeled', 'not_required'].includes(draft.status) && <Input aria-label={i18n.t('mapping.reason')} value={draft.reason} disabled={!canEdit} placeholder={i18n.t('mapping.reason')} onChange={e => change({ ...draft, reason: e.target.value })}/>}
                  <Button size="sm" variant="outline" className="w-full" disabled={!canEdit || !(mappingReady(draft) || (choices[key] && draft.status === 'unmapped'))} onClick={() => apply([draft])}>{i18n.t('mapping.confirmOne')}</Button>
                </td>
              </tr>
            })}</tbody></table>
            {!filtered.length && <p className="py-8 text-center text-sm text-muted-foreground">{i18n.t('mapping.noMatch')}</p>}
            {filtered.length > visible.length && <div className="flex items-center justify-center border-t py-3"><Button variant="ghost" size="sm" disabled={agentBusy} onClick={() => setVisibleLimit(limit => limit + 20)}>{i18n.t('mapping.loadMore', { shown: visible.length, total: filtered.length })}</Button></div>}
            <p className="mt-4 text-xs text-muted-foreground">{i18n.t('mapping.hint')}</p>
          </div>
        </div>
        <DialogFooter className="m-0 shrink-0 flex-wrap items-center gap-2 border-t p-4 sm:justify-between"><div role="status" className="text-xs text-muted-foreground">{notice || i18n.t('mapping.batchHint', { selected: selected.size, ready: allBatch.length })}</div><div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>{i18n.t('mapping.close')}</Button>
          <Button variant="outline" disabled={!editable || agentBusy || !selectedBatch.length} onClick={() => apply(selectedBatch)}>{i18n.t('mapping.confirmSelected', { count: selectedBatch.length })}</Button>
          <Button disabled={!editable || agentBusy || !allBatch.length} onClick={() => apply(allBatch)}>{i18n.t('mapping.confirmAll', { count: allBatch.length })}</Button>
        </div></DialogFooter>
      </DialogContent>
    </Dialog>
  </>
}
