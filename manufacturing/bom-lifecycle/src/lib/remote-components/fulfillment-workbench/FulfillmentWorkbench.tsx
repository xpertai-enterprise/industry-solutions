import { PipelineReturnButton } from '../shared/PipelineReturnButton'
import { pipelineReturnParameters } from '../shared/pipeline-return'
import { ModuleIdentityIcon } from '../shared/module-identity-icon'
import { CONTRACT_PACKAGE_ICON, PRODUCTION_RELEASE_ICON } from '../../ui/module-icons'
import * as React from 'react'
import { StudioSplitPane as ResizableWorkbenchSplit } from '../studio/StudioSplitPane'
import {
  ClipboardCheckIcon,
  FileCheckIcon,
  FileTextIcon,
  Loading02Icon,
  RefreshCwIcon,
  SendIcon,
  ShieldAlertIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
  Tabs, TabsContent, TabsList, TabsTrigger, Textarea
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../bom-lifecycle-flow/src/bridge'
import { createFulfillmentI18n, normalizeFulfillmentLocale, type FulfillmentLocale } from './i18n'
import { WordDocumentPreview, type PreviewDocument } from './WordDocumentPreview'

export type FulfillmentKind = 'contract' | 'production'

const CONFIG = {
  contract: { title: '合同包工作台', subtitle: '从锁定报价、需求基线和技术 BOM 形成受控合同正文与技术附件。', artifact: 'contract', prefix: 'CT' },
  production: { title: '报产工作台', subtitle: '从已签合同和锁定技术 BOM 形成报产发布包，并登记 ERP/MES 回执。', artifact: 'production', prefix: 'PR' }
} as const

type ContractTemplateOption = { code: string; name: string; file: string; description: string }
const DEFAULT_CONTRACT_TEMPLATE: ContractTemplateOption = {
  code: 'STANDARD_MOTOR_SALES_V1',
  name: '标准汽车电动机销售合同 v1',
  file: '标准汽车电动机销售合同_v1.xlsx',
  description: '适用于未配置专属条款的通用汽车电动机销售合同。'
}
const CONTRACT_DEFAULT = { templateCode: DEFAULT_CONTRACT_TEMPLATE.code, templateName: DEFAULT_CONTRACT_TEMPLATE.name, templateFile: DEFAULT_CONTRACT_TEMPLATE.file, comparisonContract: '', sellerName: '', buyerName: '', contractNo: '', buyerContractNo: '', projectName: '', endUser: '', signingPlace: '', signingDate: '', deliveryTerms: '', paymentTerms: '', qualityTerms: '', acceptanceTerms: '', warrantyTerms: '', disputeTerms: '', sellerAddress: '', sellerRepresentative: '', sellerBank: '', sellerBankAccount: '', sellerTaxNo: '', sellerPhone: '', sellerEmail: '', buyerAddress: '', buyerRepresentative: '', buyerBank: '', buyerBankAccount: '', buyerTaxNo: '', buyerPhone: '', buyerEmail: '' }
const PRODUCTION_DEFAULT = { productionNo: '', customerName: '', projectLocation: '', requiredDeliveryDate: '', preparedBy: '', reviewedBy: '', approvedBy: '', generalConditions: '按已签合同、锁定需求基线和技术 BOM 组织生产。\n材料、工艺、检验及随机文件满足合同附件和适用标准。', specialConditions: '', attachments: '产品合格证\n出厂试验报告\n外形及安装图\n装箱清单' }
type ContractDraft = typeof CONTRACT_DEFAULT
type ProductionDraft = typeof PRODUCTION_DEFAULT
type HydratedDrafts = { contract: ContractDraft; production: ProductionDraft }
type DraftSaveState = 'local' | 'dirty' | 'saving' | 'saved' | 'error'

export function FulfillmentWorkbench({ kind }: { kind: FulfillmentKind }) {
  const config = CONFIG[kind]
  const [ready, setReady] = React.useState(false)
  const [entryVersion, setEntryVersion] = React.useState(0)
  const [locale, setLocale] = React.useState<FulfillmentLocale>('zh-Hans')
  const [busy, setBusy] = React.useState('')
  const [readOnly, setReadOnly] = React.useState(false)
  const [cases, setCases] = React.useState<JsonObject[]>([])
  const [caseId, setCaseId] = React.useState('')
  const [data, setData] = React.useState<JsonObject>()
  const [contractDraft, setContractDraft] = React.useState(CONTRACT_DEFAULT)
  const [productionDraft, setProductionDraft] = React.useState(PRODUCTION_DEFAULT)
  const [receiptOpen, setReceiptOpen] = React.useState(false)
  const [externalId, setExternalId] = React.useState('')
  const [draftVersion, setDraftVersion] = React.useState(0)
  const [persistedDraftVersion, setPersistedDraftVersion] = React.useState(0)
  const [previewRefreshVersion, setPreviewRefreshVersion] = React.useState(0)
  const [draftSaveState, setDraftSaveState] = React.useState<DraftSaveState>('local')
  const [draftSaveError, setDraftSaveError] = React.useState('')
  const initialSelectionRef = React.useRef('')
  const readSequence = React.useRef(0)
  const loadSequence = React.useRef(0)
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const currentDraftSnapshotRef = React.useRef('')
  const persistedDraftSnapshotRef = React.useRef('')
  const draftSaveQueueRef = React.useRef<Promise<void>>(Promise.resolve())
  const i18n = React.useMemo(() => createFulfillmentI18n(locale), [locale])

  const loadWorkbench = React.useCallback(async (selectedCaseId: string) => {
    const sequence = ++readSequence.current
    setData(undefined)
    if (!selectedCaseId) return
    const response = await remoteBridge.requestData({ parameters: { table: 'workbench', caseId: selectedCaseId }, page: 1, pageSize: 200 })
    if (sequence !== readSequence.current) return
    const item = objectValue(response['item']); setData(item)
    if (objectValue(response['meta'])?.['readOnly'] === true) setReadOnly(true)
    const currentCase = objectValue(item?.['case'])
    if (currentCase) setCases(items => items.some(candidate => candidate['id'] === currentCase['id']) ? items : [currentCase, ...items])
    const drafts = hydrateDrafts(item)
    setContractDraft(drafts.contract)
    setProductionDraft(drafts.production)
    const snapshot = serializeDraft(kind, drafts.contract, drafts.production)
    currentDraftSnapshotRef.current = snapshot
    persistedDraftSnapshotRef.current = snapshot
    setDraftVersion(0)
    setPersistedDraftVersion(0)
    setPreviewRefreshVersion(0)
    const loadedArtifact = objectValue(item?.[CONFIG[kind].artifact])
    setDraftSaveState(loadedArtifact && artifactEditable(loadedArtifact) ? 'saved' : 'local')
    setDraftSaveError('')
    remoteBridge.resize()
  }, [kind])
  const load = React.useCallback(async () => {
    const sequence = ++loadSequence.current
    setBusy('load')
    try {
      const response = await remoteBridge.requestData({ parameters: { table: 'cases' }, page: 1, pageSize: 100 })
      if (sequence !== loadSequence.current) return
      const nextCases = objectArray(response['items']); setCases(nextCases)
      if (objectValue(response['meta'])?.['readOnly'] === true) setReadOnly(true)
      const requested = initialSelectionRef.current; initialSelectionRef.current = ''
      const next = requested || caseId || stringValue(nextCases[0]?.['id'])
      setCaseId(next); await loadWorkbench(next)
    } catch (error) { remoteBridge.notify('error', message(error)) } finally { setBusy(''); remoteBridge.resize() }
  }, [caseId, loadWorkbench])
  refreshRef.current = load
  React.useEffect(() => { const offInit = remoteBridge.onInit((init) => { const nextLocale = normalizeFulfillmentLocale(init.locale); document.documentElement.lang = nextLocale; setLocale(nextLocale); initialSelectionRef.current = stringValue(init.initialQuery['selectionId']) || stringValue(objectValue(init.initialQuery['parameters'])?.['caseId']); readSequence.current++; loadSequence.current++; setData(undefined); setReady(true); setEntryVersion(value => value + 1) }); const offHost = remoteBridge.onHostEvent(() => void refreshRef.current()); remoteBridge.ready(); return () => { offInit(); offHost() } }, [])
  React.useEffect(() => { if (ready) void refreshRef.current() }, [ready, entryVersion])

  const act = async (key: string, input: JsonObject) => {
    setBusy(key)
    try { const response = await remoteBridge.executeAction(key, input); if (response['success'] !== true) throw new Error(stringValue(response['message']) || '操作失败'); remoteBridge.notify('success', stringValue(response['message'])); await loadWorkbench(caseId); return response }
    catch (error) { remoteBridge.notify('error', message(error)); return undefined } finally { setBusy('') }
  }
  const caseData = objectValue(data?.['case'])
  const quotation = objectValue(data?.['quotation'])
  const technicalBom = objectValue(data?.['technicalBom'])
  const artifact = objectValue(data?.[config.artifact])
  const gates = objectValue(data?.['gates'])
  const mutation = (summary: string) => ({ caseId, expectedRevision: numberValue(caseData?.['revision']), changeSummary: summary, idempotencyKey: uniqueKey(`${config.prefix}-${summary}`) })
  const prepare = () => {
    if (kind === 'contract') return act('prepare_contract', { ...mutation('生成合同包受控版本'), quotationId: stringValue(quotation?.['id']), contractSnapshot: { ...contractDraft, projectName: stringValue(caseData?.['title']) } })
    return act('prepare_production', { ...mutation('生成报产单'), contractId: stringValue(objectValue(data?.['contract'])?.['id']), technicalBomId: stringValue(technicalBom?.['id']), releaseSnapshot: { ...productionDraft, generalConditions: splitLines(productionDraft.generalConditions), specialConditions: splitLines(productionDraft.specialConditions), attachments: splitLines(productionDraft.attachments) } })
  }
  const confirmReceipt = async () => {
    setReceiptOpen(false)
    if (kind === 'contract') await act('confirm_contract_signed', { ...mutation('人工登记合同签署回执'), contractId: stringValue(artifact?.['id']), externalContractId: externalId, signedAt: new Date().toISOString() })
    else await act('confirm_production_accepted', { ...mutation('人工登记 ERP/MES 报产回执'), productionReleaseId: stringValue(artifact?.['id']), externalProductionId: externalId })
    setExternalId('')
  }
  const updateContractDraft = React.useCallback((value: typeof CONTRACT_DEFAULT) => { setContractDraft(value); setDraftVersion((current) => current + 1) }, [])
  const updateProductionDraft = React.useCallback((value: typeof PRODUCTION_DEFAULT) => { setProductionDraft(value); setDraftVersion((current) => current + 1) }, [])
  const requestPreviewDocument = React.useCallback(async (): Promise<PreviewDocument> => {
    if (!caseId) throw new Error('preview_case_missing')
    const response = await remoteBridge.executeAction('export_document', { caseId })
    if (response['success'] !== true) throw new Error(stringValue(response['message']) || 'preview_generation_failed')
    const descriptor = objectValue(objectValue(response['data'])?.['file'])
    const fileKey = stringValue(descriptor?.['fileKey']) || stringValue(descriptor?.['id'])
    if (!fileKey) throw new Error('preview_file_missing')
    const grant = await remoteBridge.requestFileAccess(fileKey, `${kind}-docx-preview`, 'preview')
    const url = stringValue(grant['url'])
    if (!url) throw new Error('preview_url_missing')
    const fileResponse = await fetch(url, { credentials: 'include' })
    if (!fileResponse.ok) throw new Error(`preview_fetch_failed_${fileResponse.status}`)
    return { blob: await fileResponse.blob(), fileName: stringValue(grant['fileName']) || stringValue(descriptor?.['name']) || `${config.title}.docx` }
  }, [caseId, config.title, kind])
  const artifactKey = artifact && stringValue(artifact['id']) ? `${caseId}:${stringValue(artifact['id'])}:R${numberValue(artifact['revision'])}:${artifactStatus(artifact)}` : ''
  const editable = !readOnly && (!artifact || artifactEditable(artifact))
  const saveMessage = artifact && !editable
    ? i18n.t(kind === 'production' && artifactStatus(artifact) === 'submitted' ? 'artifact.autosave.dispatched' : 'artifact.autosave.locked')
    : i18n.t(draftSaveState === 'local' ? 'artifact.autosave.local' : draftSaveState === 'dirty' ? 'artifact.autosave.dirty' : draftSaveState === 'saving' ? 'artifact.autosave.saving' : draftSaveState === 'saved' ? 'artifact.autosave.saved' : 'artifact.autosave.error')

  React.useEffect(() => {
    const artifactId = stringValue(artifact?.['id'])
    const snapshot = serializeDraft(kind, contractDraft, productionDraft)
    currentDraftSnapshotRef.current = snapshot
    if (readOnly || !artifactId || !artifactEditable(artifact)) {
      setDraftSaveState('local')
      return
    }
    if (snapshot === persistedDraftSnapshotRef.current) {
      setDraftSaveState('saved')
      return
    }
    setDraftSaveState('dirty')
    setDraftSaveError('')
    const savedVersion = draftVersion
    const timer = window.setTimeout(() => {
      draftSaveQueueRef.current = draftSaveQueueRef.current.catch(() => undefined).then(async () => {
        setDraftSaveState('saving')
        const response = await executeDraftSave(kind, caseId, artifactId, contractDraft, productionDraft)
        if (response['success'] !== true) throw new Error(stringValue(response['message']) || 'artifact_autosave_failed')
        persistedDraftSnapshotRef.current = snapshot
        setPersistedDraftVersion(savedVersion)
        setPreviewRefreshVersion((current) => current + 1)
        setDraftSaveState(currentDraftSnapshotRef.current === snapshot ? 'saved' : 'dirty')
      }).catch((error) => {
        setDraftSaveError(message(error))
        setDraftSaveState('error')
      })
    }, 700)
    return () => window.clearTimeout(timer)
  }, [artifact, caseId, contractDraft, draftVersion, kind, productionDraft, readOnly])

  if (!ready) return <div className="grid min-h-[760px] place-items-center bg-background text-muted-foreground"><Icon icon={Loading02Icon} className="size-6 animate-spin"/></div>
  return <main className="min-h-screen bg-background text-foreground" data-testid={`${kind}-workbench-view`}>
    <header className="grid items-center gap-4 border-b px-5 py-3 lg:grid-cols-[minmax(320px,1fr)_minmax(560px,auto)]">{pipelineReturnParameters(caseId)['pipelineProjectId'] && <PipelineReturnButton caseId={caseId} locale={locale} />}
      <div className="flex min-w-0 gap-3"><ModuleIdentityIcon icon={kind === 'contract' ? CONTRACT_PACKAGE_ICON : PRODUCTION_RELEASE_ICON} className="size-11 shrink-0" /><div className="min-w-0"><h1 className="truncate text-2xl font-semibold">{config.title}</h1><p className="mt-1 truncate text-sm text-muted-foreground">{config.subtitle}</p></div></div>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
        <Select disabled={!!pipelineReturnParameters(caseId)['pipelineProjectId']} value={caseId} onValueChange={(value) => { setCaseId(value); void loadWorkbench(value) }}><SelectTrigger className="min-w-[280px] flex-1 lg:max-w-[520px]"><SelectValue placeholder="选择 BOM Case"/></SelectTrigger><SelectContent>{cases.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['caseNo'])} · {stringValue(item['title'])}</SelectItem>)}</SelectContent></Select>
        <Badge variant="outline" className="h-9 shrink-0 px-3">Case R{numberValue(caseData?.['revision']) || 0}</Badge>
        <Badge variant={artifactStatus(artifact) === 'locked' || artifactStatus(artifact) === 'signed' || artifactStatus(artifact) === 'accepted' ? 'default' : 'outline'} className="h-9 shrink-0 px-3">{artifactStatus(artifact) || '尚未创建'}</Badge>
        {readOnly && <Badge variant="outline" className="h-9 shrink-0 px-3" data-testid="fulfillment-readonly-badge">只读模式</Badge>}
        <Button variant="outline" disabled={Boolean(busy)} onClick={() => void load()}><Icon icon={RefreshCwIcon} className="size-4" aria-hidden="true"/>刷新</Button>
      </div>
    </header>
    {!caseId ? <Empty/> : <div className="p-4 md:px-5 md:py-4">
      <ResizableWorkbenchSplit ariaLabel={i18n.t('layout.resizePreview')} resetTitle={i18n.t('layout.resetPreviewWidth')} left={<section className="fulfillment-split-left min-w-0">{!readOnly && <div className="mb-2 flex justify-end"><ArtifactSaveStatus editable={editable} state={draftSaveState} message={saveMessage} error={draftSaveError}/></div>}{kind === 'contract' ? <ContractPanel data={data} draft={contractDraft} editable={editable} onChange={updateContractDraft}/> : <ProductionPanel data={data} draft={productionDraft} editable={editable} onChange={updateProductionDraft}/>}</section>} right={readOnly ? <ReadOnlySummaryPanel kind={kind} data={data} contractDraft={contractDraft} productionDraft={productionDraft}/> : <WordDocumentPreview artifactExists={Boolean(artifactKey)} documentKey={artifactKey} draftVersion={draftVersion} sourceVersion={persistedDraftVersion} refreshVersion={previewRefreshVersion} locale={locale} requestDocument={requestPreviewDocument}/>}/>
      <div className="sticky bottom-0 z-20 mt-4 flex flex-wrap items-center justify-between gap-3 border-t bg-background/95 py-3 backdrop-blur" data-testid="fulfillment-bottom-bar"><div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2"><GateMetrics kind={kind} data={data}/><span className="hidden items-center text-xs text-muted-foreground 2xl:inline-flex"><Icon icon={ShieldAlertIcon} className="mr-1.5 size-3.5" aria-hidden="true"/>Agent 建议须经人工门禁确认</span></div>{!readOnly && <div className="flex gap-2"><Button disabled={!prepareAllowed(kind, gates) || Boolean(busy)} onClick={() => void prepare()}><Icon icon={FileCheckIcon} className="size-4" aria-hidden="true"/>{artifact ? '新建受控修订' : '生成受控版本'}</Button><Button variant="outline" disabled={!receiptAllowed(kind, gates) || draftSaveState !== 'saved' || Boolean(busy)} onClick={() => setReceiptOpen(true)}><Icon icon={SendIcon} className="size-4" aria-hidden="true"/>{kind === 'contract' ? '登记签署回执' : '登记 ERP/MES 回执'}</Button></div>}</div>
    </div>}
    <ReceiptDialog open={receiptOpen} kind={kind} value={externalId} onValue={setExternalId} onOpen={setReceiptOpen} onConfirm={() => void confirmReceipt()}/>
  </main>
}

