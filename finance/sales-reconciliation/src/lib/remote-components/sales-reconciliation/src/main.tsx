import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  Add01Icon,
  Alert02Icon,
  ArchiveIcon,
  Download01Icon,
  FileSearchIcon,
  FileSpreadsheetIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  Loading02Icon,
  PlayIcon,
  RefreshCwIcon,
  Settings02Icon,
  Upload01Icon,
  UsersIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  CardContent,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger
} from '@xpert-ai/shadcn-ui'
import {
  executeAction,
  executeFileAction,
  localizedMessage,
  objectValue,
  requestData,
  requestFileAccess,
  responseRoot,
  startBridge,
  stringValue,
  tablePayload
} from './bridge'
import { CustomersView } from './customers-view'
import { DetailsView } from './details-view'
import { CreateBatchDialog, ExportDialog, ImportDialog } from './dialogs'
import { ExceptionsView } from './exceptions-view'
import { SalesReconciliationIdentityIcon } from './identity-icon'
import {
  batchFrom,
  customerFrom,
  exceptionFrom,
  invoiceFrom,
  overviewFrom,
  ruleFrom,
  runFrom
} from './model'
import { OverviewView } from './overview-view'
import { RulesView, type RuleInput } from './rules-view'
import { RunsView } from './runs-view'
import { ExecutionList } from './execution-records'
import { navigateView, openExecution, openProject, viewState } from './navigation'
import type {
  Batch,
  ExecutionReference,
  CustomerSummary,
  ExceptionCase,
  Invoice,
  JsonObject,
  Locale,
  ModuleKey,
  Rule,
  Run,
  SourceRole
} from './types'
import { EmptyState, StatusBadge } from './ui-helpers'

const NAV_ITEMS: Array<{ key: ModuleKey; zh: string; en: string; icon: React.ReactNode }> = [
  { key: 'overview', zh: '总览', en: 'Overview', icon: <Icon icon={LayoutDashboardIcon} /> },
  { key: 'details', zh: '发票明细', en: 'Invoices', icon: <Icon icon={FileSpreadsheetIcon} /> },
  { key: 'customers', zh: '客户汇总', en: 'Customers', icon: <Icon icon={UsersIcon} /> },
  { key: 'exceptions', zh: '异常复核', en: 'Exceptions', icon: <Icon icon={FileSearchIcon} /> },
  { key: 'rules', zh: '规则配置', en: 'Rules', icon: <Icon icon={Settings02Icon} /> },
  { key: 'runs', zh: '运行记录', en: 'Runs', icon: <Icon icon={HistoryIcon} /> }
]

