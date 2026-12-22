import * as React from 'react'
import { SparklesIcon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import { objectValue, objectArray, stringValue, numberValue, remoteBridge, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import type { createPbomLibraryI18n } from './i18n'
import type { ComponentMappingDraft } from './component-mapping-draft'

export function usePbomMappingAgent({ root, nodeKeys, disabled, i18n, onBatch, onBusy }: {
  root: JsonObject; nodeKeys: string[]; disabled: boolean; i18n: ReturnType<typeof createPbomLibraryI18n>;
  onBatch: (drafts: ComponentMappingDraft[]) => void; onBusy: (busy: boolean) => void
}) {
  const [run, setRun] = React.useState<JsonObject>(), [sending, setSending] = React.useState(false), [error, setError] = React.useState('')
  const callbacks = React.useRef({ onBatch, onBusy }); callbacks.current = { onBatch, onBusy }
  const runId = stringValue(run?.['id']), running = run?.['status'] === 'running'
  React.useEffect(() => { callbacks.current.onBusy(sending || running) }, [sending, running])
  React.useEffect(() => {
    if (!runId || !running) return
    let disposed = false, timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const response = await remoteBridge.executeAction('get_pbom_mapping_review', { runId })
        if (disposed) return
        if (response['success'] !== true) throw new Error(stringValue(response['message']))
        const data = objectValue(response['data'])!
        setRun(data)
        if (data['status'] === 'completed') {
          const drafts = objectArray(data['decisions']).filter(d => stringValue(d['superBomNodeKey'])).map(d => ({ nodeKey: stringValue(d['nodeKey']), status: 'mapped' as const, superBomNodeKey: stringValue(d['superBomNodeKey']), evidenceFeatureKeys: [], reason: stringValue(d['reason']) }))
          callbacks.current.onBatch(drafts)
        } else if (data['status'] === 'running') timer = setTimeout(poll, 4000)
      } catch (e) {
        if (!disposed) { setError(e instanceof Error ? e.message : i18n.t('mapping.agentError')); timer = setTimeout(poll, 8000) }
      }
    }
    timer = setTimeout(poll, 1000)
    return () => { disposed = true; clearTimeout(timer) }
  }, [runId, running, i18n])
  const start = async () => {
    setSending(true); setError('')
    let id = ''
    try {
      const response = await remoteBridge.executeAction('begin_pbom_mapping_review', { rootId: stringValue(root['id']), expectedRevision: numberValue(root['revision']), expectedContentHash: stringValue(root['contentHash']), requestId: crypto.randomUUID(), nodeKeys })
      if (response['success'] !== true) throw new Error(stringValue(response['message']))
      const next = objectValue(response['data'])!; id = stringValue(next['id'])
      const result = await remoteBridge.invokeClientCommand('assistant.chat.send_message', {
        text: i18n.t('mapping.agentPrompt', { runId: id }), clientMessageId: `pbom-mapping-confirm:${id}`, followUpMode: 'queue'
      })
      if (result['success'] === false) throw new Error(i18n.t('mapping.agentError'))
      setRun(next)
    } catch (e) {
      if (id) await remoteBridge.executeAction('cancel_pbom_mapping_review', { runId: id }).catch(() => undefined)
      setError(e instanceof Error ? e.message : i18n.t('mapping.agentError'))
    } finally { setSending(false) }
  }
  const cancel = async () => {
    try {
      const response = await remoteBridge.executeAction('cancel_pbom_mapping_review', { runId })
      if (response['success'] !== true) throw new Error(stringValue(response['message']))
      setRun(objectValue(response['data']))
    } catch (e) { setError(e instanceof Error ? e.message : i18n.t('mapping.agentError')) }
  }
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" disabled={disabled || sending || running || !nodeKeys.length} onClick={() => void start()}><Icon icon={SparklesIcon} className="size-4"/>{i18n.t('mapping.autoConfirm', { count: nodeKeys.length })}</Button>
      {running && <><span role="status" className="text-xs text-muted-foreground">{i18n.t('mapping.agentProgress', { checked: numberValue(run?.['checked']), total: numberValue(run?.['total']) })}</span><Button size="sm" variant="ghost" onClick={() => void cancel()}>{i18n.t('mapping.cancelAgent')}</Button></>}
      {run && !running && <span role="status" className="text-xs">{i18n.t(run['status'] === 'completed' ? 'mapping.agentDone' : 'mapping.agentStopped', { count: objectArray(run['decisions']).filter(d => stringValue(d['superBomNodeKey'])).length })}</span>}
    </div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {run?.['status'] === 'completed' && objectArray(run['decisions']).some(d => !d['superBomNodeKey']) && <details className="text-xs text-muted-foreground"><summary>{i18n.t('mapping.unresolved')}</summary><ul className="mt-2 space-y-1">{objectArray(run['decisions']).filter(d => !d['superBomNodeKey']).map(d => <li key={stringValue(d['nodeKey'])} className="break-words">{stringValue(d['nodeKey'])}：{stringValue(d['reason'])}</li>)}</ul></details>}
  </div>
}
