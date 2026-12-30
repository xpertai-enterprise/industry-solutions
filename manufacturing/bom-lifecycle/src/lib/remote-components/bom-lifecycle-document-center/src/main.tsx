import { createLatestNavigation } from '../../document-bom-studio/latest-navigation'
import { loadCaseProjectSelection, openCaseProject } from '../../shared/case-project-navigation'
import { CaseProjectNotice } from '../../shared/CaseProjectNotice'
import type { CaseProjectSelection } from '../../../domain/case-project'
import { ModuleIdentityIcon } from '../../shared/module-identity-icon'
import { DOCUMENT_CENTER_ICON } from '../../../ui/module-icons'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  BotIcon,
  CircleEllipsisIcon,
  Delete02Icon,
  ExternalLinkIcon,
  FileCheckIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  Folder01Icon,
  FolderCogIcon,
  FolderOpenIcon,
  Image01Icon,
  InfoIcon,
  Loading02Icon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  RefreshCwIcon,
  Search01Icon,
  ShieldCheckIcon,
  SparklesIcon,
  Tick02Icon,
  Upload01Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  type IconSvgElement,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, HoverCard, HoverCardContent, HoverCardTrigger, Input,
  ResizableHandle, ResizablePanel, ResizablePanelGroup, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger, cn
} from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { ASSISTANT_CONTEXT_SET_COMMAND } from '@xpert-ai/contracts'
import { numberValue, objectArray, objectValue, publicWorkbenchOnly as readOnly, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { buildBomLifecycleAssistantContext, clearBomLifecycleAssistantContext } from '../../bom-lifecycle-flow/src/assistant-context'
import { createI18n, normalizeLocale, type Locale } from './i18n'
import { SOURCE_DOCUMENT_TYPE_CATALOG, type UploadableSourceType } from '../../../domain/source-document-type.catalog'
import { CustomerScenarioCascader } from './CustomerScenarioCascader'
import { OriginalFilePreview } from '../../document-bom-studio/OriginalFilePreview'
import { studioI18n } from '../../document-bom-studio/i18n'

type ScopeFilter = 'all' | 'customer_shared' | 'case_specific'
type SourceType = UploadableSourceType
type Processor = 'default' | 'baidu-paddleocr-vl' | 'baidu-unlimited-ocr'
const KNOWLEDGE_WORKBENCH_CONTEXT_KEY = 'knowledgebase_workbench'
type PanelControl = {
  collapse: () => void
  expand: () => void
  isCollapsed: () => boolean
  resize: (size: number | string) => void
  getSize: () => { asPercentage: number; inPixels: number }
}
const folderPresentation: Record<SourceType, { key: Parameters<ReturnType<typeof createI18n>['t']>[0]; icon: IconSvgElement }> = {
  inquiry_form: { key: 'inquiry', icon: FileTextIcon }, technical_agreement: { key: 'agreement', icon: FileCheckIcon },
  quotation: { key: 'quotation', icon: FileSpreadsheetIcon }, contract: { key: 'contract', icon: ShieldCheckIcon },
  technical_notice: { key: 'notice', icon: FileTextIcon }, bom: { key: 'bom', icon: FileSpreadsheetIcon }, drawing: { key: 'drawing', icon: Image01Icon },
  datasheet: { key: 'supplier', icon: Folder01Icon }, other: { key: 'other', icon: CircleEllipsisIcon },
  sales_order: { key: 'salesOrder', icon: FileSpreadsheetIcon }, purchase_order: { key: 'purchaseOrder', icon: FileCheckIcon }
}
const folderTypes = SOURCE_DOCUMENT_TYPE_CATALOG.map(({ sourceType }) => ({ sourceType, ...folderPresentation[sourceType] }))

function App() {
  const [locale, setLocale] = React.useState<Locale>('zh-Hans')
  const [ready, setReady] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState('')
  const [cases, setCases] = React.useState<JsonObject[]>([])
  const [documents, setDocuments] = React.useState<JsonObject[]>([])
  const [connections, setConnections] = React.useState<JsonObject[]>([])
  const [extractionRuns, setExtractionRuns] = React.useState<JsonObject[]>([])
  const [selectedCustomerCode, setSelectedCustomerCode] = React.useState('')
  const caseNavigation = React.useRef(createLatestNavigation())
  React.useEffect(() => () => caseNavigation.current.cancel(), [])
  const [projectSelection, setProjectSelection] = React.useState<CaseProjectSelection>()
  const [selectedCaseId, setSelectedCaseId] = React.useState('')
  const [selectedDocumentId, setSelectedDocumentId] = React.useState('')
  const [selectedRows, setSelectedRows] = React.useState<string[]>([])
  const [scopeFilter, setScopeFilter] = React.useState<ScopeFilter>('all')
  const [folderFilter, setFolderFilter] = React.useState('all')
  const [query, setQuery] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [total, setTotal] = React.useState(0)
  const [documentCounts, setDocumentCounts] = React.useState<JsonObject>()
  const [aiOpen, setAiOpen] = React.useState(false)
  const [aiQuestion, setAiQuestion] = React.useState('')
  const [assistantContextReady, setAssistantContextReady] = React.useState(false)
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [deleteTarget, setDeleteTarget] = React.useState<JsonObject>()
  const [extractionDecision, setExtractionDecision] = React.useState<{ action: 'promote' | 'discard'; run: JsonObject }>()
  const [file, setFile] = React.useState<File>()
  const [targetScope, setTargetScope] = React.useState<'customer_shared' | 'case_specific'>('case_specific')
  const [sourceType, setSourceType] = React.useState<SourceType>('technical_agreement')
  const [processor, setProcessor] = React.useState<Processor>('default')
  const [transformerIntegration, setTransformerIntegration] = React.useState('')
  const [expandedFolders, setExpandedFolders] = React.useState<Set<string>>(() => new Set(['business', 'customer_shared', 'case_specific']))
  const navigatorPanelRef = React.useRef<PanelControl | null>(null)
  const previewPanelRef = React.useRef<PanelControl | null>(null)
  const panelGroupRef = React.useRef<HTMLDivElement | null>(null)
  const [navigatorCollapsed, setNavigatorCollapsed] = React.useState(false)
  const [previewCollapsed, setPreviewCollapsed] = React.useState(false)
  const documentsRequest = React.useRef(0)
  const initialSelection = React.useRef('')
  const [infoOpen, setInfoOpen] = React.useState(false)
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const i18n = React.useMemo(() => createI18n(locale), [locale])
  const previewI18n = React.useMemo(() => studioI18n(locale), [locale])
  const selectedCase = cases.find((item) => stringValue(item['id']) === selectedCaseId)
  const selectedDocument = documents.find((item) => stringValue(item['id']) === selectedDocumentId)
  const selectedFolder = folderTypes.find((item) => item.key === folderFilter)
  const scopeStatus = stringValue(selectedCase?.['status'])
  const scopeReady = scopeStatus === 'active'
  const scopeMessage = scopeStatus === 'invalid'
    ? i18n.t('scopeInvalid')
    : scopeStatus === 'disabled'
      ? i18n.t('scopeDisabled')
      : i18n.t('scopeNotInitialized')
  const latestRun = extractionRuns[0]
  const latestRunStatus = stringValue(latestRun?.['status'])

  /**
   * Loads one server-filtered document page and its scope facets. Filter changes
   * always enter through this boundary so pagination, row selection, preview,
   * and tree counts are reconciled from the same response.
   */
  const loadDocuments = React.useCallback(async (
    caseId: string,
    term = '',
    nextPage = 1,
    nextScope: ScopeFilter = 'all',
    nextFolder = 'all'
  ) => {
    const request = ++documentsRequest.current
    if (!caseId) { setDocuments([]); setTotal(0); setDocumentCounts(undefined); return }
    try {
      const folder = folderTypes.find((item) => item.key === nextFolder)
      const response = await remoteBridge.requestData({
        page: nextPage,
        pageSize: 20,
        ...(term ? { search: term } : {}),
        parameters: {
          table: 'effective_documents',
          caseId,
          targetScope: nextScope,
          ...(folder ? { sourceType: folder.sourceType } : {})
        }
      })
      if (request !== documentsRequest.current) return
      const next = objectArray(response['items'])
      const meta = objectValue(response['meta'])
      setDocuments(next); setPage(nextPage); setTotal(numberValue(response['total'])); setDocumentCounts(objectValue(meta?.['counts'])); setSelectedRows([])
      setSelectedDocumentId((current) => current && next.some((item) => stringValue(item['id']) === current) ? current : stringValue(next[0]?.['id']))
    } catch { if (request !== documentsRequest.current) return; setDocuments([]); setTotal(0); setDocumentCounts(undefined); setSelectedRows([]) }
  }, [])

  const loadExtractionRuns = React.useCallback(async (caseId: string) => {
    if (!caseId) { setExtractionRuns([]); return }
    try {
      const response = await remoteBridge.requestData({ page: 1, pageSize: 20, parameters: { table: 'extraction_runs', caseId } })
      setExtractionRuns(objectArray(response['items']))
    } catch { setExtractionRuns([]) }
  }, [])

  const load = React.useCallback(async () => {
    if (!ready) return
    setLoading(true)
    try {
      const connectionResponse = readOnly ? { items: [] } : await remoteBridge.requestData({ parameters: { table: 'processor_connections' } })
      const selection = await loadCaseProjectSelection()
      setProjectSelection(selection)
      const currentId = selection.projectId ? selection.case?.id ?? '' : initialSelection.current
      if (!selection.projectId && currentId) { await openCaseProject(currentId, 'bom_lifecycle_document_center'); return }
      let nextCases: JsonObject[]
      if (currentId) {
        const response = await remoteBridge.requestData({ parameters: { table: 'case_scopes', caseId: currentId }, page: 1, pageSize: 1 })
        nextCases = objectArray(response['items'])
      } else {
        nextCases = []
      }
      const caseId = stringValue(nextCases[0]?.['id'])
      const customerCode = stringValue(nextCases[0]?.['customerCode']) || selectedCustomerCode
      const documentPage = caseId === selectedCaseId ? page : 1
      const nextConnections = objectArray(connectionResponse['items'])
      setSelectedCustomerCode(customerCode); setCases(nextCases); setSelectedCaseId(caseId); setConnections(nextConnections)
      setTransformerIntegration((current) => nextConnections.some((item) => stringValue(item['id']) === current) ? current : stringValue(nextConnections[0]?.['id']))
      await Promise.all([loadDocuments(caseId, search, documentPage, scopeFilter, folderFilter), loadExtractionRuns(caseId)])
    } catch (error) { remoteBridge.notify('error', error instanceof Error ? error.message : i18n.t('operationFailed')) }
    finally { setLoading(false); remoteBridge.resize() }
  }, [folderFilter, i18n, loadDocuments, loadExtractionRuns, page, ready, scopeFilter, search, selectedCaseId, selectedCustomerCode])
  refreshRef.current = load

  React.useEffect(() => {
    const removeInit = remoteBridge.onInit((init) => { const next = normalizeLocale(init.locale); document.documentElement.lang = next; initialSelection.current = stringValue(init.initialQuery['selectionId']); setLocale(next); setReady(true) })
    const removeEvent = remoteBridge.onHostEvent(() => void refreshRef.current())
    remoteBridge.ready()
    return () => { removeInit(); removeEvent() }
  }, [])
  React.useEffect(() => { if (ready) void load() }, [ready])
  React.useEffect(() => {
    if (!ready) return
    let cancelled = false
    setAssistantContextReady(false)
    if (!selectedCaseId) {
      void remoteBridge.invokeClientCommand(ASSISTANT_CONTEXT_SET_COMMAND, clearBomLifecycleAssistantContext()).catch(() => undefined)
      return
    }

    const selectedCase = cases.find((item) => stringValue(item['id']) === selectedCaseId)
    const payload = buildBomLifecycleAssistantContext(
      selectedCaseId,
      selectedCase ? { ...selectedCase, revision: numberValue(selectedCase['caseRevision']) } : undefined,
      undefined,
      { viewKey: 'bom_lifecycle_document_center', activeWorkspaceId: 'document-center' }
    )
    void remoteBridge.invokeClientCommand(ASSISTANT_CONTEXT_SET_COMMAND, payload)
      .then((response) => {
        if (!cancelled) setAssistantContextReady(response['success'] !== false)
      })
      .catch(() => {
        if (!cancelled) setAssistantContextReady(false)
      })
    return () => { cancelled = true }
  }, [cases, ready, selectedCaseId])
  React.useEffect(() => () => {
    void remoteBridge.invokeClientCommand(ASSISTANT_CONTEXT_SET_COMMAND, clearBomLifecycleAssistantContext()).catch(() => undefined)
    void remoteBridge.invokeClientCommand(ASSISTANT_CONTEXT_SET_COMMAND, {
      key: KNOWLEDGE_WORKBENCH_CONTEXT_KEY,
      clear: true
    }).catch(() => undefined)
  }, [])
  React.useEffect(() => {
    if (!selectedCaseId || !['collecting', 'resolving', 'review_ready'].includes(latestRunStatus)) return
    const timer = window.setInterval(() => void loadExtractionRuns(selectedCaseId), 5000)
    return () => window.clearInterval(timer)
  }, [latestRunStatus, loadExtractionRuns, selectedCaseId])

  React.useEffect(() => {
    if (!ready) return
    const ids = selectedRows.length ? selectedRows.slice(0, 20) : selectedDocumentId ? [selectedDocumentId] : []
    const scopedDocuments = documents.filter((item) => ids.includes(stringValue(item['id'])))
    const knowledgebaseIds = [...new Set(scopedDocuments.map((item) => stringValue(item['knowledgebaseId'])).filter(Boolean))]
    void remoteBridge.invokeClientCommand(ASSISTANT_CONTEXT_SET_COMMAND, scopedDocuments.length ? {
      key: KNOWLEDGE_WORKBENCH_CONTEXT_KEY,
      context: {
        ...(knowledgebaseIds.length === 1 ? { knowledgebaseId: knowledgebaseIds[0] } : {}),
        documentIds: scopedDocuments.map((item) => stringValue(item['id'])),
        documents: scopedDocuments.map((item) => ({ id: stringValue(item['id']), name: stringValue(item['name']), path: stringValue(item['folderPath']) }))
      }
    } : { key: KNOWLEDGE_WORKBENCH_CONTEXT_KEY, clear: true }).catch(() => undefined)
  }, [documents, ready, selectedDocumentId, selectedRows])

  const visibleDocuments = documents

  const selectScenario = async (customerCode: string, item: JsonObject) => {
    const caseId = stringValue(item['id'])
    if (!caseId) { setSelectedCustomerCode(customerCode); return }
    if (caseId === selectedCaseId && projectSelection?.status === 'ready') return
    setLoading(true)
    try { await caseNavigation.current.run(isCurrent => openCaseProject(caseId, 'bom_lifecycle_document_center', {}, isCurrent)) }
    catch (cause) { remoteBridge.notify('error', cause instanceof Error ? cause.message : i18n.t('operationFailed')) }
    finally { setLoading(false) }
  }

  React.useEffect(() => {
    setSelectedDocumentId((current) => current && visibleDocuments.some((item) => stringValue(item['id']) === current)
      ? current
      : stringValue(visibleDocuments[0]?.['id']))
  }, [visibleDocuments])
  const readyCount = documents.filter((item) => statusKind(stringValue(item['status'])) === 'ready').length
  const processingCount = documents.filter((item) => statusKind(stringValue(item['status'])) === 'processing').length
  const issueCount = documents.filter((item) => statusKind(stringValue(item['status'])) === 'failed').length
  const chunkCount = documents.reduce((sum, item) => sum + numberValue(item['chunkNum']), 0)
  const toggleFolder = (key: string) => setExpandedFolders((current) => {
    const next = new Set(current)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })
  /**
   * Reads exact tree counts from server facets rather than deriving them from
   * the currently loaded page, which may contain only a subset of documents.
   */
  const documentCount = (scope: Exclude<ScopeFilter, 'all'>, source?: SourceType) => {
    const scopes = objectValue(documentCounts?.['scopes'])
    if (!source) return numberValue(scopes?.[scope])
    const folders = objectValue(documentCounts?.['folders'])
    return numberValue(objectValue(folders?.[scope])?.[source])
  }
  /**
   * Changes the root scope from page one and clears selection state before the
   * server result arrives, preventing rows from the previous scope leaking into
   * bulk actions.
   */
  const selectScope = (scope: Exclude<ScopeFilter, 'all'>) => {
    setScopeFilter(scope); setFolderFilter('all'); setSelectedRows([]); toggleFolder(scope)
    void loadDocuments(selectedCaseId, search, 1, scope, 'all')
  }
  /**
   * Changes the leaf-folder filter with the same pagination and selection reset
   * guarantees as root-scope navigation.
   */
  const selectFolder = (scope: Exclude<ScopeFilter, 'all'>, folder: typeof folderTypes[number]) => {
    setScopeFilter(scope); setFolderFilter(folder.key); setSelectedRows([])
    void loadDocuments(selectedCaseId, search, 1, scope, folder.key)
  }
  const openUploadForSelectedFolder = () => {
    if (!scopeReady || scopeFilter === 'all' || !selectedFolder) return
    setTargetScope(scopeFilter)
    setSourceType(selectedFolder.sourceType)
    setFile(undefined)
    setUploadOpen(true)
  }

  const submitSearch = () => { setSearch(query.trim()); void loadDocuments(selectedCaseId, query.trim(), 1, scopeFilter, folderFilter) }
  const upload = async () => {
    const revision = numberValue(selectedCase?.['caseRevision'])
    if (!file || !selectedCaseId || !revision) return
    setBusy('upload')
    try {
      const response = await remoteBridge.executeFileAction('upload_source_document', file, {
        caseId: selectedCaseId, expectedRevision: revision, targetScope, sourceType, processor,
        ...(processor === 'default' ? {} : { transformerIntegration }),
        changeSummary: `Upload ${file.name} from document center`, idempotencyKey: `document-center:${Date.now()}:${Math.random().toString(36).slice(2, 9)}`
      })
      if (response['success'] !== true) throw new Error(readMessage(response['message']))
      remoteBridge.notify('success', readMessage(response['message']) || i18n.t('confirmUpload'))
      setUploadOpen(false); setFile(undefined); await load()
    } catch (error) { remoteBridge.notify('error', error instanceof Error ? error.message : i18n.t('operationFailed')) }
    finally { setBusy('') }
  }
  const openOriginal = async () => {
    if (!selectedDocument) return
    try {
      const response = await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'knowledgebase.documents', knowledgebaseId: stringValue(selectedDocument['knowledgebaseId']), documentId: stringValue(selectedDocument['id']) })
      if (response['success'] === false) throw new Error(i18n.t('navigationFailed'))
    } catch { remoteBridge.notify('error', i18n.t('navigationFailed')) }
  }
  const askAssistant = async () => {
    const ids = selectedRows.length ? selectedRows.slice(0, 20) : selectedDocument ? [stringValue(selectedDocument['id'])] : []
    const scopedDocuments = ids.flatMap((id) => {
      const document = documents.find((item) => stringValue(item['id']) === id)
      return document ? [document] : []
    })
    const knowledgebaseIds = [...new Set(scopedDocuments.map((item) => stringValue(item['knowledgebaseId'])).filter(Boolean))]
    const name = selectedRows.length ? i18n.t('selectedDocuments') : stringValue(selectedDocument?.['name'])
    const question = aiQuestion.trim() || i18n.t('defaultQuestion')
    try {
      await remoteBridge.invokeClientCommand(ASSISTANT_CONTEXT_SET_COMMAND, ids.length
        ? {
            key: KNOWLEDGE_WORKBENCH_CONTEXT_KEY,
            context: {
              ...(knowledgebaseIds.length === 1 ? { knowledgebaseId: knowledgebaseIds[0] } : {}),
              documentIds: ids,
              documents: scopedDocuments.map((item) => ({
                id: stringValue(item['id']),
                name: stringValue(item['name']),
                path: stringValue(item['folderPath'])
              }))
            }
          }
        : { key: KNOWLEDGE_WORKBENCH_CONTEXT_KEY, clear: true })
      const response = await remoteBridge.invokeClientCommand('assistant.chat.send_message', {
        text: i18n.t('assistantPrompt', { question, name }),
        clientMessageId: `document-center:${selectedCaseId}:${Date.now()}`, newThread: true, followUpMode: 'queue',
        state: {
          bomLifecycleFlow: {
            currentCase: { caseId: selectedCaseId },
            currentView: { viewKey: 'bom_lifecycle_document_center', activeWorkspaceId: 'document-center' }
          },
          env: { bomLifecycleCaseId: selectedCaseId },
          bomLifecycle: { action: ids.length ? 'ask_documents' : 'search_case_knowledge', caseId: selectedCaseId, knowledgeDocumentIds: ids }
        }
      })
      if (response['success'] === false) throw new Error(i18n.t('operationFailed'))
      remoteBridge.notify('success', i18n.t('askSuccess')); setAiOpen(false); setAiQuestion('')
    } catch { remoteBridge.notify('error', i18n.t('operationFailed')) }
  }
  const decideExtraction = async () => {
    if (!extractionDecision || !selectedCaseId) return
    const revision = numberValue(selectedCase?.['caseRevision'])
    const runId = stringValue(extractionDecision.run['extractionRunId']) || stringValue(extractionDecision.run['id'])
    const baselineId = stringValue(extractionDecision.run['baselineId'])
    if (!runId || !baselineId || extractionDecision.action === 'promote' && !revision) return
    setBusy(`${extractionDecision.action}_extraction`)
    try {
      const response = await remoteBridge.executeAction(`${extractionDecision.action}_extraction_run`, {
        caseId: selectedCaseId,
        baselineId,
        extractionRunId: runId,
        ...(extractionDecision.action === 'promote' ? { expectedRevision: revision } : {}),
        changeSummary: extractionDecision.action === 'promote' ? 'Promote reviewed test extraction result' : 'Discard test extraction result',
        idempotencyKey: `document-center-${extractionDecision.action}:${runId}:${Date.now()}`
      })
      if (response['success'] !== true) throw new Error(readMessage(response['message']))
      remoteBridge.notify('success', readMessage(response['message']))
      setExtractionDecision(undefined)
      await load()
    } catch (error) { remoteBridge.notify('error', error instanceof Error ? error.message : i18n.t('operationFailed')) }
    finally { setBusy('') }
  }
  const deleteDocument = async () => {
    if (!deleteTarget || !selectedCaseId) return
    const documentId = stringValue(deleteTarget['id'])
    setBusy('delete')
    try {
      const response = await remoteBridge.executeAction('delete_document', {
        caseId: selectedCaseId,
        knowledgebaseId: stringValue(deleteTarget['knowledgebaseId']),
        documentId
      })
      if (response['success'] !== true) throw new Error(readMessage(response['message']))
      remoteBridge.notify('success', readMessage(response['message']) || i18n.t('deleteSuccess'))
      setSelectedRows((current) => current.filter((item) => item !== documentId))
      if (selectedDocumentId === documentId) setSelectedDocumentId('')
      setDeleteTarget(undefined)
      await load()
    } catch (error) { remoteBridge.notify('error', error instanceof Error ? error.message : i18n.t('operationFailed')) }
    finally { setBusy('') }
  }
  const setPanelCollapsed = (side: 'navigator' | 'preview', collapsed: boolean) => {
    const panel = side === 'navigator' ? navigatorPanelRef : previewPanelRef
    const setCollapsed = side === 'navigator' ? setNavigatorCollapsed : setPreviewCollapsed
    const expandedSize = side === 'navigator' ? '248px' : '420px'
    const compact = (panelGroupRef.current?.clientWidth ?? window.innerWidth) < 1120
    if (!collapsed && compact) {
      const otherPanel = side === 'navigator' ? previewPanelRef : navigatorPanelRef
      const setOtherCollapsed = side === 'navigator' ? setPreviewCollapsed : setNavigatorCollapsed
      setOtherCollapsed(true)
      window.requestAnimationFrame(() => otherPanel.current?.resize('44px'))
    }
    setCollapsed(collapsed)
    window.requestAnimationFrame(() => panel.current?.resize(collapsed ? '44px' : expandedSize))
  }

  if (!ready) return <div className="grid min-h-[760px] place-items-center text-sm text-muted-foreground"><Icon icon={Loading02Icon} className="size-5 animate-spin" />{i18n.t('loading')}</div>
  return <TooltipProvider delayDuration={180}><main className="document-center-shell flex flex-col" data-testid="bom-lifecycle-document-center">
    <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
      <div className="flex min-w-0 items-center gap-3"><ModuleIdentityIcon icon={DOCUMENT_CENTER_ICON} className="size-9 shrink-0" /><div className="min-w-0"><h1 className="text-lg font-semibold tracking-tight">{i18n.t('title')}</h1><p className="truncate text-xs text-muted-foreground">{i18n.t('subtitle')}</p></div></div>
      <div className="ml-auto flex min-w-0 items-center gap-2">{readOnly ? <span>{projectSelection?.projectName}</span> : <CustomerScenarioCascader customerCode={selectedCustomerCode} selectedCase={selectedCase} disabled={loading} onSelect={(code, item) => void selectScenario(code, item)} onCustomerCreated={(code) => void selectScenario(code, {})} i18n={i18n} />}<Button variant="outline" size="sm" className="h-8 shrink-0" disabled={loading} onClick={() => void load()} aria-label={i18n.t('refresh')}><Icon icon={RefreshCwIcon} className={cn('size-3.5', loading && 'animate-spin')} />{loading ? i18n.t('loading') : ''}</Button></div>
    </header>
    {latestRun && <div className="flex min-h-10 flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2 text-[11px]" data-testid="extraction-run-status"><span className="font-medium">{i18n.t('latestExtraction')}</span><Badge variant="outline">{stringValue(latestRun['mode']) === 'test' ? i18n.t('testRun') : i18n.t('productionRun')}</Badge><RunStatus run={latestRun} i18n={i18n} /><span className="font-mono text-muted-foreground">{stringValue(latestRun['id']).slice(0, 8)}</span><span className="text-muted-foreground">{latestRun['effective'] === true ? i18n.t('effective') : i18n.t('notEffective')}</span><span className="flex-1" />{latestRunStatus === 'completed' && stringValue(latestRun['mode']) === 'test' && latestRun['effective'] !== true && <><Button disabled={readOnly} size="sm" className="h-7" onClick={() => setExtractionDecision({ action: 'promote', run: latestRun })}>{i18n.t('promoteRun')}</Button><Button disabled={readOnly} size="sm" variant="outline" className="h-7" onClick={() => setExtractionDecision({ action: 'discard', run: latestRun })}>{i18n.t('discardRun')}</Button></>}</div>}
    <CaseProjectNotice selection={projectSelection} />
    <ResizablePanelGroup className="document-center-grid" orientation="horizontal" elementRef={panelGroupRef}>
      <ResizablePanel id="document-navigator" panelRef={navigatorPanelRef} defaultSize={navigatorCollapsed ? '44px' : '248px'} minSize={navigatorCollapsed ? '44px' : '220px'} maxSize={navigatorCollapsed ? '44px' : '420px'} collapsedSize="44px" collapsible groupResizeBehavior="preserve-pixel-size" onResize={(size) => setNavigatorCollapsed(size.inPixels <= 48)}>
      {navigatorCollapsed ? <CollapsedPanelRail side="left" label={i18n.t('navigator')} onExpand={() => setPanelCollapsed('navigator', false)} ariaLabel={i18n.t('expandNavigator')} /> : <aside className="folder-pane document-pane flex h-full flex-col" data-testid="document-center-navigator">
        <div className="panel-toolbar"><span className="panel-toolbar-title">{i18n.t('navigator')}</span><Button size="icon" variant="ghost" className="size-7" onClick={() => setPanelCollapsed('navigator', true)} aria-label={i18n.t('collapseNavigator')}><Icon icon={PanelLeftCloseIcon} className="size-3.5" /></Button></div>
        <div className="document-scroll p-3">
        {selectedCase && !scopeReady && <div className="mb-3 flex gap-2 rounded-md border border-dashed p-2.5 text-xs text-muted-foreground"><Icon icon={AlertCircleIcon} className="mt-0.5 size-3.5 shrink-0" />{scopeMessage}</div>}
        <nav className="space-y-0.5" role="tree" aria-label={i18n.t('businessFolders')}>
          <FolderTreeItem level={1} active={folderFilter === 'all' && scopeFilter === 'all'} expanded={expandedFolders.has('business')} expandable icon={FolderOpenIcon} label={i18n.t('businessFolders')} count={numberValue(documentCounts?.['total'])} onClick={() => { setFolderFilter('all'); setScopeFilter('all'); setSelectedRows([]); toggleFolder('business'); void loadDocuments(selectedCaseId, search, 1, 'all', 'all') }} />
          {expandedFolders.has('business') && <>
            {!readOnly && <FolderTreeItem level={2} active={folderFilter === 'all' && scopeFilter === 'customer_shared'} expanded={expandedFolders.has('customer_shared')} expandable icon={Folder01Icon} label={i18n.t('shared')} count={documentCount('customer_shared')} onClick={() => selectScope('customer_shared')} />}
            {!readOnly && expandedFolders.has('customer_shared') && folderTypes.map((folder) => <FolderTreeItem key={`customer_shared:${folder.key}`} level={3} active={scopeFilter === 'customer_shared' && folderFilter === folder.key} icon={folder.icon} label={i18n.t(folder.key)} count={documentCount('customer_shared', folder.sourceType)} onClick={() => selectFolder('customer_shared', folder)} />)}
            <FolderTreeItem level={2} active={folderFilter === 'all' && scopeFilter === 'case_specific'} expanded={expandedFolders.has('case_specific')} expandable icon={Folder01Icon} label={`${stringValue(selectedCase?.['caseNo']) || i18n.t('selectCase')} · ${i18n.t('caseOnly')}`} count={documentCount('case_specific')} onClick={() => selectScope('case_specific')} />
            {expandedFolders.has('case_specific') && folderTypes.map((folder) => <FolderTreeItem key={`case_specific:${folder.key}`} level={3} active={scopeFilter === 'case_specific' && folderFilter === folder.key} icon={folder.icon} label={i18n.t(folder.key)} count={documentCount('case_specific', folder.sourceType)} onClick={() => selectFolder('case_specific', folder)} />)}
          </>}
        </nav>
      </div></aside>}
      </ResizablePanel>

      <ResizableHandle withHandle aria-label={i18n.t('resizeNavigator')} data-testid="document-center-navigator-resize" />

      <ResizablePanel id="document-list" minSize="480px" groupResizeBehavior="preserve-relative-size">
      <section className="document-pane flex h-full flex-col" data-testid="document-center-list">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2"><div className="relative min-w-52 flex-1"><Icon icon={Search01Icon} className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" /><Input className="h-8 pl-8 text-xs" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && submitSearch()} placeholder={i18n.t('search')} /></div><Button size="sm" variant="outline" className="h-8" onClick={submitSearch} aria-label={i18n.t('searchAction')}><Icon icon={Search01Icon} className="size-3.5" /></Button>{scopeFilter !== 'all' && selectedFolder && <Button size="sm" className="h-8" disabled={readOnly || !scopeReady} onClick={openUploadForSelectedFolder}><Icon icon={Upload01Icon} className="size-3.5" />{i18n.t('uploadToFolder', { folder: i18n.t(selectedFolder.key) })}</Button>}<Button size="sm" variant="outline" className="h-8" disabled={readOnly || !selectedCaseId || !assistantContextReady} onClick={() => setAiOpen(true)}><Icon icon={SparklesIcon} className="size-3.5" />{i18n.t('knowledgeSearch')}</Button><Tooltip><TooltipTrigger asChild><Button size="sm" variant="outline" className="h-8" onClick={() => remoteBridge.notify('info', i18n.t('rulesHint'))}><Icon icon={FolderCogIcon} className="size-3.5" />{i18n.t('newFolder')}</Button></TooltipTrigger><TooltipContent>{i18n.t('rulesHint')}</TooltipContent></Tooltip></div>
        <div className="grid grid-cols-4 border-b bg-muted/20 text-xs"><Metric value={total} label={i18n.t('documents')} icon={FileTextIcon} /><Metric value={readyCount} label={i18n.t('readyOnPage')} icon={Tick02Icon} /><Metric value={chunkCount} label={i18n.t('chunksOnPage')} icon={SparklesIcon} /><Metric value={processingCount + issueCount} label={i18n.t('issuesOnPage')} icon={AlertCircleIcon} tone={issueCount ? 'danger' : 'normal'} /></div>
        <div className="document-scroll"><Table><TableHeader className="sticky top-0 z-10 bg-background"><TableRow><TableHead className="w-9 px-3"><Checkbox disabled={readOnly} checked={visibleDocuments.length > 0 && selectedRows.length === visibleDocuments.length} onCheckedChange={(checked) => setSelectedRows(checked === true ? visibleDocuments.map((item) => stringValue(item['id'])) : [])} aria-label={i18n.t('selectAll')} /></TableHead><TableHead>{i18n.t('file')}</TableHead><TableHead>{i18n.t('scope')}</TableHead><TableHead>{i18n.t('status')}</TableHead><TableHead>{i18n.t('updated')}</TableHead><TableHead className="w-16"><span className="sr-only">{i18n.t('actions')}</span></TableHead></TableRow></TableHeader><TableBody>{visibleDocuments.map((document) => {
          const id = stringValue(document['id']); const selected = id === selectedDocumentId
          return <TableRow key={id} data-state={selected ? 'selected' : undefined} className="cursor-pointer" onClick={() => setSelectedDocumentId(id)}><TableCell className="px-3" onClick={(event) => event.stopPropagation()}><Checkbox disabled={readOnly} checked={selectedRows.includes(id)} onCheckedChange={(checked) => setSelectedRows((current) => checked === true ? [...new Set([...current, id])] : current.filter((value) => value !== id))} aria-label={i18n.t('selectDocument', { name: stringValue(document['name']) })} /></TableCell><TableCell><div className="flex min-w-0 items-start gap-2"><FileTypeIcon document={document} /><div className="min-w-0"><p className="max-w-[360px] truncate text-xs font-medium">{stringValue(document['name'])}</p><p className="mt-0.5 max-w-[340px] truncate font-mono text-[10px] text-muted-foreground">{folderName(stringValue(document['folderPath']))} · v{numberValue(document['version']) || 1}</p></div></div></TableCell><TableCell><Badge variant="outline" className="document-scope whitespace-nowrap text-[10px] font-normal" data-scope={stringValue(document['targetScope'])}>{stringValue(document['targetScope']) === 'customer_shared' ? i18n.t('shared') : i18n.t('caseOnly')}</Badge></TableCell><TableCell className="whitespace-nowrap"><StatusBadge document={document} i18n={i18n} /></TableCell><TableCell className="whitespace-nowrap text-[11px] text-muted-foreground">{formatDate(stringValue(document['updatedAt']), locale)}</TableCell><TableCell onClick={(event) => event.stopPropagation()}><Tooltip><TooltipTrigger asChild><Button size="icon" variant="ghost" className="document-delete size-7 text-muted-foreground" disabled={readOnly || busy === 'delete'} onClick={() => setDeleteTarget(document)} aria-label={i18n.t('deleteDocumentNamed', { name: stringValue(document['name']) })}><Icon icon={Delete02Icon} className="size-3.5" /></Button></TooltipTrigger><TooltipContent>{i18n.t('deleteDocument')}</TooltipContent></Tooltip></TableCell></TableRow>
        })}{!visibleDocuments.length && <TableRow><TableCell colSpan={6} className="h-40 text-center text-sm text-muted-foreground">{i18n.t('noFiles')}</TableCell></TableRow>}</TableBody></Table></div>
        <div className="flex items-center justify-between border-t px-3 py-2 text-[11px] text-muted-foreground"><span>{selectedRows.length ? i18n.t('selectedCount', { count: selectedRows.length }) : i18n.t('pageStatus', { page, pages: Math.max(1, Math.ceil(total / 20)) })}</span><div className="flex gap-1"><Button size="icon" variant="ghost" className="size-7" disabled={page <= 1 || loading} onClick={() => void loadDocuments(selectedCaseId, search, page - 1, scopeFilter, folderFilter)} aria-label={i18n.t('previousPage')}><Icon icon={ArrowLeft01Icon} className="size-3.5" /></Button><Button size="icon" variant="ghost" className="size-7" disabled={page * 20 >= total || loading} onClick={() => void loadDocuments(selectedCaseId, search, page + 1, scopeFilter, folderFilter)} aria-label={i18n.t('nextPage')}><Icon icon={ArrowRight01Icon} className="size-3.5" /></Button></div></div>
      </section>

      </ResizablePanel>

      <ResizableHandle withHandle aria-label={i18n.t('resizePreview')} data-testid="document-center-preview-resize" />

      <ResizablePanel id="document-preview" panelRef={previewPanelRef} defaultSize={previewCollapsed ? '44px' : '420px'} minSize={previewCollapsed ? '44px' : '320px'} maxSize={previewCollapsed ? '44px' : '55%'} collapsedSize="44px" collapsible groupResizeBehavior="preserve-pixel-size" onResize={(size) => setPreviewCollapsed(size.inPixels <= 48)}>
      {previewCollapsed ? <CollapsedPanelRail side="right" label={i18n.t('preview')} onExpand={() => setPanelCollapsed('preview', false)} ariaLabel={i18n.t('expandPreview')} /> : <aside className="preview-pane document-pane flex h-full flex-col" data-testid="document-center-preview">
        <div className="panel-toolbar"><div className="min-w-0 flex-1"><p className="panel-toolbar-title">{i18n.t('preview')}</p>{selectedDocument && <p className="truncate text-[10px] text-muted-foreground">{stringValue(selectedDocument['name'])}</p>}</div><div className="flex items-center"><HoverCard open={infoOpen} onOpenChange={setInfoOpen} openDelay={200}><HoverCardTrigger asChild><Button variant="ghost" size="icon" className="size-7" disabled={!selectedDocument} aria-label={i18n.t('documentInfo')} aria-expanded={infoOpen} onClick={() => setInfoOpen(true)} onFocus={() => setInfoOpen(true)} onKeyDown={(event) => { if (event.key === 'Escape') setInfoOpen(false) }}><Icon icon={InfoIcon} className="size-3.5" /></Button></HoverCardTrigger><HoverCardContent align="end" className="w-80 p-0" onEscapeKeyDown={() => setInfoOpen(false)}>{selectedDocument && <DocumentSummary document={selectedDocument} i18n={i18n} locale={locale} />}</HoverCardContent></HoverCard><Tooltip><TooltipTrigger asChild><Button size="icon" variant="ghost" className="document-delete size-7 text-muted-foreground" disabled={readOnly || !selectedDocument || busy === 'delete'} onClick={() => setDeleteTarget(selectedDocument)} aria-label={selectedDocument ? i18n.t('deleteDocumentNamed', { name: stringValue(selectedDocument['name']) }) : i18n.t('deleteDocument')}><Icon icon={Delete02Icon} className="size-3.5" /></Button></TooltipTrigger><TooltipContent>{i18n.t('deleteDocument')}</TooltipContent></Tooltip><Button size="icon" variant="ghost" className="size-7" disabled={readOnly || !selectedDocument} onClick={() => void openOriginal()} aria-label={i18n.t('openOriginal')}><Icon icon={ExternalLinkIcon} className="size-3.5" /></Button><Button size="icon" variant="ghost" className="size-7" onClick={() => setPanelCollapsed('preview', true)} aria-label={i18n.t('collapsePreview')}><Icon icon={PanelRightCloseIcon} className="size-3.5" /></Button></div></div>
        <div className="flex min-h-0 flex-1 flex-col bg-muted/20 px-2" data-testid="document-center-original-preview">
          {selectedDocument ? <OriginalFilePreview key={stringValue(selectedDocument['fileKey'])} caseId={selectedCaseId} source={{ id: stringValue(selectedDocument['id']), originalFile: { fileKey: stringValue(selectedDocument['fileKey']), revision: String(numberValue(selectedDocument['version'])) } }} request={0} i18n={previewI18n} /> : <div className="grid h-full place-items-center p-8 text-center text-sm text-muted-foreground">{i18n.t('noDocument')}</div>}
        </div></aside>}
      </ResizablePanel>
    </ResizablePanelGroup>
    <AlertDialog open={Boolean(extractionDecision)} onOpenChange={(open) => { if (!open && !busy.endsWith('_extraction')) setExtractionDecision(undefined) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{extractionDecision?.action === 'promote' ? i18n.t('promoteTitle') : i18n.t('discardTitle')}</AlertDialogTitle><AlertDialogDescription>{extractionDecision?.action === 'promote' ? i18n.t('promoteDescription') : i18n.t('discardDescription')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy.endsWith('_extraction')}>{i18n.t('cancel')}</AlertDialogCancel><AlertDialogAction className={extractionDecision?.action === 'discard' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : ''} disabled={busy.endsWith('_extraction')} onClick={(event) => { event.preventDefault(); void decideExtraction() }}>{busy.endsWith('_extraction') && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}{extractionDecision?.action === 'promote' ? i18n.t('confirmPromote') : i18n.t('confirmDiscard')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} i18n={i18n} file={file} setFile={setFile} targetScope={targetScope} sourceType={sourceType} folderLabel={selectedFolder ? i18n.t(selectedFolder.key) : sourceTypeLabel(sourceType, i18n)} processor={processor} setProcessor={setProcessor} connections={connections} transformerIntegration={transformerIntegration} setTransformerIntegration={setTransformerIntegration} busy={busy} onUpload={() => void upload()} />
    <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open && busy !== 'delete') setDeleteTarget(undefined) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t('deleteTitle')}</AlertDialogTitle><AlertDialogDescription className="space-y-2"><span className="block font-medium text-foreground">{stringValue(deleteTarget?.['name'])}</span><span className="block">{stringValue(deleteTarget?.['targetScope']) === 'customer_shared' ? i18n.t('deleteSharedDescription') : i18n.t('deleteCaseDescription')}</span></AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy === 'delete'}>{i18n.t('cancel')}</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={busy === 'delete'} onClick={(event) => { event.preventDefault(); void deleteDocument() }}>{busy === 'delete' && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}{i18n.t('confirmDelete')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <Dialog open={aiOpen} onOpenChange={setAiOpen}><DialogContent><DialogHeader><DialogTitle>{i18n.t('knowledgeSearch')}</DialogTitle><DialogDescription>{selectedRows.length ? i18n.t('selectedCount', { count: selectedRows.length }) : selectedDocument ? stringValue(selectedDocument['name']) : i18n.t('currentCaseScope')}</DialogDescription></DialogHeader><FieldLabel label={i18n.t('question')}><Input autoFocus value={aiQuestion} onChange={(event) => setAiQuestion(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && assistantContextReady && void askAssistant()} placeholder={i18n.t('questionPlaceholder')} /></FieldLabel><DialogFooter><Button disabled={readOnly} variant="outline" onClick={() => setAiOpen(false)}>{i18n.t('cancel')}</Button><Button disabled={!selectedCaseId || !assistantContextReady} onClick={() => void askAssistant()}><Icon icon={BotIcon} className="size-3.5" />{i18n.t('sendToAssistant')}</Button></DialogFooter></DialogContent></Dialog>
  </main></TooltipProvider>
}

function FieldLabel({ label, children }: { label: string; children: React.ReactNode }) { return <label className="mb-3 block space-y-1.5"><span className="text-[11px] font-medium text-muted-foreground">{label}</span>{children}</label> }
function FolderTreeItem({ level, active, expanded, expandable = false, icon, label, count, onClick }: { level: 1 | 2 | 3; active: boolean; expanded?: boolean; expandable?: boolean; icon: IconSvgElement; label: string; count: number; onClick: () => void }) { return <button type="button" role="treeitem" aria-level={level} aria-selected={active} aria-expanded={expandable ? expanded : undefined} onClick={onClick} style={{ paddingLeft: `${6 + (level - 1) * 16}px` }} className={cn('folder-tree-item', active && 'is-active')}><span className="grid size-4 shrink-0 place-items-center">{expandable ? expanded ? <Icon icon={ArrowDown01Icon} className="size-3" /> : <Icon icon={ArrowRight01Icon} className="size-3" /> : <span className="size-3" />}</span><Icon icon={icon} className="size-3.5 shrink-0" /><span className="min-w-0 flex-1 truncate">{label}</span><span className={cn('tabular-nums text-[10px] text-muted-foreground', active && 'text-background/70')}>{count}</span></button> }
function CollapsedPanelRail({ side, label, onExpand, ariaLabel }: { side: 'left' | 'right'; label: string; onExpand: () => void; ariaLabel: string }) { const icon = side === 'left' ? PanelLeftOpenIcon : PanelRightOpenIcon; return <div className="collapsed-panel-rail" data-testid={`document-center-${side}-collapsed`}><Button size="icon" variant="ghost" className="size-8" onClick={onExpand} aria-label={ariaLabel}><Icon icon={icon} className="size-4" /></Button><span className="collapsed-panel-label">{label}</span></div> }
function Metric({ value, label, icon, tone = 'normal' }: { value: number; label: string; icon: IconSvgElement; tone?: 'normal' | 'danger' }) { return <div className="flex items-center gap-2 border-r px-3 py-2 last:border-r-0"><Icon icon={icon} className={cn('size-3.5 text-muted-foreground', tone === 'danger' && 'text-destructive')} /><div><p className="text-sm font-semibold tabular-nums leading-none">{value}</p><p className="mt-1 truncate text-[10px] text-muted-foreground">{label}</p></div></div> }
function FileTypeIcon({ document }: { document: JsonObject }) { const mime = stringValue(document['mimeType']); const icon = mime.includes('sheet') || mime.includes('excel') ? FileSpreadsheetIcon : mime.startsWith('image/') ? Image01Icon : FileTextIcon; return <div className="grid size-7 shrink-0 place-items-center rounded border bg-background"><Icon icon={icon} className="size-3.5" /></div> }
function StatusBadge({ document, i18n }: { document: JsonObject; i18n: ReturnType<typeof createI18n> }) { const kind = statusKind(stringValue(document['status'])); if (kind === 'ready') return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px]"><Icon icon={Tick02Icon} className="size-3 text-emerald-600" />{i18n.t('ready')}</span>; if (kind === 'processing') return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px]"><Icon icon={Loading02Icon} className="size-3 animate-spin" />{i18n.t('processing')} {numberValue(document['progress'])}%</span>; if (kind === 'failed') return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-destructive"><Icon icon={AlertCircleIcon} className="size-3" />{i18n.t('failed')}</span>; return <span className="whitespace-nowrap text-[11px] text-muted-foreground">{i18n.t('waiting')}</span> }
function RunStatus({ run, i18n }: { run: JsonObject; i18n: ReturnType<typeof createI18n> }) { const status = stringValue(run['status']); const running = ['collecting', 'resolving', 'review_ready'].includes(status); const label = status === 'completed' ? i18n.t('runCompleted') : status === 'discarded' ? i18n.t('runDiscarded') : status === 'superseded' ? i18n.t('runSuperseded') : status === 'failed' ? i18n.t('runFailed') : i18n.t('runRunning'); return <span className={cn('inline-flex items-center gap-1 font-medium', status === 'failed' && 'text-destructive')}>{running ? <Icon icon={Loading02Icon} className="size-3 animate-spin" /> : status === 'completed' ? <Icon icon={Tick02Icon} className="size-3 text-emerald-600" /> : <Icon icon={AlertCircleIcon} className="size-3" />}{label}</span> }
function DocumentSummary({ document, i18n, locale }: { document: JsonObject; i18n: ReturnType<typeof createI18n>; locale: Locale }) { const rows = [[i18n.t('sourceType'), sourceTypeLabel(stringValue(document['sourceType']), i18n)], [i18n.t('targetScope'), stringValue(document['targetScope']) === 'customer_shared' ? i18n.t('shared') : i18n.t('caseOnly')], [i18n.t('processor'), stringValue(document['processorLabel']) || (stringValue(document['processorType']) === 'default' ? i18n.t('native') : stringValue(document['processorType']))], [i18n.t('fileSize'), formatSize(document['size'])], [i18n.t('updated'), formatDate(stringValue(document['updatedAt']), locale)], [i18n.t('folder'), folderName(stringValue(document['folderPath']))]]; return <article className="p-4"><div className="flex items-start gap-3 border-b pb-4"><FileTypeIcon document={document} /><div className="min-w-0"><h2 className="break-words text-sm font-semibold">{stringValue(document['name'])}</h2><p className="mt-1 font-mono text-[10px] text-muted-foreground">v{numberValue(document['version']) || 1} · {stringValue(document['id']).slice(0, 12)}</p></div></div><dl className="mt-4 grid gap-2">{rows.map(([key, value]) => <div key={key} className="grid grid-cols-[108px_1fr] gap-3 border-b py-2 text-[11px] last:border-b-0"><dt className="text-muted-foreground">{key}</dt><dd className="min-w-0 break-words font-medium">{value || '—'}</dd></div>)}</dl></article> }

function UploadDialog(props: { open: boolean; onOpenChange: (value: boolean) => void; i18n: ReturnType<typeof createI18n>; file?: File; setFile: (value?: File) => void; targetScope: 'customer_shared' | 'case_specific'; sourceType: SourceType; folderLabel: string; processor: Processor; setProcessor: (value: Processor) => void; connections: JsonObject[]; transformerIntegration: string; setTransformerIntegration: (value: string) => void; busy: string; onUpload: () => void }) {
  const { i18n } = props; const needsConnection = props.processor !== 'default'
  return <Dialog open={props.open} onOpenChange={props.onOpenChange}><DialogContent><DialogHeader><DialogTitle>{i18n.t('uploadToFolder', { folder: props.folderLabel })}</DialogTitle><DialogDescription>{i18n.t('uploadLockedHint')}</DialogDescription></DialogHeader><div className="grid gap-4"><div className="rounded-md border bg-muted/20 p-3"><p className="text-[11px] font-medium text-muted-foreground">{i18n.t('uploadDestination')}</p><div className="mt-2 flex flex-wrap items-center gap-2"><Badge variant="outline">{props.targetScope === 'customer_shared' ? i18n.t('shared') : i18n.t('caseOnly')}</Badge><Icon icon={ArrowRight01Icon} className="size-3.5 text-muted-foreground" /><span className="text-sm font-medium">{props.folderLabel}</span><span className="font-mono text-[10px] text-muted-foreground">{props.sourceType}</span></div></div><FieldLabel label={i18n.t('processor')}><Select value={props.processor} onValueChange={(value) => props.setProcessor(value as Processor)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="default">{i18n.t('native')}</SelectItem><SelectItem value="baidu-paddleocr-vl">{i18n.t('paddle')}</SelectItem><SelectItem value="baidu-unlimited-ocr">{i18n.t('unlimited')}</SelectItem></SelectContent></Select></FieldLabel>{needsConnection && <FieldLabel label={i18n.t('ocrConnection')}><Select value={props.transformerIntegration} onValueChange={props.setTransformerIntegration}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{props.connections.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['name'])}</SelectItem>)}</SelectContent></Select></FieldLabel>}<FieldLabel label={i18n.t('chooseFile')}><Input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.tif,.tiff" onChange={(event) => props.setFile(event.target.files?.[0])} /></FieldLabel></div><DialogFooter><Button variant="outline" onClick={() => props.onOpenChange(false)}>{i18n.t('cancel')}</Button><Button disabled={!props.file || Boolean(props.busy) || needsConnection && !props.transformerIntegration} onClick={props.onUpload}>{props.busy && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}{i18n.t('confirmUpload')}</Button></DialogFooter></DialogContent></Dialog>
}

