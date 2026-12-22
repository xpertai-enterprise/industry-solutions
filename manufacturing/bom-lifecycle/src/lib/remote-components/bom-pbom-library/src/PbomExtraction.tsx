import { ExecutionQuickView, type ExecutionStatus } from '../../shared/ExecutionQuickView'
import { PbomBatchProgress } from './PbomBatchProgress'
import * as React from 'react'
import { HistoryIcon, Loading02Icon, SparklesIcon } from '@hugeicons/core-free-icons'
import { Icon, Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import type { createPbomLibraryI18n } from './i18n'

export function PbomExtraction({ root, plan, hasDraft = false, i18n, onOpen, compact = false }: { plan?: JsonObject; hasDraft?: boolean; compact?: boolean; root: JsonObject; i18n: ReturnType<typeof createPbomLibraryI18n>; onOpen: (id: string) => void }) {
  const rootId = stringValue(root['id'])
  const [history, setHistory] = React.useState<JsonObject[]>([])
  const [page, setPage] = React.useState(1)
  const [total, setTotal] = React.useState(0)
  const [run, setRun] = React.useState<JsonObject>()
  const [open, setOpen] = React.useState(false)
  const [starting, setStarting] = React.useState(false)
  const [error, setError] = React.useState('')
  const [refresh, setRefresh] = React.useState(0)
  const requestId = React.useRef(crypto.randomUUID())
  React.useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      try {
        const response = await remoteBridge.requestData({ page, parameters: { table: 'extractions', rootId } })
        if (disposed) return
        const next = objectValue(response['item'])
        setRun(next); setHistory(objectArray(response['items'])); setTotal(numberValue(response['total'])); setError('')
        if (['queued', 'running'].includes(stringValue(next?.['status'])) || ['queued', 'running', 'unknown'].includes(stringValue(objectValue(next?.['task'])?.['status']))) timer = setTimeout(() => void poll(), 5000)
      } catch (cause) { if (!disposed) setError(cause instanceof Error ? cause.message : i18n.t('extraction.failed')) }
    }
    setRun(undefined); void poll()
    return () => { disposed = true; if (timer) clearTimeout(timer) }
  }, [rootId, refresh, i18n, page])
  React.useEffect(() => { const unsubscribe = remoteBridge.onHostEvent(() => setRefresh(value => value + 1)); return () => { unsubscribe() } }, [])
  const status = stringValue(run?.['status'])
  const emptyPlan = !!plan && numberValue(plan['rootMissing']) + numberValue(plan['componentMissing']) === 0
  const running = starting || ['queued', 'running'].includes(status)
  const failedBatches = objectArray(run?.['batches']).filter(b => b['status'] === 'failed').length
  const retry = async () => {
    setStarting(true); setError('')
    try {
      const response = await remoteBridge.executeAction('retry_pbom_extraction_batches', { runId: stringValue(run?.['id']) })
      if (response['success'] !== true) throw new Error(stringValue(response['message']) || '无法继续失败批次')
      setRefresh(v => v + 1)
    } catch (e) { setError(e instanceof Error ? e.message : '无法继续失败批次') }
    finally { setStarting(false) }
  }
  const start = async () => {
    setStarting(true); setError('')
    try {
      const response = await remoteBridge.executeAction('start_pbom_extraction', { rootId, expectedRevision: numberValue(root['revision']), requestId: requestId.current })
      if (response['success'] !== true) {
        const message = objectValue(response['message'])
        throw new Error(stringValue(message?.['zh_Hans']) || stringValue(response['message']) || i18n.t('extraction.failed'))
      }
      setRun(objectValue(objectValue(response['data'])?.['run'])); setOpen(false); setRefresh(value => value + 1)
      requestId.current = crypto.randomUUID()
    } catch (cause) { setError(cause instanceof Error ? cause.message : i18n.t('extraction.failed')) }
    finally { setStarting(false) }
  }
  const historyPanel = (<div className="mt-3 flex flex-wrap items-center gap-2 text-xs" role="group" aria-label={i18n.t('extraction.history')}>
      <span className="text-muted-foreground">{i18n.t('extraction.history')} · {total}</span>
      {history.map((item, index) => <PbomExecutionDot key={stringValue(item['id'])} run={item} sequence={total - (page - 1) * 20 - index} rootId={rootId} i18n={i18n} onOpen={onOpen}/>)}
      {!history.length && <span className="text-muted-foreground">{i18n.t('extraction.noRuns')}</span>}
      {total > 20 && <div className="ml-auto flex items-center gap-2"><Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(value => value - 1)}>{i18n.t('extraction.previous')}</Button><span>{page} / {Math.ceil(total / 20)}</span><Button size="sm" variant="ghost" disabled={page * 20 >= total} onClick={() => setPage(value => value + 1)}>{i18n.t('extraction.next')}</Button></div>}
    </div>)
  return <div className={compact ? "pbom-extraction-compact" : "mb-4 rounded-lg border bg-muted/20 p-4"}>
    <div className={compact ? "pbom-extraction-actions" : "flex flex-wrap items-start justify-between gap-3"}><div className={compact ? "hidden" : ""}><p className="flex items-center gap-2 font-medium"><Icon icon={SparklesIcon} className="size-4"/>{i18n.t('extraction.title')}</p><p className="mt-1 max-w-3xl text-sm text-muted-foreground">{i18n.t('extraction.description')}</p></div><Button variant="outline" disabled={running || stringValue(root['status']) !== 'active'} onClick={() => { requestId.current = crypto.randomUUID(); setOpen(true) }}>{running && <Icon icon={Loading02Icon} className="size-4 animate-spin"/>}{compact && !running ? <><Icon icon={SparklesIcon} className="size-4"/>提取缺失值</> : i18n.t(running ? 'extraction.running' : 'extraction.start')}</Button>{compact && <Button variant="ghost" size="icon" aria-label="提取历史" onClick={() => setOpen(true)}><Icon icon={HistoryIcon} className="size-4"/></Button>}</div>
    {!compact && historyPanel}
    {!compact && <PbomBatchProgress run={run} onError={setError}/>}
    {compact && objectArray(run?.['batches']).length > 0 && <Button type="button" variant="ghost" size="sm" className="pbom-extraction-progress text-xs text-muted-foreground" onClick={() => setOpen(true)}>已检查 {objectArray(run?.['batches']).filter(b => b['status'] === 'succeeded').length}/{objectArray(run?.['batches']).length} 批<span className="text-foreground">查看进度</span></Button>}
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error} <Button size="sm" variant="ghost" onClick={() => setRefresh(value => value + 1)}>{i18n.t('feature.retry')}</Button></p>}
    <Dialog open={open} onOpenChange={value => { if (!starting) setOpen(value) }}><DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"><DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{i18n.t('extraction.title')}</DialogTitle><DialogDescription>{i18n.t('extraction.confirm')}</DialogDescription></DialogHeader><div className="min-h-0 overflow-y-auto px-4 pb-4 pt-1"><p className="text-sm">{stringValue(root['itemNumber'])} · R{numberValue(root['revision'])}</p>{error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}{plan && <PbomExtractionScope plan={plan} i18n={i18n}/>}<p className="mt-3 text-xs text-muted-foreground">{i18n.t('extraction.reuse')}</p>{hasDraft && <p role="alert" className="mt-3 text-sm text-amber-700">{i18n.t('extraction.draftFirst')}</p>}{compact && historyPanel}<PbomBatchProgress run={run} onError={setError}/></div><div className="flex shrink-0 justify-end gap-2 border-t p-4"><Button variant="outline" disabled={starting} onClick={() => setOpen(false)}>{i18n.t('rebind.cancel')}</Button>{failedBatches > 0 && <Button variant="outline" disabled={running || stringValue(root['status']) !== 'active'} onClick={() => void retry()}>继续失败批次（{failedBatches}）</Button>}<Button disabled={running || hasDraft || emptyPlan || stringValue(root['status']) !== 'active'} onClick={() => void start()}>{starting && <Icon icon={Loading02Icon} className="size-4 animate-spin"/>}{i18n.t('extraction.start')}</Button></div></DialogContent></Dialog>
  </div>
}