function App() {
  const [locale, setLocale] = React.useState<Locale>('zh-Hans')
  const [ready, setReady] = React.useState(false)
  const [scopeVersion, setScopeVersion] = React.useState(0)
  const projectRef = React.useRef<string | undefined>(undefined)
  const scopeVersionRef = React.useRef(0)
  const [module, setModule] = React.useState<ModuleKey>('overview')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [batches, setBatches] = React.useState<Batch[]>([])
  const [batchId, setBatchId] = React.useState('')
  const [overview, setOverview] = React.useState<ReturnType<typeof overviewFrom>>()
  const [invoices, setInvoices] = React.useState<Invoice[]>([])
  const [customers, setCustomers] = React.useState<CustomerSummary[]>([])
  const [exceptions, setExceptions] = React.useState<ExceptionCase[]>([])
  const [rules, setRules] = React.useState<Rule[]>([])
  const [runs, setRuns] = React.useState<Run[]>([])
  const [selectedExceptionId, setSelectedExceptionId] = React.useState('')
  const [createOpen, setCreateOpen] = React.useState(false)
  const [importOpen, setImportOpen] = React.useState(false)
  const [exportOpen, setExportOpen] = React.useState(false)
  const [sealOpen, setSealOpen] = React.useState(false)
  const viewKeyRef = React.useRef('')
  const navigationRequest = React.useRef(0)
  const [exportRunId, setExportRunId] = React.useState('')
  const zh = locale === 'zh-Hans'
  const batch = batches.find((item) => item.id === batchId)

  const projectReady = batch?.workspaceSyncStatus === 'ready'

  React.useEffect(() => startBridge((nextLocale, query, viewKey, projectId) => {
    if (projectRef.current !== projectId) {
      projectRef.current = projectId
      scopeVersionRef.current += 1
      setScopeVersion(scopeVersionRef.current)
      setBatches([]); setBatchId(''); setOverview(undefined); setInvoices([]); setCustomers([]); setExceptions([]); setRules([]); setRuns([]); setError('')
      setImportOpen(false); setExportOpen(false); setSealOpen(false)
    }
    viewKeyRef.current = viewKey
    const state = viewState(query)
    setModule(state.tab)
    if (state.batchId === 'new') setCreateOpen(true)
    else if (state.batchId) setBatchId(state.batchId)
    setLocale(nextLocale)
    setReady(true)
  }), [])

  const loadBatches = React.useCallback(async (preferredId?: string) => {
    const version = scopeVersionRef.current
    const response = await requestData({ table: 'batches' }, { page: 1, pageSize: 100 })
    const next = tablePayload(response).items.map(batchFrom)
    if (version !== scopeVersionRef.current) return []
    setBatches(next)
    setBatchId((current) => (next.some(item => item.id === preferredId) ? preferredId! : '') || (next.some((item) => item.id === current) ? current : next[0]?.id ?? ''))
    return next
  }, [])

  const loadBatchData = React.useCallback(async (targetBatchId: string) => {
    if (!targetBatchId) return
    const version = scopeVersionRef.current
    const [overviewResponse, invoiceResponse, customerResponse, exceptionResponse, ruleResponse, runResponse] = await Promise.all([
      requestData({ table: 'overview', batchId: targetBatchId }),
      requestData({ table: 'invoices', batchId: targetBatchId }, { page: 1, pageSize: 100 }),
      requestData({ table: 'customers', batchId: targetBatchId }, { page: 1, pageSize: 100 }),
      requestData({ table: 'exceptions', batchId: targetBatchId }, { page: 1, pageSize: 100 }),
      requestData({ table: 'rules' }, { page: 1, pageSize: 100 }),
      requestData({ table: 'runs', batchId: targetBatchId }, { page: 1, pageSize: 100 })
    ])
    if (version !== scopeVersionRef.current) return
    const overviewRoot = responseRoot(overviewResponse)
    const item = objectValue(overviewRoot['item']) ?? objectValue(objectValue(overviewRoot['meta'])?.['detail'])
    setOverview(item ? overviewFrom(item) : undefined)
    setInvoices(tablePayload(invoiceResponse).items.map(invoiceFrom))
    setCustomers(tablePayload(customerResponse).items.map(customerFrom))
    setExceptions(tablePayload(exceptionResponse).items.map(exceptionFrom))
    setRules(tablePayload(ruleResponse).items.map(ruleFrom))
    setRuns(tablePayload(runResponse).items.map(runFrom))
  }, [])

  const refreshAll = React.useCallback(async (preferredId?: string) => {
    const next = await loadBatches(preferredId)
    const target = next.find(item => item.id === (preferredId || batchId))?.id || next[0]?.id
    if (target) await loadBatchData(target)
  }, [batchId, loadBatchData, loadBatches])

  React.useEffect(() => {
    if (!ready) return
    setBusy(true)
    loadBatches()
      .catch((cause) => setError(errorText(cause)))
      .finally(() => setBusy(false))
  }, [ready, scopeVersion, loadBatches])

  React.useEffect(() => {
    if (!batchId) {
      setOverview(undefined)
      return
    }
    setBusy(true)
    loadBatchData(batchId)
      .catch((cause) => setError(errorText(cause)))
      .finally(() => setBusy(false))
  }, [batchId, loadBatchData])

  React.useEffect(() => {
    if (!batchId || !runs.some((run) => run.status === 'queued' || run.status === 'running')) return
    const timer = window.setInterval(() => {
      void refreshAll(batchId).catch((cause) => setError(errorText(cause)))
    }, 2_500)
    return () => window.clearInterval(timer)
  }, [batchId, refreshAll, runs])

  const runAction = React.useCallback(async (
    actionKey: string,
    input: JsonObject,
    options: { refresh?: boolean; message?: string } = {}
  ) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = responseRoot(await executeAction(actionKey, input))
      if (result['success'] === false) throw new Error(localizedMessage(result['message'], locale) || (zh ? '操作失败' : 'Action failed'))
      if (options.refresh !== false) await refreshAll(batchId)
      if (options.message) setNotice(options.message)
      return result
    } catch (cause) {
      setError(errorText(cause))
      return undefined
    } finally {
      setBusy(false)
    }
  }, [batchId, locale, refreshAll, zh])

  const createBatch = async (input: { companyCode: string; companyName: string; fiscalYear: number; period: number }) => {
    const result = await runAction('create_batch', input, { refresh: false })
    const created = objectValue(result?.['data'])
    const id = stringValue(created?.['id'])
    if (!id) return false
    const projectId = stringValue(created?.['workspaceProjectId'])
    if (!projectId) return false
    try { await openProject(projectId, viewKeyRef.current, id, 'overview') }
    catch (cause) { setError(errorText(cause)); return false }
    setNotice(zh ? '对账项目已创建' : 'Reconciliation batch created')
    return true
  }

  const enterProject = async () => {
    if (!batchId) return
    const result = await runAction('open_project', { batchId }, { refresh: false })
    const projectId = stringValue(objectValue(result?.['data'])?.['workspaceProjectId'])
    if (!projectId) { await loadBatches(); return }
    try { await openProject(projectId, viewKeyRef.current, batchId, module) }
    catch (cause) { setError(errorText(cause)) }
  }

  const createRevision = async () => {
    if (!batchId) return false
    const result = await runAction('create_revision', { batchId }, { refresh: false })
    const created = objectValue(result?.['data'])
    const id = stringValue(created?.['id'])
    if (!id) return false
    await refreshAll(id)
    setNotice(zh ? '修订已创建' : 'Revision created')
    return true
  }

  const importSource = async (role: SourceRole, file: File) => {
    if (!batchId) return false
    setBusy(true)
    setError('')
    try {
      const result = responseRoot(await executeFileAction('upload_source', file, { batchId, role }))
      if (result['success'] === false) throw new Error(localizedMessage(result['message'], locale) || (zh ? '导入失败' : 'Import failed'))
      await refreshAll(batchId)
      setNotice(zh ? `${file.name} 导入成功` : `${file.name} imported`)
      return true
    } catch (cause) {
      setError(errorText(cause))
      return false
    } finally {
      setBusy(false)
    }
  }

  const exportWorkbook = async (
    selection: Record<'details' | 'customers' | 'exceptions' | 'audit', boolean>
  ) => {
    if (!batchId) return false
    const result = await runAction('export_batch', {
      batchId,
      runId: exportRunId || undefined,
      ...selection
    }, { refresh: false })
    const file = objectValue(objectValue(result?.['data'])?.['file'])
    const fileKey = stringValue(file?.['fileKey'])
    if (!fileKey) return false
    try {
      const grant = responseRoot(await requestFileAccess(fileKey, batchId))
      const url = stringValue(grant['url'])
      if (!url) throw new Error(zh ? '未获得下载地址' : 'Download URL was not returned')
      downloadUrl(url, stringValue(file?.['name']) || 'sales-reconciliation.xlsx')
      setExportOpen(false)
      setExportRunId('')
      setNotice(zh ? '对账结果已生成并开始下载' : 'Export generated and download started')
      await refreshAll(batchId)
      return true
    } catch (cause) {
      setError(errorText(cause))
      return false
    }
  }

  const openExecutionRecord = async (execution: ExecutionReference) => {
    const request = ++navigationRequest.current
    setError(''); setNotice('')
    try {
      await navigateView(viewKeyRef.current, batchId, module)
      await openExecution(execution)
      if (request === navigationRequest.current) setError('')
    } catch (cause) { if (request === navigationRequest.current) setError(errorText(cause)) }
  }

  const openException = (idOrInvoiceId: string) => {
    const item = exceptions.find((candidate) => candidate.id === idOrInvoiceId || candidate.invoiceRecordId === idOrInvoiceId)
    if (item) setSelectedExceptionId(item.id)
    setModule('exceptions')
  }

  if (!ready) return <div className="sr-loading"><Icon icon={Loading02Icon} /><span>Loading Workbench…</span></div>

  return (
    <TooltipProvider>
      <main className={`sr-app text-base sr-module-${module}`}>
        <header className="sr-header">
          <div className="sr-brand">
            <span><SalesReconciliationIdentityIcon /></span>
            <div><h1>{zh ? '销售对账工作台' : 'Sales Reconciliation Workbench'}</h1><p>{zh ? 'SAP × 金税 · 异常复核 · 可审计封账' : 'SAP × Golden Tax · review · auditable close'}</p></div>
          </div>
          <div className="sr-header-context">
            {batch ? (
              <>
                <Select value={batchId} onValueChange={setBatchId}>
                  <SelectTrigger className="sr-batch-select" size="sm"><SelectValue /></SelectTrigger>
                  <SelectContent position="popper" align="start">{batches.map((item) => <SelectItem key={item.id} value={item.id}>{item.batchCode}</SelectItem>)}</SelectContent>
                </Select>
                <div className="sr-period"><strong>{batch.companyName}</strong><span>{batch.fiscalYear}-{String(batch.period).padStart(2, '0')}</span></div>
                <StatusBadge status={batch.status} locale={locale} />
                {!projectReady && <div className="sr-project-recovery flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words text-muted-foreground">{batch.workspaceSyncError || (zh ? '此批次尚未关联项目，关联后可在 ChatKit 使用。' : 'Link this batch to a project to use it in ChatKit.')}</span>
                  <Button variant="outline" size="sm" disabled={busy || !batch.canRetryProject} onClick={() => void enterProject()}>{zh ? '关联 / 重试项目' : 'Link / retry project'}</Button>
                </div>}
              </>
            ) : <span>{zh ? '尚未创建批次' : 'No batch created'}</span>}
          </div>
          <div className="sr-header-actions">
            <TooltipButton label={zh ? '刷新' : 'Refresh'} disabled={busy} onClick={() => void refreshAll(batchId)} icon={<Icon icon={RefreshCwIcon} />} />
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(true)}><Icon icon={Add01Icon} />{zh ? '新建' : 'New'}</Button>
            <Button variant="outline" size="sm" disabled={!projectReady || !batch || batch.status === 'sealed'} onClick={() => setImportOpen(true)}><Icon icon={Upload01Icon} />{zh ? '导入' : 'Import'}</Button>
            <Button variant="outline" size="sm" disabled={!projectReady || !batch} onClick={() => setExportOpen(true)}><Icon icon={Download01Icon} />{zh ? '导出' : 'Export'}</Button>
            <Button size="sm" disabled={!projectReady || !batch || batch.status === 'sealed' || busy} onClick={() => void runAction('start_run', { batchId }, { message: zh ? '对账任务已进入队列' : 'Reconciliation queued' })}><Icon icon={PlayIcon} />{zh ? '执行对账' : 'Run'}</Button>
          </div>
        </header>

        <nav className="sr-nav" aria-label={zh ? '销售对账模块' : 'Sales reconciliation modules'}>
          {NAV_ITEMS.map((item) => (
            <button key={item.key} className={module === item.key ? 'active' : ''} onClick={() => setModule(item.key)}>
              {item.icon}<span>{zh ? item.zh : item.en}</span>
              {item.key === 'exceptions' && exceptions.filter((item) => item.status === 'open').length > 0 && <Badge>{exceptions.filter((item) => item.status === 'open').length}</Badge>}
            </button>
          ))}
          <span className="sr-nav-spacer" />
          {batch && <ExecutionList locale={locale} runs={runs} onOpen={(execution) => { void openExecutionRecord(execution) }} />}
          {batch?.status === 'sealed'
            ? <Button variant="outline" size="sm" disabled={!projectReady} onClick={() => void createRevision()}><Icon icon={ArchiveIcon} />{zh ? '创建修订' : 'Create revision'}</Button>
            : <Button variant="outline" size="sm" disabled={!projectReady || !batch || batch.status !== 'reviewing'} onClick={() => setSealOpen(true)}><Icon icon={ArchiveIcon} />{zh ? '封账' : 'Seal'}</Button>}
        </nav>

        {(error || notice) && <div className={error ? 'sr-banner error' : 'sr-banner success'}>{error ? <Icon icon={Alert02Icon} /> : <span>✓</span>}<p>{error || notice}</p><button onClick={() => { setError(''); setNotice('') }}>×</button></div>}

        <section className={`sr-content sr-content-${module}`}>
          {!batch ? (
            <Card><CardContent><EmptyState title={zh ? '创建第一个对账批次' : 'Create your first batch'} description={zh ? '确定公司与期间后，再导入四类 demo 或业务工作簿。' : 'Choose company and period, then import four source workbooks.'} /><Button className="sr-empty-action" size="sm" onClick={() => setCreateOpen(true)}><Icon icon={Add01Icon} />{zh ? '新建批次' : 'New batch'}</Button></CardContent></Card>
          ) : module === 'overview' && overview ? (
            <OverviewView locale={locale} batch={batch} totals={overview.totals} sourceReadiness={overview.sourceReadiness} exceptions={overview.priorityExceptions} audit={overview.recentAudit} runs={runs} onOpenExecution={(execution) => { void openExecutionRecord(execution) }} onOpenException={openException} onImport={() => { if (projectReady) setImportOpen(true); else setError(zh ? '请先关联销售对账项目。' : 'Link the reconciliation project first.') }} />
          ) : module === 'details' ? (
            <DetailsView batchId={batchId} locale={locale} invoices={invoices} busy={busy || !projectReady} onOpenException={openException} onSave={async (changes) => Boolean(await runAction('save_invoice_drafts', { batchId, changes, changeSummary: 'Workbench 批量补全发票受控字段' }, { message: zh ? '受控字段草稿已保存' : 'Governed drafts saved' }))} />
          ) : module === 'customers' ? (
            <CustomersView locale={locale} customers={customers} onOpenCustomerException={(customerCode) => {
              const invoice = invoices.find((item) => item.customerCode === customerCode && item.status !== 'matched')
              if (invoice) openException(invoice.id)
            }} />
          ) : module === 'exceptions' ? (
            <ExceptionsView locale={locale} exceptions={exceptions} selectedId={selectedExceptionId} busy={busy || !projectReady} onSelect={setSelectedExceptionId} onSubmit={async (input) => Boolean(await runAction('submit_exception_review', { batchId, ...input, changeSummary: `Workbench 复核：${input.decision}；${input.reviewNote}` }, { message: zh ? '异常复核已提交' : 'Exception review submitted' }))} />
          ) : module === 'rules' ? (
            <RulesView locale={locale} rules={rules} busy={busy || !projectReady || !projectRef.current} onSave={async (input: RuleInput) => Boolean(await runAction('upsert_rule', { ...input, changeSummary: `Workbench 创建规则版本：${input.name}` }, { message: zh ? '规则新版本已保存' : 'Rule version saved' }))} onToggle={async (rule, active) => Boolean(await runAction('set_rule_status', { ruleId: rule.id, status: active ? 'active' : 'paused', changeSummary: `Workbench 创建规则状态版本：${rule.name} → ${active ? 'active' : 'paused'}` }, { message: zh ? '规则状态新版本已保存' : 'Rule status version saved' }))} />
          ) : (
            <RunsView locale={locale} onOpenExecution={(execution) => { void openExecutionRecord(execution) }} runs={runs} busy={busy} onRefresh={() => void refreshAll(batchId)} onExport={(runId) => { setExportRunId(runId); setExportOpen(true) }} />
          )}
        </section>

        <CreateBatchDialog locale={locale} open={createOpen} busy={busy} onOpenChange={setCreateOpen} onCreate={createBatch} />
        <ImportDialog locale={locale} open={importOpen} busy={busy} readiness={batch?.sourceReadiness ?? {}} onOpenChange={setImportOpen} onImport={importSource} />
        <ExportDialog locale={locale} open={exportOpen} busy={busy} onOpenChange={setExportOpen} onExport={exportWorkbook} />
        <AlertDialog open={sealOpen} onOpenChange={setSealOpen}>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>{zh ? '确认封账当前批次？' : 'Seal this batch?'}</AlertDialogTitle><AlertDialogDescription>{zh ? '封账后批次不可修改，只能创建新修订；未解决高风险异常会阻止操作。' : 'Sealed batches are immutable; unresolved high-risk cases block sealing.'}</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>{zh ? '取消' : 'Cancel'}</AlertDialogCancel><AlertDialogAction onClick={() => void runAction('seal_batch', { batchId, changeSummary: 'Workbench 确认销售对账批次封账' }, { message: zh ? '批次已封账' : 'Batch sealed' }).then((result) => { if (result) setSealOpen(false) })}>{zh ? '确认封账' : 'Seal batch'}</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </main>
    </TooltipProvider>
  )
}

function TooltipButton(props: { label: string; disabled: boolean; onClick: () => void; icon: React.ReactNode }) {
  return <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={props.label} disabled={props.disabled} onClick={props.onClick}>{props.icon}</Button></TooltipTrigger><TooltipContent>{props.label}</TooltipContent></Tooltip>
}

function downloadUrl(url: string, fileName: string) {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

createRoot(document.getElementById('root')!).render(<App />)
