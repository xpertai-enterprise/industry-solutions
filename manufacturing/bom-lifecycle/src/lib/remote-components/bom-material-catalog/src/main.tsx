import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { DatabaseIcon, Download01Icon, RefreshCwIcon, Upload01Icon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input } from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { numberValue, objectArray, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { catalogText, type Locale } from './i18n'
import { catalogDeclarationSchema } from '../../../domain/material-catalog'
import { checkedCatalogAction, emptyCatalogForm, formFromDeclaration, validateCatalogForm, type CatalogForm } from './catalog-form'
import { MaterialCatalogTable } from './MaterialCatalogTable'

const object = (value: JsonObject[string] | undefined): JsonObject => value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const strings = (value: JsonObject[string] | undefined) => Array.isArray(value) ? value.map(String).join(', ') : ''
function App() {
  const [locale, setLocale] = React.useState<Locale>('zh-Hans'), t = (key: string) => catalogText(locale, key)
  const [ready, setReady] = React.useState(false), [busy, setBusy] = React.useState(false), [error, setError] = React.useState('')
  const [lists, setLists] = React.useState<JsonObject[]>([]), [total, setTotal] = React.useState(0), [historyPage, setHistoryPage] = React.useState(1)
  const [selectedId, setSelectedId] = React.useState(''), [items, setItems] = React.useState<JsonObject[]>([]), [itemTotal, setItemTotal] = React.useState(0), [page, setPage] = React.useState(1), [search, setSearch] = React.useState('')
  const [open, setOpen] = React.useState(false), [file, setFile] = React.useState<File>(), [form, setForm] = React.useState(emptyCatalogForm)
  const [editing, setEditing] = React.useState<{ id: string; revision: number; published: boolean }>()
  const [touched, setTouched] = React.useState<Partial<Record<keyof CatalogForm, boolean>>>({}), [submitted, setSubmitted] = React.useState(false)
  const validation = validateCatalogForm(form)
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(''); try { await work() } catch (e) { setError(e instanceof Error ? e.message : t('failed')) } finally { setBusy(false); remoteBridge.resize() } }
  const loadHistory = async (requestedPage = historyPage) => { const result = await remoteBridge.requestData({ page: requestedPage, pageSize: 50 }); const rows = objectArray(result['items']); setLists(rows); setTotal(numberValue(result['total'])); if (!selectedId && rows.length) setSelectedId(stringValue(rows[0]['id'])) }
  const loadItems = async (requestedPage = page) => { if (!selectedId) return; const result = await remoteBridge.requestData({ page: requestedPage, pageSize: 50, search, parameters: { snapshotId: selectedId } }); setItems(objectArray(result['items'])); setItemTotal(numberValue(result['total'])) }
  refreshRef.current = async () => { await loadHistory(); await loadItems() }
  React.useEffect(() => { const a = remoteBridge.onInit(init => { setLocale(String(init.locale).startsWith('en') ? 'en-US' : 'zh-Hans'); setReady(true) }); const b = remoteBridge.onHostEvent(() => void run(refreshRef.current)); remoteBridge.ready(); return () => { a(); b() } }, [])
  React.useEffect(() => { if (ready) void run(loadHistory) }, [ready, historyPage])
  React.useEffect(() => { if (ready) void run(loadItems) }, [ready, selectedId, page])
  const checked = (response: JsonObject) => checkedCatalogAction(response, locale)
  const download = () => run(async () => { const data = checked(await remoteBridge.executeAction('download_catalog_template', {})); const grant = await remoteBridge.requestFileAccess(stringValue(data['fileKey']), 'material-catalog-template', 'download'); const link = document.createElement('a'); link.href = stringValue(grant['url']); link.download = 'material-catalog.xlsx'; link.click() })
  const save = () => {
    setSubmitted(true)
    const { declaration, errors } = validateCatalogForm(form)
    if (!declaration || Object.keys(errors).length || (!editing && !file)) return
    return run(async () => {
      const result = checked(editing
        ? await remoteBridge.executeAction('update_catalog_settings', { snapshotId: editing.id, expectedRevision: editing.revision, declaration })
        : await remoteBridge.executeFileAction('import_catalog', file!, declaration))
      const saved = object(result['snapshot'])
      setSelectedId(stringValue(saved['id'])); setPage(1); setHistoryPage(1); setSearch(''); setOpen(false)
      await loadHistory(1)
      // An older edited draft may not be on the first history page.
      setLists(rows => rows.some(row => row['id'] === saved['id']) ? rows.map(row => row['id'] === saved['id'] ? saved : row) : [saved, ...rows])
    })
  }
  const openImport = () => { setEditing(undefined); setFile(undefined); setForm(emptyCatalogForm()); setTouched({}); setSubmitted(false); setError(''); setOpen(true) }
  const openSettings = () => {
    if (!selected) return
    setForm(formFromDeclaration(catalogDeclarationSchema.parse(selected['declaration'])))
    setEditing({ id: selectedId, revision: numberValue(selected['revision']), published: selected['status'] === 'published' })
    setTouched({}); setSubmitted(false); setError(''); setOpen(true)
  }
  const selected = lists.find(l => l['id'] === selectedId), declaration = object(selected?.['declaration']), issues = objectArray(selected?.['issues'])
  if (!ready) return <div className="p-8">{t('loading')}</div>
  return <main className="min-h-screen bg-background text-foreground" data-testid="material-catalog">
    <header className="flex flex-wrap justify-between gap-4 border-b p-5"><div><h1 className="flex items-center gap-2 text-2xl font-semibold"><Icon icon={DatabaseIcon} className="size-6"/>{t('title')}</h1><p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p></div><div className="flex gap-2"><Button variant="outline" disabled={busy} onClick={() => void run(refreshRef.current)}><Icon icon={RefreshCwIcon} className="size-4"/>{t('refresh')}</Button><Button variant="outline" disabled={busy} onClick={() => void download()}><Icon icon={Download01Icon} className="size-4"/>{t('template')}</Button><Button disabled={busy} onClick={openImport}><Icon icon={Upload01Icon} className="size-4"/>{t('import')}</Button></div></header>
    {error && !open && <div role="alert" className="m-4 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-destructive"><p className="font-semibold">{t('errorTitle')}</p><p className="mt-1 text-sm">{t(error)}</p></div>}
    <div className="grid min-h-[600px] lg:grid-cols-[300px_minmax(0,1fr)]"><aside className="border-r p-4"><h2 className="mb-3 font-medium">{t('history')}</h2>{!lists.length && <p className="text-sm text-muted-foreground">{t('empty')}</p>}<div className="space-y-2">{lists.map(l => <button key={stringValue(l['id'])} type="button" className={`w-full rounded-md border p-3 text-left ${selectedId === l['id'] ? 'border-primary bg-muted' : ''}`} onClick={() => { setSelectedId(stringValue(l['id'])); setPage(1); setSearch('') }}><div className="font-medium">{stringValue(l['title'])}</div><div className="mt-2 flex items-center justify-between text-xs"><span>R{numberValue(l['revision'])} · {numberValue(l['itemCount'])}</span><Badge variant="outline">{t(stringValue(l['status']))}</Badge></div></button>)}</div><Pager page={historyPage} total={total} setPage={setHistoryPage} busy={busy} t={t}/></aside>
    <section className="min-w-0 p-5">{selected ? <><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{stringValue(selected['title'])}</h2><p className="mt-2 text-sm text-muted-foreground">{t('scope')}: {stringValue(declaration['namespace'])} / {strings(declaration['plants'])} / {strings(declaration['materialClasses'])}</p><p className="mt-1 text-sm">{t('valid')}: {stringValue(declaration['validUntil'])} · {t(declaration['complete'] === true ? 'completeLabel' : 'partial')}</p></div>{selected['status'] !== 'superseded' && <div><div className="flex gap-2"><Button variant="outline" disabled={busy} onClick={openSettings}>{t('edit')}</Button>{selected['status'] === 'draft' && <Button disabled={busy || issues.length > 0} onClick={() => void run(async () => { checked(await remoteBridge.executeAction('publish_catalog', { snapshotId: selectedId, expectedRevision: numberValue(selected['revision']) })); await loadHistory() })}>{t('publish')}</Button>}</div><p className="mt-2 max-w-64 text-xs text-muted-foreground">{t('publicationHelp')}</p></div>}</div>
      {issues.length > 0 && <div className="my-4 rounded border border-destructive p-3"><h3 className="font-semibold">{t('errors')} ({issues.length})</h3><ul className="mt-2 max-h-56 overflow-y-auto text-sm">{issues.map((issue, i) => <li key={i}>{stringValue(issue['sheet'])} · {t('row')} {numberValue(issue['row'])} · {t(stringValue(issue['code']))} {stringValue(issue['field'])}</li>)}</ul></div>}
      <div className="my-4 flex gap-2"><Input aria-label={t('search')} placeholder={t('search')} value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { setPage(1); void run(() => loadItems(1)) } }}/><Button variant="outline" disabled={busy} onClick={() => { setPage(1); void run(() => loadItems(1)) }}>{t('search')}</Button></div>
      <MaterialCatalogTable items={items} locale={locale}/><Pager page={page} total={itemTotal} setPage={setPage} busy={busy} t={t}/></> : <p className="text-muted-foreground">{t('select')}</p>}</section></div>
    <Dialog open={open} onOpenChange={next => { if (!busy) setOpen(next) }}>
      <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12">
          <DialogTitle>{t(editing ? 'edit' : 'import')}</DialogTitle>
          <DialogDescription>{t(editing ? editing.published ? 'publishedSettingsHelp' : 'settingsHelp' : 'importHelp')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto">
          <form className="grid min-w-0 max-w-full gap-4 px-4 pb-4 pt-1" noValidate onSubmit={e => { e.preventDefault(); void save() }}>
            {error && <div role="alert" className="rounded border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{t(error)}</div>}
            <p className="text-xs text-muted-foreground">{t('timezoneHelp')} ({Intl.DateTimeFormat().resolvedOptions().timeZone})</p>
            {([['title','name'],['namespace','namespace'],['plants','plants'],['materialClasses','classes'],['exportedAt','exported'],['validUntil','valid'],['expectedCount','count']] as const).map(([key,label]) => {
              const fieldError = (submitted || touched[key]) && validation.errors[key]
              return <label key={key} className="grid min-w-0 gap-1 text-sm">{t(label)}
                <Input className="min-w-0 max-w-full" type={key === 'expectedCount' ? 'number' : key === 'exportedAt' || key === 'validUntil' ? 'datetime-local' : 'text'}
                  step={key === 'exportedAt' || key === 'validUntil' ? 1 : undefined} min={key === 'expectedCount' ? 1 : undefined} max={key === 'expectedCount' ? 100000 : undefined}
                  required aria-label={t(label)} readOnly={Boolean(editing && key === 'namespace')} disabled={busy} value={form[key]} aria-invalid={Boolean(fieldError)} aria-describedby={fieldError ? `catalog-${key}-error` : undefined}
                  onBlur={() => setTouched(previous => ({ ...previous, [key]: true }))}
                  onChange={e => { setForm({ ...form, [key]: e.target.value }); setTouched(previous => ({ ...previous, [key]: true })) }}/>
                {fieldError && <span id={`catalog-${key}-error`} className="text-xs text-destructive" role="alert">{t(fieldError)}</span>}
              </label>
            })}
            <label className="flex gap-2 text-sm"><input type="checkbox" disabled={busy} checked={form.complete} onChange={e => setForm({ ...form, complete: e.target.checked })}/>{t('complete')}</label>
            {!editing && <Input aria-label={t('import')} type="file" accept=".xlsx" disabled={busy} onChange={e => setFile(e.target.files?.[0])}/>}
            <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>{t('cancel')}</Button><Button type="submit" disabled={busy || (!editing && !file)}>{t(editing ? editing.published ? 'saveDraft' : 'save' : 'preview')}</Button></DialogFooter>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  </main>
}
function Pager({ page, total, setPage, busy, t }: { page: number; total: number; setPage: (p: number) => void; busy: boolean; t: (s: string) => string }) { return <div className="mt-4 flex items-center justify-between gap-2 text-xs"><Button variant="outline" size="sm" disabled={busy || page === 1} onClick={() => setPage(page - 1)}>{t('prev')}</Button><span>{page} / {Math.max(1, Math.ceil(total / 50))} · {total}</span><Button variant="outline" size="sm" disabled={busy || page * 50 >= total} onClick={() => setPage(page + 1)}>{t('next')}</Button></div> }
const root = document.getElementById('root'); if (!root) throw new Error('Remote view root element is missing'); createRoot(root).render(<App/> )
