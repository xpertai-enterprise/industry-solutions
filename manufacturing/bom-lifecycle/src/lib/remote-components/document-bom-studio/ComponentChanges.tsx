import * as React from 'react'
import { isKnownComponentUnit } from '../../document-bom/runtime/component-requirements'
import { EyeIcon } from '@hugeicons/core-free-icons'
import { Icon, Button, Checkbox, Dialog, DialogContent, DialogHeader, DialogTitle, Popover, PopoverContent, PopoverTrigger } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { StudioI18n } from './i18n'
import { BomTree } from './BomTree'
import { ComponentDraftControls, ComponentDraftInfo, componentTypeMessage, type SaveComponentEdit } from './ComponentDraftControls'

export function ComponentChanges({ product, runtime, i18n, onSave, disabled, serverError }: { product: StudioProduct; runtime?: StudioRuntime['products'][number]; i18n: StudioI18n; onSave?: SaveComponentEdit; disabled?: boolean; serverError?: string }) {
  const [preview, setPreview] = React.useState(false)
  const [changesOnly, setChangesOnly] = React.useState(true)
  const changes = runtime?.componentChanges ?? []
  const partial = product.blockers.length > 0 || Boolean(product.previewOmitted?.length)
  const previewNodes = React.useMemo(() => {
    const nodes = product.proposedTree ?? []
    if (!changesOnly) return nodes
    const byKey = new Map(nodes.map(n => [n.key, n]))
    const visible = new Set<string>()
    for (const node of nodes.filter(n => n.change !== 'unchanged')) {
      let current: typeof node | undefined = node
      while (current && !visible.has(current.key)) { visible.add(current.key); current = current.parentKey ? byKey.get(current.parentKey) : undefined }
    }
    return nodes.filter(n => visible.has(n.key))
  }, [product.proposedTree, changesOnly])
  return <section className="space-y-3" data-testid="component-change-proposals">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0"><h2 className="font-semibold">{i18n.t('componentAdjustments')}</h2><p className="mt-1 text-xs text-muted-foreground">{i18n.t('componentOperationCounts', { add: changes.filter(c => !c.withdrawn && c.type === 'add_component').length, replace: changes.filter(c => !c.withdrawn && c.type === 'replace_component').length, quantity: changes.filter(c => !c.withdrawn && c.type === 'update_quantity').length, remove: changes.filter(c => !c.withdrawn && c.type === 'remove_component').length })}</p></div>
      <div className="flex flex-wrap items-center gap-2">{(['retained', 'withdrawn'] as const).map(group => {
        const records = changes.filter(c => group === 'withdrawn' ? c.withdrawn : !c.withdrawn && c.type === 'reuse_component')
        if (!records.length) return null
        return <Popover key={group}><PopoverTrigger asChild><Button size="sm" variant="ghost">{i18n.t(group === 'withdrawn' ? 'componentWithdrawnCount' : 'componentReuseCount', { count: records.length })}</Button></PopoverTrigger><PopoverContent align="end" className="max-h-[65dvh] w-[440px] max-w-[calc(100vw-2rem)] overflow-auto p-0"><div className="divide-y">{records.map(record => <div className="space-y-1 px-4 py-3" key={record.id}><p className="text-sm font-medium">{record.candidate?.name ?? record.materialName}</p><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted-foreground">{i18n.t(componentTypeMessage[record.type])} · {record.quantity} {isKnownComponentUnit(record.unit) ? record.unit : i18n.t('componentUnitUnknown')}</span><ComponentDraftControls record={record} product={product} i18n={i18n} onSave={onSave} disabled={disabled} serverError={serverError} /></div><ComponentDraftInfo record={record} product={product} i18n={i18n} /></div>)}</div></PopoverContent></Popover>
      })}<Button size="sm" variant="outline" disabled={!product.proposedTree?.length} onClick={() => setPreview(true)}><Icon icon={EyeIcon} className="size-4" />{i18n.t('componentPreview')}</Button></div>
    </div>
    <Dialog open={preview} onOpenChange={setPreview}><DialogContent className="flex max-h-[90dvh] w-[95vw] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"><DialogHeader className="shrink-0 px-4 py-4 pr-12"><DialogTitle>{i18n.t(partial ? 'componentPartialTitle' : 'componentPreviewTitle')}</DialogTitle></DialogHeader><div className="min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="space-y-3 px-4 pb-4 pt-1"><p className="rounded-md bg-amber-500/10 p-3 text-sm">{i18n.t(partial ? 'componentPartialHint' : 'componentPreviewHint')}</p><label className="flex items-center gap-2 text-sm"><Checkbox checked={changesOnly} onCheckedChange={value => setChangesOnly(value === true)} />{i18n.t('componentOnlyChanges')}<span className="ml-auto text-muted-foreground">{i18n.t('componentNodeCount', { count: product.proposedTree?.length ?? 0 })}</span></label>{Boolean(product.previewOmitted?.length) && <p className="text-sm text-destructive">{i18n.t('componentOmitted', { count: product.previewOmitted?.length ?? 0 })}</p>}<BomTree nodes={previewNodes} i18n={i18n} label={i18n.t(changesOnly ? 'componentChangedNodes' : 'componentAllNodes')} /></div></div></DialogContent></Dialog>
  </section>
}
