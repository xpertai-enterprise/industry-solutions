import { PipelineReturnButton } from '../../shared/PipelineReturnButton'
import { pipelineReturnParameters } from '../../shared/pipeline-return'
import { ModuleIdentityIcon } from '../../shared/module-identity-icon'
import { QUOTATION_ICON } from '../../../ui/module-icons'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  CalculatorIcon,
  DatabaseIcon,
  Download01Icon,
  FileSpreadsheetIcon,
  Loading02Icon,
  LockKeyholeIcon,
  RefreshCwIcon,
  SendIcon,
  Settings02Icon,
  ShieldCheckIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  Badge, Button, Card, CardContent, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger
} from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { createI18n, normalizeLocale, type Locale } from './i18n'
import { QuotationWorkbook, type QuoteWorkbookModel } from './quotation-workbook'

const DEFAULT_ASSUMPTIONS = { scrapRate: 0.03, laborCost: 0, depreciationCost: 0, energyCost: 0, otherManufacturingCost: 0, salesCost: 0, targetGrossMarginRate: 0.15, taxRate: 0.13 }

function App() {
  const [locale, setLocale] = React.useState<Locale>('zh-Hans')
  const [ready, setReady] = React.useState(false)
  const [entryVersion, setEntryVersion] = React.useState(0)
  const [busy, setBusy] = React.useState('')
  const [readOnly, setReadOnly] = React.useState(false)
  const [cases, setCases] = React.useState<JsonObject[]>([])
  const [caseId, setCaseId] = React.useState('')
  const [priceLists, setPriceLists] = React.useState<JsonObject[]>([])
  const [priceListId, setPriceListId] = React.useState('')
  const [data, setData] = React.useState<JsonObject>()
  const [assumptionsOpen, setAssumptionsOpen] = React.useState(false)
  const [quoteOpen, setQuoteOpen] = React.useState(false)
  const [lockCostOpen, setLockCostOpen] = React.useState(false)
  const [lockQuoteOpen, setLockQuoteOpen] = React.useState(false)
  const [assumptions, setAssumptions] = React.useState(DEFAULT_ASSUMPTIONS)
  const [customerName, setCustomerName] = React.useState('')
  const [validDays, setValidDays] = React.useState(30)
  const initialSelectionRef = React.useRef('')
  const readSequence = React.useRef(0)
  const loadSequence = React.useRef(0)
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const i18n = React.useMemo(() => createI18n(locale), [locale])

  const loadWorkbench = React.useCallback(async (selectedCaseId: string) => {
    const sequence = ++readSequence.current
    setData(undefined)
    if (!selectedCaseId) return
    const response = await remoteBridge.requestData({ parameters: { table: 'workbench', caseId: selectedCaseId }, page: 1, pageSize: 200 })
    if (sequence !== readSequence.current) return
    const item = objectValue(response['item'])
    if (objectValue(response['meta'])?.['readOnly'] === true) setReadOnly(true)
    setData(item)
    const currentCase = objectValue(item?.['case'])
    if (currentCase) setCases(items => items.some(candidate => candidate['id'] === currentCase['id']) ? items : [currentCase, ...items])
    const currentCost = objectValue(item?.['costing'])
    const currentAssumptions = objectValue(currentCost?.['assumptions'])
    if (currentAssumptions) setAssumptions({ ...DEFAULT_ASSUMPTIONS, ...numberAssumptions(currentAssumptions) })
    setCustomerName(stringValue(objectValue(item?.['quotation'])?.['customerName']) || stringValue(objectValue(item?.['case'])?.['customerCode']))
    remoteBridge.resize()
  }, [])
  const load = React.useCallback(async () => {
    const sequence = ++loadSequence.current
    setBusy('load')
    try {
      const [caseResponse, priceResponse] = await Promise.all([
        remoteBridge.requestData({ parameters: { table: 'cases' }, page: 1, pageSize: 100 }),
        remoteBridge.requestData({ parameters: { table: 'price_lists' }, page: 1, pageSize: 100 })
      ])
      if (sequence !== loadSequence.current) return
      const nextCases = objectArray(caseResponse['items'])
      const nextPrices = objectArray(priceResponse['items'])
      const isReadOnly = objectValue(caseResponse['meta'])?.['readOnly'] === true || objectValue(priceResponse['meta'])?.['readOnly'] === true
      setReadOnly(isReadOnly)
      setCases(nextCases); setPriceLists(nextPrices)
      const requested = initialSelectionRef.current; initialSelectionRef.current = ''
      const nextCaseId = requested || caseId || stringValue(nextCases[0]?.['id'])
      const nextPriceListId = priceListId && nextPrices.some((item) => stringValue(item['id']) === priceListId) ? priceListId : stringValue(nextPrices[0]?.['id'])
      setCaseId(nextCaseId); setPriceListId(nextPriceListId)
      await loadWorkbench(nextCaseId)
    } catch (error) { remoteBridge.notify('error', message(error)) } finally { setBusy(''); remoteBridge.resize() }
  }, [caseId, loadWorkbench, priceListId])
  refreshRef.current = load
  React.useEffect(() => { const a = remoteBridge.onInit((init) => { const next = normalizeLocale(init.locale); document.documentElement.lang = next; setLocale(next); initialSelectionRef.current = stringValue(init.initialQuery['selectionId']) || stringValue(objectValue(init.initialQuery['parameters'])?.['caseId']); readSequence.current++; loadSequence.current++; setData(undefined); setReady(true); setEntryVersion(value => value + 1) }); const b = remoteBridge.onHostEvent(() => void refreshRef.current()); remoteBridge.ready(); return () => { a(); b() } }, [])
  React.useEffect(() => { if (ready) void refreshRef.current() }, [ready, entryVersion])

  const act = async (key: string, input: JsonObject) => {
    setBusy(key)
    try { const response = await remoteBridge.executeAction(key, input); if (response['success'] !== true) throw new Error(stringValue(response['message']) || '操作失败'); remoteBridge.notify('success', stringValue(response['message'])); await loadWorkbench(caseId); return response }
    catch (error) { remoteBridge.notify('error', message(error)); return undefined } finally { setBusy('') }
  }
  const mutation = (summary: string) => ({ caseId, expectedRevision: numberValue(objectValue(data?.['case'])?.['revision']), changeSummary: summary, idempotencyKey: key(summary) })
  const createCosting = () => act('create_costing_revision', { ...mutation('依据物料价格表生成成本修订'), priceListId, currency: 'CNY', assumptions })
  const costing = objectValue(data?.['costing'])
  const quotation = objectValue(data?.['quotation'])
  const gates = objectValue(data?.['gates'])
  const pricingSystem = objectValue(data?.['pricingSystem'])

  const exportExcel = async () => {
    const response = await act('export_quotation_excel', { caseId })
    const descriptor = objectValue(objectValue(response?.['data'])?.['file'])
    const fileKey = stringValue(descriptor?.['fileKey']) || stringValue(descriptor?.['id'])
    if (!fileKey) return
    try { const grant = await remoteBridge.requestFileAccess(fileKey, 'quotation-excel', 'download'); await downloadFile(stringValue(grant['url']), stringValue(grant['fileName']) || '报价单.xlsx') }
    catch (error) { remoteBridge.notify('error', message(error)) }
  }

  if (!ready) return <div className="grid min-h-[720px] place-items-center bg-background text-muted-foreground"><Icon icon={Loading02Icon} className="size-5 animate-spin"/>{i18n.t('loading')}</div>
  const workbook = quoteModel(data)
  return <main className="min-h-screen bg-background text-foreground" data-testid="quotation-workbench-view">
    <header className="grid items-center gap-3 border-b px-5 py-3 xl:grid-cols-[minmax(280px,1fr)_minmax(760px,auto)]" data-testid="quotation-command-bar">{pipelineReturnParameters(caseId)['pipelineProjectId'] && <PipelineReturnButton caseId={caseId} locale={locale} />}<div><div className="flex items-center gap-2"><ModuleIdentityIcon icon={QUOTATION_ICON} /><h1 className="text-2xl font-semibold">{i18n.t('title')}</h1>{readOnly && <Badge variant="outline" data-testid="quotation-readonly-badge">{locale.startsWith('zh') ? '只读模式' : 'Read-only'}</Badge>}</div><p className="mt-1 text-sm text-muted-foreground">{i18n.t('subtitle')}</p></div><div className="flex min-w-0 flex-wrap items-center justify-end gap-2"><Select disabled={!!pipelineReturnParameters(caseId)['pipelineProjectId']} value={caseId} onValueChange={(value) => { setCaseId(value); void loadWorkbench(value) }}><SelectTrigger className="min-w-[260px] flex-1 xl:max-w-[380px]" aria-label={i18n.t('case')}><SelectValue placeholder={i18n.t('case')}/></SelectTrigger><SelectContent>{cases.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['caseNo'])} · {stringValue(item['title'])}</SelectItem>)}</SelectContent></Select>{!readOnly && <><Select value={priceListId} onValueChange={setPriceListId}><SelectTrigger className="min-w-[220px] flex-1 xl:max-w-[330px]" aria-label={i18n.t('priceList')}><SelectValue placeholder={i18n.t('priceList')}/></SelectTrigger><SelectContent>{priceLists.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['name'])} · {stringValue(item['currency'])}</SelectItem>)}</SelectContent></Select><Button variant="outline" onClick={() => setAssumptionsOpen(true)}><Icon icon={Settings02Icon} className="size-4"/>{i18n.t('assumptions')}</Button><Button disabled={!caseId || !priceListId || gates?.['canCreateCosting'] !== true || Boolean(busy)} onClick={() => void createCosting()}><Icon icon={CalculatorIcon} className="size-4"/>{i18n.t('calculate')}</Button><Button variant="outline" disabled={gates?.['canValidateCosting'] !== true || Boolean(busy)} onClick={() => void act('validate_costing_revision', { ...mutation('校验成本修订'), costingRevisionId: stringValue(costing?.['id']) })}><Icon icon={ShieldCheckIcon} className="size-4"/>{i18n.t('validate')}</Button><Button variant="outline" disabled={gates?.['canLockCosting'] !== true || Boolean(busy)} onClick={() => setLockCostOpen(true)}><Icon icon={LockKeyholeIcon} className="size-4"/>{i18n.t('lockCost')}</Button><Button disabled={gates?.['canCreateQuotation'] !== true || Boolean(busy)} onClick={() => setQuoteOpen(true)}><Icon icon={FileSpreadsheetIcon} className="size-4"/>{i18n.t('createQuote')}</Button><Button disabled={!quotation || gates?.['canLockQuotation'] !== true || Boolean(busy)} onClick={() => setLockQuoteOpen(true)}><Icon icon={LockKeyholeIcon} className="size-4"/>{i18n.t('lockQuote')}</Button></>}<Button variant="outline" disabled={Boolean(busy)} onClick={() => void load()}><Icon icon={RefreshCwIcon} className="size-4"/>{i18n.t('refresh')}</Button>{!readOnly && <Button variant="outline" disabled={!quotation} onClick={() => void exportExcel()}><Icon icon={Download01Icon} className="size-4"/>{i18n.t('export')}</Button>}</div></header>
    {!caseId ? <div className="grid min-h-[600px] place-items-center text-muted-foreground">{i18n.t('selectCase')}</div> : <div className="p-4 md:p-6">
      <Tabs defaultValue="workbook"><TabsList><TabsTrigger value="workbook">{i18n.t('workbook')}</TabsTrigger><TabsTrigger value="cost">{i18n.t('costLines')}</TabsTrigger><TabsTrigger value="integration">{i18n.t('integration')}</TabsTrigger></TabsList><TabsContent value="workbook"><Card><CardContent className="p-2">{workbook ? <QuotationWorkbook model={workbook} locale={locale}/> : <Empty text={i18n.t('noQuote')}/>}</CardContent></Card></TabsContent><TabsContent value="cost"><Card><CardContent className="p-0">{costing ? <CostTable lines={objectArray(costing['lines'])} i18n={i18n}/> : <Empty text={i18n.t('noCosting')}/>}</CardContent></Card></TabsContent><TabsContent value="integration"><Card><CardContent className="grid gap-4 p-5 lg:grid-cols-[1fr_auto]"><div><div className="flex items-center gap-2"><Icon icon={DatabaseIcon} className="size-5 text-primary"/><h2 className="font-semibold">{i18n.t('integration')}</h2><Badge variant="outline">{pricingSystem?.['configured'] === true ? i18n.t('connected') : i18n.t('configure')}</Badge></div><p className="mt-2 text-sm text-muted-foreground">{i18n.t('integrationPlaceholder')}</p><code className="mt-3 block text-xs text-muted-foreground">{stringValue(pricingSystem?.['system']) || 'enterprise-quotation-system'}</code></div>{!readOnly && <div className="flex items-center gap-2"><Button variant="outline" onClick={() => void act('test_quotation_system', {})}>{i18n.t('test')}</Button><Button disabled={!quotation} onClick={() => void act('submit_quotation_system', { caseId, quotationId: stringValue(quotation?.['id']) })}><Icon icon={SendIcon} className="size-4"/>{i18n.t('submit')}</Button></div>}</CardContent></Card></TabsContent></Tabs>
      <div className="sticky bottom-0 z-20 mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t bg-background/95 px-1 py-3 backdrop-blur" data-testid="quotation-bottom-bar"><CompactMetric label={i18n.t('status')} value={stringValue(costing?.['status']) || '—'} tone={stringValue(costing?.['status']) === 'locked' ? 'success' : 'warning'}/><CompactMetric label={i18n.t('revision')} value={`C${numberValue(costing?.['revision']) || 0} / Q${numberValue(quotation?.['revision']) || 0}`}/><CompactMetric label={i18n.t('unpriced')} value={String(numberValue(costing?.['unpricedCount']))} tone={numberValue(costing?.['unpricedCount']) ? 'danger' : 'success'}/><CompactMetric label={i18n.t('materialCost')} value={money(costing?.['materialCost'], locale)}/><CompactMetric label={i18n.t('scrapCost')} value={money(costing?.['scrapCost'], locale)}/><CompactMetric label={i18n.t('manufacturingCost')} value={money(costing?.['manufacturingCost'], locale)}/><CompactMetric label={i18n.t('totalCost')} value={money(costing?.['totalCost'], locale)} tone="warning" strong/><CompactMetric label={i18n.t('subtotal')} value={money(quotation?.['subtotalAmount'], locale)} tone="success"/><CompactMetric label={i18n.t('total')} value={money(quotation?.['totalAmount'], locale)} tone="success" strong/></div>
    </div>}
    <AssumptionsDialog open={assumptionsOpen} value={assumptions} i18n={i18n} onOpenChange={setAssumptionsOpen} onSave={(value) => { setAssumptions(value); setAssumptionsOpen(false); void act('create_costing_revision', { ...mutation('更新成本假设并重新核价'), priceListId, currency: 'CNY', assumptions: value }) }}/>
    <Dialog open={quoteOpen} onOpenChange={setQuoteOpen}><DialogContent><DialogHeader><DialogTitle>{i18n.t('createQuote')}</DialogTitle><DialogDescription>{i18n.t('noQuote')}</DialogDescription></DialogHeader><div className="grid gap-3"><Field label={i18n.t('customer')}><Input value={customerName} onChange={(event) => setCustomerName(event.target.value)}/></Field><Field label={i18n.t('validDays')}><Input type="number" min={1} max={365} value={validDays} onChange={(event) => setValidDays(Number(event.target.value))}/></Field></div><DialogFooter><Button variant="outline" onClick={() => setQuoteOpen(false)}>{i18n.t('cancel')}</Button><Button onClick={() => { setQuoteOpen(false); void act('create_quotation_revision', { ...mutation('从锁定成本修订生成客户报价'), costingRevisionId: stringValue(costing?.['id']), customerName, validDays, taxRate: assumptions.taxRate }) }}>{i18n.t('confirm')}</Button></DialogFooter></DialogContent></Dialog>
    <ConfirmDialog open={lockCostOpen} onOpenChange={setLockCostOpen} title={i18n.t('confirmLockCost')} description={i18n.t('confirmLockCostDesc')} cancel={i18n.t('cancel')} confirm={i18n.t('confirm')} onConfirm={() => void act('lock_costing_revision', { ...mutation('人工确认并锁定成本修订'), costingRevisionId: stringValue(costing?.['id']) })}/>
    <ConfirmDialog open={lockQuoteOpen} onOpenChange={setLockQuoteOpen} title={i18n.t('confirmLockQuote')} description={i18n.t('confirmLockQuoteDesc')} cancel={i18n.t('cancel')} confirm={i18n.t('confirm')} onConfirm={() => void act('lock_quotation_revision', { ...mutation('人工确认并锁定客户报价'), quotationId: stringValue(quotation?.['id']) })}/>
  </main>
}

