import { ModuleIdentityIcon } from '../../shared/module-identity-icon'
import { COMPONENT_SUBSTITUTION_ICON } from '../../../ui/module-icons'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  CheckmarkCircle02Icon,
  FileAddIcon,
  Loading02Icon,
  RefreshCwIcon,
  ShieldCheckIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  Badge, Button, Card, CardContent,
  Input, Label, ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Separator
} from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { numberValue, objectArray, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { createI18n, normalizeLocale, type Locale } from './i18n'

import { PolicyDraftDialog, type PolicyDraft as Draft } from './PolicyDraftDialog'

const EMPTY: Draft = { productFamilyKey: '', superBomVersionFrom: '', superBomVersionTo: '', sourceMaterialNo: '', materialClass: '', componentRole: '', nodeType: '', targetMaterialNo: '', targetMaterialName: '', priority: '100', autoBindAllowed: false }

function App() {
  const [locale, setLocale] = React.useState<Locale>('zh-Hans')
  const [ready, setReady] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [status, setStatus] = React.useState('all')
  const [items, setItems] = React.useState<JsonObject[]>([])
  const [selectedId, setSelectedId] = React.useState('')
  const [editingPolicy, setEditingPolicy] = React.useState<JsonObject>()
  const [draftOpen, setDraftOpen] = React.useState(false)
  const [draft, setDraft] = React.useState<Draft>(EMPTY)
  const [confirmMode, setConfirmMode] = React.useState<'publish' | 'retire' | ''>('')
  const [reason, setReason] = React.useState('')
  const [preflight, setPreflight] = React.useState<JsonObject>()
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const i18n = React.useMemo(() => createI18n(locale), [locale])
  const selected = items.find((item) => stringValue(item['id']) === selectedId)

  const load = React.useCallback(async () => {
    setBusy('load')
    try {
      const response = await remoteBridge.requestData({ parameters: { ...(status !== 'all' ? { status } : {}) } })
      const next = objectArray(response['items'])
      setItems(next)
      setSelectedId((current) => current && next.some((item) => stringValue(item['id']) === current) ? current : stringValue(next[0]?.['id']))
    } catch (error) { remoteBridge.notify('error', message(error)) } finally { setBusy(''); remoteBridge.resize() }
  }, [status])
  refreshRef.current = load
  React.useEffect(() => { const a = remoteBridge.onInit((init) => { const next = normalizeLocale(init.locale); document.documentElement.lang = next; setLocale(next); setReady(true) }); const b = remoteBridge.onHostEvent(() => void refreshRef.current()); remoteBridge.ready(); return () => { a(); b() } }, [])
  React.useEffect(() => { if (ready) void load() }, [ready, status])

  const act = async (key: string, input: JsonObject) => {
    setBusy(key)
    try {
      const response = await remoteBridge.executeAction(key, input)
      if (response['success'] !== true) throw new Error(localizedMessage(response['message'], locale))
      remoteBridge.notify('success', localizedMessage(response['message'], locale))
      await load(); return response['data'] as JsonObject | undefined
    } catch (error) { remoteBridge.notify('error', message(error)); return undefined } finally { setBusy('') }
  }
  const openDraft = (policy?: JsonObject) => { setEditingPolicy(policy); setDraft(policy ? fromPolicy(policy) : EMPTY); setDraftOpen(true) }
  const saveDraft = async () => {
    const payload = toPayload(draft, editingPolicy)
    const result = editingPolicy
      ? await act('update_policy_draft', { id: stringValue(editingPolicy['id']), expectedRevision: numberValue(editingPolicy['revision']), draft: payload })
      : await act('create_policy_draft', payload)
    if (result) setDraftOpen(false)
  }
  const runPreflight = async () => { if (selected) setPreflight(await act('preflight_policy', { id: stringValue(selected['id']) })) }
  const confirm = async () => {
    if (!selected || !confirmMode) return
    const input: JsonObject = { id: stringValue(selected['id']), expectedRevision: numberValue(selected['revision']), confirmed: true, ...(confirmMode === 'retire' ? { reason } : {}) }
    const result = await act(confirmMode === 'publish' ? 'publish_policy' : 'retire_policy', input)
    if (result) { setConfirmMode(''); setReason('') }
  }

  if (!ready) return <div className="grid min-h-[720px] place-items-center text-muted-foreground"><Icon icon={Loading02Icon} className="size-5 animate-spin"/><span>{i18n.t('loading')}</span></div>
  return <main className="flex min-h-screen flex-col bg-background text-foreground" data-testid="component-substitution-policy-view">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-4 md:px-6"><div><div className="flex items-center gap-2"><ModuleIdentityIcon icon={COMPONENT_SUBSTITUTION_ICON} /><h1 className="text-2xl font-semibold tracking-tight">{i18n.t('title')}</h1></div><p className="mt-1 max-w-3xl text-sm text-muted-foreground">{i18n.t('subtitle')}</p></div><div className="flex gap-2"><Button variant="outline" disabled={Boolean(busy)} onClick={() => void load()}><Icon icon={RefreshCwIcon} className="size-4"/>{i18n.t('refresh')}</Button><Button onClick={() => openDraft()}><Icon icon={FileAddIcon} className="size-4"/>{i18n.t('create')}</Button></div></header>
    <div className="grid min-h-0 flex-1 lg:grid-cols-[360px_minmax(0,1fr)]"><aside className="border-r p-3"><Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">{i18n.t('all')}</SelectItem><SelectItem value="draft">{i18n.t('draft')}</SelectItem><SelectItem value="published">{i18n.t('published')}</SelectItem><SelectItem value="retired">{i18n.t('retired')}</SelectItem></SelectContent></Select><ScrollArea className="mt-3 h-[calc(100vh-190px)]"><div className="space-y-2">{items.map((item) => { const id = stringValue(item['id']); return <button key={id} type="button" className={`w-full rounded-lg border p-3 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${id === selectedId ? 'border-primary bg-primary/5' : ''}`} onClick={() => { setSelectedId(id); setPreflight(undefined) }}><div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{stringValue(item['policyKey'])}</span><StatusBadge status={stringValue(item['status'])} t={i18n.t}/></div><p className="mt-2 truncate font-mono text-xs">{stringValue(item['sourceMaterialNo']) || stringValue(item['componentRole']) || stringValue(item['nodeType']) || '—'} → {stringValue(item['targetMaterialNo'])}</p><p className="mt-1 text-xs text-muted-foreground">{stringValue(item['productFamilyKey'])} · R{numberValue(item['revision'])} · P{numberValue(item['priority'])}</p></button>})}{!items.length ? <p className="py-16 text-center text-sm text-muted-foreground">{i18n.t('empty')}</p> : null}</div></ScrollArea></aside>
      <section className="min-w-0 p-4 md:p-6">{selected ? <div className="mx-auto max-w-5xl space-y-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><h2 className="text-xl font-semibold">{stringValue(selected['policyKey'])}</h2><StatusBadge status={stringValue(selected['status'])} t={i18n.t}/></div><p className="mt-1 font-mono text-xs text-muted-foreground">{stringValue(selected['contentHash'])}</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void runPreflight()}><Icon icon={ShieldCheckIcon} className="size-4"/>{i18n.t('preflight')}</Button>{stringValue(selected['status']) === 'draft' ? <><Button variant="outline" onClick={() => openDraft(selected)}>{i18n.t('save')}</Button><Button onClick={() => setConfirmMode('publish')}>{i18n.t('publish')}</Button></> : null}{stringValue(selected['status']) === 'published' ? <><Button variant="outline" onClick={() => void act('derive_policy_draft', { id: selectedId })}>{i18n.t('derive')}</Button><Button variant="destructive" onClick={() => setConfirmMode('retire')}>{i18n.t('retire')}</Button></> : null}{stringValue(selected['status']) === 'retired' ? <Button variant="outline" onClick={() => void act('derive_policy_draft', { id: selectedId })}>{i18n.t('derive')}</Button> : null}</div></div>
        {preflight ? <div className={`flex items-start gap-2 rounded-lg border p-3 ${stringArray(preflight['blockers']).length ? 'border-destructive/40 bg-destructive/5' : 'border-primary/30 bg-primary/5'}`}><Icon icon={CheckmarkCircle02Icon} className="mt-0.5 size-4"/><div><p className="text-sm font-medium">{i18n.t(stringArray(preflight['blockers']).length ? 'preflightBlocked' : 'preflightOk')}</p>{stringArray(preflight['blockers']).map((blocker, index) => <p key={index} className="mt-1 text-xs text-muted-foreground">{blocker}</p>)}</div></div> : null}
        <div className="grid gap-4 md:grid-cols-2"><DetailCard title={i18n.t('conditions')} rows={[[i18n.t('family'), selected['productFamilyKey']], [i18n.t('sourceMaterial'), selected['sourceMaterialNo']], [i18n.t('materialClass'), selected['materialClass']], [i18n.t('role'), selected['componentRole']], [i18n.t('nodeType'), selected['nodeType']], [i18n.t('versionFrom'), selected['superBomVersionFrom']], [i18n.t('versionTo'), selected['superBomVersionTo']]]}/><DetailCard title={i18n.t('target')} rows={[[i18n.t('targetMaterial'), selected['targetMaterialNo']], [i18n.t('targetName'), selected['targetMaterialName']], [i18n.t('priority'), selected['priority']], [i18n.t('autoBind'), selected['autoBindAllowed'] === true ? '✓' : '—']]}/></div></div> : <div className="grid min-h-96 place-items-center text-sm text-muted-foreground">{i18n.t('select')}</div>}</section></div>
    <PolicyDraftDialog open={draftOpen} onOpenChange={setDraftOpen} draft={draft} setDraft={setDraft} editing={Boolean(editingPolicy)} busy={Boolean(busy)} t={i18n.t} onSave={() => void saveDraft()}/>
    <AlertDialog open={Boolean(confirmMode)} onOpenChange={(open) => !open && setConfirmMode('')}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t(confirmMode === 'publish' ? 'publishTitle' : 'retireTitle')}</AlertDialogTitle><AlertDialogDescription>{i18n.t(confirmMode === 'publish' ? 'publishDescription' : 'retireDescription')}</AlertDialogDescription></AlertDialogHeader>{confirmMode === 'retire' ? <div className="space-y-2"><Label htmlFor="retire-reason">{i18n.t('reason')}</Label><Input id="retire-reason" value={reason} onChange={(event) => setReason(event.target.value)}/></div> : null}<AlertDialogFooter><AlertDialogCancel>{i18n.t('cancel')}</AlertDialogCancel><AlertDialogAction disabled={confirmMode === 'retire' && reason.trim().length < 3} onClick={() => void confirm()}>{i18n.t('confirm')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>
}

function DetailCard({ title, rows }: { title: string; rows: Array<[string, unknown]> }) { return <Card><CardContent className="p-4"><h3 className="font-semibold">{title}</h3><Separator className="my-3"/><dl className="space-y-3">{rows.map(([label,value]) => <div key={label} className="grid grid-cols-[140px_minmax(0,1fr)] gap-3 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value === undefined || value === null || value === '' ? '—' : String(value)}</dd></div>)}</dl></CardContent></Card> }
function StatusBadge({ status, t }: { status: string; t: ReturnType<typeof createI18n>['t'] }) { return <Badge variant={status === 'published' ? 'default' : 'outline'}>{t(status === 'published' ? 'published' : status === 'retired' ? 'retired' : 'draft')}</Badge> }
function fromPolicy(policy: JsonObject): Draft { return { productFamilyKey: stringValue(policy['productFamilyKey']), superBomVersionFrom: stringValue(policy['superBomVersionFrom']), superBomVersionTo: stringValue(policy['superBomVersionTo']), sourceMaterialNo: stringValue(policy['sourceMaterialNo']), materialClass: stringValue(policy['materialClass']), componentRole: stringValue(policy['componentRole']), nodeType: stringValue(policy['nodeType']), targetMaterialNo: stringValue(policy['targetMaterialNo']), targetMaterialName: stringValue(policy['targetMaterialName']), priority: String(policy['priority'] ?? 100), autoBindAllowed: policy['autoBindAllowed'] === true } }
function toPayload(draft: Draft, original?: JsonObject): JsonObject { return { ...(original?.['effectiveFrom'] ? { effectiveFrom: original['effectiveFrom'] } : {}), ...(original?.['effectiveTo'] ? { effectiveTo: original['effectiveTo'] } : {}), productFamilyKey: draft.productFamilyKey.trim(), ...(draft.superBomVersionFrom.trim() ? { superBomVersionFrom: draft.superBomVersionFrom.trim() } : {}), ...(draft.superBomVersionTo.trim() ? { superBomVersionTo: draft.superBomVersionTo.trim() } : {}), ...(draft.sourceMaterialNo.trim() ? { sourceMaterialNo: draft.sourceMaterialNo.trim() } : {}), ...(draft.materialClass.trim() ? { materialClass: draft.materialClass.trim() } : {}), ...(draft.componentRole.trim() ? { componentRole: draft.componentRole.trim() } : {}), ...(draft.nodeType.trim() ? { nodeType: draft.nodeType.trim() } : {}), featureConditions: original?.['featureConditions'] ?? {}, targetMaterialNo: draft.targetMaterialNo.trim(), ...(draft.targetMaterialName.trim() ? { targetMaterialName: draft.targetMaterialName.trim() } : {}), priority: Number(draft.priority), autoBindAllowed: draft.autoBindAllowed, evidence: original?.['evidence'] ?? [] } }
function localizedMessage(value: unknown, locale: Locale) { if (typeof value === 'string') return value; if (value && typeof value === 'object' && !Array.isArray(value)) { const record = value as Record<string, unknown>; const item = locale === 'zh-Hans' ? record['zh_Hans'] : record['en_US']; if (typeof item === 'string') return item } return '' }
function message(error: unknown) { return error instanceof Error && error.message ? error.message : 'Operation failed' }
function stringArray(value: unknown) { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [] }
const root = document.getElementById('root'); if (!root) throw new Error('Remote view root element is missing'); createRoot(root).render(<App />)
