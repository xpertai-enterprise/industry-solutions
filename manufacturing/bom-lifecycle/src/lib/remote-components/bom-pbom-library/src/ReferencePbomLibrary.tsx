import * as React from 'react'
import { Badge, Button, Input, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, objectValue, stringValue, numberValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { objectFeatureRows, valueText } from './object-feature-model'
import { PbomRevisionSelector } from './PbomRevisionSelector'
import type { createPbomLibraryI18n } from './i18n'
import type { PbomTab } from './location'

/** Uses the same scoped PBOM revision as the maintenance view, with no editing controls. */
export function ReferencePbomLibrary({ detail, tab, busy, error, i18n, onTab, onSelect, onRefresh, onReturn }: {
  detail?: JsonObject; tab: PbomTab; busy: boolean; error: string; i18n: ReturnType<typeof createPbomLibraryI18n>
  onTab: (tab: PbomTab) => void; onSelect: (id: string) => void; onRefresh: () => void; onReturn?: () => void
}) {
  const [query, setQuery] = React.useState('')
  const root = objectValue(detail?.['root']), nodes = objectArray(detail?.['nodes'])
  const rows = React.useMemo(() => detail ? objectFeatureRows(detail, new Set(), query, 'all', false) : [], [detail, query])
  const visibleNodes = nodes.filter(n => [n['name'], n['itemNumber']].some(v => stringValue(v).toLocaleLowerCase().includes(query.toLocaleLowerCase())))
  const saved = objectArray(detail?.['features']).length + objectArray(detail?.['nodeFeatures']).length
  return <main className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground" data-testid="pbom-reference-view">
    <header className="shrink-0 space-y-3 border-b p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-semibold">{i18n.t('reference.title')}</h1><div className="flex items-center gap-3"><Badge variant="outline">{i18n.t('reference.readOnly')}</Badge>{onReturn && <Button variant="outline" size="sm" onClick={onReturn}>{i18n.t('reference.return')}</Button>}</div></div>
      <p className="text-sm text-muted-foreground">{i18n.t('reference.hint')}</p>
      <div className="flex flex-wrap items-center gap-3"><PbomRevisionSelector root={root} onSelect={onSelect}/>{root && <span className="text-sm">{i18n.t('reference.version', { version: stringValue(root['version']), revision: numberValue(root['revision']) })}</span>}<Button variant="outline" size="sm" disabled={busy} onClick={onRefresh}>{i18n.t('reference.refresh')}</Button></div>
      <nav aria-label={i18n.t('reference.title')} className="flex flex-wrap gap-2">{(['features','structure','source'] as const).map(key => <Button key={key} size="sm" variant={tab === key ? 'default' : 'ghost'} aria-pressed={tab === key} onClick={() => onTab(key)}>{i18n.t(`reference.${key}`)}</Button>)}</nav>
    </header>
    {error && <p role="alert" className="p-4 text-sm text-destructive">{error}</p>}
    {!root ? <p className="p-5 text-sm">{i18n.t(busy ? 'reference.loading' : 'reference.empty')}</p> : <>
      {tab !== 'source' && <div className="shrink-0 px-5 py-3"><Input value={query} onChange={e => setQuery(e.target.value)} aria-label={i18n.t('reference.search')} placeholder={i18n.t('reference.search')}/></div>}
      <div className="min-h-0 flex-1 overflow-auto px-5">
        {tab === 'source' ? <dl className="space-y-4 py-4 text-sm">{[[i18n.t('reference.sourceFile'),root['sourceFileName']], [i18n.t('reference.boundModel'),root['superBomVersion']], [i18n.t('reference.item'),root['itemNumber']]].map(([label, value]) => <div key={String(label)}><dt className="text-muted-foreground">{String(label)}</dt><dd className="mt-1 break-words">{stringValue(value) || i18n.t('reference.missing')}</dd></div>)}</dl> : tab === 'structure' ?
          <Table aria-label={i18n.t('reference.structure')}><TableHeader><TableRow><TableHead>{i18n.t('reference.object')}</TableHead><TableHead>{i18n.t('reference.item')}</TableHead><TableHead>{i18n.t('reference.quantity')}</TableHead></TableRow></TableHeader><TableBody>{visibleNodes.map(n => <TableRow key={stringValue(n['nodeKey'])}><TableCell><span style={{ paddingLeft: Math.min(numberValue(n['level']),6)*16 }}>{stringValue(n['name'])}</span></TableCell><TableCell>{stringValue(n['itemNumber'])}</TableCell><TableCell>{String(n['quantity'] ?? '')} {stringValue(n['unit'])}</TableCell></TableRow>)}</TableBody></Table> :
          <Table aria-label={i18n.t('reference.features')}><TableHeader><TableRow><TableHead>{i18n.t('reference.object')}</TableHead><TableHead>{i18n.t('reference.value')}</TableHead><TableHead>{i18n.t('reference.evidence')}</TableHead></TableRow></TableHeader><TableBody>{rows.map(row => row.kind === 'object' ? <TableRow key={row.key} className="bg-muted/30"><TableCell colSpan={3}><span style={{ paddingLeft: Math.min(row.depth,6)*16 }}>{stringValue(row.node['name'])}</span></TableCell></TableRow> : <TableRow key={row.key}><TableCell><span style={{ paddingLeft: Math.min(row.depth,6)*16 }}>{stringValue(row.definition['name']) || stringValue(row.definition['key'])}</span></TableCell><TableCell>{row.fact ? valueText(row.fact['normalizedValue']) : i18n.t('reference.missing')} {row.fact && stringValue(row.definition['unit'])}</TableCell><TableCell className="max-w-md whitespace-normal break-words text-xs text-muted-foreground">{stringValue(objectValue(row.fact?.['evidence'])?.['quote']) || i18n.t('reference.missing')}</TableCell></TableRow>)}</TableBody></Table>}
      </div><footer className="shrink-0 border-t p-4 text-xs text-muted-foreground">{i18n.t('reference.count',{objects:nodes.length,saved})}</footer>
    </>}
  </main>
}
