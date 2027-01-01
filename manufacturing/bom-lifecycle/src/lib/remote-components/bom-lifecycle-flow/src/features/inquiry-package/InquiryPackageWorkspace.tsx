import * as React from 'react'
import {
  ArrowRight02Icon,
  BotIcon,
  Cancel01Icon,
  ExternalLinkIcon,
  FileSearchIcon,
  FileUpIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  Link02Icon,
  Loading02Icon,
  RefreshCwIcon,
  Search01Icon,
  ShieldAlertIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bridge'
import { StepWorkspaceShell } from '../../step-shell/StepWorkspaceShell'
import type { StepWorkspaceProps } from '../../shared/contracts'
import { actionMessage } from '../../shared/action-result'
import { actionSucceeded, uniqueKey } from '../../shared/data'
import { ActionTooltip } from '../../shared/action-tooltip'
import { Pager } from '../../shared/pager'
import { LoadingBlock, StatusBadge } from '../../shared/status'
import { useRemoteTable } from '../../shared/use-remote-table'
import { WorkflowStrip } from '../../shared/workflow-strip'
import { resolveNextFlowStep } from '../../navigation'
import { documentCategoryLabel, documentProcessorLabel, documentStatusPresentation, sourceTypeLabel } from './document-display'
import {
  allowedUploadSourceTypesFromOverview,
  defaultUploadSourceTypeFromOverview
} from './upload-source-types'
import {
  isUploadableSourceType,
  type UploadableSourceType
} from '../../../../../domain/source-document-type.catalog'

export function InquiryPackageWorkspace(props: StepWorkspaceProps) {
  const { caseId, overview, i18n } = props
  const sources = useRemoteTable('sources', caseId, 20)
  const catalog = useRemoteTable('source_catalog', caseId, 20)
  const ocrConnections = useRemoteTable('processor_connections', caseId, 50)
  const [busy, setBusy] = React.useState('')
  const [catalogOpen, setCatalogOpen] = React.useState(false)
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [uploadFile, setUploadFile] = React.useState<File>()
  const [uploadSourceType, setUploadSourceType] = React.useState<UploadableSourceType>('inquiry_form')
  const [uploadProcessor, setUploadProcessor] = React.useState('default')
  const [uploadSpreadsheetMode, setUploadSpreadsheetMode] = React.useState('form_document')
  const [transformerIntegration, setTransformerIntegration] = React.useState('')
  const [actionError, setActionError] = React.useState('')
  const revision = numberValue(overview['revision'])
  const caseKnowledgeScope = objectValue(overview['caseKnowledgeScope'])
  const scopeReady = stringValue(caseKnowledgeScope?.['status']) === 'active'
  const sourceFolder = objectValue(objectValue(caseKnowledgeScope?.['layerFolders'])?.['source'])
  const sourceKnowledgebaseId = stringValue(sourceFolder?.['knowledgebaseId'])
  const sourceFolderId = stringValue(sourceFolder?.['folderId'])
  const sourceFolderReady = Boolean(sourceKnowledgebaseId && sourceFolderId)
  const readyCount = sources.items.filter((source) => ['finish', 'recognized', 'ready'].includes(stringValue(source['platformStatus']) || stringValue(source['status']))).length
  const nextStep = resolveNextFlowStep(props.flow, props.nodeKey)
  const nextStepDisabledReason = nextStep.state === 'current_incomplete'
    ? i18n.t('workspace.nextStepCurrentIncomplete')
    : nextStep.state === 'flow_complete'
      ? i18n.t('workspace.nextStepFlowComplete')
      : i18n.t('workspace.nextStepRoutePending')
  const requiresOcrConnection = uploadProcessor !== 'default'
  const isSpreadsheetUpload = /\.xlsx?$/i.test(uploadFile?.name ?? '')
  const showSpreadsheetMode = uploadProcessor === 'default' && isSpreadsheetUpload
  const allowedUploadSourceTypes = allowedUploadSourceTypesFromOverview(overview)
  const defaultUploadSourceType = defaultUploadSourceTypeFromOverview(overview, allowedUploadSourceTypes)

  React.useEffect(() => {
    setUploadSourceType(defaultUploadSourceType)
  }, [caseId, defaultUploadSourceType])

  React.useEffect(() => {
    setTransformerIntegration((current) => ocrConnections.items.some((item) => stringValue(item['id']) === current)
      ? current
      : stringValue(ocrConnections.items[0]?.['id']))
  }, [ocrConnections.items])

  const refresh = async () => {
    await Promise.all([sources.refresh(), catalog.refresh(), ocrConnections.refresh(), props.onRefreshOverview()])
  }

  const run = async (actionKey: string, input: JsonObject, successMessage: string) => {
    setBusy(actionKey)
    setActionError('')
    try {
      const result = await remoteBridge.executeAction(actionKey, input)
      if (!actionSucceeded(result)) throw new Error(actionMessage(result, i18n.locale) || i18n.t('workspace.actionFailed'))
      remoteBridge.notify('success', successMessage)
      await refresh()
      return result
    } catch (cause) {
      const message = cause instanceof Error && cause.message.trim() ? cause.message : i18n.t('workspace.actionFailed')
      setActionError(message)
      remoteBridge.notify('error', message)
      return undefined
    } finally {
      setBusy('')
    }
  }

  const syncSource = (source: JsonObject) => run('sync_source', {
    caseId, expectedRevision: revision, sourceDocumentId: stringValue(source['id']),
    changeSummary: `Sync ${stringValue(source['name'])} from KnowledgeDocument`,
    idempotencyKey: uniqueKey('sync-source')
  }, i18n.t('inquiry.sourceSynced'))

  const linkDocument = async (document: JsonObject) => {
    const result = await run('register_source', {
      caseId, expectedRevision: revision,
      sourceType: inferSourceType(document),
      knowledgebaseId: stringValue(document['knowledgebaseId']),
      knowledgeDocumentId: stringValue(document['id']),
      changeSummary: `Link ${stringValue(document['name'])} to inquiry package`,
      idempotencyKey: uniqueKey('link-source')
    }, i18n.t('inquiry.sourceLinked'))
    if (result) setCatalogOpen(false)
  }

  const linkAllDocuments = async () => {
    const result = await run('register_all_sources', {
      caseId,
      expectedRevision: revision,
      ...(catalog.search.trim() ? { search: catalog.search.trim() } : {}),
      changeSummary: 'Link all KnowledgeDocuments matching the current source catalog filter',
      idempotencyKey: uniqueKey('link-all-sources')
    }, i18n.t('inquiry.linkAllSuccess'))
    if (result) setCatalogOpen(false)
  }

  const initializeScope = () => run('ensure_case_scope', { caseId }, i18n.t('inquiry.scopeReady'))

  const openKnowledgebaseContent = async (payload: JsonObject) => {
    if (!stringValue(payload['knowledgebaseId'])) {
      remoteBridge.notify('error', i18n.t('inquiry.navigationFailed'))
      return
    }
    try {
      const result = await remoteBridge.invokeClientCommand('workbench.navigation.open', {
        target: 'knowledgebase.documents',
        ...payload
      })
      if (result['success'] === false) throw new Error(stringValue(result['message']))
    } catch {
      remoteBridge.notify('error', i18n.t('inquiry.navigationFailed'))
    }
  }

  const openSourceFolder = () => openKnowledgebaseContent({
    knowledgebaseId: sourceKnowledgebaseId,
    parentId: sourceFolderId
  })

  const openDocument = (document: JsonObject) => openKnowledgebaseContent({
    knowledgebaseId: stringValue(document['knowledgebaseId']),
    documentId: stringValue(document['knowledgeDocumentId']) || stringValue(document['id'])
  })

  const uploadDocument = async () => {
    if (!uploadFile) return
    setBusy('upload_case_document')
    try {
      const result = await remoteBridge.executeFileAction('upload_case_document', uploadFile, {
        caseId,
        expectedRevision: revision,
        sourceType: uploadSourceType,
        processor: uploadProcessor,
        ...(showSpreadsheetMode ? { spreadsheetMode: uploadSpreadsheetMode } : {}),
        ...(requiresOcrConnection ? { transformerIntegration } : {}),
        changeSummary: `Upload ${uploadFile.name} into Case source package`,
        idempotencyKey: uniqueKey('upload-case-document')
      })
      if (!actionSucceeded(result)) throw new Error('upload_case_document')
      setUploadOpen(false)
      setUploadFile(undefined)
      remoteBridge.notify('success', i18n.t('inquiry.uploaded'))
      await refresh()
    } catch {
      remoteBridge.notify('error', i18n.t('workspace.actionFailed'))
    } finally { setBusy('') }
  }

  return <StepWorkspaceShell
    title={i18n.t('inquiry.title')} subtitle={i18n.t('inquiry.subtitle')}
    role={i18n.t('inquiry.role')} status={readyCount === sources.total && sources.total > 0 ? i18n.t('workspace.ready') : i18n.t('workspace.processing')}
    version={`R${revision}`} overview={overview} i18n={i18n} refreshing={sources.loading} readOnly={props.readOnly}
    refreshTooltip={{
      title: i18n.t('inquiry.tooltip.refreshTitle'), description: i18n.t('inquiry.tooltip.refreshDescription'),
      disabledReason: i18n.t('inquiry.tooltip.refreshBusy')
    }}
    onBack={props.onBack} onRefresh={() => void refresh()}
    actions={<>{!scopeReady ? <ActionTooltip disabled={busy === 'ensure_case_scope'} copy={{
      title: i18n.t('inquiry.tooltip.initializeTitle'), description: i18n.t('inquiry.tooltip.initializeDescription'),
      disabledReason: i18n.t('inquiry.tooltip.initializeBusy')
    }}><Button size="sm" disabled={busy === 'ensure_case_scope'} onClick={() => void initializeScope()}><Icon icon={FolderPlusIcon} className="size-4" />{i18n.t('inquiry.initializeScope')}</Button></ActionTooltip> : <><Dialog open={uploadOpen} onOpenChange={setUploadOpen}><ActionTooltip copy={{
      title: i18n.t('inquiry.tooltip.uploadTitle'), description: i18n.t('inquiry.tooltip.uploadDescription')
    }}><Button size="sm" data-testid="upload-case-document" onClick={() => setUploadOpen(true)}><Icon icon={FileUpIcon} className="size-4" />{i18n.t('inquiry.uploadDocument')}</Button></ActionTooltip><DialogContent><DialogHeader><DialogTitle>{i18n.t('inquiry.uploadTitle')}</DialogTitle><DialogDescription>{i18n.t('inquiry.uploadDescription')}</DialogDescription></DialogHeader><div className="space-y-4"><div className="space-y-2"><span className="text-sm font-medium">{i18n.t('inquiry.sourceType')}</span><Select value={uploadSourceType} onValueChange={(value) => { if (isUploadableSourceType(value) && allowedUploadSourceTypes.includes(value)) setUploadSourceType(value) }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{allowedUploadSourceTypes.map((sourceType) => <SelectItem key={sourceType} value={sourceType}>{sourceTypeLabel(sourceType, i18n)}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><span className="text-sm font-medium">{i18n.t('inquiry.processor')}</span><Select value={uploadProcessor} onValueChange={setUploadProcessor}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="default">{i18n.t('inquiry.defaultProcessor')}</SelectItem><SelectItem value="baidu-paddleocr-vl">{i18n.t('inquiry.paddleProcessor')}</SelectItem><SelectItem value="baidu-unlimited-ocr">{i18n.t('inquiry.unlimitedProcessor')}</SelectItem></SelectContent></Select><p className="text-xs text-muted-foreground">{i18n.t('inquiry.processorHint')}</p></div>{showSpreadsheetMode && <div className="space-y-2 rounded-lg border bg-muted/25 p-3"><span className="text-sm font-medium">{i18n.t('inquiry.spreadsheetMode')}</span><Select value={uploadSpreadsheetMode} onValueChange={setUploadSpreadsheetMode}><SelectTrigger data-testid="spreadsheet-mode"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="form_document">{i18n.t('inquiry.spreadsheetMode.formDocument')}</SelectItem><SelectItem value="per_sheet">{i18n.t('inquiry.spreadsheetMode.perSheet')}</SelectItem><SelectItem value="records">{i18n.t('inquiry.spreadsheetMode.records')}</SelectItem></SelectContent></Select><p className="text-xs text-muted-foreground">{i18n.t('inquiry.spreadsheetModeHint')}</p></div>}{requiresOcrConnection && <div className="space-y-2"><span className="text-sm font-medium">{i18n.t('inquiry.ocrConnection')}</span><Select value={transformerIntegration} onValueChange={setTransformerIntegration} disabled={!ocrConnections.items.length}><SelectTrigger><SelectValue placeholder={i18n.t('inquiry.chooseOcrConnection')} /></SelectTrigger><SelectContent>{ocrConnections.items.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['name'])}</SelectItem>)}</SelectContent></Select>{!ocrConnections.items.length && <p className="rounded-md border border-amber-500/35 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{i18n.t('inquiry.ocrConnectionRequired')}</p>}</div>}<div className="space-y-2"><span className="text-sm font-medium">{i18n.t('inquiry.selectFile')}</span><Input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.tif,.tiff" onChange={(event) => { setUploadFile(event.target.files?.[0]); setUploadSpreadsheetMode('form_document') }} /></div></div><DialogFooter><Button variant="outline" onClick={() => setUploadOpen(false)}>{i18n.t('actions.cancel')}</Button><Button disabled={!uploadFile || busy === 'upload_case_document' || requiresOcrConnection && !transformerIntegration} onClick={() => void uploadDocument()}>{busy === 'upload_case_document' && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}{i18n.t('inquiry.uploadAndProcess')}</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={catalogOpen} onOpenChange={setCatalogOpen}><ActionTooltip copy={{
        title: i18n.t('inquiry.tooltip.linkTitle'), description: i18n.t('inquiry.tooltip.linkDescription')
      }}><Button size="sm" variant="outline" data-testid="link-existing-document" onClick={() => setCatalogOpen(true)}><Icon icon={Link02Icon} className="size-4" />{i18n.t('inquiry.linkDocument')}</Button></ActionTooltip>
      <DialogContent className="max-w-3xl"><DialogHeader><DialogTitle>{i18n.t('inquiry.catalogTitle')}</DialogTitle><DialogDescription>{i18n.t('inquiry.catalogDescription')}</DialogDescription></DialogHeader>
        <div className="flex flex-wrap gap-2"><Input className="min-w-64 flex-1" value={catalog.search} onChange={(event) => catalog.setSearch(event.target.value)} placeholder={i18n.t('inquiry.catalogSearch')} /><Button variant="outline" onClick={catalog.searchNow}><Icon icon={Search01Icon} className="size-4" />{i18n.t('workspace.search')}</Button><Button disabled={!catalog.total || busy === 'register_all_sources'} onClick={() => void linkAllDocuments()}>{busy === 'register_all_sources' ? <Icon icon={Loading02Icon} className="size-4 animate-spin" /> : <Icon icon={Link02Icon} className="size-4" />}{i18n.t('inquiry.linkAll')}</Button></div>
        <div className="max-h-[420px] overflow-auto rounded-lg border"><Table><TableHeader><TableRow><TableHead className="w-[32rem] max-w-[32rem]">{i18n.t('inquiry.document')}</TableHead><TableHead className="whitespace-nowrap">{i18n.t('inquiry.processor')}</TableHead><TableHead>{i18n.t('workspace.status')}</TableHead><TableHead className="text-right">{i18n.t('workspace.action')}</TableHead></TableRow></TableHeader><TableBody>{catalog.items.map((document) => <TableRow key={stringValue(document['id'])}><TableCell className="w-[32rem] max-w-[32rem]"><button type="button" className="group flex w-full min-w-0 items-center gap-1 text-left font-medium text-primary underline-offset-4 hover:underline" title={stringValue(document['name'])} aria-label={i18n.t('inquiry.openKnowledgeDocument', { name: stringValue(document['name']) })} onClick={() => void openDocument(document)}><span className="min-w-0 flex-1 truncate">{stringValue(document['name'])}</span><Icon icon={ExternalLinkIcon} className="size-3.5 shrink-0 opacity-70" /></button><p className="truncate text-xs text-muted-foreground" title={documentCategoryLabel(stringValue(document['category']) || stringValue(document['type']), i18n)}>{documentCategoryLabel(stringValue(document['category']) || stringValue(document['type']), i18n)}</p></TableCell><TableCell className="whitespace-nowrap" title={documentProcessorLabel(document, i18n)}>{documentProcessorLabel(document, i18n)}</TableCell><TableCell><StatusBadge {...documentStatusPresentation(stringValue(document['status']), i18n)} /></TableCell><TableCell className="text-right"><Button size="sm" disabled={busy === 'register_source'} onClick={() => void linkDocument(document)}>{i18n.t('inquiry.link')}</Button></TableCell></TableRow>)}</TableBody></Table></div>
        <DialogFooter><Button variant="outline" onClick={() => setCatalogOpen(false)}>{i18n.t('actions.close')}</Button></DialogFooter>
      </DialogContent></Dialog></>}
      <ActionTooltip disabled={nextStep.state !== 'ready'} copy={{
        title: nextStep.state === 'ready' ? i18n.t('workspace.nextStepTitle', { step: nextStep.node.title }) : i18n.t('workspace.nextStep'),
        description: i18n.t('workspace.nextStepDescription'),
        disabledReason: nextStepDisabledReason
      }}><Button size="sm" data-testid="go-to-next-flow-step" disabled={nextStep.state !== 'ready'} onClick={() => {
        if (nextStep.state === 'ready') props.onNavigateNode(nextStep.node.id)
      }}><Icon icon={ArrowRight02Icon} className="size-4" />{i18n.t('workspace.nextStep')}</Button></ActionTooltip></>}
  >
    {actionError && <section
      className="mb-3 flex items-start gap-3 rounded-lg border border-destructive/35 bg-destructive/5 p-4 text-destructive"
      role="alert"
      data-testid="inquiry-action-error"
    >
      <Icon icon={ShieldAlertIcon} className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{i18n.t('workspace.actionFailed')}</p>
        <p className="mt-1 break-words text-sm text-foreground">{actionError}</p>
      </div>
      <Button type="button" size="icon" variant="ghost" className="size-8 shrink-0" aria-label={i18n.t('actions.close')} onClick={() => setActionError('')}>
        <Icon icon={Cancel01Icon} className="size-4" />
      </Button>
    </section>}

    {!scopeReady && !props.readOnly && <div className="mb-3 flex items-center justify-between gap-4 rounded-lg border border-amber-500/35 bg-amber-500/5 px-4 py-3 text-sm"><span>{i18n.t('inquiry.scopeRequired')}</span><Button size="sm" variant="outline" onClick={() => void initializeScope()}>{i18n.t('inquiry.initializeScope')}</Button></div>}
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_340px]">
      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4"><div><button type="button" disabled={!sourceFolderReady} className="group inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline disabled:cursor-default disabled:text-foreground disabled:no-underline" title={i18n.t('inquiry.openSourceFolderHint')} onClick={() => void openSourceFolder()}><Icon icon={FolderOpenIcon} className="size-4" /><span>{i18n.t('inquiry.packageList', { count: sources.total })}</span>{sourceFolderReady ? <Icon icon={ExternalLinkIcon} className="size-3.5 opacity-70" /> : null}</button><p className="mt-1 text-xs text-muted-foreground">{i18n.t('inquiry.packageHint')}</p></div><Badge variant="outline">{readyCount}/{sources.total}</Badge></div>
        {sources.loading ? <LoadingBlock label={i18n.t('state.loading')} /> : <Table><TableHeader><TableRow><TableHead className="w-[32rem] max-w-[32rem]">{i18n.t('inquiry.document')}</TableHead><TableHead className="whitespace-nowrap">{i18n.t('inquiry.processor')}</TableHead><TableHead>{i18n.t('inquiry.progress')}</TableHead><TableHead>{i18n.t('inquiry.chunks')}</TableHead><TableHead>{i18n.t('workspace.status')}</TableHead><TableHead className="text-right">{i18n.t('workspace.action')}</TableHead></TableRow></TableHeader><TableBody>{sources.items.map((source) => {
          const progress = numberValue(source['processingProgress'])
          const status = stringValue(source['platformStatus']) || stringValue(source['status'])
          const statusPresentation = documentStatusPresentation(status, i18n)
          return <TableRow key={stringValue(source['id'])}><TableCell className="w-[32rem] max-w-[32rem]"><button type="button" className="group flex w-full min-w-0 items-center gap-1 text-left font-medium text-primary underline-offset-4 hover:underline" title={stringValue(source['name'])} aria-label={i18n.t('inquiry.openKnowledgeDocument', { name: stringValue(source['name']) })} onClick={() => void openDocument(source)}><span className="min-w-0 flex-1 truncate">{stringValue(source['name'])}</span><Icon icon={ExternalLinkIcon} className="size-3.5 shrink-0 opacity-70" /></button><p className="truncate text-xs text-muted-foreground" title={sourceTypeLabel(stringValue(source['sourceType']), i18n)}>{sourceTypeLabel(stringValue(source['sourceType']), i18n)}</p></TableCell><TableCell className="whitespace-nowrap" title={documentProcessorLabel(source, i18n)}>{documentProcessorLabel(source, i18n)}</TableCell><TableCell><div className="flex items-center gap-2"><div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, progress || 100))}%` }} /></div><span className="text-xs tabular-nums">{progress || 100}%</span></div></TableCell><TableCell>{numberValue(source['chunkCount']) || '—'}</TableCell><TableCell><StatusBadge {...statusPresentation} /></TableCell><TableCell className="text-right">{!props.readOnly && <Button size="sm" variant="ghost" disabled={busy === 'sync_source'} onClick={() => void syncSource(source)}><Icon icon={RefreshCwIcon} className="size-4" />{i18n.t('inquiry.sync')}</Button>}</TableCell></TableRow>
        })}</TableBody></Table>}
        <Pager page={sources.page} pageSize={sources.pageSize} total={sources.total} loading={sources.loading} i18n={i18n} onPrevious={sources.previous} onNext={sources.next} />
      </section>
      <aside className="space-y-3">
        <section className="rounded-lg border bg-card p-4"><div className="flex items-center gap-2"><Icon icon={FileSearchIcon} className="size-4 text-primary" /><h2 className="font-semibold">{i18n.t('inquiry.readinessTitle')}</h2></div><div className="mt-4 space-y-3">{[
          ['inquiry.checkCoverage', sources.total > 0], ['inquiry.checkParsed', readyCount === sources.total && sources.total > 0],
          ['inquiry.checkEmbedded', readyCount === sources.total && sources.total > 0], ['inquiry.checkStructured', readyCount === sources.total && sources.total > 0]
        ].map(([key, passed]) => <div key={String(key)} className="flex items-center justify-between gap-3 border-b pb-3 last:border-0 last:pb-0"><button type="button" disabled={!sourceFolderReady} className="text-left text-sm text-primary underline-offset-4 hover:underline disabled:cursor-default disabled:text-foreground disabled:no-underline" title={i18n.t('inquiry.openSourceFolderHint')} onClick={() => void openSourceFolder()}>{i18n.t(key as 'inquiry.checkCoverage')}</button><StatusBadge label={passed ? i18n.t('workspace.passed') : i18n.t('workspace.pending')} tone={passed ? 'success' : 'warning'} /></div>)}</div></section>
        <section className="rounded-lg border bg-card p-4"><div className="flex items-center gap-2"><Icon icon={BotIcon} className="size-4 text-primary" /><h2 className="font-semibold">{i18n.t('inquiry.agentPreview')}</h2></div><ol className="mt-3 space-y-2 text-sm text-muted-foreground"><li>1. {i18n.t('inquiry.agentStepRetrieve')}</li><li>2. {i18n.t('inquiry.agentStepExtract')}</li><li>3. {i18n.t('inquiry.agentStepEvidence')}</li></ol></section>
      </aside>
    </div>
    <WorkflowStrip i18n={i18n} evidence={`${sources.total} ${i18n.t('workspace.documents')}`} agent="—" version={`R${revision}`} gate={nextStep.state === 'ready' ? nextStep.node.title : i18n.t('workspace.waiting')} gateTone={nextStep.state === 'ready' ? 'success' : 'warning'} />
  </StepWorkspaceShell>
}

function inferSourceType(document: JsonObject) {
  const value = `${stringValue(document['sourceType'])} ${stringValue(document['category'])} ${stringValue(document['name'])}`.toLowerCase()
  if (value.includes('contract') || value.includes('合同')) return 'contract'
  if (value.includes('agreement') || value.includes('协议')) return 'technical_agreement'
  if (value.includes('drawing') || value.includes('图')) return 'drawing'
  if (value.includes('datasheet') || value.includes('数据')) return 'datasheet'
  return 'other'
}
