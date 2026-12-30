import { returnToProjectPipeline } from '../shared/pipeline-return'
import { loadCaseProjectSelection, projectCaseQuery, openCaseProject, assertNavigationSuccess } from '../shared/case-project-navigation'
import type { CaseProjectSelection } from '../../domain/case-project'
import { LiveDocumentBomStudio, liveResponseSchema, type LiveStudioData } from './LiveDocumentBomStudio'
import * as React from 'react'
import { z } from 'zod/v3'
import { AlertCircleIcon, Loading02Icon, WorkflowIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Tabs, TabsContent, TabsList } from '@xpert-ai/plugin-shadcn-ui'
import { documentBomBlueprint, documentStudioKinds } from '../../document-bom/blueprints'
import { documentBomTabSchema, studioLocationSchema, studioSnapshotSchema, type DocumentBomKind, type DocumentBomTab, type StudioLocation, type StudioSnapshot } from '../../document-bom/contracts'
import { resolveStudioLocation, studioNavigation } from '../../document-bom/navigation'
import { remoteBridge, type JsonObject } from '../bom-lifecycle-flow/src/bridge'
import { clearBomLifecycleAssistantContext } from '../bom-lifecycle-flow/src/assistant-context'
import { studioI18n } from './i18n'
import { StudioShell } from './StudioShell'
import { BlueprintSteps } from './BlueprintDialog'
import { ProductLineSelector, StudioStagePanel, EvidencePreviewPane } from './panels'
import { createLatestNavigation } from './latest-navigation'
import { shouldRefreshStudioData, studioQueryCaseId } from './studio-query'
import { createStudioLoads } from './studio-loads'
import { studioBootstrapSchema, type StudioBootstrap } from '../../document-bom/runtime/studio-bootstrap-contract'
import { StudioBootstrapView } from './StudioBootstrapView'
import { StageTabTrigger } from './StageTabTrigger'

const hostQuerySchema = z.object({ selectionId: z.string().optional(), parameters: z.object({ caseId: z.string().optional(), productLineId: z.string().optional(), nodeKey: z.string().optional(), tab: z.string().optional() }).passthrough().optional() }).passthrough()

