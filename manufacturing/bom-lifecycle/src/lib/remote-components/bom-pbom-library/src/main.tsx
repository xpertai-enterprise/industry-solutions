import { ProjectionStatus } from './projection-status'
import { pbomReturnNavigation } from '../../bom-lifecycle-flow/src/navigation'
import { ReferencePbomLibrary } from './ReferencePbomLibrary'
import { PbomPackageImport } from './PbomPackageImport'
import { PBOM_DOMAIN_INDEX_TIMEOUT_MS, readActionMessage } from './action-message'
import { PbomMatchPreview } from './PbomMatchPreview'
import { ObjectFeatureWorkspace, type WorkspaceControl } from './ObjectFeatureWorkspace'
import { PbomLibraryHeader, PbomContentBar } from './PbomLibraryToolbar'
import { pbomToolEvent, rowIdentity } from './tool-events'
import { PbomDocumentImports } from './PbomDocumentImports'
import { PbomExtraction, FeatureEvidence } from './PbomExtraction'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  Add01Icon,
  Alert02Icon,
  ArrowUpRight03Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Layers01Icon,
  Loading02Icon,
  PencilLineIcon,
  Upload01Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, Badge, Button, Card, CardContent,
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, ResizableHandle, ResizablePanel, ResizablePanelGroup, ScrollArea,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent,
  TabsList, TabsTrigger
} from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import {
  numberValue, objectArray, objectValue, publicWorkbenchOnly, remoteBridge, stringValue, type JsonObject
} from '../../bom-lifecycle-flow/src/bridge'
import { createPbomLibraryI18n, normalizePbomLibraryLocale, type PbomLibraryLocale } from './i18n'
import { AddFeatureDialog } from './AddFeatureDialog'
import { PbomOverviewPanel, type OverviewViewState } from './PbomOverview'
import { pbomLocation, pbomLocationQuery, samePbomLocation, type PbomLocation, type PbomTab } from './location'
import './app.css'

const SUPER_BOM_VIEW_KEY = 'bom_lifecycle_super_bom'
const PBOM_LIBRARY_VIEW_KEY = 'bom_lifecycle_pbom_library'