function GateMetrics({ kind, data }: { kind: FulfillmentKind; data?: JsonObject }) { const quotation = objectValue(data?.['quotation']); const contract = objectValue(data?.['contract']); const bom = objectValue(data?.['technicalBom']); const items: Array<[string, boolean, string]> = kind === 'contract' ? [['锁定报价', stringValue(quotation?.['status']) === 'locked', `QT-R${numberValue(quotation?.['revision'])}`], ['需求证据', objectArray(data?.['requirements']).length > 0, `${objectArray(data?.['requirements']).length} 项`], ['技术 BOM', stringValue(bom?.['status']) === 'locked', `TBOM-R${numberValue(bom?.['revision'])}`]] : [['已签合同', stringValue(contract?.['status']) === 'signed', `CT-R${numberValue(contract?.['revision'])}`], ['技术 BOM', stringValue(bom?.['status']) === 'locked', `TBOM-R${numberValue(bom?.['revision'])}`], ['合同回执', Boolean(stringValue(contract?.['externalContractId'])), stringValue(contract?.['externalContractId']) || '未登记']]; return <>{items.map(([label, ok, value]) => <span key={label} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs"><span className={`size-2 rounded-full ${ok ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true"/><span className="text-muted-foreground">{label}</span><strong className="font-medium text-foreground">{value}</strong></span>)}</> }