function CostTable({ lines, i18n }: { lines: JsonObject[]; i18n: ReturnType<typeof createI18n> }) { return <Table><TableHeader><TableRow><TableHead>{i18n.t('materialNo')}</TableHead><TableHead>{i18n.t('description')}</TableHead><TableHead>{i18n.t('quantity')}</TableHead><TableHead>{i18n.t('unitPrice')}</TableHead><TableHead>{i18n.t('amount')}</TableHead><TableHead>{i18n.t('source')}</TableHead></TableRow></TableHeader><TableBody>{lines.map((line) => <TableRow key={stringValue(line['id'])}><TableCell className="font-mono text-xs">{stringValue(line['materialNo']) || '—'}</TableCell><TableCell>{stringValue(line['materialName'])}</TableCell><TableCell>{numberValue(line['quantity'])} {stringValue(line['unit'])}</TableCell><TableCell>{line['unitPrice'] == null ? '—' : numberValue(line['unitPrice']).toLocaleString(i18n.locale, { minimumFractionDigits: 2 })}</TableCell><TableCell>{numberValue(line['totalAmount']).toLocaleString(i18n.locale, { minimumFractionDigits: 2 })}</TableCell><TableCell><Badge variant={stringValue(line['priceSource']) === 'unpriced' ? 'destructive' : 'outline'}>{stringValue(line['priceSource']) === 'unpriced' ? i18n.t('unpriced') : i18n.t('priceMatched')}</Badge></TableCell></TableRow>)}</TableBody></Table> }
function AssumptionsDialog({ open, value, i18n, onOpenChange, onSave }: { open: boolean; value: typeof DEFAULT_ASSUMPTIONS; i18n: ReturnType<typeof createI18n>; onOpenChange: (open: boolean) => void; onSave: (value: typeof DEFAULT_ASSUMPTIONS) => void }) { const [draft, setDraft] = React.useState(value); React.useEffect(() => setDraft(value), [open, value]); const fields: Array<[keyof typeof DEFAULT_ASSUMPTIONS, Parameters<typeof i18n.t>[0], number]> = [['scrapRate', 'scrapRate', 0.01], ['laborCost', 'laborCost', 1], ['depreciationCost', 'depreciationCost', 1], ['energyCost', 'energyCost', 1], ['otherManufacturingCost', 'otherCost', 1], ['salesCost', 'salesCostInput', 1], ['targetGrossMarginRate', 'marginRate', 0.01], ['taxRate', 'taxRate', 0.01]]; return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-w-2xl"><DialogHeader><DialogTitle>{i18n.t('assumptions')}</DialogTitle><DialogDescription>{i18n.t('confirmLockCostDesc')}</DialogDescription></DialogHeader><div className="grid gap-3 sm:grid-cols-2">{fields.map(([keyName, label, step]) => <Field key={keyName} label={i18n.t(label)}><Input type="number" min={0} step={step} value={draft[keyName]} onChange={(event) => setDraft({ ...draft, [keyName]: Number(event.target.value) })}/></Field>)}</div><DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>{i18n.t('cancel')}</Button><Button onClick={() => onSave(draft)}>{i18n.t('save')}</Button></DialogFooter></DialogContent></Dialog> }
function ConfirmDialog({ open, onOpenChange, title, description, cancel, confirm, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; cancel: string; confirm: string; onConfirm: () => void }) { return <AlertDialog open={open} onOpenChange={onOpenChange}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{title}</AlertDialogTitle><AlertDialogDescription>{description}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{cancel}</AlertDialogCancel><AlertDialogAction onClick={onConfirm}>{confirm}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog> }
function CompactMetric({ label, value, tone = 'neutral', strong = false }: { label: string; value: string; tone?: 'neutral' | 'success' | 'warning' | 'danger'; strong?: boolean }) { const dot = tone === 'success' ? 'bg-emerald-500' : tone === 'warning' ? 'bg-amber-500' : tone === 'danger' ? 'bg-destructive' : 'bg-muted-foreground/40'; return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs"><span className={`size-2 rounded-full ${dot}`} aria-hidden="true"/><span className="text-muted-foreground">{label}</span><strong className={strong ? 'font-semibold text-foreground' : 'font-medium text-foreground'}>{value}</strong></span> }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="grid gap-1.5"><label className="text-sm font-medium leading-none">{label}</label>{children}</div> }
function Empty({ text }: { text: string }) { return <div className="grid min-h-[520px] place-items-center text-center text-sm text-muted-foreground"><div><Icon icon={FileSpreadsheetIcon} className="mx-auto mb-2 size-7"/><p>{text}</p></div></div> }
function quoteModel(data?: JsonObject): QuoteWorkbookModel | undefined {
  const caseData = objectValue(data?.['case'])
  const quote = objectValue(data?.['quotation'])
  const costing = objectValue(data?.['costing'])
  const technicalBom = objectValue(data?.['technicalBom'])
  const rawAssumptions = objectValue(costing?.['assumptions'])
  if (!caseData || !quote || !costing) return undefined
  const assumptions = { ...DEFAULT_ASSUMPTIONS, ...numberAssumptions(rawAssumptions ?? {}) }
  const analysisLines = objectArray(costing['analysisLines']).map((line) => ({
    id: stringValue(line['id']), position: numberValue(line['position']), lineKey: stringValue(line['lineKey']),
    parentLineKey: stringValue(line['parentLineKey']) || undefined, level: numberValue(line['level']),
    rowType: stringValue(line['rowType']) === 'assembly' ? 'assembly' as const : 'material' as const,
    componentRole: stringValue(line['componentRole']) || undefined, materialNo: stringValue(line['materialNo']),
    materialName: stringValue(line['materialName']), specification: stringValue(line['specification']) || undefined,
    materialReferenceStatus: stringValue(line['materialReferenceStatus']) === 'placeholder' ? 'placeholder' as const : 'formal' as const,
    quantity: numberValue(line['quantity']), unit: stringValue(line['unit']),
    unitPrice: line['unitPrice'] == null ? undefined : numberValue(line['unitPrice']), materialAmount: numberValue(line['materialAmount']),
    scrapAmount: numberValue(line['scrapAmount']), totalAmount: numberValue(line['totalAmount']),
    priceSource: costPriceSource(line)
  }))
  return {
    id: stringValue(quote['id']),
    versionKey: `${stringValue(quote['id'])}:${numberValue(quote['revision'])}:${stringValue(quote['status'])}:C${numberValue(costing['revision'])}:${analysisLines.length}`,
    caseNo: stringValue(caseData['caseNo']), projectName: stringValue(caseData['title']), customerName: stringValue(quote['customerName']),
    customerCode: stringValue(caseData['customerCode']), quotationNo: stringValue(quote['quotationNo']), revision: numberValue(quote['revision']),
    status: stringValue(quote['status']), currency: stringValue(quote['currency']), validUntil: stringValue(quote['validUntil']),
    technicalBomRevision: numberValue(technicalBom?.['revision']),
    lines: objectArray(quote['lines']).map((line) => ({ position: numberValue(line['position']), itemCode: stringValue(line['itemCode']), description: stringValue(line['description']), specification: stringValue(line['specification']), quantity: numberValue(line['quantity']), unit: stringValue(line['unit']), unitPrice: numberValue(line['unitPrice']), lineAmount: numberValue(line['lineAmount']), remark: stringValue(line['remark']) })),
    subtotal: numberValue(quote['subtotalAmount']), taxRate: numberValue(quote['taxRate']), taxAmount: numberValue(quote['taxAmount']), total: numberValue(quote['totalAmount']),
    costing: {
      revision: numberValue(costing['revision']), status: stringValue(costing['status']), lockedAt: stringValue(costing['lockedAt']) || undefined,
      materialCost: numberValue(costing['materialCost']), scrapCost: numberValue(costing['scrapCost']), manufacturingCost: numberValue(costing['manufacturingCost']),
      salesCost: numberValue(costing['salesCost']), totalCost: numberValue(costing['totalCost']), targetGrossMarginRate: numberValue(costing['targetGrossMarginRate']),
      assumptions, lines: analysisLines
    }
  }
}
function costPriceSource(line: JsonObject): 'price_list' | 'manual' | 'unpriced' | 'aggregate' { const source = stringValue(line['priceSource']); if (source === 'price_list' || source === 'manual' || source === 'aggregate') return source; return 'unpriced' }
function numberAssumptions(value: JsonObject) { return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))) }
function money(value: JsonObject[string], locale: Locale) { return numberValue(value).toLocaleString(locale, { style: 'currency', currency: 'CNY', minimumFractionDigits: 2 }) }
function key(prefix: string) { return `${prefix.replace(/[^a-zA-Z0-9]+/g, '-').slice(0, 48)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }
function message(error: unknown) { return error instanceof Error && error.message ? error.message : '操作失败' }
async function downloadFile(url: string, fileName: string) { const link = document.createElement('a'); link.href = url; link.download = fileName; link.target = '_blank'; link.rel = 'noopener noreferrer'; document.body.appendChild(link); link.click(); link.remove() }
const root = document.getElementById('root'); if (!root) throw new Error('Remote view root element is missing'); createRoot(root).render(<App />)