function App() {
  const [readOnly, setReadOnly] = React.useState<boolean | null>(null)
  const workspaceControl = React.useRef<WorkspaceControl>()
  const [editing, setEditing] = React.useState({ dirty: false, count: 0, saving: false })
  const [pendingNavigation, setPendingNavigation] = React.useState<(() => void) | null>(null)
  const setWorkspaceControl = React.useCallback((c: WorkspaceControl) => { workspaceControl.current = c; setEditing(old => old.dirty === c.dirty && old.count === c.count && old.saving === c.saving ? old : { dirty: c.dirty, count: c.count, saving: c.saving }) }, [])
  const guarded = (action: () => void) => { if (workspaceControl.current?.dirty) setPendingNavigation(() => action); else action() }

  const overviewState = React.useRef<OverviewViewState>()
  const rememberOverview = React.useCallback((state: OverviewViewState) => { overviewState.current = state }, [])
  const locationRef = React.useRef<PbomLocation>({ selectionId: '', section: 'overview', tab: 'structure' })
  const initializedRef = React.useRef(false)
  const [detailTab, setDetailTab] = React.useState<PbomTab>('structure')
  const [section, setSection] = React.useState<'overview' | 'library'>('overview')
  const [ready, setReady] = React.useState(false)
  const [locale, setLocale] = React.useState<PbomLibraryLocale>('zh-Hans')
  const [busy, setBusy] = React.useState('')
  const [error, setError] = React.useState('')
  const [items, setItems] = React.useState<JsonObject[]>([])
  const [total, setTotal] = React.useState(0)
  const [search, setSearch] = React.useState('')
  const [status, setStatus] = React.useState('active')
  const [selectedId, setSelectedId] = React.useState('')
  const [detail, setDetail] = React.useState<JsonObject>()
  const [superBoms, setSuperBoms] = React.useState<JsonObject[]>([])
  const [overviewRevision, setOverviewRevision] = React.useState(0)
  const [uploadOptions, setUploadOptions] = React.useState<JsonObject[]>([])
  const [uploadOptionsLoading, setUploadOptionsLoading] = React.useState(false)
  const [uploadError, setUploadError] = React.useState('')
  const [uploadOptionsRevision, setUploadOptionsRevision] = React.useState(0)
  const [sync, setSync] = React.useState<JsonObject>()
  const [packageOpen, setPackageOpen] = React.useState(false)
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [syncOpen, setSyncOpen] = React.useState(false)
  const [file, setFile] = React.useState<File>()
  const [superBomVersionId, setSuperBomVersionId] = React.useState('')
  const [inspection, setInspection] = React.useState<JsonObject>()
  const [rebindOpen, setRebindOpen] = React.useState(false)
  const [featureRoot, setFeatureRoot] = React.useState<JsonObject>()
  const [rebindTargetId, setRebindTargetId] = React.useState('')
  const [rebindPreview, setRebindPreview] = React.useState<JsonObject>()
  const [navigationSequence, setNavigationSequence] = React.useState(0)
  const requestedSelectionRef = React.useRef('')
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const selectedRoot = objectValue(detail?.['root'])
  const i18n = React.useMemo(() => createPbomLibraryI18n(locale), [locale])

  const [highlight, setHighlight] = React.useState<string[]>([])
  const detailRef = React.useRef<JsonObject>()
  const eventQueue = React.useRef(Promise.resolve())
  const seenEvents = React.useRef(new Set<string>())
  const eventHandler = React.useRef<(event: JsonObject) => Promise<void>>(async () => undefined)
  const highlightTimer = React.useRef<ReturnType<typeof setTimeout>>()
  const detailSequence = React.useRef(0)
  const loadSequence = React.useRef(0)
  const previewSequence = React.useRef(0)
  React.useEffect(() => {
    if (!uploadOpen) return
    let cancelled = false
    setUploadOptions([]); setUploadOptionsLoading(true); setUploadError('')
    // Options belong to this dialog opening, not the library's earlier snapshot.
    void remoteBridge.requestData({ page: 1, pageSize: 1, parameters: { table: 'library', status: 'active' } }).then(response => {
      if (cancelled) return
      const options = objectValue(response['meta'])?.['superBomOptions']
      if (response['success'] === false || !Array.isArray(options)) throw new Error(readActionMessage(response['message'], locale) || '已发布超级 BOM 列表加载失败')
      setUploadOptions(objectArray(options))
    }).catch(cause => { if (!cancelled) setUploadError(message(cause)) }).finally(() => { if (!cancelled) setUploadOptionsLoading(false) })
    return () => { cancelled = true }
  }, [uploadOpen, uploadOptionsRevision])
  const loadDetail = React.useCallback(async (rootId: string) => {
    if (!rootId) { setDetail(undefined); return }
    const sequence = ++detailSequence.current
    const response = await remoteBridge.requestData({ parameters: rootId.startsWith('draft:') ? { table: 'document_draft', draftId: rootId.slice(6) } : { table: 'detail', rootId } })
    if (sequence !== detailSequence.current) return
    const item = objectValue(response['item'])
    detailRef.current = item
    setDetail(item)
    const root = objectValue(item?.['root'])
    if (root && !rootId.startsWith('draft:')) setSelectedId(stringValue(root['id']))
    remoteBridge.resize()
    return item
  }, [])

  const load = React.useCallback(async (preserve = true, requestedId = '') => {
    const sequence = ++loadSequence.current
    setOverviewRevision(value => value + 1)
    setBusy('load'); setError('')
    try {
      const response = await remoteBridge.requestData({ page: 1, pageSize: 100, ...(search ? { search } : {}), parameters: { table: 'library', status } })
      if (sequence !== loadSequence.current) return
      const next = objectArray(response['items'])
      const meta = objectValue(response['meta'])
      setReadOnly(meta?.['readOnly'] === true)
      setItems(next); setTotal(numberValue(response['total']))
      setSuperBoms(objectArray(meta?.['superBomOptions']))
      setSync(objectValue(meta?.['sync']))
      const nextId = requestedId
        ? requestedId
        : preserve && selectedId
          ? selectedId
          : stringValue(next[0]?.['id'])
      setSelectedId(nextId)
      const nextDetail = await loadDetail(nextId)
      const targetRoot = objectValue(nextDetail?.['root'])
      if (sequence !== loadSequence.current) return
      if (targetRoot && !next.some(item => item['id'] === targetRoot['id'])) setItems([targetRoot, ...next])
      return nextDetail
    } catch (cause) { setError(message(cause)); return undefined } finally { setBusy(''); remoteBridge.resize() }
  }, [loadDetail, search, selectedId, status])
  refreshRef.current = async () => { await load(true) }
  React.useEffect(() => {
    const a = remoteBridge.onInit((init) => {
      const nextLocale = normalizePbomLibraryLocale(init.locale)
      setLocale(nextLocale); document.documentElement.lang = nextLocale
      const next = pbomLocation(init.initialQuery)
      const previous = locationRef.current
      const first = !initializedRef.current
      initializedRef.current = true
      if (first || !samePbomLocation(previous, next)) {
        locationRef.current = next
        setSection(next.section); setDetailTab(next.tab)
        if (first || next.selectionId && next.selectionId !== previous.selectionId) {
          requestedSelectionRef.current = next.selectionId
          setNavigationSequence(value => value + 1)
        }
      }
      setReady(true)
    })
    const b = remoteBridge.onHostEvent(event => { eventQueue.current = eventQueue.current.then(() => eventHandler.current(event)).catch(cause => setError(message(cause))) })
    remoteBridge.ready()
    return () => { a(); b() }
  }, [])
  React.useEffect(() => { if (ready) { const requestedId = requestedSelectionRef.current; requestedSelectionRef.current = ''; void load(true, requestedId) } }, [ready, status, navigationSequence])

  const navigateLocal = (patch: Partial<PbomLocation>) => guarded(() => {
    const next = { ...locationRef.current, selectionId: selectedId, ...patch }
    locationRef.current = next
    setSection(next.section); setDetailTab(next.tab)
    if (next.selectionId && next.selectionId !== selectedId) {
      loadSequence.current++
      setSelectedId(next.selectionId)
      void loadDetail(next.selectionId).catch(cause => setError(message(cause)))
    }
    void openNavigation({ target: 'workbench.view', viewKey: PBOM_LIBRARY_VIEW_KEY, ...pbomLocationQuery(next) })
  })


  const openNavigation = async (payload: JsonObject) => {
    try {
      const result = await remoteBridge.invokeClientCommand('workbench.navigation.open', payload)
      if (result['success'] === false) throw new Error(readActionMessage(result['message'], locale) || '目标页面暂不可用')
    } catch (cause) {
      remoteBridge.notify('error', message(cause))
    }
  }

  eventHandler.current = async message => {
    if (workspaceControl.current?.dirty) { remoteBridge.notify('info', '收到数据更新，请先保存或撤销当前草稿后刷新'); return }
    const event = pbomToolEvent(message)
    if (!event || event.key && seenEvents.current.has(event.key)) return
    if (event.key && event.selectionId) { seenEvents.current.add(event.key); if (seenEvents.current.size > 200) seenEvents.current.delete(seenEvents.current.values().next().value!) }
    const before = detailRef.current
    const target = event.selectionId || locationRef.current.selectionId
    if (!target) { await refreshRef.current(); return }
    const tab = event.tab ?? locationRef.current.tab
    const next = { ...locationRef.current, selectionId: target, section: 'library' as const, tab }
    locationRef.current = next
    setSection('library'); setDetailTab(tab); setSelectedId(target)
    const after = await load(true, target)
    const root = objectValue(after?.['root'])
    if (!root) return
    // Include the event target even when search/status/pagination excluded it.
    setItems(items => items.some(i => i['id'] === root['id']) ? items : [root, ...items])
    const kind = tab === 'features' ? 'features' : 'nodes'
    const rows = (value?: JsonObject) => kind === 'nodes' ? objectArray(value?.['nodes']) : [...objectArray(value?.['features']), ...objectArray(value?.['nodeFeatures'])]
    const old = new Map(rows(before).map(row => [rowIdentity(row, kind), JSON.stringify(kind === 'nodes' ? [row['quantity'], row['unit'], row['name']] : row['normalizedValue'])]))
    const sameTarget = objectValue(before?.['root'])?.['id'] === root['id']
    setHighlight(rows(after).filter(row => !sameTarget || old.get(rowIdentity(row, kind)) !== JSON.stringify(kind === 'nodes' ? [row['quantity'], row['unit'], row['name']] : row['normalizedValue'])).map(row => `${kind}:${rowIdentity(row, kind)}`))
    clearTimeout(highlightTimer.current)
    highlightTimer.current = setTimeout(() => setHighlight([]), 6000)
    const resolved = { ...next, selectionId: stringValue(root['id']) }
    locationRef.current = resolved; setSelectedId(resolved.selectionId)
    await openNavigation({ target: 'workbench.view', viewKey: PBOM_LIBRARY_VIEW_KEY, ...pbomLocationQuery(resolved) })
  }
  React.useEffect(() => () => clearTimeout(highlightTimer.current), [])

  const act = async (key: string, input: JsonObject = {}, timeoutMs?: number) => {
    setBusy(key); setError('')
    try {
      const response = await remoteBridge.executeAction(key, input, {}, timeoutMs)
      if (response['success'] !== true) throw new Error(readActionMessage(response['message'], locale) || '操作失败')
      remoteBridge.notify('success', readActionMessage(response['message'], locale) || '操作成功')
      await load(true)
      return response
    } catch (cause) { const text = message(cause); setError(text); remoteBridge.notify('error', text); return undefined } finally { setBusy('') }
  }

  const triggerBackgroundDomainIndex = (rootIds: string[]) => {
    void remoteBridge.executeAction('index_pbom_domain_knowledge', { rootIds, force: false }, {}, PBOM_DOMAIN_INDEX_TIMEOUT_MS).then(response => {
      if (response['success'] !== true) {
        throw new Error(readActionMessage(response['message'], locale) || '知识索引同步未完成')
      }
      remoteBridge.notify('info', readActionMessage(response['message'], locale) || 'PBOM 领域知识索引已同步')
      if (!workspaceControl.current?.dirty) void load(true)
    }).catch(cause => {
      const text = message(cause, '知识索引同步未完成')
      remoteBridge.notify('warning', `${text}（PBOM 数据已导入，可稍后点击“重建知识索引”重试）`)
    })
  }

  const exportPackage = async () => {
    if (!selectedRoot) return
    setBusy('export'); setError('')
    try {
      const r = await remoteBridge.requestData({ parameters: { table: 'object_package', rootId: stringValue(selectedRoot['id']) } })
      const pkg = objectValue(r['item']); if (!pkg) throw new Error('导出数据不可用')
      const url = URL.createObjectURL(new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a'); a.href = url; a.download = `PBOM-R${numberValue(selectedRoot['revision'])}.pbom.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) { setError(message(e)) } finally { setBusy('') }
  }

  const chooseFile = async (next?: File, targetVersionId = superBomVersionId) => {
    const sequence = ++previewSequence.current
    setFile(next); setInspection(undefined)
    setUploadError('')
    if (!next || !targetVersionId) { setBusy(''); return }
    setBusy('preview')
    try {
      const response = await remoteBridge.executeFileAction('preview_pbom_workbook', next, { superBomVersionId: targetVersionId })
      if (sequence !== previewSequence.current) return
      if (response['success'] !== true) throw new Error(readActionMessage(response['message'], locale) || '预览失败')
      setInspection(objectValue(response['data']))
    } catch (cause) { if (sequence === previewSequence.current) { const text = message(cause); setUploadError(text); remoteBridge.notify('error', text) } } finally { if (sequence === previewSequence.current) setBusy(''); remoteBridge.resize() }
  }

  const importFile = async () => {
    if (!file || !uploadOptions.some(option => option['id'] === superBomVersionId) || inspection?.['canCommit'] !== true || busy || uploadOptionsLoading) return
    setBusy('import')
    setUploadError('')
    try {
      const response = await remoteBridge.executeFileAction('import_pbom_workbook', file, { superBomVersionId })
      if (response['success'] !== true) throw new Error(readActionMessage(response['message'], locale) || '导入失败')
      remoteBridge.notify('success', readActionMessage(response['message'], locale) || '标准 PBOM 已导入')
      setUploadOpen(false); setFile(undefined); setInspection(undefined)
      await load(false)
    } catch (cause) { const text = message(cause); setUploadError(text); remoteBridge.notify('error', text) } finally { setBusy('') }
  }

  const downloadTemplate = async () => {
    setBusy('download')
    try {
      const response = await remoteBridge.executeAction('download_pbom_template', {})
      if (response['success'] !== true) throw new Error(readActionMessage(response['message'], locale) || '模板生成失败')
      const descriptor = objectValue(objectValue(response['data'])?.['file'])
      const fileKey = stringValue(descriptor?.['fileKey']) || stringValue(descriptor?.['id'])
      const grant = await remoteBridge.requestFileAccess(fileKey, 'pbom-template', 'download')
      const url = stringValue(grant['url'])
      if (!url) throw new Error('模板下载地址不可用')
      await downloadWorkspaceFile(url, stringValue(grant['fileName']) || '标准PBOM导入模板.xlsx')
    } catch (cause) { const text = message(cause); setError(text); remoteBridge.notify('error', text) } finally { setBusy('') }
  }

  const previewRebind = async (targetSuperBomVersionId: string) => {
    setRebindTargetId(targetSuperBomVersionId)
    setRebindPreview(undefined)
    if (!selectedRoot || !targetSuperBomVersionId) return
    setBusy('preview_pbom_super_bom_rebind'); setError('')
    try {
      const response = await remoteBridge.executeAction('preview_pbom_super_bom_rebind', {
        rootId: stringValue(selectedRoot['id']),
        targetSuperBomVersionId
      })
      if (response['success'] !== true) throw new Error(readActionMessage(response['message'], locale) || i18n.t('rebind.previewFailed'))
      setRebindPreview(objectValue(response['data']))
    } catch (cause) {
      const text = message(cause, i18n.t('rebind.previewFailed'))
      setError(text); remoteBridge.notify('error', text)
    } finally { setBusy(''); remoteBridge.resize() }
  }

  const applyRebind = async () => {
    if (!selectedRoot || !rebindTargetId || rebindPreview?.['canCommit'] !== true) return
    setBusy('rebind_pbom_super_bom_version'); setError('')
    try {
      const response = await remoteBridge.executeAction('rebind_pbom_super_bom_version', {
        rootId: stringValue(selectedRoot['id']),
        targetSuperBomVersionId: rebindTargetId,
        expectedRevision: numberValue(selectedRoot['revision'])
      })
      if (response['success'] !== true) throw new Error(readActionMessage(response['message'], locale) || i18n.t('rebind.failed'))
      const nextRoot = objectValue(objectValue(response['data'])?.['root'])
      remoteBridge.notify('success', readActionMessage(response['message'], locale) || i18n.t('rebind.succeeded'))
      setRebindOpen(false); setRebindTargetId(''); setRebindPreview(undefined)
      await load(false, stringValue(nextRoot?.['id']))
    } catch (cause) {
      const text = message(cause, i18n.t('rebind.failed'))
      setError(text); remoteBridge.notify('error', text)
    } finally { setBusy('') }
  }

  if (!ready) return <State text="正在加载标准 PBOM 库…" />
  if (readOnly === null) return <State text={error || '正在加载标准 PBOM 库…'} />
  if (readOnly && !publicWorkbenchOnly) return <ReferencePbomLibrary onReturn={locationRef.current.returnTo ? () => void openNavigation(pbomReturnNavigation(locationRef.current.returnTo!).payload) : undefined} detail={detail} tab={detailTab} busy={Boolean(busy)} error={error} i18n={i18n} onTab={tab => navigateLocal({ tab })} onSelect={id => navigateLocal({ selectionId: id, section: 'library' })} onRefresh={() => void load(true)}/>
  const root = selectedRoot
  const nodes = objectArray(detail?.['nodes'])
  const features = [...objectArray(detail?.['features']), ...objectArray(detail?.['nodeFeatures'])]
  const projections = objectArray(detail?.['projections'])
  const currentProjection = projections[0]
  return <main className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground" data-testid="pbom-library-view">
    <PbomLibraryHeader readOnly={readOnly}
      i18n={i18n} section={section} busy={Boolean(busy)}
      onSection={section => navigateLocal({ section })}
      onImportPackage={() => guarded(() => setPackageOpen(true))}
      onUpload={() => guarded(() => { setSuperBomVersionId(''); setInspection(undefined); setFile(undefined); setUploadOptions([]); setUploadOptionsLoading(true); setUploadError(''); setUploadOpen(true) })}
      onTemplate={() => void downloadTemplate()}
      onSync={() => guarded(() => setSyncOpen(true))}
      onIndex={() => guarded(() => void act('index_pbom_domain_knowledge', {}, PBOM_DOMAIN_INDEX_TIMEOUT_MS))}
      documentImports={<PbomDocumentImports compact label={i18n.t('toolbar.documentImports')} onOpen={id => navigateLocal({ selectionId: id, section: 'library', tab: 'features' })}/>}
    />
    {section === 'overview' ? <PbomOverviewPanel i18n={i18n} refreshRevision={overviewRevision} initialState={overviewState.current} onStateChange={rememberOverview} onLibrary={() => navigateLocal({ section: 'library' })} onOpen={id => navigateLocal({ section: 'library', selectionId: id, tab: 'features' })}/> : <>
    <PbomContentBar readOnly={readOnly}
      root={root} i18n={i18n} modelReady={objectValue(detail?.['workspace'])?.['modelReady'] === true}
      tab={detailTab} editing={editing} busy={Boolean(busy)}
      onSelect={id => navigateLocal({ selectionId: id })}
      onTab={tab => navigateLocal({ tab })}
      onSave={() => void workspaceControl.current?.save()}
      onRefresh={() => guarded(() => void load(true))}
      onExport={() => guarded(() => void exportPackage())}
      onModel={() => guarded(() => void openNavigation({ target: 'workbench.view', viewKey: SUPER_BOM_VIEW_KEY, selectionId: stringValue(root?.['superBomVersionId']) }))}
      onRebind={() => guarded(() => { setRebindTargetId(''); setRebindPreview(undefined); setRebindOpen(true) })}
      onStatus={() => guarded(() => void act('set_pbom_status', { rootId: stringValue(root?.['id']), status: root?.['status'] === 'active' ? 'inactive' : 'active' }))}
    />
    {error && <div role="alert" className="mx-5 mt-3 shrink-0 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="pbom-library-detail">
      {root && detail ? detailTab === 'features' ? <ObjectFeatureWorkspace key={stringValue(root['id'])} detail={detail} i18n={i18n} onControl={setWorkspaceControl} onSaved={async id => { workspaceControl.current = undefined; setEditing({ dirty: false, count: 0, saving: false }); await load(false, id); const next = { selectionId: id, section: 'library' as const, tab: 'features' as const }; locationRef.current = next; await openNavigation({ target: 'workbench.view', viewKey: PBOM_LIBRARY_VIEW_KEY, ...pbomLocationQuery(next) }) }} onModel={() => guarded(() => void openNavigation({ target: 'workbench.view', viewKey: SUPER_BOM_VIEW_KEY, selectionId: stringValue(root['superBomVersionId']) }))}/> : detailTab === 'match' ? <PbomMatchPreview key={selectedId} detail={detail}/> : <ScrollArea className="h-full"><PbomDetail key={selectedId} highlight={highlight} tab={detailTab} onTabChange={tab => navigateLocal({ tab })} root={root} nodes={nodes} features={features} currentProjection={currentProjection} busy={busy} i18n={i18n} onSetStatus={() => void act('set_pbom_status', { rootId: stringValue(root['id']), status: root['status'] === 'active' ? 'inactive' : 'active' })} onOpenNavigation={(payload) => void openNavigation(payload)} onOpenRoot={id => navigateLocal({ selectionId: id, section: 'library', tab: 'features' })} onAddFeature={() => setFeatureRoot(root)} onOpenRebind={() => { setRebindTargetId(''); setRebindPreview(undefined); setRebindOpen(true) }}/></ScrollArea> : <Empty text={busy === 'load' ? '正在加载 PBOM…' : '选择一套标准 PBOM 查看结构与对象特征。'}/>}
    </section>
    </>}
    <AlertDialog open={!!pendingNavigation} onOpenChange={open => { if (!open) setPendingNavigation(null) }}><AlertDialogContent className="p-0"><AlertDialogHeader className="p-4"><AlertDialogTitle>有尚未保存的修改</AlertDialogTitle><AlertDialogDescription>继续切换会丢弃当前草稿。可以返回编辑并保存为新修订。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter className="m-0 shrink-0 border-t p-4"><AlertDialogCancel>返回编辑</AlertDialogCancel><AlertDialogAction onClick={() => { const action = pendingNavigation; workspaceControl.current?.reset(); workspaceControl.current = undefined; setEditing({ dirty: false, count: 0, saving: false }); setPendingNavigation(null); action?.() }}>丢弃草稿并继续</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <PbomPackageImport open={packageOpen} locale={locale} onClose={() => setPackageOpen(false)} onSaved={async (id, importedRootIds) => { await load(false, id); navigateLocal({ section: 'library', selectionId: id, tab: 'features' }); if (importedRootIds?.length) triggerBackgroundDomainIndex(importedRootIds) }}/>
    <Dialog open={uploadOpen} onOpenChange={(open) => {
      if (busy === 'import') return
      setUploadOpen(open)
      if (!open) { previewSequence.current++; setFile(undefined); setInspection(undefined); if (busy === 'preview') setBusy('') }
    }}>
      <DialogContent className="flex max-h-[90dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>上传标准 PBOM 数据</DialogTitle><DialogDescription>导入时必须绑定一个已发布 Super BOM 版本。</DialogDescription></DialogHeader>
        <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto">
          <div className="grid min-w-0 max-w-full gap-4 px-4 pb-4 pt-1">
            <Field label="目标 Super BOM">
              <Select value={superBomVersionId} disabled={uploadOptionsLoading || busy === 'import'} onValueChange={(value) => { setSuperBomVersionId(value); void chooseFile(file, value) }}>
                <SelectTrigger className="min-w-0 w-full max-w-full"><SelectValue className="min-w-0 truncate" placeholder={uploadOptionsLoading ? '正在加载已发布版本…' : '选择已发布版本'}/></SelectTrigger>
                <SelectContent>{uploadOptions.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['label'])}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            {uploadOptionsLoading && <p role="status" className="text-sm text-muted-foreground">正在加载已发布超级 BOM…</p>}
            {uploadError && <div role="alert" className="min-w-0 text-sm text-destructive [overflow-wrap:anywhere]">{uploadError}{!uploadOptions.length && !uploadOptionsLoading && <Button variant="link" onClick={() => setUploadOptionsRevision(value => value + 1)}>重新加载版本</Button>}</div>}
            {!uploadOptionsLoading && !uploadError && !uploadOptions.length && <p className="text-sm text-muted-foreground">暂无可用的已发布版本，请先到超级 BOM 发布一个版本。</p>}
            <Field label="标准 PBOM 工作簿"><Input type="file" accept=".xlsx,.xls" disabled={uploadOptionsLoading || !uploadOptions.length || busy === 'import'} onChange={(event) => void chooseFile(event.target.files?.[0])}/></Field>
            {busy === 'preview' && <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Icon icon={Loading02Icon} className="size-4 animate-spin"/>正在解析工作簿…</div>}
            {inspection && <Inspection value={inspection}/>}
          </div>
        </div>
        <DialogFooter className="m-0 shrink-0 border-t p-4">
          <Button variant="outline" disabled={busy === 'import'} onClick={() => { previewSequence.current++; setUploadOpen(false); setFile(undefined); setInspection(undefined); if (busy === 'preview') setBusy('') }}>取消</Button>
          <Button disabled={!file || !superBomVersionId || uploadOptionsLoading || inspection?.['canCommit'] !== true || Boolean(busy)} onClick={() => void importFile()}>{busy === 'import' ? <Icon icon={Loading02Icon} className="size-4 animate-spin"/> : <Icon icon={Upload01Icon} className="size-4"/>}确认导入</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {featureRoot && <AddFeatureDialog root={featureRoot} i18n={i18n} onClose={() => setFeatureRoot(undefined)} onSaved={async rootId => { await load(false, rootId) }}/>}
    <RebindDialog open={rebindOpen} root={root} targets={superBoms.filter((item) => stringValue(item['familyId']) === stringValue(root?.['superBomFamilyId']) && stringValue(item['id']) !== stringValue(root?.['superBomVersionId']))} value={rebindTargetId} preview={rebindPreview} busy={busy} i18n={i18n} onOpenChange={(open) => { if (!busy) { setRebindOpen(open); if (!open) { setRebindTargetId(''); setRebindPreview(undefined) } } }} onValueChange={(value) => void previewRebind(value)} onConfirm={() => void applyRebind()}/>
    <AlertDialog open={syncOpen} onOpenChange={setSyncOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>从外部系统同步标准 PBOM？</AlertDialogTitle><AlertDialogDescription>{sync?.['configured'] === true ? '系统将调用已配置的 PBOM Snapshot API，按根外部键和内容哈希增量创建不可变修订。' : '尚未配置 pbomSyncApiBaseUrl。本次操作会生成“等待配置”同步记录，不会伪造或覆盖 PBOM 数据。'}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>取消</AlertDialogCancel><AlertDialogAction onClick={() => { setSyncOpen(false); void act('sync_pbom_library') }}>开始同步</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>
}

function PbomDetail({ highlight, tab, onTabChange, root, nodes, features, currentProjection, busy, i18n, onSetStatus, onOpenNavigation, onOpenRebind, onAddFeature, onOpenRoot }: {
  highlight: string[]
  tab: PbomTab
  onTabChange: (tab: PbomTab) => void
  root: JsonObject
  nodes: JsonObject[]
  features: JsonObject[]
  currentProjection?: JsonObject
  busy: string
  i18n: ReturnType<typeof createPbomLibraryI18n>
  onSetStatus: () => void
  onOpenNavigation: (payload: JsonObject) => void
  onOpenRebind: () => void
  onOpenRoot: (id: string) => void
  onAddFeature: () => void
}) {
  const [ownerKind, setFeatureOwner] = React.useState('all')
  React.useEffect(() => { if (highlight.length) setFeatureOwner('all') }, [highlight])
  const shownFeatures = features.filter(f => ownerKind === 'all' || (ownerKind === 'root' ? !stringValue(f['nodeKey']) : stringValue(f['nodeKey']) === ownerKind))
  const active = stringValue(root['status']) === 'active'
  return <Tabs value={tab} onValueChange={value => onTabChange(pbomLocation({ parameters: { tab: value } }).tab)} className="min-h-full gap-0">
    <div className="p-4 pt-3 md:p-5 md:pt-4">
      <TabsContent value="structure"><Card><CardContent className="p-0"><Table variant="sm"><TableHeader><TableRow><TableHead>层级</TableHead><TableHead>物料号 / 名称</TableHead><TableHead>数量</TableHead><TableHead>版本</TableHead><TableHead>说明</TableHead></TableRow></TableHeader><TableBody>{nodes.map((node) => <TableRow className={highlight.includes(`nodes:${rowIdentity(node, 'nodes')}`) ? 'pbom-row-highlight' : ''} key={stringValue(node['id'])}><TableCell>{numberValue(node['level'])}</TableCell><TableCell><div style={{ paddingLeft: `${numberValue(node['level']) * 18}px` }}><code className="text-xs">{stringValue(node['itemNumber'])}</code><p className="text-sm font-medium leading-5">{stringValue(node['name'])}</p></div></TableCell><TableCell>{numberValue(node['quantity'])} {stringValue(node['unit'])}</TableCell><TableCell>{stringValue(node['version']) || '—'}</TableCell><TableCell className="max-w-80 text-sm leading-5 text-muted-foreground">{stringValue(node['description']) || stringValue(node['remark']) || '—'}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card></TabsContent>
      <TabsContent value="features">{!publicWorkbenchOnly && stringValue(root['status']) !== 'draft' && <PbomExtraction key={stringValue(root['id'])} root={root} i18n={i18n} onOpen={onOpenRoot}/>}<div className="mb-3 flex flex-wrap items-center justify-between gap-3"><Select value={ownerKind} onValueChange={setFeatureOwner}><SelectTrigger className="w-64" aria-label="特征归属"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">全部特征归属</SelectItem><SelectItem value="root">整机</SelectItem>{nodes.filter(n => numberValue(n['level']) > 0).map(n => <SelectItem key={stringValue(n['nodeKey'])} value={stringValue(n['nodeKey'])}>{stringValue(n['name'])} · {stringValue(n['nodeKey'])}</SelectItem>)}</SelectContent></Select><Button variant="outline" disabled={publicWorkbenchOnly || !active || Boolean(busy)} onClick={onAddFeature}><Icon icon={Add01Icon} className="size-4" aria-hidden="true"/>{i18n.t('feature.add')}</Button></div><Card><CardContent className="p-0"><Table variant="sm"><TableHeader><TableRow><TableHead>Feature Key</TableHead><TableHead>名称</TableHead><TableHead>规范值</TableHead><TableHead>单位</TableHead><TableHead>来源</TableHead></TableRow></TableHeader><TableBody>{shownFeatures.map((feature) => <TableRow className={highlight.includes(`features:${rowIdentity(feature, 'features')}`) ? 'pbom-row-highlight' : ''} key={stringValue(feature['id'])}><TableCell className="font-mono text-xs">{stringValue(feature['featureKey'])}<p className="mt-1 font-sans text-muted-foreground">{stringValue(feature['nodeKey']) || '整机'}</p></TableCell><TableCell>{stringValue(feature['featureName'])}</TableCell><TableCell className="font-medium">{display(feature['normalizedValue'])}</TableCell><TableCell>{stringValue(feature['unit']) || '—'}</TableCell><TableCell><Badge variant="outline">{stringValue(feature['valueSource'])}</Badge><FeatureEvidence feature={feature} i18n={i18n}/></TableCell></TableRow>)}</TableBody></Table>{!features.length && <Empty text="当前 PBOM 未维护匹配特征，不能形成有效候选。"/>}</CardContent></Card></TabsContent>
      <TabsContent value="source"><Card><CardContent className="grid gap-4 pt-5 sm:grid-cols-2"><ProjectionStatus value={currentProjection} locale={i18n.locale}/><Fact label="根外部键" value={stringValue(root['rootExternalKey'])}/><Fact label="来源文件" value={stringValue(root['sourceFileName']) || '外部同步快照'}/><Fact label="来源修订" value={stringValue(root['sourceRevision']) || '—'}/><Fact label="同步时间" value={stringValue(root['synchronizedAt']) || stringValue(root['importedAt'])}/><AssociationFact label="关联 Super BOM 版本" value={`${stringValue(root['productFamily'])} / ${stringValue(root['superBomVersion'])}`} disabled={!stringValue(root['superBomVersionId'])} canChange={active} changeLabel={i18n.t('rebind.action')} onOpen={() => onOpenNavigation({ target: 'workbench.view', viewKey: SUPER_BOM_VIEW_KEY, selectionId: stringValue(root['superBomVersionId']) })} onChange={onOpenRebind}/><LinkedFact testId="pbom-root-link" label="标准 PBOM 修订" value={`${stringValue(root['itemNumber'])} / ${stringValue(root['version'])} · R${numberValue(root['revision'])}`} onOpen={() => onOpenNavigation({ target: 'workbench.view', viewKey: PBOM_LIBRARY_VIEW_KEY, selectionId: stringValue(root['id']) })}/><LinkedFact testId="domain-kb-folder-link" label="领域知识库目录" value={stringValue(currentProjection?.['folderPath']) || '尚未索引'} disabled={!stringValue(currentProjection?.['knowledgebaseId']) || !stringValue(currentProjection?.['folderId'])} onOpen={() => onOpenNavigation({ target: 'knowledgebase.documents', knowledgebaseId: stringValue(currentProjection?.['knowledgebaseId']), parentId: stringValue(currentProjection?.['folderId']) })}/><LinkedFact testId="domain-kb-document-link" label="PBOM 检索文档" value={currentProjection ? `${stringValue(root['itemNumber'])} · PBOM R${numberValue(root['revision'])}` : '尚未索引'} disabled={!stringValue(currentProjection?.['knowledgebaseId']) || !stringValue(currentProjection?.['documentId'])} onOpen={() => onOpenNavigation({ target: 'knowledgebase.documents', knowledgebaseId: stringValue(currentProjection?.['knowledgebaseId']), documentId: stringValue(currentProjection?.['documentId']), parentId: stringValue(currentProjection?.['folderId']) })}/></CardContent></Card></TabsContent>
    </div>
  </Tabs>
}

function Inspection({ value }: { value: JsonObject }) {
  const root = objectValue(value['root'])
  const issues = objectArray(value['validationIssues'])
  const duplicate = objectValue(value['duplicate'])
  const coverage = objectValue(value['featureCoverage'])
  const missing = objectArray(coverage?.['missingRequiredFeatures'])
  return <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
    <div className="flex items-center justify-between"><div><p className="font-medium">{stringValue(value['fileName'])}</p><p className="text-xs text-muted-foreground">{stringValue(value['worksheetName'])} · {objectArray(value['nodes']).length} 节点 · {objectArray(value['features']).length} 特征</p></div><Badge variant={value['canCommit'] === true ? 'default' : 'destructive'}>{value['canCommit'] === true ? '可导入' : '校验失败'}</Badge></div>
    {root && <div className="grid gap-2 sm:grid-cols-3"><Fact label="根物料" value={stringValue(root['itemNumber'])}/><Fact label="名称" value={stringValue(root['name'])}/><Fact label="版本" value={stringValue(root['version'])}/></div>}
    {coverage && <div className="rounded-md border bg-background p-3 text-sm"><div className="flex items-center justify-between gap-2"><span className="font-medium">PBOM 匹配特征覆盖</span><Badge variant={coverage['completeForMatch'] === true ? 'default' : 'outline'}>{coverage['completeForMatch'] === true ? '门禁完整' : '可召回，待补齐'}</Badge></div><p className="mt-1 text-muted-foreground">已提供 {numberValue(coverage['providedCount'])} 个；所选 Super BOM 要求 {numberValue(coverage['requiredForMatchCount'])} 个匹配特征。</p>{missing.length > 0 && <p className="mt-2 text-amber-700">缺少：{missing.map((item) => stringValue(item['name']) || stringValue(item['key'])).join('、')}</p>}</div>}
    {duplicate && <div className="flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm"><Icon icon={Alert02Icon} className="size-4 text-amber-600"/>已存在同根物料与版本；提交后将创建新修订并停用当前修订 R{numberValue(duplicate['revision'])}。</div>}
    {issues.map((issue, index) => <div key={index} className={`flex gap-2 text-sm ${stringValue(issue['severity']) === 'error' ? 'text-destructive' : 'text-amber-700'}`}>{stringValue(issue['severity']) === 'error' ? <Icon icon={CancelCircleIcon} className="mt-0.5 size-4 shrink-0"/> : <Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0"/>}{stringValue(issue['message'])}</div>)}
  </div>
}

function RebindDialog({ open, root, targets, value, preview, busy, i18n, onOpenChange, onValueChange, onConfirm }: {
  open: boolean
  root?: JsonObject
  targets: JsonObject[]
  value: string
  preview?: JsonObject
  busy: string
  i18n: ReturnType<typeof createPbomLibraryI18n>
  onOpenChange: (open: boolean) => void
  onValueChange: (value: string) => void
  onConfirm: () => void
}) {
  const issues = objectArray(preview?.['validationIssues'])
  const coverage = objectValue(preview?.['featureCoverage'])
  const outcome = objectValue(preview?.['outcome'])
  const previewing = busy === 'preview_pbom_super_bom_rebind'
  const saving = busy === 'rebind_pbom_super_bom_version'
  const canCommit = preview?.['canCommit'] === true
  const target = targets.find((item) => stringValue(item['id']) === value)
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl" data-testid="pbom-super-bom-rebind-dialog">
    <DialogHeader className="shrink-0 p-4 pr-12"><DialogTitle>{i18n.t('rebind.title')}</DialogTitle><DialogDescription>{i18n.t('rebind.description')}</DialogDescription></DialogHeader>
    <div className="grid min-h-0 gap-4 overflow-y-auto px-4 pb-4 pt-1">
      <Fact label={i18n.t('rebind.current')} value={`${stringValue(root?.['productFamily'])} / ${stringValue(root?.['superBomVersion'])} · PBOM R${numberValue(root?.['revision'])}`}/>
      {targets.length ? <Field label={i18n.t('rebind.target')}><Select value={value} onValueChange={onValueChange} disabled={previewing || saving}><SelectTrigger data-testid="pbom-super-bom-rebind-select"><SelectValue placeholder={i18n.t('rebind.placeholder')}/></SelectTrigger><SelectContent>{targets.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['label'])}</SelectItem>)}</SelectContent></Select></Field> : <div className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground"><Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0"/><span>{i18n.t('rebind.noTargets')}</span></div>}
      {previewing ? <div className="flex items-center gap-2 text-sm text-muted-foreground"><Icon icon={Loading02Icon} className="size-4 animate-spin"/>{i18n.t('rebind.previewing')}</div> : preview ? <div className="grid gap-3 rounded-lg border bg-muted/20 p-4" data-testid="pbom-super-bom-rebind-preview">
        <div className="flex items-center justify-between gap-3"><div><p className="text-xs text-muted-foreground">{i18n.t('rebind.target')}</p><p className="mt-1 text-sm font-medium">{stringValue(target?.['label'])}</p></div><Badge variant={canCommit ? 'default' : 'destructive'}>{canCommit ? i18n.t('rebind.compatible') : i18n.t('rebind.blocked')}</Badge></div>
        {coverage && <div><p className="text-xs font-medium">{i18n.t('rebind.featureCoverage')}</p><p className="mt-1 text-sm text-muted-foreground">{i18n.t('rebind.coverageSummary', { provided: numberValue(coverage['providedCount']), required: numberValue(coverage['requiredForMatchCount']) })}</p></div>}
        {canCommit && outcome && <div className="flex items-start gap-2 text-sm"><Icon icon={CheckmarkCircle02Icon} className="mt-0.5 size-4 shrink-0 text-primary"/><span>{i18n.t(stringValue(preview['disposition']) === 'reuse_existing_revision' ? 'rebind.reuseRevision' : 'rebind.createRevision', { revision: numberValue(outcome['revision']) })}</span></div>}
        {issues.map((issue, index) => <div key={`${stringValue(issue['code'])}:${index}`} className={`flex items-start gap-2 text-sm ${stringValue(issue['severity']) === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}>{stringValue(issue['severity']) === 'error' ? <Icon icon={CancelCircleIcon} className="mt-0.5 size-4 shrink-0"/> : <Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0"/>}<span>{stringValue(issue['message'])}</span></div>)}
        {canCommit && <p className="text-xs text-muted-foreground">{i18n.t('rebind.consequence')}</p>}
      </div> : targets.length > 0 && <p className="text-sm text-muted-foreground">{i18n.t('rebind.previewRequired')}</p>}
    </div>
    <DialogFooter className="m-0 shrink-0 border-t p-4"><Button variant="outline" disabled={previewing || saving} onClick={() => onOpenChange(false)}>{i18n.t('rebind.cancel')}</Button><Button data-testid="pbom-super-bom-rebind-confirm" disabled={!canCommit || previewing || saving} onClick={onConfirm}>{saving ? <Icon icon={Loading02Icon} className="size-4 animate-spin"/> : <Icon icon={PencilLineIcon} className="size-4"/>}{saving ? i18n.t('rebind.saving') : i18n.t('rebind.confirm')}</Button></DialogFooter>
  </DialogContent></Dialog>
}

function Fact({ label, value }: { label: string; value: string }) { return <div className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 break-all text-sm font-medium">{value || '—'}</p></div> }
function AssociationFact({ label, value, onOpen, onChange, disabled, canChange, changeLabel }: { label: string; value: string; onOpen: () => void; onChange: () => void; disabled: boolean; canChange: boolean; changeLabel: string }) { return <div className="rounded-lg border bg-card p-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p>{disabled ? <p className="mt-1 text-sm font-medium text-muted-foreground">{value || '—'}</p> : <button type="button" data-testid="super-bom-version-link" className="mt-1 inline-flex items-center gap-1.5 text-left text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" onClick={onOpen}><span className="break-all">{value}</span><Icon icon={ArrowUpRight03Icon} className="size-3.5 shrink-0" aria-hidden="true"/></button>}</div>{canChange && <Button size="sm" variant="outline" data-testid="change-super-bom-version" onClick={onChange}><Icon icon={PencilLineIcon} className="size-4"/>{changeLabel}</Button>}</div></div> }
function LinkedFact({ label, value, onOpen, disabled = false, testId }: { label: string; value: string; onOpen: () => void; disabled?: boolean; testId: string }) { return <div className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p>{disabled ? <p className="mt-1 text-sm font-medium text-muted-foreground">{value || '—'}</p> : <button type="button" data-testid={testId} className="mt-1 inline-flex items-center gap-1.5 text-left text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" onClick={onOpen}><span className="break-all">{value}</span><Icon icon={ArrowUpRight03Icon} className="size-3.5 shrink-0" aria-hidden="true"/></button>}</div> }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="grid gap-1.5"><label className="text-sm font-medium">{label}</label>{children}</div> }
function Status({ value }: { value: string }) { return <Badge variant="outline" className={value === 'active' ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20' : ''}>{value === 'active' ? '启用' : value === 'draft' ? '导入草稿' : '历史'}</Badge> }
function Empty({ text }: { text: string }) { return <div className="grid min-h-52 place-items-center p-6 text-center text-sm text-muted-foreground"><div><Icon icon={Layers01Icon} className="mx-auto mb-2 size-6"/><p>{text}</p></div></div> }
function State({ text }: { text: string }) { return <div className="grid h-full min-h-0 place-items-center bg-background text-muted-foreground"><div className="flex items-center gap-2"><Icon icon={Loading02Icon} className="size-5 animate-spin"/>{text}</div></div> }
function display(value: unknown) { if (value === null || value === undefined) return '—'; if (typeof value === 'object') return JSON.stringify(value); return String(value) }
function message(value: unknown, fallback = '操作失败') { return value instanceof Error ? value.message : fallback }
async function downloadWorkspaceFile(url: string, fileName: string) { let downloadUrl = url; let objectUrl = ''; try { const response = await fetch(url, { credentials: 'include' }); if (response.ok) { objectUrl = URL.createObjectURL(await response.blob()); downloadUrl = objectUrl } } catch { /* 宿主授权 URL 仍可直接导航。 */ } const link = document.createElement('a'); link.href = downloadUrl; link.download = fileName; link.rel = 'noopener noreferrer'; link.target = '_blank'; document.body.appendChild(link); link.click(); link.remove(); if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000) }

const root = document.getElementById('root')
if (!root) throw new Error('Remote view root element is missing')
createRoot(root).render(<App />)