function PbomExtractionScope({ plan, i18n }: { plan: JsonObject; i18n: ReturnType<typeof createPbomLibraryI18n> }) {
  const classes = objectArray(plan['classificationRequired']), noEvidence = objectArray(plan['noEvidence'])
  const mapping = objectValue(plan['mappingSummary'])
  if (stringValue(plan['error'])) return <p role="alert" className="mt-4 text-sm text-destructive">{stringValue(plan['error'])}</p>
  return <section className="mt-4 space-y-3" aria-label={i18n.t('extraction.scope')}>
    <h3 className="font-medium">{i18n.t('extraction.scope')}</h3>
    <dl className="grid grid-cols-[1fr_auto] gap-2 rounded-md border p-3 text-sm">{([
      ['rootMissing', 'extraction.rootMissing'], ['componentMissing', 'extraction.componentMissing'],
      ['referenceCount', 'extraction.references'], ['pendingCandidateCount', 'extraction.pendingCandidates'],
    ] as const).map(([field, label]) => <React.Fragment key={field}><dt>{i18n.t(label)}</dt><dd className="font-semibold">{numberValue(plan[field])}</dd></React.Fragment>)}
    {mapping && <><dt>{i18n.t('extraction.mappingUnmapped')}</dt><dd className="font-semibold">{numberValue(mapping['unmapped'])}</dd></>}</dl>
    <p className="text-sm">{i18n.t('extraction.batchCount', { count: numberValue(plan['batchCount']) })}</p>
    <p className="text-xs text-muted-foreground">{i18n.t('extraction.planHint')}</p>
    {classes.length > 0 && <details className="rounded-md border border-amber-400/40 p-3 text-sm"><summary className="cursor-pointer">{i18n.t('extraction.classificationNeeded', { count: classes.length })}</summary><ul className="mt-2 space-y-1">{classes.map(c => <li key={stringValue(c['nodeKey'])}>{stringValue(c['name'])} · {stringValue(c['nodeKey'])}</li>)}</ul></details>}
    {noEvidence.length > 0 && <p className="text-sm text-muted-foreground">{i18n.t('extraction.noEvidence', { count: noEvidence.length })}</p>}
    {numberValue(plan['inapplicableCount']) > 0 && <p className="text-sm text-muted-foreground">{i18n.t('extraction.inapplicable', { count: numberValue(plan['inapplicableCount']) })}</p>}
    {numberValue(plan['rootMissing']) + numberValue(plan['componentMissing']) === 0 && <p className="text-sm">{i18n.t('extraction.noMissing')}</p>}
  </section>
}