export function DocumentBomStudio({ kind }: { kind: DocumentBomKind }) {
  const [projectSelection, setProjectSelection] = React.useState<CaseProjectSelection>()
  const projectSelectionRef = React.useRef<CaseProjectSelection>()
  const [liveData, setLiveData] = React.useState<LiveStudioData>()
  const [bootstrap, setBootstrap] = React.useState<StudioBootstrap>()
  const [locale, setLocale] = React.useState('zh-Hans')
  const [snapshot, setSnapshot] = React.useState<StudioSnapshot>()
  const [location, setLocation] = React.useState<ReturnType<typeof resolveStudioLocation>>()
  const [error, setError] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [flowOpen, setFlowOpen] = React.useState(false)
  const [inspected, setInspected] = React.useState('')
  const [inspectionVersion, setInspectionVersion] = React.useState(0)
  const [onlyChanges, setOnlyChanges] = React.useState(true)
  React.useEffect(() => setOnlyChanges(true), [snapshot?.case.id, location?.productLineId])
  const [surface, setSurface] = React.useState<'editor' | 'preview'>('editor')
  const lastQuery = React.useRef<JsonObject>({})
  const liveDataRef = React.useRef<LiveStudioData>()
  const [viewQuery, setViewQuery] = React.useState<JsonObject>({})
  const sequence = React.useRef(0)
  const navigation = React.useRef(createLatestNavigation())
  const loads = React.useRef(createStudioLoads())
  const i18n = React.useMemo(() => studioI18n(locale), [locale])
  const blueprint = documentBomBlueprint(kind)
  liveDataRef.current = liveData
  const adoptViewQuery = React.useCallback((query: JsonObject) => {
    lastQuery.current = query
    setViewQuery(query)
  }, [])

  const load = React.useCallback((query: JsonObject, refresh = false) => {
    adoptViewQuery(query)
    const key = JSON.stringify([studioQueryCaseId(query) || 'project', query['parameters'] ?? {}, query['page'] ?? 1])
    return (refresh ? loads.current.refresh : loads.current.run)(key, async () => {
      const request = ++sequence.current
      setLoading(true)
      setError(false)
      if (liveDataRef.current?.snapshot?.case.id !== studioQueryCaseId(query)) {
        setLiveData(undefined)
        setBootstrap(undefined)
      }
      try {
        if (!String(query['selectionId'] ?? '').startsWith('preview-')) {
          const selection = projectSelectionRef.current ?? await loadCaseProjectSelection()
          if (request !== sequence.current) return
          projectSelectionRef.current = selection
          setProjectSelection(selection)
          query = projectCaseQuery(selection, lastQuery.current)
          if (!selection.readOnly && !selection.projectId && typeof query['selectionId'] === 'string') {
            await openCaseProject(query['selectionId'], blueprint.viewKey, typeof query['parameters'] === 'object' && !Array.isArray(query['parameters']) && query['parameters'] ? query['parameters'] : {}, () => request === sequence.current)
            return
          }
          // A Project may point to a different BOM workflow than the previously opened menu.
          if (!selection.readOnly && selection.case && selection.projectId && !documentStudioKinds(kind).some(item => documentBomBlueprint(item).viewKey === selection.case?.viewKey)) {
            assertNavigationSuccess(await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'workbench.view', viewKey: selection.case.viewKey, selectionId: selection.case.id }))
            return
          }
          adoptViewQuery(query)
          if (typeof query['selectionId'] === 'string' && liveDataRef.current?.snapshot?.case.id !== query['selectionId']) {
            const overview = await remoteBridge.requestData({ selectionId: query['selectionId'], parameters: { table: 'studio_bootstrap' } })
            if (request !== sequence.current) return
            setBootstrap(studioBootstrapSchema.parse(overview['bootstrap']))
          }
        }
        const parsed = hostQuerySchema.parse(query)
        const response = await remoteBridge.requestData(query)
        if (request !== sequence.current) return
        const liveResponse = liveResponseSchema.parse(response)
        const candidateSnapshot = studioSnapshotSchema.safeParse(response['item'])
        if (liveResponse.runtime || (!candidateSnapshot.success && liveResponse.catalog)) {
          if (request !== sequence.current) return
          setLiveData({ response: liveResponse, ...(candidateSnapshot.success ? { snapshot: candidateSnapshot.data } : {}) })
          setBootstrap(undefined)
          return
        }
        setLiveData(undefined)
        const nextSnapshot = studioSnapshotSchema.parse(response['item'])
        if (!documentStudioKinds(kind).includes(nextSnapshot.blueprint.kind)) throw new Error('studio_kind_mismatch')
        const nextLocation = studioLocationSchema.parse({ caseId: parsed.selectionId ?? parsed.parameters?.caseId ?? nextSnapshot.case.id, productLineId: parsed.parameters?.productLineId, nodeKey: parsed.parameters?.nodeKey, tab: parsed.parameters?.tab })
        const resolved = resolveStudioLocation(nextSnapshot, nextLocation)
        if (request !== sequence.current) return
        setSnapshot(nextSnapshot)
        setLocation(resolved)
        setInspected('')
      } catch { if (request === sequence.current) { setError(true); setLiveData(undefined) } }
      finally { if (request === sequence.current) setLoading(false) }
    })
  }, [adoptViewQuery, kind])

  React.useEffect(() => {
    const removeInit = remoteBridge.onInit((init) => {
      setLocale(init.locale)
      document.documentElement.lang = init.locale
      if (!shouldRefreshStudioData(liveDataRef.current?.snapshot?.case.id, init.initialQuery) && JSON.stringify(lastQuery.current) === JSON.stringify(init.initialQuery)) {
        adoptViewQuery(init.initialQuery)
        return
      }
      if (!loads.current.has(JSON.stringify([studioQueryCaseId(init.initialQuery) || 'project', init.initialQuery['parameters'] ?? {}, init.initialQuery['page'] ?? 1]))) projectSelectionRef.current = undefined
      void load(init.initialQuery)
    })
    const removeEvent = remoteBridge.onHostEvent(() => {
      if (!shouldRefreshStudioData(liveDataRef.current?.snapshot?.case.id, lastQuery.current, 'host-event')) return
      const current = hostQuerySchema.parse(lastQuery.current)
      if (liveDataRef.current && ['changes', 'bom', 'validation', 'matching'].includes(blueprint.tasks.find(task => task.nodeKey === current.parameters?.nodeKey)?.tab ?? current.parameters?.tab ?? '')) { window.dispatchEvent(new Event('studio-data-available')); return }
      void load(lastQuery.current, true)
    })
    remoteBridge.ready()
    return () => { removeInit(); removeEvent(); sequence.current++; loads.current.cancel(); navigation.current.cancel() }
  }, [adoptViewQuery, load])

  React.useEffect(() => {
    if (!location || projectSelection?.readOnly) return
    // Sample identifiers must never become a writable production Case context.
    void remoteBridge.invokeClientCommand('assistant.context.set', clearBomLifecycleAssistantContext()).catch(() => undefined)
    void remoteBridge.invokeClientCommand('assistant.context.set', { key: 'bomLifecycleDocumentPreview', context: { mode: 'preview', businessActionsAvailable: false, viewKey: blueprint.viewKey, sampleProductLineId: location.productLineId, tab: location.tab } }).catch(() => undefined)
    return () => { void remoteBridge.invokeClientCommand('assistant.context.set', { key: 'bomLifecycleDocumentPreview', clear: true }).catch(() => undefined) }
  }, [blueprint.viewKey, location?.productLineId, location?.tab, projectSelection?.readOnly])

  const navigate = async (next: StudioLocation) => {
    if (!snapshot) return
    try {
      const resolved = resolveStudioLocation(snapshot, next)
      const payload = studioNavigation(blueprint, resolved)
      await navigation.current.run(async (isCurrent) => {
        const response = await remoteBridge.invokeClientCommand('workbench.navigation.open', payload)
        if (!isCurrent()) return
        if (response['success'] === false) throw new Error('navigation_failed')
        adoptViewQuery({ selectionId: payload.selectionId, parameters: payload.parameters })
        setLocation(resolved)
        setInspected('')
        setFlowOpen(false)
        setSurface('editor')
      })
    } catch { setError(true) }
  }
  const back = async () => {
    try {
      const response = await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'workbench.view', viewKey: 'bom_lifecycle_flow', parameters: { previewTemplate: blueprint.templateKey, previewProduct: location?.productLineId } })
      if (response['success'] === false) throw new Error('navigation_failed')
    } catch { setError(true) }
  }
  if (loading && liveData?.snapshot) {
    const target = hostQuerySchema.safeParse(viewQuery).data?.parameters?.productLineId
    if (target && !liveData.snapshot.products.some(row => row.id === target)) {
      return <main className="grid h-dvh place-items-center" role="status" aria-busy="true">{i18n.t('loadingDetails')}</main>
    }
  }
  if (liveData) return <LiveDocumentBomStudio data={liveData} kind={kind} query={viewQuery} reload={load} onViewQuery={adoptViewQuery} onData={setLiveData} onExecutions={(executions) => setLiveData((current) => current ? { ...current, response: { ...current.response, executions } } : current)} i18n={i18n} projectSelection={projectSelection} />
  if (bootstrap) return <StudioBootstrapView data={bootstrap} query={viewQuery} i18n={i18n} error={error} onQuery={adoptViewQuery} onRetry={() => void load(lastQuery.current)} onBack={() => { void returnToProjectPipeline(projectSelection?.case?.id ?? '').catch(() => setError(true)) }} />
  if (error || !snapshot || !location) return <main className="grid h-dvh place-items-center bg-background text-foreground"><div role={error ? 'alert' : 'status'} className="flex max-w-md flex-col items-center gap-4 p-6 text-center">{error ? <Icon icon={AlertCircleIcon} className="size-7" /> : <Icon icon={Loading02Icon} className="size-7 animate-spin" />}<p>{i18n.t(error ? 'error' : 'loading')}</p>{error && <Button variant="outline" onClick={() => void load(lastQuery.current)}>{i18n.t('refresh')}</Button>}</div></main>
  const product = snapshot.products.find((item) => item.id === location.productLineId)!
  const tabs = [...blueprint.tasks.map((task) => ({ key: task.tab, title: i18n.localize(task.title) })), { key: 'history' as const, title: i18n.t('history') }]
  const onProduct = (productLineId: string) => void navigate({ caseId: snapshot.case.id, productLineId, tab: location.tab })
  const onTab = (tab: DocumentBomTab) => void navigate({ caseId: snapshot.case.id, productLineId: product.id, tab })
  const actionLabels = { sources: 'upload', products: 'confirmProducts', features: 'extract', matching: 'match', changes: product.outcome === 'reused' ? 'reuse' : 'approve', bom: 'materialize', materials: 'resolve', validation: 'lock', history: 'trace' } as const
  const inspect = (key: string) => {
    setInspected(key)
    setInspectionVersion((value) => value + 1)
    if (window.matchMedia('(max-width: 47.99rem)').matches) setSurface('preview')
  }
  const panelProps = { snapshot, product, i18n, inspected, inspectionVersion, onInspect: inspect, onProduct, onlyChanges, onOnlyChanges: setOnlyChanges }
  return <><StudioShell fullWidth={location.tab === 'matching'} changeReview={location.tab === 'changes'} surface={surface} onSurfaceChange={setSurface} snapshot={snapshot} i18n={i18n} onBack={() => void back()} onRefresh={() => void load(lastQuery.current)}
    selection={<ProductLineSelector {...panelProps} />}
    flowButton={<Button variant="ghost" size="sm" onClick={() => setFlowOpen(true)}><Icon icon={WorkflowIcon} className="size-4" />{i18n.t('flow')}</Button>}
    editor={<Tabs value={location.tab} onValueChange={(tab) => onTab(documentBomTabSchema.parse(tab))} className="flex min-h-0 flex-1 flex-col gap-3" aria-busy={loading}><div className="shrink-0 overflow-x-auto pb-1"><TabsList className="w-max">{tabs.map((tab) => <StageTabTrigger value={tab.key} key={tab.key} selected={tab.key === location.tab} onReselect={() => { if (navigation.current.pending) onTab(tab.key) }}>{tab.title}</StageTabTrigger>)}</TabsList></div>{tabs.map((tab) => <TabsContent key={tab.key} value={tab.key} className="min-h-0 flex-1 overflow-y-auto pr-1"><StudioStagePanel {...panelProps} tab={tab.key} /></TabsContent>)}</Tabs>}
    preview={<EvidencePreviewPane {...panelProps} tab={location.tab} />}
    footer={<><div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant="outline">{product.lineNo} · R{product.revision}</Badge><span>{product.blockers.length ? product.blockers.map(i18n.localize).join(' ') : i18n.t('allClear')}</span></div><div className="flex items-center gap-2">{location.tab !== 'history' && <Button variant="ghost" size="sm" onClick={() => onTab('history')}>{i18n.t('trace')}</Button>}{location.tab !== 'history' && <span title={i18n.t('unavailable')}><Button disabled size="sm" aria-describedby="studio-action-unavailable">{i18n.t(actionLabels[location.tab])}</Button></span>}<span id="studio-action-unavailable" className="sr-only">{i18n.t('unavailable')}</span></div></>} />
    <Dialog open={flowOpen} onOpenChange={setFlowOpen}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{i18n.t('flow')}</DialogTitle><DialogDescription>{i18n.t('flowDescription')}</DialogDescription></DialogHeader><BlueprintSteps blueprint={blueprint} i18n={i18n} onNode={(nodeKey) => void navigate({ caseId: snapshot.case.id, productLineId: product.id, nodeKey })} /></DialogContent></Dialog>
  </>
}
