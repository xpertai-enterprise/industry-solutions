import { EvaluationModelCard, copilotModels } from './EvaluationModelCard'
import { ModuleIdentityIcon } from '../../shared/module-identity-icon'
import { KNOWLEDGE_GOVERNANCE_ICON } from '../../../ui/module-icons'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  Alert02Icon,
  AlertCircleIcon,
  ArrowUpRight03Icon,
  CheckmarkCircle02Icon,
  DatabaseIcon,
  FileCogIcon,
  FolderCogIcon,
  Link02Icon,
  Loading02Icon,
  RefreshCwIcon,
  RotateCcwIcon,
  SparklesIcon,
  Tick02Icon,
  Upload01Icon,
  Wrench01Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  type IconSvgElement,
  Badge, Button, Card, CardContent, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn
} from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from './bridge'
import { createI18n, normalizeLocale, type Locale } from './i18n'
import { RuleAdminPanel } from './RuleAdminPanel'
import { ruleAdminI18n } from './rule-admin-i18n'
import { createGovernanceI18n } from './governance-i18n'
import {
  AppSetupPanel,
  GovernanceUnavailableNotice,
  NotificationsSafetyPanel,
  RoleMatrixPanel,
  SopCatalogPanel
} from './GovernancePanels'
import { parsePlatformGovernance, type PlatformGovernancePayload } from './platform-governance.types'

type SettingsTab = 'knowledge' | 'rules' | 'app_setup' | 'roles' | 'sops' | 'notifications'
type TargetScope = 'customer_shared' | 'case_specific'
type SourceType = 'inquiry_form' | 'technical_agreement' | 'quotation' | 'contract' | 'technical_notice' | 'bom' | 'drawing' | 'datasheet' | 'other'
type Processor = 'default' | 'baidu-paddleocr-vl' | 'baidu-unlimited-ocr'

