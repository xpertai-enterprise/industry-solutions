import * as React from 'react'
import { FileTextIcon, Loading02Icon } from '@hugeicons/core-free-icons'
import { Icon, Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsList } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioBootstrap } from '../../document-bom/runtime/studio-bootstrap-contract'
import { documentBomTabSchema, type DocumentBomTab } from '../../document-bom/contracts'
import { objectValue, type JsonObject } from '../bom-lifecycle-flow/src/bridge'
import { StudioShell } from './StudioShell'
import { StageTabTrigger } from './StageTabTrigger'
import { sourceStatusLabel, type StudioI18n } from './i18n'

export function StudioBootstrapView({ data, query, i18n, error, onQuery, onRetry, onBack }: {
  data: StudioBootstrap; query: JsonObject; i18n: StudioI18n; error: boolean;
  onQuery: (query: JsonObject) => void; onRetry: () => void; onBack: () => void
}) {
  const [surface, setSurface] = React.useState<'editor' | 'preview'>('editor')
  const parameters = objectValue(query['parameters']) ?? {}
  const product = data.products.find(item => item.id === parameters['productLineId']) ?? data.products.find(item => !['locked', 'reused'].includes(item.phase)) ?? data.products[0]
  const requestedTab = documentBomTabSchema.safeParse(parameters['tab'])
  const tab = data.blueprint.tasks.find(task => task.nodeKey === parameters['nodeKey'])?.tab ?? (requestedTab.success ? requestedTab.data : product?.nextTab ?? 'sources')
  const navigate = (nextTab: DocumentBomTab, productId = product?.id) => onQuery({ selectionId: data.case.id, parameters: { ...(productId ? { productLineId: productId } : {}), tab: nextTab } })
  const tabs = [...data.blueprint.tasks.map(task => ({ key: task.tab, label: i18n.localize(task.title) })), { key: 'history' as const, label: i18n.t('history') }]
  const status = <div role={error ? 'alert' : 'status'} className="flex items-center gap-2 text-sm text-muted-foreground">
    {!error && <Icon icon={Loading02Icon} className="size-4 shrink-0 animate-spin" />}
    <span>{error ? i18n.t('detailsError') : i18n.t('loadingDetails')}</span>
    {error && <Button variant="outline" size="sm" onClick={onRetry}>{i18n.t('refresh')}</Button>}
  </div>
  return <StudioShell snapshot={data} i18n={i18n} surface={surface} onSurfaceChange={setSurface} onBack={onBack} onRefresh={onRetry} flowButton={null}
    selection={<><span className="text-sm">{data.case.caseNo}</span>{product && <Select value={product.id} onValueChange={id => navigate(tab, id)}><SelectTrigger className="h-8 w-56 min-w-0 text-xs" aria-label={i18n.t('product')}><SelectValue /></SelectTrigger><SelectContent>{data.products.map(item => <SelectItem key={item.id} value={item.id}>{item.lineNo} · {i18n.localize(item.name)}</SelectItem>)}</SelectContent></Select>}</>}
    editor={<><Tabs value={tab} onValueChange={value => navigate(documentBomTabSchema.parse(value))}><div className="overflow-auto pb-2"><TabsList className="w-max">{tabs.map(item => <StageTabTrigger key={item.key} value={item.key} selected={item.key === tab} onReselect={() => undefined}>{item.label}</StageTabTrigger>)}</TabsList></div></Tabs>
      <div className="min-h-0 flex-1 space-y-4 overflow-auto pb-4" aria-busy={!error}>
        {tab === 'sources' ? <div className="space-y-2">{data.sources.map(source => <div key={source.id} className="flex items-center gap-3 rounded-md border p-4"><Icon icon={FileTextIcon} className="size-6 shrink-0 text-muted-foreground" /><div className="min-w-0"><p className="truncate text-sm font-medium">{source.name}</p><p className="mt-1 text-xs text-muted-foreground">{sourceStatusLabel(i18n, source.status)}</p></div></div>)}</div>
          : tab === 'products' ? <Table><TableHeader><TableRow><TableHead>{i18n.t('product')}</TableHead><TableHead>{i18n.t('model')}</TableHead></TableRow></TableHeader><TableBody>{data.products.map(item => <TableRow key={item.id}><TableCell>{item.lineNo} · {i18n.localize(item.name)}</TableCell><TableCell>{item.model}</TableCell></TableRow>)}</TableBody></Table>
          : <div className="space-y-3 pt-2" aria-hidden="true">{[0, 1, 2, 3].map(row => <div key={row} className="h-10 animate-pulse rounded-md bg-muted" />)}</div>}
        {status}
      </div></>}
    preview={<div className="flex h-full items-center justify-center rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">{i18n.t('loadingDetails')}</div>}
    footer={<span className="text-xs text-muted-foreground">{i18n.localize(data.case.title)} · {i18n.t('loadingDetails')}</span>} />
}
