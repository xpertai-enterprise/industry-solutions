import { ModuleIdentityIcon } from '../../shared/module-identity-icon'
import { MATERIAL_PRICE_ICON } from '../../../ui/module-icons'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  Download01Icon,
  FileSpreadsheetIcon,
  Loading02Icon,
  RefreshCwIcon,
  Search01Icon,
  Upload01Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  Badge, Button, Card, CardContent, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, ScrollArea,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { numberValue, objectArray, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { createI18n, normalizeLocale, type Locale } from './i18n'

function App() {
  const [locale, setLocale] = React.useState<Locale>('zh-Hans')
  const [ready, setReady] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [lists, setLists] = React.useState<JsonObject[]>([])
  const [entries, setEntries] = React.useState<JsonObject[]>([])
  const [selectedId, setSelectedId] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [status, setStatus] = React.useState('active')
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [simulateOpen, setSimulateOpen] = React.useState(false)
  const [file, setFile] = React.useState<File>()
  const [name, setName] = React.useState('')
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const i18n = React.useMemo(() => createI18n(locale), [locale])

  const loadEntries = React.useCallback(async (priceListId: string) => {
    if (!priceListId) { setEntries([]); return }
    const response = await remoteBridge.requestData({ page: 1, pageSize: 200, parameters: { table: 'entries', priceListId, status: 'active' } })
    setEntries(objectArray(response['items']))
  }, [])
  const load = React.useCallback(async () => {
    setBusy('load')
    try {
      const response = await remoteBridge.requestData({ page: 1, pageSize: 100, ...(search ? { search } : {}), parameters: { table: 'lists', status } })
      const next = objectArray(response['items'])
      setLists(next)
      const nextId = selectedId && next.some((item) => stringValue(item['id']) === selectedId) ? selectedId : stringValue(next[0]?.['id'])
      setSelectedId(nextId)
      await loadEntries(nextId)
    } catch (error) { remoteBridge.notify('error', message(error)) } finally { setBusy(''); remoteBridge.resize() }
  }, [loadEntries, search, selectedId, status])
  refreshRef.current = load
  React.useEffect(() => { const a = remoteBridge.onInit((init) => { const next = normalizeLocale(init.locale); document.documentElement.lang = next; setLocale(next); setReady(true) }); const b = remoteBridge.onHostEvent(() => void refreshRef.current()); remoteBridge.ready(); return () => { a(); b() } }, [])
  React.useEffect(() => { if (ready) void load() }, [ready, status])

  const act = async (key: string, input: JsonObject = {}) => {
    setBusy(key)
    try { const response = await remoteBridge.executeAction(key, input); if (response['success'] !== true) throw new Error(stringValue(response['message'])); remoteBridge.notify('success', stringValue(response['message'])); await load(); return true }
    catch (error) { remoteBridge.notify('error', message(error)); return false } finally { setBusy('') }
  }
  const download = async () => {
    setBusy('download')
    try {
      const response = await remoteBridge.executeAction('download_price_template', {})
      if (response['success'] !== true) throw new Error(stringValue(response['message']))
      const descriptor = response['data'] as JsonObject
      const fileDescriptor = descriptor?.['file'] as JsonObject
      const grant = await remoteBridge.requestFileAccess(stringValue(fileDescriptor?.['fileKey']) || stringValue(fileDescriptor?.['id']), 'material-price-template', 'download')
      await downloadFile(stringValue(grant['url']), stringValue(grant['fileName']) || '物料价格导入模板.xlsx')
    } catch (error) { remoteBridge.notify('error', message(error)) } finally { setBusy('') }
  }
  const upload = async () => {
    if (!file) return
    setBusy('upload')
    try {
      const response = await remoteBridge.executeFileAction('import_price_workbook', file, { ...(name ? { name } : {}) })
      if (response['success'] !== true) throw new Error(stringValue(response['message']))
      setUploadOpen(false); setFile(undefined); setName(''); remoteBridge.notify('success', stringValue(response['message'])); await load()
    } catch (error) { remoteBridge.notify('error', message(error)) } finally { setBusy('') }
  }

  if (!ready) return <div className="grid min-h-[720px] place-items-center bg-background text-muted-foreground"><Icon icon={Loading02Icon} className="size-5 animate-spin"/>{i18n.t('loading')}</div>
  const selected = lists.find((item) => stringValue(item['id']) === selectedId)
  return <main className="flex min-h-screen flex-col bg-background text-foreground" data-testid="material-price-list-view">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b p-4 md:px-6"><div><div className="flex items-center gap-2"><ModuleIdentityIcon icon={MATERIAL_PRICE_ICON} /><h1 className="text-2xl font-semibold">{i18n.t('title')}</h1></div><p className="mt-1 text-sm text-muted-foreground">{i18n.t('subtitle')}</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={Boolean(busy)} onClick={() => void load()}><Icon icon={RefreshCwIcon} className="size-4"/>{i18n.t('refresh')}</Button><Button variant="outline" disabled={Boolean(busy)} onClick={() => void download()}><Icon icon={Download01Icon} className="size-4"/>{i18n.t('download')}</Button><Button onClick={() => setUploadOpen(true)}><Icon icon={Upload01Icon} className="size-4"/>{i18n.t('upload')}</Button><Button variant="outline" onClick={() => setSimulateOpen(true)}><Icon icon={FileSpreadsheetIcon} className="size-4"/>{i18n.t('simulate')}</Button></div></header>
    <div className="grid min-h-0 flex-1 lg:grid-cols-[340px_minmax(0,1fr)]"><aside className="border-r p-3"><div className="relative"><Icon icon={Search01Icon} className="absolute left-2.5 top-2.5 size-4 text-muted-foreground"/><Input className="pl-8" placeholder={i18n.t('searchList')} value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void load()}/></div><Select value={status} onValueChange={setStatus}><SelectTrigger className="mt-2"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="active">{i18n.t('active')}</SelectItem><SelectItem value="inactive">{i18n.t('inactive')}</SelectItem><SelectItem value="all">{i18n.t('all')}</SelectItem></SelectContent></Select><ScrollArea className="mt-3 h-[calc(100vh-220px)]"><div className="space-y-2">{lists.map((list) => { const id = stringValue(list['id']); return <button type="button" key={id} className={`w-full rounded-lg border p-3 text-left ${selectedId === id ? 'border-primary bg-primary/5' : 'hover:bg-muted/60'}`} onClick={() => { setSelectedId(id); void loadEntries(id) }}><div className="flex justify-between gap-2"><strong>{stringValue(list['name'])}</strong><Badge variant="outline">{stringValue(list['status']) === 'active' ? i18n.t('active') : i18n.t('inactive')}</Badge></div><p className="mt-2 text-xs text-muted-foreground">{stringValue(list['currency'])} · {sourceLabel(stringValue(list['sourceType']), i18n)} · {numberValue(list['entryCount'])} {i18n.t('entries')}</p></button> })}</div></ScrollArea></aside>
      <section className="min-w-0 p-4 md:p-5">{selected ? <><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">{stringValue(selected['name'])}</h2><p className="mt-1 text-sm text-muted-foreground">{stringValue(selected['currency'])} · R{numberValue(selected['revision'])} · {numberValue(selected['entryCount'])} {i18n.t('entries')}</p></div><Button variant="outline" onClick={() => void act('set_price_list_status', { priceListId: selectedId, status: stringValue(selected['status']) === 'active' ? 'inactive' : 'active' })}>{stringValue(selected['status']) === 'active' ? i18n.t('inactive') : i18n.t('active')}</Button></div><Card><CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>{i18n.t('materialNo')}</TableHead><TableHead>{i18n.t('description')}</TableHead><TableHead>{i18n.t('specification')}</TableHead><TableHead>{i18n.t('unit')}</TableHead><TableHead>{i18n.t('unitPrice')}</TableHead><TableHead>{i18n.t('minimum')}</TableHead><TableHead>{i18n.t('supplier')}</TableHead><TableHead>{i18n.t('plant')}</TableHead></TableRow></TableHeader><TableBody>{entries.map((entry) => <TableRow key={stringValue(entry['id'])}><TableCell className="font-mono text-xs">{stringValue(entry['materialNo'])}</TableCell><TableCell>{stringValue(entry['description']) || '—'}</TableCell><TableCell className="max-w-72 truncate">{stringValue(entry['specification']) || '—'}</TableCell><TableCell>{stringValue(entry['unit'])}</TableCell><TableCell className="font-medium">{stringValue(entry['currency'])} {numberValue(entry['unitPrice']).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 6 })}</TableCell><TableCell>{numberValue(entry['minimumQuantity']) || '—'}</TableCell><TableCell>{stringValue(entry['supplierCode']) || '—'}</TableCell><TableCell>{stringValue(entry['plantCode']) || '—'}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card></> : <div className="grid min-h-80 place-items-center text-sm text-muted-foreground">{i18n.t('selectList')}</div>}</section></div>
    <Dialog open={uploadOpen} onOpenChange={setUploadOpen}><DialogContent><DialogHeader><DialogTitle>{i18n.t('importTitle')}</DialogTitle><DialogDescription>{i18n.t('importDescription')}</DialogDescription></DialogHeader><div className="grid gap-3"><Input placeholder={i18n.t('priceListName')} value={name} onChange={(event) => setName(event.target.value)}/><Input type="file" accept=".xlsx,.xls" onChange={(event) => setFile(event.target.files?.[0])}/></div><DialogFooter><Button variant="outline" onClick={() => setUploadOpen(false)}>{i18n.t('cancel')}</Button><Button disabled={!file || Boolean(busy)} onClick={() => void upload()}>{i18n.t('confirmImport')}</Button></DialogFooter></DialogContent></Dialog>
    <AlertDialog open={simulateOpen} onOpenChange={setSimulateOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t('simulateTitle')}</AlertDialogTitle><AlertDialogDescription>{i18n.t('simulateDescription')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{i18n.t('cancel')}</AlertDialogCancel><AlertDialogAction onClick={() => { setSimulateOpen(false); void act('generate_simulated_prices', { currency: 'CNY' }) }}>{i18n.t('confirm')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>
}

function sourceLabel(value: string, i18n: ReturnType<typeof createI18n>) { return value === 'simulated' ? i18n.t('simulated') : value === 'external' ? i18n.t('external') : i18n.t('manual') }
function message(error: unknown) { return error instanceof Error && error.message ? error.message : '操作失败' }
async function downloadFile(url: string, fileName: string) { const link = document.createElement('a'); link.href = url; link.download = fileName; link.target = '_blank'; link.rel = 'noopener noreferrer'; document.body.appendChild(link); link.click(); link.remove() }
const root = document.getElementById('root'); if (!root) throw new Error('Remote view root element is missing'); createRoot(root).render(<App />)
