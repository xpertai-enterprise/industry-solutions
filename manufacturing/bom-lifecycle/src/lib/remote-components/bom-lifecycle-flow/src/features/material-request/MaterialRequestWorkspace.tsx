import * as React from 'react'
import {
  ArrowLeft02Icon,
  BotIcon,
  BoxesIcon,
  CancelCircleIcon,
  DatabaseIcon,
  FileAddIcon,
  FlaskConicalIcon,
  HistoryIcon,
  PackageCheckIcon,
  PackageSearchIcon,
  SendIcon,
  ShieldAlertIcon,
  SparklesIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  DialogTrigger, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea, cn
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bridge'
import { StepWorkspaceShell } from '../../step-shell/StepWorkspaceShell'
import type { StepWorkspaceProps } from '../../shared/contracts'
import type { MessageKey } from '../../i18n'
import { actionSucceeded, displayValue, requestItem, uniqueKey } from '../../shared/data'
import { Pager } from '../../shared/pager'
import { LoadingBlock, StatusBadge } from '../../shared/status'
import { useRemoteTable } from '../../shared/use-remote-table'
import { WorkflowStrip } from '../../shared/workflow-strip'

interface MaterialDraft {
  placeholderKey: string
  proposedName: string
  voltage: string
  power: string
  mounting: string
  terminalDirection: string
}

interface ResolutionDraft { materialNo: string; materialName: string; resolutionMode: 'reuse' | 'new_code' }

const EMPTY_DRAFT: MaterialDraft = { placeholderKey: '', proposedName: '', voltage: '690V', power: '', mounting: 'B3', terminalDirection: '' }

export function MaterialRequestWorkspace(props: StepWorkspaceProps) {
  const { caseId, overview, i18n } = props
  const requests = useRemoteTable('material_requests', caseId, 20)
  const lines = useRemoteTable('bom_lines', caseId, 20)
  const materials = useRemoteTable('formal_materials', caseId, 12)
  const [technicalBom, setTechnicalBom] = React.useState<JsonObject>()
  const [selectedId, setSelectedId] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [createOpen, setCreateOpen] = React.useState(false)
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [draft, setDraft] = React.useState<MaterialDraft>(EMPTY_DRAFT)
  const [resolution, setResolution] = React.useState<ResolutionDraft>({ materialNo: '', materialName: '', resolutionMode: 'reuse' })
  const [cancelReason, setCancelReason] = React.useState('')
  const activeRequests = requests.items.filter((item) => !['coded', 'cancelled'].includes(stringValue(item['status'])))
  const historicalRequests = requests.items.filter((item) => ['coded', 'cancelled'].includes(stringValue(item['status'])))
  const selectedRequest = activeRequests.find((item) => stringValue(item['id']) === selectedId) ?? activeRequests[0]
  const placeholderLines = lines.items.filter((line) => stringValue(line['materialReferenceStatus']) === 'placeholder')
  const revision = numberValue(overview['revision'])

  const loadBom = React.useCallback(async () => setTechnicalBom(await requestItem('technical_bom', caseId)), [caseId])
  React.useEffect(() => { void loadBom() }, [loadBom])
  React.useEffect(() => {
    if ((!selectedId || !activeRequests.some((item) => stringValue(item['id']) === selectedId)) && activeRequests.length) setSelectedId(stringValue(activeRequests[0]?.['id']))
    if (!activeRequests.length && selectedId) setSelectedId('')
    if (!draft.placeholderKey && placeholderLines.length) {
      const line = placeholderLines[0]
      setDraft((current) => ({ ...current, placeholderKey: stringValue(line?.['lineKey']), proposedName: stringValue(line?.['materialName']) }))
    }
  }, [activeRequests, draft.placeholderKey, placeholderLines, selectedId])
  React.useEffect(() => {
    setResolution({ materialNo: '', materialName: stringValue(selectedRequest?.['proposedName']), resolutionMode: 'reuse' })
    setCancelReason('')
  }, [selectedId, selectedRequest?.['id']])

  const refresh = async () => {
    await Promise.all([requests.refresh(), lines.refresh(), materials.refresh(), loadBom(), props.onRefreshOverview()])
  }

  const createRequest = async () => {
    if (!technicalBom) return
    setBusy(true)
    try {
      const result = await remoteBridge.executeAction('create_material_request', {
        caseId, expectedRevision: revision, technicalBomId: stringValue(technicalBom['id']),
        placeholderKey: draft.placeholderKey.trim(), proposedName: draft.proposedName.trim(),
        characteristics: { voltage: draft.voltage.trim(), power: draft.power.trim(), mounting: draft.mounting.trim(), terminalDirection: draft.terminalDirection.trim() },
        changeSummary: `Request new material ${draft.placeholderKey.trim()}`, idempotencyKey: uniqueKey('create-material-request')
      })
      if (!actionSucceeded(result)) throw new Error('create_material_request')
      remoteBridge.notify('success', i18n.t('material.created'))
      setCreateOpen(false)
      await refresh()
    } catch {
      remoteBridge.notify('error', i18n.t('workspace.actionFailed'))
    } finally { setBusy(false) }
  }

  const missing = [draft.placeholderKey, draft.proposedName, draft.voltage, draft.power, draft.mounting, draft.terminalDirection].filter((value) => !value.trim()).length
  const openCount = numberValue(objectValue(overview['counts'])?.['openMaterialRequestCount'])
  const selectedStatus = stringValue(selectedRequest?.['status'])
  const selectedOpen = Boolean(selectedRequest) && !['coded', 'cancelled'].includes(selectedStatus)

  const mutateRequest = async (actionKey: 'submit_material_request' | 'resolve_material_request' | 'cancel_material_request', input: JsonObject, successKey: MessageKey) => {
    if (!selectedRequest) return
    setBusy(true)
    try {
      const result = await remoteBridge.executeAction(actionKey, {
        caseId, expectedRevision: revision, materialRequestId: stringValue(selectedRequest['id']), ...input,
        changeSummary: `${actionKey} ${stringValue(selectedRequest['placeholderKey'])}`, idempotencyKey: uniqueKey(actionKey)
      })
      if (!actionSucceeded(result)) throw new Error(actionKey)
      remoteBridge.notify('success', i18n.t(successKey))
      await refresh()
    } catch {
      remoteBridge.notify('error', i18n.t('workspace.actionFailed'))
    } finally { setBusy(false) }
  }

  const chooseMaterial = (item: JsonObject) => setResolution({
    materialNo: stringValue(item['materialNo']), materialName: stringValue(item['materialName']), resolutionMode: 'reuse'
  })

  const sendToAgent = async () => {
    if (!selectedRequest) return
    setBusy(true)
    try {
      const requestId = stringValue(selectedRequest['id'])
      const prompt = i18n.locale === 'zh-Hans'
        ? `请协助处理 BOM Case ${caseId} 的新物料申请。先调用 bom_lifecycle_get_material_requests 读取申请，再调用 bom_lifecycle_search_formal_materials 查重。若存在可信可复用物料，说明理由并调用 bom_lifecycle_resolve_material_request 回写；若必须新增编码，先调用 bom_lifecycle_submit_material_request，等待主数据工程师提供正式编码后再回写。不要锁定技术 BOM，也不要无依据取消申请。\n当前申请ID: ${requestId}\n占位键: ${stringValue(selectedRequest['placeholderKey'])}\n建议名称: ${stringValue(selectedRequest['proposedName'])}\n特征: ${displayValue(selectedRequest['characteristics'])}`
        : `Help process the new-material request for BOM Case ${caseId}. First call bom_lifecycle_get_material_requests, then bom_lifecycle_search_formal_materials for duplicate checking. Reuse a governed material only with evidence; otherwise submit the request and wait for a formal code. Do not lock the Technical BOM or cancel without evidence.\nRequest: ${requestId}\nPlaceholder: ${stringValue(selectedRequest['placeholderKey'])}\nProposed name: ${stringValue(selectedRequest['proposedName'])}\nCharacteristics: ${displayValue(selectedRequest['characteristics'])}`
      const result = await remoteBridge.invokeClientCommand('assistant.chat.send_message', {
        text: prompt,
        clientMessageId: `material-request:${requestId}:${Date.now()}`,
        followUpMode: 'queue',
        state: { bomLifecycle: { action: 'process_material_request', caseId, materialRequestId: requestId } }
      })
      if (result['success'] === false) throw new Error('assistant_chat_unavailable')
      remoteBridge.notify('success', i18n.t('material.sentToAgent'))
    } catch {
      remoteBridge.notify('error', i18n.t('material.agentUnavailable'))
    } finally { setBusy(false) }
  }

  const simulateAllApprovals = async () => {
    if (!technicalBom || !props.developmentMode) return
    setBusy(true)
    try {
      const result = await remoteBridge.executeAction('simulate_approve_all_material_requests', {
        caseId,
        expectedRevision: revision,
        technicalBomId: stringValue(technicalBom['id']),
        developmentOverride: true,
        changeSummary: 'Development simulation: approve all material requests, assign formal codes and revalidate Technical BOM',
        idempotencyKey: uniqueKey('simulate-material-approval-all')
      })
      if (!actionSucceeded(result)) throw new Error('simulate_approve_all_material_requests')
      remoteBridge.notify('success', i18n.t('material.simulationCompleted'))
      await refresh()
      props.onNavigate('technical-bom')
    } catch {
      remoteBridge.notify('error', i18n.t('workspace.actionFailed'))
    } finally { setBusy(false) }
  }

  return <StepWorkspaceShell
    title={i18n.t('material.title')} subtitle={i18n.t('material.subtitle')} role={i18n.t('material.role')}
    status={openCount ? i18n.t('material.openCount', { count: openCount }) : i18n.t('material.noRequest')}
    version={selectedRequest ? stringValue(selectedRequest['externalRequestId']) || 'MR draft' : 'MR-R0'} overview={overview} i18n={i18n}
    refreshing={requests.loading} readOnly={props.readOnly} onBack={props.onBack} onRefresh={() => void refresh()}
    actions={<><Button size="sm" variant="outline" onClick={() => props.onNavigate('technical-bom')}><Icon icon={ArrowLeft02Icon} className="size-4" />{i18n.t('material.backToBom')}</Button><Button size="sm" variant="outline" onClick={() => setHistoryOpen(true)}><Icon icon={HistoryIcon} className="size-4" />{i18n.t('material.history')} ({historicalRequests.length})</Button>{props.developmentMode && <AlertDialog><AlertDialogTrigger asChild><Button size="sm" variant="secondary" disabled={!technicalBom || busy}><Icon icon={FlaskConicalIcon} className="size-4" />{i18n.t('material.simulateAll')}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t('material.simulateTitle')}</AlertDialogTitle><AlertDialogDescription>{i18n.t('material.simulateDescription', { count: activeRequests.length })}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{i18n.t('actions.cancel')}</AlertDialogCancel><AlertDialogAction onClick={() => void simulateAllApprovals()}>{i18n.t('material.confirmSimulation')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>}<Dialog open={createOpen} onOpenChange={setCreateOpen}><DialogTrigger asChild><Button size="sm" disabled={!technicalBom}><Icon icon={FileAddIcon} className="size-4" />{i18n.t('material.create')}</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>{i18n.t('material.createTitle')}</DialogTitle><DialogDescription>{i18n.t('material.createDescription')}</DialogDescription></DialogHeader><div className="grid gap-3 sm:grid-cols-2"><Field label={i18n.t('material.placeholderKey')} value={draft.placeholderKey} onChange={(value) => setDraft({ ...draft, placeholderKey: value })} /><Field label={i18n.t('material.proposedName')} value={draft.proposedName} onChange={(value) => setDraft({ ...draft, proposedName: value })} /><Field label={i18n.t('material.voltage')} value={draft.voltage} onChange={(value) => setDraft({ ...draft, voltage: value })} /><Field label={i18n.t('material.power')} value={draft.power} onChange={(value) => setDraft({ ...draft, power: value })} /><Field label={i18n.t('material.mounting')} value={draft.mounting} onChange={(value) => setDraft({ ...draft, mounting: value })} /><Field label={i18n.t('material.terminalDirection')} value={draft.terminalDirection} onChange={(value) => setDraft({ ...draft, terminalDirection: value })} /></div><DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>{i18n.t('actions.cancel')}</Button><Button disabled={busy || missing > 0} onClick={() => void createRequest()}>{i18n.t('material.submit')}</Button></DialogFooter></DialogContent></Dialog></>}
  >
    <div className="grid gap-3 md:grid-cols-[340px_minmax(0,1fr)]">
      <section className="overflow-hidden rounded-lg border bg-card"><div className="border-b p-4"><div className="flex items-center justify-between"><h2 className="font-semibold">{i18n.t('material.activeQueue')}</h2><StatusBadge label={String(activeRequests.length)} tone={activeRequests.length ? 'warning' : 'success'} /></div><p className="mt-1 text-xs text-muted-foreground">{i18n.t('material.requestsHint')}</p></div>{requests.loading ? <LoadingBlock label={i18n.t('state.loading')} /> : <div className="max-h-[650px] overflow-auto p-2">{activeRequests.map((request) => { const id = stringValue(request['id']); const status = stringValue(request['status']); return <button type="button" key={id} className={cn('mb-1 w-full rounded-md border p-3 text-left', id === stringValue(selectedRequest?.['id']) ? 'border-primary/40 bg-primary/5' : 'border-transparent hover:border-border')} onClick={() => setSelectedId(id)}><div className="flex items-start justify-between gap-2"><p className="font-medium">{stringValue(request['proposedName'])}</p><StatusBadge label={status} tone={materialStatusTone(status)} /></div><p className="mt-1 font-mono text-xs text-muted-foreground">{stringValue(request['externalRequestId']) || stringValue(request['placeholderKey'])}</p></button>})}{!activeRequests.length && <div className="grid min-h-52 place-items-center px-5 text-center text-sm text-muted-foreground"><div><Icon icon={PackageCheckIcon} className="mx-auto mb-3 size-7 text-emerald-600" /><p className="font-medium text-foreground">{i18n.t('material.queueCleared')}</p><p className="mt-2 text-xs leading-5">{i18n.t('material.queueClearedHint')}</p></div></div>}</div>}<Pager page={requests.page} pageSize={requests.pageSize} total={requests.total} loading={requests.loading} i18n={i18n} onPrevious={requests.previous} onNext={requests.next} /></section>
      <section className="space-y-3">
        <section className="rounded-lg border bg-card"><div className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><div className="flex items-center gap-2"><Icon icon={BoxesIcon} className="size-4 text-primary" /><div><h2 className="font-semibold">{selectedRequest ? stringValue(selectedRequest['proposedName']) : i18n.t('material.processing')}</h2><p className="mt-1 font-mono text-xs text-muted-foreground">{selectedRequest ? stringValue(selectedRequest['placeholderKey']) : i18n.t('material.selectRequest')}</p></div></div>{selectedRequest && <Button size="sm" variant="outline" onClick={() => setDetailOpen(true)}>{i18n.t('material.viewDetails')}</Button>}</div>
          {selectedRequest ? <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_300px]"><div><div className="flex gap-2"><Input value={materials.search} onChange={(event) => materials.setSearch(event.target.value)} placeholder={i18n.t('material.searchPlaceholder')} onKeyDown={(event) => { if (event.key === 'Enter') void materials.searchNow() }} /><Button variant="outline" onClick={() => void materials.searchNow()} disabled={materials.loading}><Icon icon={PackageSearchIcon} className="size-4" />{i18n.t('material.searchSimilar')}</Button></div><div className="mt-3 max-h-[420px] overflow-auto rounded-lg border"><Table><TableHeader><TableRow><TableHead>{i18n.t('technicalBom.materialNo')}</TableHead><TableHead>{i18n.t('technicalBom.materialName')}</TableHead><TableHead>{i18n.t('technicalBom.roleField')}</TableHead>{!props.readOnly && <TableHead className="w-20">{i18n.t('material.operation')}</TableHead>}</TableRow></TableHeader><TableBody>{materials.items.map((item) => <TableRow key={stringValue(item['materialNo'])}><TableCell className="font-mono text-xs">{stringValue(item['materialNo'])}</TableCell><TableCell>{stringValue(item['materialName'])}</TableCell><TableCell>{stringValue(item['componentRole']) || '—'}</TableCell>{!props.readOnly && <TableCell><Button size="sm" variant="outline" onClick={() => chooseMaterial(item)}>{i18n.t('material.choose')}</Button></TableCell>}</TableRow>)}</TableBody></Table>{!materials.items.length && <div className="grid min-h-32 place-items-center text-sm text-muted-foreground"><div className="text-center"><Icon icon={DatabaseIcon} className="mx-auto mb-2 size-5" />{i18n.t('material.noSimilar')}</div></div>}</div></div>
            <div className="space-y-3 rounded-lg border bg-muted/20 p-4"><h3 className="font-semibold">{i18n.t('material.processing')}</h3><label className="space-y-1 text-sm"><span>{i18n.t('material.resolutionMode')}</span><Select value={resolution.resolutionMode} onValueChange={(value) => setResolution({ ...resolution, resolutionMode: value as ResolutionDraft['resolutionMode'] })} disabled={!selectedOpen || props.readOnly}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="reuse">{i18n.t('material.reuseExisting')}</SelectItem><SelectItem value="new_code">{i18n.t('material.assignNewCode')}</SelectItem></SelectContent></Select></label><Field label={i18n.t('technicalBom.materialNo')} value={resolution.materialNo} onChange={(value) => setResolution({ ...resolution, materialNo: value })} disabled={!selectedOpen || props.readOnly} /><Field label={i18n.t('technicalBom.materialName')} value={resolution.materialName} onChange={(value) => setResolution({ ...resolution, materialName: value })} disabled={!selectedOpen || props.readOnly} />{!props.readOnly && <><Button className="w-full" disabled={!selectedOpen || busy || !resolution.materialNo.trim()} onClick={() => void mutateRequest('resolve_material_request', { materialNo: resolution.materialNo, materialName: resolution.materialName, resolutionMode: resolution.resolutionMode }, 'material.resolved')}><Icon icon={PackageCheckIcon} className="size-4" />{i18n.t('material.resolve')}</Button>{selectedStatus === 'draft' || selectedStatus === 'rejected' ? <Button className="w-full" variant="outline" disabled={busy} onClick={() => void mutateRequest('submit_material_request', {}, 'material.submitted')}><Icon icon={SendIcon} className="size-4" />{i18n.t('material.submit')}</Button> : null}<Button className="w-full" variant="secondary" disabled={!selectedOpen || busy} onClick={() => void sendToAgent()}><Icon icon={SparklesIcon} className="size-4" />{i18n.t('material.askAgent')}</Button><AlertDialog><AlertDialogTrigger asChild><Button className="w-full" variant="outline" disabled={!selectedOpen || busy}><Icon icon={CancelCircleIcon} className="size-4" />{i18n.t('material.cancelRequest')}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t('material.cancelTitle')}</AlertDialogTitle><AlertDialogDescription>{i18n.t('material.cancelDescription')}</AlertDialogDescription></AlertDialogHeader><Textarea value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder={i18n.t('material.cancelReason')} /><AlertDialogFooter><AlertDialogCancel>{i18n.t('actions.cancel')}</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={cancelReason.trim().length < 3} onClick={() => void mutateRequest('cancel_material_request', { reason: cancelReason.trim() }, 'material.cancelled')}>{i18n.t('material.confirmCancel')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></>}<div className="flex items-start gap-2 rounded-md bg-background p-3 text-xs text-muted-foreground"><Icon icon={BotIcon} className="mt-0.5 size-4 shrink-0" />{i18n.t('material.agentBoundary')}</div></div></div> : <div className="grid min-h-[420px] place-items-center px-8 text-center"><div><Icon icon={PackageCheckIcon} className="mx-auto size-10 text-emerald-600" /><h3 className="mt-4 font-semibold">{i18n.t('material.queueCleared')}</h3><p className="mt-2 max-w-lg text-sm leading-6 text-muted-foreground">{i18n.t('material.queueClearedHint')}</p><Button className="mt-5" variant="outline" onClick={() => props.onNavigate('technical-bom')}><Icon icon={ArrowLeft02Icon} className="size-4" />{i18n.t('material.backToBom')}</Button></div></div>}
        </section>
        <section className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4"><div className="flex gap-2"><Icon icon={ShieldAlertIcon} className="mt-0.5 size-4 shrink-0 text-amber-700" /><div><h2 className="font-semibold">{i18n.t('material.writebackTitle')}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{i18n.t('material.writebackBoundary')}</p></div></div></section>
      </section>
    </div>
    <Dialog open={detailOpen} onOpenChange={setDetailOpen}><DialogContent><DialogHeader><DialogTitle>{i18n.t('material.detail')}</DialogTitle><DialogDescription>{i18n.t('material.detailDescription')}</DialogDescription></DialogHeader>{selectedRequest && <dl className="grid gap-4 sm:grid-cols-2"><Detail label={i18n.t('material.placeholderKey')} value={stringValue(selectedRequest['placeholderKey'])} /><Detail label={i18n.t('material.proposedName')} value={stringValue(selectedRequest['proposedName'])} /><Detail label={i18n.t('workspace.status')} value={stringValue(selectedRequest['status'])} /><Detail label={i18n.t('material.characteristics')} value={displayValue(selectedRequest['characteristics'])} /><Detail label={i18n.t('material.externalSystem')} value={stringValue(selectedRequest['externalSystem']) || '—'} /><Detail label={i18n.t('material.externalStatus')} value={stringValue(selectedRequest['externalStatus']) || '—'} /><Detail label={i18n.t('material.externalRequest')} value={stringValue(selectedRequest['externalRequestId']) || '—'} /><Detail label={i18n.t('technicalBom.materialNo')} value={stringValue(selectedRequest['materialNo']) || '—'} /></dl>}</DialogContent></Dialog>
    <Dialog open={historyOpen} onOpenChange={setHistoryOpen}><DialogContent className="max-w-3xl"><DialogHeader><DialogTitle>{i18n.t('material.history')}</DialogTitle><DialogDescription>{i18n.t('material.historyDescription')}</DialogDescription></DialogHeader><div className="max-h-[520px] overflow-auto rounded-lg border"><Table><TableHeader><TableRow><TableHead>{i18n.t('material.proposedName')}</TableHead><TableHead>{i18n.t('material.placeholderKey')}</TableHead><TableHead>{i18n.t('workspace.status')}</TableHead><TableHead>{i18n.t('technicalBom.materialNo')}</TableHead></TableRow></TableHeader><TableBody>{historicalRequests.map((request) => <TableRow key={stringValue(request['id'])}><TableCell>{stringValue(request['proposedName'])}</TableCell><TableCell className="font-mono text-xs">{stringValue(request['placeholderKey'])}</TableCell><TableCell><StatusBadge label={stringValue(request['status'])} tone={materialStatusTone(stringValue(request['status']))} /></TableCell><TableCell className="font-mono text-xs">{stringValue(request['materialNo']) || '—'}</TableCell></TableRow>)}</TableBody></Table>{!historicalRequests.length && <div className="grid min-h-32 place-items-center text-sm text-muted-foreground">{i18n.t('material.noHistory')}</div>}</div></DialogContent></Dialog>
    <WorkflowStrip i18n={i18n} evidence={`${requests.total} ${i18n.t('material.requests')}`} agent={i18n.t('workspace.completed')} version={selectedRequest ? stringValue(selectedRequest['externalRequestId']) || 'MR draft' : 'MR-R0'} gate={openCount ? i18n.t('material.waitingMasterData') : i18n.t('workspace.ready')} gateTone={openCount ? 'warning' : 'success'} />
  </StepWorkspaceShell>
}

function Field({ label, value, onChange, disabled = false }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) { return <label className="space-y-1 text-sm"><span>{label}</span><Input value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} /></label> }
function Detail({ label, value }: { label: string; value: string }) { return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-words text-sm font-medium">{value}</dd></div> }

function materialStatusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'coded') return 'success'
  if (status === 'cancelled') return 'neutral'
  if (status === 'rejected') return 'danger'
  return 'warning'
}