export function FeatureEvidence({ feature, i18n }: { feature: JsonObject; i18n: ReturnType<typeof createPbomLibraryI18n> }) {
  const evidence = objectValue(feature['evidence'])
  if (!evidence) return null
  return <details className="mt-2 max-w-sm text-xs"><summary className="cursor-pointer">{i18n.t('extraction.evidence')}</summary><blockquote className="my-2 whitespace-pre-wrap border-l-2 pl-2">{stringValue(evidence['quote'])}</blockquote><p className="text-muted-foreground">{stringValue(evidence['rationale'])}</p><p className="mt-1 break-all font-mono text-muted-foreground">{stringValue(evidence['sourceId'])}</p><p className="mt-1 break-all text-muted-foreground">{i18n.t('extraction.runId')} {stringValue(evidence['runId']) || stringValue(evidence['importId'])}</p></details>
}

function PbomExecutionDot({ run, sequence, rootId, i18n, onOpen }: { run: JsonObject; sequence: number; rootId: string; i18n: ReturnType<typeof createPbomLibraryI18n>; onOpen: (id: string) => void }) {
  const value = stringValue(run['status'])
  const status: ExecutionStatus = value === 'queued' || value === 'running' || value === 'succeeded' || value === 'failed' ? value : 'unknown'
  const labels = { queued: 'extraction.queued', running: 'extraction.running', succeeded: 'extraction.completed', failed: 'extraction.failed', unknown: 'extraction.unknown', interrupted: 'extraction.failed' } as const
  const task = objectValue(run['task'])
  const [error, setError] = React.useState(false)
  const started = Date.parse(stringValue(run['createdAt'])), updated = Date.parse(stringValue(run['updatedAt']))
  const seconds = Number.isFinite(started) ? Math.max(0, Math.round(((status === 'running' || status === 'queued' ? Date.now() : updated) - started) / 1000)) : 0
  const label = `${i18n.t('extraction.history')} #${sequence} · ${i18n.t(labels[status])}`
  const conversation = async () => {
    try {
      const result = await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'assistant.conversation', conversationId: stringValue(task?.['conversationId']), threadId: stringValue(task?.['threadId']), executionId: stringValue(task?.['executionId']) })
      if (result['success'] === false) throw new Error('navigation failed')
      setError(false)
    } catch { setError(true) }
  }
  return <ExecutionQuickView status={status} label={label}>
    <div className="flex items-center justify-between gap-3"><strong>{i18n.t('extraction.history')} #{sequence}</strong><span>{i18n.t(labels[status])}</span></div>
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2"><dt>{i18n.t('extraction.started')}</dt><dd>{Number.isFinite(started) ? new Date(started).toLocaleString() : '—'}</dd><dt>{i18n.t('extraction.duration')}</dt><dd>{Math.floor(seconds / 60)}m {seconds % 60}s</dd><dt>{i18n.t('extraction.sourceRevision')}</dt><dd>R{numberValue(run['expectedRevision'])}</dd></dl>
    {status === 'succeeded' && <p>{i18n.t('extraction.succeeded', { count: numberValue(run['extractedCount']) })}</p>}
    {stringValue(run['summary']) && <p className="whitespace-pre-wrap text-muted-foreground">{stringValue(run['summary'])}</p>}
    {stringValue(run['errorMessage']) && <p className="whitespace-pre-wrap text-destructive">{stringValue(run['errorMessage'])}</p>}
    {status === 'succeeded' && stringValue(run['resultRootId']) && stringValue(run['resultRootId']) !== rootId && <Button size="sm" variant="outline" className="w-full" onClick={() => onOpen(stringValue(run['resultRootId']))}>{i18n.t('extraction.openResult')}</Button>}
    {stringValue(task?.['conversationId']) && <Button size="sm" variant="outline" className="w-full" onClick={() => void conversation()}>{i18n.t('extraction.openExecution')}</Button>}
    {error && <p role="alert" className="text-destructive">{i18n.t('extraction.openFailed')}</p>}
    <details><summary className="cursor-pointer text-muted-foreground">{i18n.t('extraction.details')}</summary><p className="mt-2 break-all font-mono">{stringValue(run['id'])}</p>{stringValue(task?.['executionId']) && <p className="mt-1 break-all font-mono">{stringValue(task?.['executionId'])}</p>}</details>
  </ExecutionQuickView>
}