function App() {
  const [settingsTab, setSettingsTab] = React.useState<SettingsTab>('knowledge')
  const [governance, setGovernance] = React.useState<PlatformGovernancePayload>()
  const [locale, setLocale] = React.useState<Locale>('zh-Hans')
  const [ready, setReady] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState('')
  const [setup, setSetup] = React.useState<JsonObject>()
  const [cases, setCases] = React.useState<JsonObject[]>([])
  const [folders, setFolders] = React.useState<JsonObject[]>([])
  const [connections, setConnections] = React.useState<JsonObject[]>([])
  const [evaluationCopilots, setEvaluationCopilots] = React.useState<JsonObject[]>([])
  const [evaluationCopilotId, setEvaluationCopilotId] = React.useState('')
  const [evaluationModel, setEvaluationModel] = React.useState('')
  const [evaluationConfigured, setEvaluationConfigured] = React.useState(false)
  const [evaluationSource, setEvaluationSource] = React.useState('')
  const [evaluationError, setEvaluationError] = React.useState('')
  const [documents, setDocuments] = React.useState<JsonObject[]>([])
  const [selectedCaseId, setSelectedCaseId] = React.useState('')
  const [moveOpen, setMoveOpen] = React.useState(false)
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [file, setFile] = React.useState<File>()
  const [documentId, setDocumentId] = React.useState('')
  const [targetScope, setTargetScope] = React.useState<TargetScope>('case_specific')
  const [sourceType, setSourceType] = React.useState<SourceType>('other')
  const [processor, setProcessor] = React.useState<Processor>('default')
  const [transformerIntegration, setTransformerIntegration] = React.useState('')
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const i18n = React.useMemo(() => createI18n(locale), [locale])
  const selectedCase = cases.find((item) => stringValue(item['id']) === selectedCaseId)
  const layers = objectArray(setup?.['layers'])
  const connectedCount = layers.filter((layer) => layer['connected'] === true).length
  const activeScopes = cases.filter((item) => stringValue(item['status']) === 'active').length
  const diagnosticDocuments = documents.filter((item) => ['failed', 'error', 'invalid'].includes(stringValue(item['status']).toLowerCase()))

  const loadDocuments = React.useCallback(async (caseId: string, active: boolean) => {
    if (!caseId || !active) { setDocuments([]); return }
    try {
      const [caseResponse, sharedResponse] = await Promise.all([
        remoteBridge.requestData({ page: 1, pageSize: 30, parameters: { table: 'case_documents', caseId } }),
        remoteBridge.requestData({ page: 1, pageSize: 30, parameters: { table: 'customer_shared_documents', caseId } })
      ])
      setDocuments([...objectArray(caseResponse['items']), ...objectArray(sharedResponse['items'])])
    } catch { setDocuments([]) }
  }, [])

  const load = React.useCallback(async () => {
    if (!ready) return
    setLoading(true)
    try {
      const [setupResponse, caseResponse, folderResponse, connectionResponse] = await Promise.all([
        remoteBridge.requestData({ parameters: { table: 'knowledge_setup' } }),
        remoteBridge.requestData({ page: 1, pageSize: 50, parameters: { table: 'case_scopes' } }),
        remoteBridge.requestData({ parameters: { table: 'customer_folders' } }),
        remoteBridge.requestData({ parameters: { table: 'processor_connections' } })
      ])
      const nextCases = objectArray(caseResponse['items'])
      const caseId = selectedCaseId && nextCases.some((item) => stringValue(item['id']) === selectedCaseId) ? selectedCaseId : stringValue(nextCases[0]?.['id'])
      const nextCase = nextCases.find((item) => stringValue(item['id']) === caseId)
      const nextConnections = objectArray(connectionResponse['items'])
      let evaluationItem: JsonObject | undefined
      setEvaluationError('')
      try { evaluationItem = objectValue((await remoteBridge.requestData({ parameters: { table: 'feature_evaluation_model' } }))['item']) } catch (error) { evaluationItem = undefined; setEvaluationError(message(error, i18n.t('operationFailed'))) }
      try {
        const governanceResponse = await remoteBridge.requestData({ parameters: { table: 'platform_governance' } })
        setGovernance(parsePlatformGovernance(governanceResponse['item']))
      } catch {
        setGovernance(undefined)
      }
      const nextCopilots = objectArray(evaluationItem?.['copilots'])
      const evaluationCurrent = objectValue(evaluationItem?.['current'])
      const draft = evaluationDraft(nextCopilots, evaluationCurrent)
      setSetup(objectValue(setupResponse['item'])); setCases(nextCases); setFolders(objectArray(folderResponse['items'])); setConnections(nextConnections); setSelectedCaseId(caseId)
      setEvaluationSource(stringValue(evaluationItem?.['source'])); setEvaluationCopilots(nextCopilots); setEvaluationConfigured(Boolean(evaluationCurrent)); setEvaluationCopilotId(draft.copilotId); setEvaluationModel(draft.model)
      setTransformerIntegration((current) => nextConnections.some((item) => stringValue(item['id']) === current) ? current : stringValue(nextConnections[0]?.['id']))
      await loadDocuments(caseId, stringValue(nextCase?.['status']) === 'active')
    } catch (error) { remoteBridge.notify('error', message(error, i18n.t('operationFailed'))) }
    finally { setLoading(false); remoteBridge.resize() }
  }, [i18n, loadDocuments, ready, selectedCaseId])
  refreshRef.current = load
  React.useEffect(() => { const a = remoteBridge.onInit((init) => { const next = normalizeLocale(init.locale); document.documentElement.lang = next; setLocale(next); setReady(true) }); const b = remoteBridge.onHostEvent(() => void refreshRef.current()); remoteBridge.ready(); return () => { a(); b() } }, [])
  React.useEffect(() => { if (ready) void load() }, [ready])

  const run = async (actionKey: string, input: JsonObject = {}) => {
    setBusy(actionKey)
    try {
      const response = await remoteBridge.executeAction(actionKey, input)
      if (response['success'] !== true) throw new Error(readMessage(response['message']))
      remoteBridge.notify('success', readMessage(response['message']) || i18n.t('operationSucceeded')); await load(); return true
    } catch (error) { remoteBridge.notify('error', message(error, i18n.t('operationFailed'))); return false }
    finally { setBusy('') }
  }
  const openKnowledgebase = async (layer: JsonObject) => {
    const knowledgebaseId = stringValue(layer['knowledgebaseId']); if (!knowledgebaseId) return
    try { await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'knowledgebase.documents', knowledgebaseId }) }
    catch { remoteBridge.notify('error', i18n.t('navigationFailed')) }
  }
  const moveDocument = async () => {
    const revision = numberValue(selectedCase?.['caseRevision']); if (!selectedCaseId || !revision || !documentId.trim()) return
    const ok = await run('move_document_to_scope', { caseId: selectedCaseId, expectedRevision: revision, documentId: documentId.trim(), targetScope, sourceType, changeSummary: `Move KnowledgeDocument ${documentId.trim()} from governance settings`, idempotencyKey: `governance-move:${Date.now()}:${Math.random().toString(36).slice(2, 9)}` })
    if (ok) { setMoveOpen(false); setDocumentId('') }
  }
  const uploadDocument = async () => {
    const revision = numberValue(selectedCase?.['caseRevision']); if (!file || !selectedCaseId || !revision) return
    setBusy('upload_source_document')
    try {
      const response = await remoteBridge.executeFileAction('upload_source_document', file, { caseId: selectedCaseId, expectedRevision: revision, targetScope, sourceType, processor, ...(processor === 'default' ? {} : { transformerIntegration }), changeSummary: `Upload governed ${sourceType} document`, idempotencyKey: `governance-upload:${Date.now()}:${Math.random().toString(36).slice(2, 9)}` })
      if (response['success'] !== true) throw new Error(readMessage(response['message']))
      remoteBridge.notify('success', readMessage(response['message']) || i18n.t('operationSucceeded')); setUploadOpen(false); setFile(undefined); await load()
    } catch (error) { remoteBridge.notify('error', message(error, i18n.t('operationFailed'))) }
    finally { setBusy('') }
  }
  const retryDocument = async (document: JsonObject) => {
    await run('retry_document_processing', { caseId: selectedCaseId, knowledgebaseId: stringValue(document['knowledgebaseId']), documentId: stringValue(document['id']) })
  }

  if (!ready) return <div className="grid min-h-[760px] place-items-center text-sm text-muted-foreground"><Icon icon={Loading02Icon} className="size-5 animate-spin" />{i18n.t('refreshing')}</div>
  const gt = createGovernanceI18n(locale)
  const navItems: Array<{ key: SettingsTab; label: string }> = [
    { key: 'knowledge', label: ruleAdminI18n(locale)('knowledge') },
    { key: 'rules', label: ruleAdminI18n(locale)('title') },
    { key: 'app_setup', label: gt('tabAppSetup') },
    { key: 'roles', label: gt('tabRoles') },
    { key: 'sops', label: gt('tabSops') },
    { key: 'notifications', label: gt('tabNotifications') }
  ]
  const settingsNav = <nav className="flex shrink-0 flex-wrap gap-1.5 border-b px-4 py-2" aria-label={i18n.t('title')}>
    {navItems.map((item) => (
      <Button
        key={item.key}
        size="sm"
        variant={settingsTab === item.key ? 'secondary' : 'ghost'}
        aria-pressed={settingsTab === item.key}
        data-testid={`settings-tab-${item.key}`}
        onClick={() => setSettingsTab(item.key)}
      >
        {item.label}
      </Button>
    ))}
  </nav>
  if (settingsTab === 'rules') return <main className="application-management-shell flex min-w-0 flex-col overflow-x-hidden" data-testid="bom-lifecycle-application-management">{settingsNav}<RuleAdminPanel locale={locale} /></main>
  if (settingsTab === 'app_setup' || settingsTab === 'roles' || settingsTab === 'sops' || settingsTab === 'notifications') {
    return (
      <main className="application-management-shell flex min-w-0 flex-col overflow-x-hidden" data-testid="bom-lifecycle-application-management">
        {settingsNav}
        {!governance ? (
          <GovernanceUnavailableNotice locale={locale} onRetry={() => void load()} />
        ) : settingsTab === 'app_setup' ? (
          <AppSetupPanel data={governance} locale={locale} />
        ) : settingsTab === 'roles' ? (
          <RoleMatrixPanel data={governance} locale={locale} />
        ) : settingsTab === 'sops' ? (
          <SopCatalogPanel data={governance} locale={locale} />
        ) : (
          <NotificationsSafetyPanel data={governance} locale={locale} />
        )}
      </main>
    )
  }
  return <main className="application-management-shell flex min-w-0 flex-col overflow-x-hidden" data-testid="bom-lifecycle-application-management">
    {settingsNav}
    <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
      <div className="flex items-center gap-3"><ModuleIdentityIcon icon={KNOWLEDGE_GOVERNANCE_ICON} className="size-9 shrink-0" /><div><div className="flex items-center gap-2"><h1 className="text-lg font-semibold tracking-tight">{i18n.t('title')}</h1><Badge variant="outline" className="text-[10px] font-normal">{i18n.t('adminOnly')}</Badge></div><p className="text-xs text-muted-foreground">{i18n.t('subtitle')}</p></div></div>
      <div className="flex gap-2"><Button size="sm" variant="outline" disabled={loading} onClick={() => void load()}><Icon icon={RefreshCwIcon} className={cn('size-3.5', loading && 'animate-spin')} />{i18n.t('refresh')}</Button><Button size="sm" variant="outline" disabled={stringValue(selectedCase?.['status']) !== 'active'} onClick={() => setUploadOpen(true)}><Icon icon={Upload01Icon} className="size-3.5" />{i18n.t('upload')}</Button><Button size="sm" disabled={busy === 'initialize_four_layers'} onClick={() => void run('initialize_four_layers')}><Icon icon={SparklesIcon} className="size-3.5" />{i18n.t('initialize')}</Button></div>
    </header>
    <div className="governance-body flex-1 p-3">
      <section className="overflow-hidden rounded-lg border bg-background">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3"><div><h2 className="text-sm font-semibold">{i18n.t('layers')}</h2><p className="mt-1 text-xs text-muted-foreground">{i18n.t('fourLayerHint')}</p></div><div className="flex items-center gap-4 text-xs"><Summary value={`${connectedCount}/4`} label={i18n.t('connection')} ok={connectedCount === 4} /><Summary value={layers.reduce((sum, item) => sum + numberValue(item['documentNum']), 0)} label={i18n.t('documentsUnit')} /><Summary value={layers.reduce((sum, item) => sum + numberValue(item['chunkNum']), 0)} label={i18n.t('chunksUnit')} /></div></div>
        <Table><TableHeader><TableRow><TableHead>{i18n.t('knowledgebase')}</TableHead><TableHead>{i18n.t('connection')}</TableHead><TableHead>{i18n.t('documentsUnit')}</TableHead><TableHead>{i18n.t('chunksUnit')}</TableHead><TableHead>{i18n.t('processor')}</TableHead><TableHead className="w-24 text-right">{i18n.t('action')}</TableHead></TableRow></TableHeader><TableBody>{layers.map((layer) => <TableRow key={stringValue(layer['key'])}><TableCell><div className="flex items-center gap-2"><div className="grid size-7 place-items-center rounded border"><Icon icon={DatabaseIcon} className="size-3.5" /></div><div><p className="text-xs font-medium">{stringValue(layer['name'])}</p><p className="font-mono text-[10px] text-muted-foreground">{stringValue(layer['key']).toUpperCase()} KB</p></div></div></TableCell><TableCell><Badge variant="outline" className="gap-1 text-[10px] font-normal">{layer['connected'] === true ? <Icon icon={Tick02Icon} className="size-3 text-emerald-600" /> : <Icon icon={AlertCircleIcon} className="size-3 text-destructive" />}{layer['connected'] === true ? i18n.t('connected') : i18n.t('notConnected')}</Badge></TableCell><TableCell className="text-xs tabular-nums">{numberValue(layer['documentNum'])}</TableCell><TableCell className="text-xs tabular-nums">{numberValue(layer['chunkNum'])}</TableCell><TableCell className="text-xs text-muted-foreground">{i18n.t('native')}</TableCell><TableCell className="text-right"><Button size="sm" variant="ghost" className="h-7 text-xs" disabled={!stringValue(layer['knowledgebaseId'])} onClick={() => void openKnowledgebase(layer)}>{i18n.t('open')}<Icon icon={ArrowUpRight03Icon} className="size-3" /></Button></TableCell></TableRow>)}</TableBody></Table>
      </section>
      <EvaluationModelCard i18n={i18n} copilots={evaluationCopilots} copilotId={evaluationCopilotId} model={evaluationModel} configured={evaluationConfigured} source={evaluationSource} error={evaluationError} busy={busy === 'save_feature_evaluation_model'} onCopilotChange={(value) => { const selected = evaluationCopilots.find((item) => stringValue(item['id']) === value); setEvaluationCopilotId(value); setEvaluationModel(stringValue(selected?.['defaultModel']) || copilotModels(selected)[0] || '') }} onModelChange={setEvaluationModel} onSave={() => void run('save_feature_evaluation_model', { copilotId: evaluationCopilotId, model: evaluationModel.trim() })} />

      <div className="governance-bottom-grid mt-3">
        <Card className="shadow-none"><CardContent className="p-0"><PanelHeader icon={FolderCogIcon} title={i18n.t('directorySettings')} subtitle={i18n.t('scopeHint')} />
          <div className="space-y-3 p-4"><Select value={selectedCaseId} onValueChange={(value) => { setSelectedCaseId(value); const item = cases.find((candidate) => stringValue(candidate['id']) === value); void loadDocuments(value, stringValue(item?.['status']) === 'active') }}><SelectTrigger className="h-8"><SelectValue placeholder={i18n.t('chooseCase')} /></SelectTrigger><SelectContent>{cases.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['caseNo'])} · {stringValue(item['customerCode'])}</SelectItem>)}</SelectContent></Select>
            {selectedCase ? <div className="rounded-md border bg-muted/20 p-3"><div className="flex items-center justify-between"><div><p className="text-xs font-semibold">{stringValue(selectedCase['caseNo'])}</p><p className="mt-1 text-[11px] text-muted-foreground">{stringValue(selectedCase['customerCode'])}</p></div><ScopeStatus status={stringValue(selectedCase['status'])} i18n={i18n} /></div><dl className="mt-3 grid gap-2 text-[11px]"><PathRow label={i18n.t('sharedDocuments')} value={`customers/${stringValue(selectedCase['customerCode'])}/shared`} /><PathRow label={i18n.t('caseDocuments')} value={`customers/${stringValue(selectedCase['customerCode'])}/cases/${stringValue(selectedCase['caseNo'])}`} /></dl>{objectArray(selectedCase['validationIssues']).length > 0 && <div className="mt-3 space-y-1 border-t pt-2">{objectArray(selectedCase['validationIssues']).map((issue, index) => <p key={`${stringValue(issue['code'])}:${index}`} className="flex gap-1.5 text-[11px] text-destructive"><Icon icon={AlertCircleIcon} className="mt-0.5 size-3 shrink-0" />{stringValue(issue['message']) || stringValue(issue['code'])}</p>)}</div>}</div> : <div className="rounded-md border border-dashed p-5 text-center text-xs text-muted-foreground">{i18n.t('empty')}</div>}
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={!selectedCaseId || busy === 'ensure_case_scope'} onClick={() => void run('ensure_case_scope', { caseId: selectedCaseId })}><Icon icon={FolderCogIcon} className="size-3.5" />{i18n.t('initializeCase')}</Button><Button size="sm" variant="outline" disabled={!selectedCaseId || busy === 'validate_case_scope'} onClick={() => void run('validate_case_scope', { caseId: selectedCaseId })}><Icon icon={CheckmarkCircle02Icon} className="size-3.5" />{i18n.t('validate')}</Button><Button size="sm" variant="ghost" disabled={!selectedCaseId} onClick={() => setMoveOpen(true)}>{i18n.t('move')}</Button></div>
            <p className="text-[11px] text-muted-foreground">{new Set(folders.map((item) => stringValue(item['customerCode']))).size} {i18n.t('customer')} · {activeScopes}/{cases.length} {i18n.t('active')} · {folders.length} {i18n.t('folderMappings')}</p>
          </div></CardContent></Card>

        <Card className="shadow-none"><CardContent className="p-0"><PanelHeader icon={Link02Icon} title={i18n.t('processorSettings')} subtitle={i18n.t('defaultParserHint')} /><div className="space-y-3 p-4"><ProcessorRow name={i18n.t('native')} detail="Xpert KnowledgeDocument" status={i18n.t('ready')} /><div className="border-t pt-3"><p className="mb-2 text-[11px] font-medium text-muted-foreground">Baidu OCR</p>{connections.length ? <div className="space-y-2">{connections.map((item) => <ProcessorRow key={stringValue(item['id'])} name={stringValue(item['name'])} detail={stringValue(item['provider']) || 'Transformer integration'} status={i18n.t('configured')} />)}</div> : <div className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">{i18n.t('ocrConnectionRequired')}</div>}</div></div></CardContent></Card>

        <Card className="diagnostic-panel shadow-none"><CardContent className="p-0"><PanelHeader icon={Wrench01Icon} title={i18n.t('diagnostics')} subtitle={i18n.t('diagnosticHint')} /><div className="p-4">{diagnosticDocuments.length ? <div className="space-y-2">{diagnosticDocuments.map((document) => <div key={stringValue(document['id'])} className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2.5"><Icon icon={Alert02Icon} className="mt-0.5 size-3.5 shrink-0 text-destructive" /><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{stringValue(document['name'])}</p><p className="mt-1 text-[11px] text-muted-foreground">{stringValue(document['processMessage']) || stringValue(document['status'])}</p></div><Button size="sm" variant="ghost" className="h-7 shrink-0 text-xs" disabled={Boolean(busy)} onClick={() => void retryDocument(document)}><Icon icon={RotateCcwIcon} className="size-3" />{i18n.t('retry')}</Button></div>)}</div> : <div className="flex items-start gap-2 rounded-md border border-dashed p-3"><Icon icon={CheckmarkCircle02Icon} className="mt-0.5 size-4 text-emerald-600" /><p className="text-xs text-muted-foreground">{i18n.t('noIssues')}</p></div>}
          <div className="mt-4 border-t pt-3"><p className="mb-2 text-[11px] font-medium text-muted-foreground">{i18n.t('recentTasks')}</p><div className="space-y-1">{documents.slice(0, 4).map((document) => <div key={stringValue(document['id'])} className="flex items-center justify-between gap-3 py-1.5 text-xs"><div className="flex min-w-0 items-center gap-2"><Icon icon={FileCogIcon} className="size-3.5 shrink-0 text-muted-foreground" /><span className="truncate">{stringValue(document['name'])}</span></div><TaskStatus status={stringValue(document['status'])} progress={numberValue(document['progress'])} /></div>)}</div></div>
        </div></CardContent></Card>
      </div>
    </div>
    <Dialog open={moveOpen} onOpenChange={setMoveOpen}><DialogContent><DialogHeader><DialogTitle>{i18n.t('move')}</DialogTitle><DialogDescription>{i18n.t('scopeHint')}</DialogDescription></DialogHeader><div className="grid gap-4"><Field label={i18n.t('file')}><Select value={documentId} onValueChange={setDocumentId}><SelectTrigger><SelectValue placeholder={i18n.t('chooseDocument')} /></SelectTrigger><SelectContent>{documents.map((document) => <SelectItem key={stringValue(document['id'])} value={stringValue(document['id'])}>{stringValue(document['name'])}</SelectItem>)}</SelectContent></Select></Field><SourceFields i18n={i18n} targetScope={targetScope} setTargetScope={setTargetScope} sourceType={sourceType} setSourceType={setSourceType} /></div><DialogFooter><Button variant="outline" onClick={() => setMoveOpen(false)}>{i18n.t('cancel')}</Button><Button disabled={!documentId.trim() || Boolean(busy)} onClick={() => void moveDocument()}>{i18n.t('confirmMove')}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={uploadOpen} onOpenChange={setUploadOpen}><DialogContent><DialogHeader><DialogTitle>{i18n.t('upload')}</DialogTitle><DialogDescription>{i18n.t('documentHint')}</DialogDescription></DialogHeader><div className="grid gap-4"><SourceFields i18n={i18n} targetScope={targetScope} setTargetScope={setTargetScope} sourceType={sourceType} setSourceType={setSourceType} /><Field label={i18n.t('processor')}><Select value={processor} onValueChange={(value) => setProcessor(value as Processor)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="default">{i18n.t('native')}</SelectItem><SelectItem value="baidu-paddleocr-vl">{i18n.t('paddle')}</SelectItem><SelectItem value="baidu-unlimited-ocr">{i18n.t('unlimited')}</SelectItem></SelectContent></Select></Field>{processor !== 'default' && <Field label={i18n.t('ocrConnection')}><Select value={transformerIntegration} onValueChange={setTransformerIntegration}><SelectTrigger><SelectValue placeholder={i18n.t('chooseOcrConnection')} /></SelectTrigger><SelectContent>{connections.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['name'])}</SelectItem>)}</SelectContent></Select></Field>}<Field label={i18n.t('file')}><Input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.tif,.tiff" onChange={(event) => setFile(event.target.files?.[0])} /></Field></div><DialogFooter><Button variant="outline" onClick={() => setUploadOpen(false)}>{i18n.t('cancel')}</Button><Button disabled={!file || Boolean(busy) || processor !== 'default' && !transformerIntegration} onClick={() => void uploadDocument()}>{busy === 'upload_source_document' && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}{i18n.t('confirmUpload')}</Button></DialogFooter></DialogContent></Dialog>
  </main>
}

function Summary({ value, label, ok = false }: { value: string | number; label: string; ok?: boolean }) { return <div className="flex items-center gap-1.5"><span className="font-semibold tabular-nums">{value}</span><span className="text-muted-foreground">{label}</span>{ok && <Icon icon={Tick02Icon} className="size-3 text-emerald-600" />}</div> }
function evaluationDraft(copilots: JsonObject[], current: JsonObject | undefined) {
  const selected = copilots.find((item) => stringValue(item['id']) === stringValue(current?.['copilotId'])) ?? copilots[0]
  const models = copilotModels(selected)
  const currentModel = stringValue(current?.['model'])
  return { copilotId: stringValue(current?.['copilotId']) || stringValue(selected?.['id']), model: currentModel || stringValue(selected?.['defaultModel']) || models[0] || '' }
}
function PanelHeader({ icon, title, subtitle }: { icon: IconSvgElement; title: string; subtitle: string }) { return <div className="border-b px-4 py-3"><div className="flex items-center gap-2"><Icon icon={icon} className="size-4" /><h2 className="text-sm font-semibold">{title}</h2></div><p className="mt-1 text-[11px] leading-4 text-muted-foreground">{subtitle}</p></div> }
function PathRow({ label, value }: { label: string; value: string }) { return <div><dt className="text-muted-foreground">{label}</dt><dd className="mt-0.5 truncate font-mono">{value}</dd></div> }
function ProcessorRow({ name, detail, status }: { name: string; detail: string; status: string }) { return <div className="flex items-center justify-between gap-2 rounded-md border p-2.5"><div className="min-w-0"><p className="truncate text-xs font-medium">{name}</p><p className="mt-0.5 truncate text-[10px] text-muted-foreground">{detail}</p></div><Badge variant="outline" className="gap-1 text-[10px] font-normal"><Icon icon={Tick02Icon} className="size-3 text-emerald-600" />{status}</Badge></div> }
function ScopeStatus({ status, i18n }: { status: string; i18n: ReturnType<typeof createI18n> }) { if (status === 'active') return <Badge variant="outline" className="gap-1 text-[10px]"><Icon icon={Tick02Icon} className="size-3 text-emerald-600" />{i18n.t('active')}</Badge>; if (status === 'invalid') return <Badge variant="destructive" className="text-[10px]">{i18n.t('invalid')}</Badge>; return <Badge variant="outline" className="text-[10px]">{i18n.t('notInitialized')}</Badge> }
function TaskStatus({ status, progress }: { status: string; progress: number }) { const normalized = status.toLowerCase(); if (['finish', 'ready', 'completed'].includes(normalized)) return <Icon icon={Tick02Icon} className="size-3.5 text-emerald-600" />; if (['failed', 'error'].includes(normalized)) return <Icon icon={AlertCircleIcon} className="size-3.5 text-destructive" />; return <span className="text-[10px] tabular-nums text-muted-foreground">{progress}%</span> }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="grid gap-1.5"><span className="text-sm font-medium">{label}</span>{children}</label> }
function SourceFields({ i18n, targetScope, setTargetScope, sourceType, setSourceType }: { i18n: ReturnType<typeof createI18n>; targetScope: TargetScope; setTargetScope: (value: TargetScope) => void; sourceType: SourceType; setSourceType: (value: SourceType) => void }) { return <><Field label={i18n.t('targetScope')}><Select value={targetScope} onValueChange={(value) => setTargetScope(value as TargetScope)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="customer_shared">{i18n.t('customerShared')}</SelectItem><SelectItem value="case_specific">{i18n.t('caseSpecific')}</SelectItem></SelectContent></Select></Field><Field label={i18n.t('sourceType')}><Select value={sourceType} onValueChange={(value) => setSourceType(value as SourceType)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="inquiry_form">{i18n.t('inquiry')}</SelectItem><SelectItem value="technical_agreement">{i18n.t('agreement')}</SelectItem><SelectItem value="quotation">{i18n.t('quotation')}</SelectItem><SelectItem value="contract">{i18n.t('contract')}</SelectItem><SelectItem value="technical_notice">{i18n.t('technicalNotice')}</SelectItem><SelectItem value="bom">{i18n.t('bom')}</SelectItem><SelectItem value="drawing">{i18n.t('drawing')}</SelectItem><SelectItem value="datasheet">{i18n.t('datasheet')}</SelectItem><SelectItem value="other">{i18n.t('other')}</SelectItem></SelectContent></Select></Field></> }
function readMessage(value: unknown) { if (typeof value === 'string') return value; if (value && typeof value === 'object' && !Array.isArray(value)) { const record = value as Record<string, unknown>; return typeof record['zh_Hans'] === 'string' ? record['zh_Hans'] : typeof record['en_US'] === 'string' ? record['en_US'] : '' } return '' }
function message(error: unknown, fallback: string) { return error instanceof Error && error.message ? error.message : fallback }
const root = document.getElementById('root'); if (!root) throw new Error('Remote view root element is missing'); createRoot(root).render(<App />)