function ContractPanel({ data, draft, editable, onChange }: { data?: JsonObject; draft: ContractDraft; editable: boolean; onChange: (value: ContractDraft) => void }) { const quote = objectValue(data?.['quotation']); const templates = contractTemplateOptions(draft); const selectedTemplate = templates.find((item) => item.code === draft.templateCode) ?? DEFAULT_CONTRACT_TEMPLATE; const selectTemplate = (code: string) => { const template = templates.find((item) => item.code === code) ?? DEFAULT_CONTRACT_TEMPLATE; onChange({ ...draft, templateCode: template.code, templateName: template.name, templateFile: template.file }) }; return <Tabs defaultValue="basic"><TabsList><TabsTrigger value="basic">合同信息</TabsTrigger><TabsTrigger value="products">产品与金额</TabsTrigger><TabsTrigger value="terms">合同条款</TabsTrigger><TabsTrigger value="technical">技术附件</TabsTrigger></TabsList><TabsContent value="basic"><div className="grid gap-4"><Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><div><CardTitle>合同模板</CardTitle><CardDescription>生成合同包前显式选择模板；专属模板由模板服务或当前受控合同快照提供，不写入前端代码。</CardDescription></div><Badge variant="outline">{selectedTemplate.code}</Badge></div></CardHeader><CardContent className="grid gap-3 md:grid-cols-[minmax(280px,420px)_1fr]"><Field label="选择合同模板"><Select disabled={!editable} value={selectedTemplate.code} onValueChange={selectTemplate}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{templates.map((template) => <SelectItem key={template.code} value={template.code}>{template.name}</SelectItem>)}</SelectContent></Select></Field><div className="rounded-lg border bg-muted/30 p-3"><p className="text-sm font-medium">{selectedTemplate.name}</p><p className="mt-1 text-xs text-muted-foreground">{selectedTemplate.description}</p><p className="mt-2 font-mono text-xs text-muted-foreground">{selectedTemplate.file}</p></div></CardContent></Card><Card><CardHeader><CardTitle>双方与合同标识</CardTitle><CardDescription>形成可审查、可导出的合同正文；签名与盖章不由系统代替。</CardDescription></CardHeader><CardContent className="grid gap-4 md:grid-cols-4">{(['sellerName','buyerName','contractNo','buyerContractNo','endUser','signingPlace','signingDate','sellerAddress','sellerRepresentative','sellerTaxNo','buyerAddress','buyerRepresentative','buyerTaxNo'] as const).map((key) => <Field key={key} label={CONTRACT_LABELS[key]}><Input disabled={!editable} type={key === 'signingDate' ? 'date' : 'text'} value={draft[key]} onChange={(event) => onChange({ ...draft, [key]: event.target.value })}/></Field>)}</CardContent></Card></div></TabsContent><TabsContent value="products"><DocumentTable rows={objectArray(quote?.['lines'])}/><div className="mt-3 grid gap-3 sm:grid-cols-3"><Fact label="未税金额" value={money(quote?.['subtotalAmount'])}/><Fact label="税额" value={money(quote?.['taxAmount'])}/><Fact label="价税合计" value={money(quote?.['totalAmount'])} strong/></div></TabsContent><TabsContent value="terms"><Card><CardContent className="grid gap-4 p-5 md:grid-cols-2">{(['qualityTerms','deliveryTerms','paymentTerms','acceptanceTerms','warrantyTerms','disputeTerms'] as const).map((key) => <Field key={key} label={CONTRACT_LABELS[key]}><Textarea disabled={!editable} rows={4} value={draft[key]} onChange={(event) => onChange({ ...draft, [key]: event.target.value })}/></Field>)}</CardContent></Card></TabsContent><TabsContent value="technical"><RequirementTable rows={objectArray(data?.['requirements'])}/></TabsContent></Tabs> }
function ProductionPanel({ data, draft, editable, onChange }: { data?: JsonObject; draft: ProductionDraft; editable: boolean; onChange: (value: ProductionDraft) => void }) { return <Tabs defaultValue="release"><TabsList><TabsTrigger value="release">报产信息</TabsTrigger><TabsTrigger value="products">产品明细</TabsTrigger><TabsTrigger value="conditions">技术条件</TabsTrigger><TabsTrigger value="trace">版本追溯</TabsTrigger></TabsList><TabsContent value="release"><Card><CardHeader><CardTitle>报产信息</CardTitle><CardDescription>报产版本只引用已签合同和锁定技术 BOM。</CardDescription></CardHeader><CardContent className="grid gap-4 md:grid-cols-4">{(['productionNo','customerName','projectLocation','requiredDeliveryDate','preparedBy','reviewedBy','approvedBy'] as const).map((key) => <Field key={key} label={PRODUCTION_LABELS[key]}><Input disabled={!editable} type={key === 'requiredDeliveryDate' ? 'date' : 'text'} value={draft[key]} onChange={(event) => onChange({ ...draft, [key]: event.target.value })}/></Field>)}</CardContent></Card></TabsContent><TabsContent value="products"><DocumentTable rows={objectArray(objectValue(data?.['quotation'])?.['lines'])}/></TabsContent><TabsContent value="conditions"><Card><CardContent className="grid gap-4 p-5 lg:grid-cols-3"><Field label="通用技术条件（每行一项）"><Textarea disabled={!editable} rows={12} value={draft.generalConditions} onChange={(event) => onChange({ ...draft, generalConditions: event.target.value })}/></Field><Field label="特殊技术条件（每行一项）"><Textarea disabled={!editable} rows={12} value={draft.specialConditions} onChange={(event) => onChange({ ...draft, specialConditions: event.target.value })}/></Field><Field label="随附资料（每行一项）"><Textarea disabled={!editable} rows={12} value={draft.attachments} onChange={(event) => onChange({ ...draft, attachments: event.target.value })}/></Field></CardContent></Card></TabsContent><TabsContent value="trace"><TracePanel data={data}/></TabsContent></Tabs> }
function ArtifactSaveStatus({ editable, state, message: saveMessage, error: saveError, testId = 'artifact-save-status' }: { editable: boolean; state: DraftSaveState; message: string; error: string; testId?: string }) {
  const stateClass = state === 'error' ? 'bg-destructive' : state === 'saved' ? 'bg-emerald-500' : state === 'saving' ? 'bg-amber-500' : 'bg-muted-foreground'
  return <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" data-testid={testId} title={saveError || saveMessage}>
    {state === 'saving' && editable ? <Icon icon={Loading02Icon} className="size-3.5 animate-spin" aria-hidden="true"/> : <span className={`size-2 rounded-full ${stateClass}`} aria-hidden="true"/>}
    {saveMessage}
  </span>
}
function DocumentTable({ rows }: { rows: JsonObject[] }) { return <Card><CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>序号</TableHead><TableHead>编码</TableHead><TableHead>名称</TableHead><TableHead>规格</TableHead><TableHead>数量</TableHead><TableHead>单位</TableHead><TableHead className="text-right">金额</TableHead></TableRow></TableHeader><TableBody>{rows.map((row, index) => <TableRow key={stringValue(row['id']) || index}><TableCell>{numberValue(row['position']) || index + 1}</TableCell><TableCell className="font-mono text-xs">{stringValue(row['itemCode']) || '—'}</TableCell><TableCell>{stringValue(row['description']) || '—'}</TableCell><TableCell className="max-w-[360px] whitespace-normal">{stringValue(row['specification']) || '—'}</TableCell><TableCell>{numberValue(row['quantity'])}</TableCell><TableCell>{stringValue(row['unit'])}</TableCell><TableCell className="text-right">{money(row['lineAmount'])}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card> }
function RequirementTable({ rows }: { rows: JsonObject[] }) { return <Card><CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>需求项</TableHead><TableHead>分类</TableHead><TableHead>锁定值</TableHead><TableHead>风险</TableHead><TableHead>证据</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={stringValue(row['id'])}><TableCell className="font-mono text-xs">{stringValue(row['requirementKey'])}</TableCell><TableCell>{stringValue(row['category'])}</TableCell><TableCell>{renderValue(row['normalizedValue'], stringValue(row['unit']))}</TableCell><TableCell><Badge variant={['high','critical'].includes(stringValue(row['riskLevel'])) ? 'destructive' : 'outline'}>{stringValue(row['riskLevel'])}</Badge></TableCell><TableCell>{objectArray(row['evidence']).length} 条</TableCell></TableRow>)}</TableBody></Table></CardContent></Card> }
function TracePanel({ data }: { data?: JsonObject }) { const caseData = objectValue(data?.['case']); const quote = objectValue(data?.['quotation']); const bom = objectValue(data?.['technicalBom']); const contract = objectValue(data?.['contract']); const production = objectValue(data?.['production']); return <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-5"><Fact label="Case" value={`${stringValue(caseData?.['caseNo'])} · R${numberValue(caseData?.['revision'])}`}/><Fact label="报价" value={quote ? `QT-R${numberValue(quote['revision'])}` : '—'}/><Fact label="技术 BOM" value={bom ? `TBOM-R${numberValue(bom['revision'])}` : '—'}/><Fact label="合同包" value={contract ? `CT-R${numberValue(contract['revision'])}` : '—'}/><Fact label="报产回执" value={stringValue(production?.['externalProductionId']) || '—'}/></div> }
function ReceiptDialog({ open, kind, value, onValue, onOpen, onConfirm }: { open: boolean; kind: FulfillmentKind; value: string; onValue: (value: string) => void; onOpen: (open: boolean) => void; onConfirm: () => void }) { return <Dialog open={open} onOpenChange={onOpen}><DialogContent><DialogHeader><DialogTitle>{kind === 'contract' ? '登记合同签署回执' : '登记 ERP/MES 报产回执'}</DialogTitle><DialogDescription>{kind === 'contract' ? '该动作仅登记真实签署结果，系统不会代替任何一方签字或盖章。' : '该动作登记外部系统已接收报产单的真实单号；后续可替换为 ERP/MES 回调。'}</DialogDescription></DialogHeader><Field label={kind === 'contract' ? '正式合同编号' : 'ERP/MES 报产单号'}><Input value={value} onChange={(event) => onValue(event.target.value)} placeholder={kind === 'contract' ? '例如 CASE-001/CONTRACT-001' : '例如 ERP-PR-001'}/></Field><DialogFooter><Button variant="outline" onClick={() => onOpen(false)}>取消</Button><Button disabled={!value.trim()} onClick={onConfirm}><Icon icon={ClipboardCheckIcon} className="size-4"/>确认登记</Button></DialogFooter></DialogContent></Dialog> }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="grid gap-1.5"><label className="text-sm font-medium leading-none">{label}</label>{children}</div> }
function Fact({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) { return <div className="rounded-lg border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className={`mt-1 truncate text-sm ${strong ? 'font-semibold text-primary' : 'font-medium'}`}>{value}</p></div> }
function Empty() { return <div className="grid min-h-[640px] place-items-center text-muted-foreground"><div className="text-center"><Icon icon={FileTextIcon} className="mx-auto mb-2 size-8"/><p>请选择一个 BOM Case</p></div></div> }
function ReadOnlySummaryPanel({ kind, data, contractDraft, productionDraft }: { kind: FulfillmentKind; data?: JsonObject; contractDraft: ContractDraft; productionDraft: ProductionDraft }) {
  const quote = objectValue(data?.['quotation'])
  const artifact = objectValue(data?.[CONFIG[kind].artifact])
  return <section className="space-y-4 rounded-lg border bg-card p-5" data-testid="fulfillment-readonly-summary">
    <div className="flex items-center justify-between gap-2 border-b pb-3">
      <div><h2 className="font-semibold">{kind === 'contract' ? '受控合同摘要' : '报产发布摘要'}</h2><p className="mt-1 text-xs text-muted-foreground">只读演示模式下展示结构化摘要，不触发文件导出或下载。</p></div>
      <Badge variant="outline">只读模式</Badge>
    </div>
    {kind === 'contract' ? <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Fact label="合同编号" value={contractDraft.contractNo || '—'}/>
        <Fact label="模板" value={contractDraft.templateName || '—'}/>
        <Fact label="出卖人" value={contractDraft.sellerName || '—'}/>
        <Fact label="买受人" value={contractDraft.buyerName || '—'}/>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Fact label="未税金额" value={money(quote?.['subtotalAmount'])}/>
        <Fact label="税额" value={money(quote?.['taxAmount'])}/>
        <Fact label="价税合计" value={money(quote?.['totalAmount'])} strong/>
      </div>
    </> : <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Fact label="报产单编号" value={productionDraft.productionNo || '—'}/>
        <Fact label="客户/最终用户" value={productionDraft.customerName || '—'}/>
        <Fact label="项目所在地" value={productionDraft.projectLocation || '—'}/>
        <Fact label="要求交付日期" value={productionDraft.requiredDeliveryDate || '—'}/>
      </div>
      <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs">
        <p className="font-medium text-foreground">通用技术条件</p>
        <p className="whitespace-pre-wrap leading-6 text-muted-foreground">{productionDraft.generalConditions || '—'}</p>
      </div>
      {productionDraft.specialConditions && <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs">
        <p className="font-medium text-foreground">特殊技术条件</p>
        <p className="whitespace-pre-wrap leading-6 text-muted-foreground">{productionDraft.specialConditions}</p>
      </div>}
    </>}
    <Fact label="当前版本状态" value={artifact ? `R${numberValue(artifact['revision'])} · ${artifactStatus(artifact) || 'draft'}` : '尚未创建'}/>
  </section>
}
function hydrateDrafts(data: JsonObject | undefined): HydratedDrafts {
  const caseData = objectValue(data?.['case'])
  const quotation = objectValue(data?.['quotation'])
  const contract = objectValue(data?.['contract'])
  const production = objectValue(data?.['production'])
  const contractSnapshot = objectValue(contract?.['snapshot'])
  const nextContract = {
    ...CONTRACT_DEFAULT,
    ...stringObject(contractSnapshot),
    buyerName: stringValue(contractSnapshot?.['buyerName']) || stringValue(quotation?.['customerName']),
    contractNo: stringValue(contractSnapshot?.['contractNo']) || (stringValue(caseData?.['caseNo']) ? `${stringValue(caseData?.['caseNo'])}-CT-R${numberValue(contract?.['revision']) || 1}` : ''),
    projectName: stringValue(contractSnapshot?.['projectName']) || stringValue(caseData?.['title'])
  } as ContractDraft
  const release = objectValue(production?.['snapshot'])
  const nextProduction = {
    ...PRODUCTION_DEFAULT,
    ...stringObject(release),
    generalConditions: joinLines(release?.['generalConditions']) || PRODUCTION_DEFAULT.generalConditions,
    specialConditions: joinLines(release?.['specialConditions']),
    attachments: joinLines(release?.['attachments']) || PRODUCTION_DEFAULT.attachments,
    customerName: stringValue(release?.['customerName']) || stringValue(quotation?.['customerName'])
  } as ProductionDraft
  return { contract: nextContract, production: nextProduction }
}
const CONTRACT_LABELS: Record<keyof typeof CONTRACT_DEFAULT, string> = { templateCode: '模板编码', templateName: '模板名称', templateFile: '模板文件', comparisonContract: '对照合同', sellerName: '出卖人', buyerName: '买受人', contractNo: '出卖人合同编号', buyerContractNo: '买受人合同编号', projectName: '项目名称', endUser: '最终用户', signingPlace: '签订地点', signingDate: '签订日期', deliveryTerms: '交货与运输', paymentTerms: '付款方式', qualityTerms: '质量与技术标准', acceptanceTerms: '包装、验收与异议', warrantyTerms: '质量保证', disputeTerms: '争议解决与其他', sellerAddress: '出卖人地址', sellerRepresentative: '出卖人代表', sellerBank: '出卖人开户行', sellerBankAccount: '出卖人账号', sellerTaxNo: '出卖人税号', sellerPhone: '出卖人电话', sellerEmail: '出卖人邮箱', buyerAddress: '买受人地址', buyerRepresentative: '买受人代表', buyerBank: '买受人开户行', buyerBankAccount: '买受人账号', buyerTaxNo: '买受人税号', buyerPhone: '买受人电话', buyerEmail: '买受人邮箱' }
const PRODUCTION_LABELS: Record<keyof typeof PRODUCTION_DEFAULT, string> = { productionNo: '报产单编号', customerName: '客户/最终用户', projectLocation: '项目所在地', requiredDeliveryDate: '要求交付日期', preparedBy: '编制人', reviewedBy: '审核人', approvedBy: '批准人', generalConditions: '通用技术条件', specialConditions: '特殊技术条件', attachments: '随附资料' }
function prepareAllowed(kind: FulfillmentKind, gates?: JsonObject) { return kind === 'contract' ? gates?.['canPrepareContract'] === true : gates?.['canPrepareProduction'] === true }
function receiptAllowed(kind: FulfillmentKind, gates?: JsonObject) { return kind === 'contract' ? gates?.['canConfirmContractSigned'] === true : gates?.['canConfirmProductionAccepted'] === true }
function artifactStatus(artifact?: JsonObject) { return stringValue(artifact?.['status']) }
function artifactEditable(artifact?: JsonObject) { const status = artifactStatus(artifact); return status === 'ready' }
function contractTemplateOptions(draft: typeof CONTRACT_DEFAULT): ContractTemplateOption[] { const persisted = draft.templateCode && draft.templateCode !== DEFAULT_CONTRACT_TEMPLATE.code ? { code: draft.templateCode, name: draft.templateName || draft.templateCode, file: draft.templateFile, description: '来自当前合同受控快照；模板正文由后端模板服务提供。' } : undefined; return persisted ? [DEFAULT_CONTRACT_TEMPLATE, persisted] : [DEFAULT_CONTRACT_TEMPLATE] }
function stringObject(value?: JsonObject) { return Object.fromEntries(Object.entries(value ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) }
function splitLines(value: string) { return value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean) }
function joinLines(value: unknown) { return Array.isArray(value) ? value.map((item) => String(item)).join('\n') : typeof value === 'string' ? value : '' }
function productionSnapshot(draft: ProductionDraft) { return { ...draft, generalConditions: splitLines(draft.generalConditions), specialConditions: splitLines(draft.specialConditions), attachments: splitLines(draft.attachments) } }
function serializeDraft(kind: FulfillmentKind, contract: ContractDraft, production: ProductionDraft) { return JSON.stringify(kind === 'contract' ? contract : productionSnapshot(production)) }
function executeDraftSave(kind: FulfillmentKind, caseId: string, artifactId: string, contract: ContractDraft, production: ProductionDraft) {
  if (kind === 'contract') return remoteBridge.executeAction('update_contract_draft', { caseId, contractId: artifactId, changeSummary: '自动保存合同包草稿', idempotencyKey: uniqueKey('CT-autosave'), contractSnapshot: contract })
  return remoteBridge.executeAction('update_production_draft', { caseId, productionReleaseId: artifactId, changeSummary: '自动保存报产单草稿', idempotencyKey: uniqueKey('PR-autosave'), releaseSnapshot: productionSnapshot(production) })
}
function money(value: JsonObject[string]) { return numberValue(value).toLocaleString('zh-CN', { style: 'currency', currency: 'CNY', minimumFractionDigits: 2 }) }
function renderValue(value: unknown, unit: string) { const rendered = value && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '—'); return `${rendered}${unit ? ` ${unit}` : ''}` }
function uniqueKey(prefix: string) { return `${prefix.replace(/[^a-zA-Z0-9]+/g, '-').slice(0, 42)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }
function message(error: unknown) { return error instanceof Error && error.message ? error.message : '操作失败' }