function statusKind(value: string) { const normalized = value.toLowerCase(); if (['finish', 'completed', 'ready', 'success'].includes(normalized)) return 'ready'; if (['running', 'processing', 'embedding', 'parsing'].includes(normalized)) return 'processing'; if (['failed', 'error', 'cancelled'].includes(normalized)) return 'failed'; return 'waiting' }
function folderName(path: string) { return path.split('/').filter(Boolean).slice(-1)[0] || '—' }
function sourceTypeLabel(value: string, i18n: ReturnType<typeof createI18n>) { return i18n.t(folderTypes.find((folder) => folder.sourceType === value)?.key ?? 'other') }
function formatSize(value: unknown) { const size = typeof value === 'number' ? value : Number(value); if (!Number.isFinite(size) || size <= 0) return '—'; if (size < 1024) return `${size} B`; if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`; return `${(size / 1024 / 1024).toFixed(1)} MB` }
function formatDate(value: string, locale: Locale) { if (!value) return '—'; const date = new Date(value); return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date) }
function readMessage(value: unknown) { if (typeof value === 'string') return value; if (value && typeof value === 'object' && !Array.isArray(value)) { const item = value as Record<string, unknown>; return typeof item['zh_Hans'] === 'string' ? item['zh_Hans'] : typeof item['en_US'] === 'string' ? item['en_US'] : '' } return '' }
const root = document.getElementById('root'); if (!root) throw new Error('Remote view root element is missing'); createRoot(root).render(<App />)
