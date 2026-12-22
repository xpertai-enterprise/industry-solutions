import { z } from 'zod/v3'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import * as React from 'react'
import { ArrowDown01Icon, Link02Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { Icon, AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, Button, Dialog, DialogContent, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { StudioI18n } from './i18n'

type Props = { caseId?: string; product: StudioRuntime['products'][number]; runtime: StudioRuntime; busy: boolean; i18n: StudioI18n; cta: React.ReactNode; onBind: (id: string) => void; onReset: () => void; onCheck: () => void }

/** Compact header actions for the features stage: context binding chip, primary next action and an overflow menu. */
export function FeatureHeaderActions({ caseId, product, runtime, busy, i18n, cta, onBind, onReset, onCheck }: Props) {
  const bound = runtime.boundContexts.find(c => c.productLineId === product.id)
  const [selected, setSelected] = React.useState(bound?.versionId ?? '')
  const [reset, setReset] = React.useState(false)
  const [binding, setBinding] = React.useState(false)
  const [page, setPage] = React.useState(1)
  const [available, setAvailable] = React.useState<{ items: StudioRuntime['contexts']; total: number }>({ items: runtime.contexts, total: runtime.contexts.length })
  const [loadError, setLoadError] = React.useState('')
  React.useEffect(() => {
    if (!binding || !caseId) return
    let cancelled = false
    void remoteBridge.requestData({ selectionId: caseId, page, parameters: { table: 'studio_contexts' } }).then(response => { if (!cancelled) { setAvailable(z.object({ items: studioRuntimeContexts, total: z.number() }).parse(response)); setLoadError('') } }).catch(reason => { if (!cancelled) setLoadError(reason instanceof Error ? reason.message : '模型列表加载失败') })
    return () => { cancelled = true }
  }, [binding, caseId, page])
  React.useEffect(() => { setSelected(bound?.versionId ?? ''); setBinding(false) }, [product.id, bound?.versionId])
  const contexts = bound && !available.items.some(c => c.id === bound.versionId) ? [{ id: bound.versionId, label: bound.label }, ...available.items] : available.items
  return <div className="flex min-w-0 items-center gap-1.5" data-testid="feature-extraction-toolbar">
    {bound ? <Button type="button" variant="outline" size="sm" className="h-8 min-w-0 max-w-32 text-xs sm:max-w-52" disabled={busy} data-testid="feature-bind-chip" title={i18n.t('progressBound', { version: bound.label })} onClick={() => setBinding(true)}><Icon icon={Link02Icon} className="size-3.5 shrink-0" /><span className="min-w-0 truncate">{bound.label}</span><Icon icon={ArrowDown01Icon} className="size-3.5 shrink-0 text-muted-foreground" /></Button>
      : <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" disabled={busy} data-testid="feature-bind-chip" onClick={() => setBinding(true)}>{i18n.t('progressBind')}</Button>}
    {cta}
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" disabled={busy} aria-label={i18n.t('featureMoreActions')}><Icon icon={MoreHorizontalIcon} className="size-4" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={!product.artifacts.context || busy || product.phase !== 'features_draft' || !runtime.permissions.includes('finish_extraction')} onSelect={() => onCheck()}>{i18n.t('progressCheck')}</DropdownMenuItem>
        <DropdownMenuItem disabled={busy || !runtime.permissions.includes('reopen_product')} onSelect={() => setReset(true)}>{i18n.t('progressReset')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={binding} onOpenChange={setBinding}>
      <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{i18n.t(bound ? 'progressRebind' : 'progressBind')}</DialogTitle></DialogHeader>
        <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto">
          <div className="min-w-0 max-w-full space-y-4 px-4 pb-4 pt-1">
            <Select value={selected} onValueChange={setSelected}><SelectTrigger className="min-w-0" aria-label={i18n.t('progressSelectVersion')}><SelectValue placeholder={i18n.t('progressSelectVersion')} /></SelectTrigger><SelectContent>{contexts.map(c => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}</SelectContent></Select>
            {loadError && <p role="alert" className="text-xs text-destructive">{loadError}</p>}
            <div className="flex items-center gap-2"><Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>上一页</Button><span className="text-xs">第 {page} 页 · 共 {available.total} 个版本</span><Button variant="outline" size="sm" disabled={page * 20 >= available.total} onClick={() => setPage(value => value + 1)}>下一页</Button></div>
            <p className="text-xs leading-5 text-muted-foreground">{i18n.t('progressModelHint')}</p>
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setBinding(false)}>{i18n.t('progressCancel')}</Button><Button disabled={!selected || selected === bound?.versionId || busy || !runtime.permissions.includes('bind_context')} onClick={() => { setBinding(false); onBind(selected) }}>{i18n.t(bound ? 'progressRebind' : 'progressBind')}</Button></div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
    <AlertDialog open={reset} onOpenChange={setReset}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t('progressReset')}</AlertDialogTitle><AlertDialogDescription>{i18n.t('progressResetHint')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{i18n.t('progressCancel')}</AlertDialogCancel><AlertDialogAction variant="destructive" disabled={busy} onClick={onReset}>{i18n.t('progressReset')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}

const studioRuntimeContexts = z.array(z.object({ id: z.string(), label: z.string() }))
