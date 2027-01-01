import { ExecutionQuickView } from '../shared/ExecutionQuickView'
export { ExecutionStatusDot } from '../shared/ExecutionQuickView'
import * as React from 'react'
import { Button } from '@xpert-ai/plugin-shadcn-ui'
import { StudioStatusBadge } from './StudioStatusBadge'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import type { StudioI18n } from './i18n'
import type { StudioExecution, StudioExecutionEntry } from '../../document-bom/execution-history'

export function executionLabel(status: StudioExecution['status'], i18n: StudioI18n) {
  const keys = { queued: 'executionQueued', running: 'executionRunning', succeeded: 'executionSucceeded', failed: 'executionFailed', interrupted: 'executionInterrupted', unknown: 'executionUnknown' } as const
  return i18n.t(keys[status])
}
export function ExecutionHistory({ entries, i18n, resolvedAttempts }: { resolvedAttempts?: ReadonlySet<string>; entries: StudioExecutionEntry[]; i18n: StudioI18n }) {
  const [errorId, setErrorId] = React.useState<string | null>(null)
  const open = async (item: StudioExecution) => {
    setErrorId(null)
    try { const result = await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'assistant.conversation', conversationId: item.conversationId, threadId: item.threadId, executionId: item.executionId }); if (result['success'] === false) throw new Error(i18n.t('executionOpenFailed')) } catch { setErrorId(item.id) }
  }
  if (!entries.length) return null
  const label = (entry: StudioExecutionEntry) => entry.execution.nodeKey === 'document-products' ? i18n.t('identificationRuns') : `${i18n.localize(entry.title)} · ${i18n.t('executionHistory')}`
  return <div role="group" aria-label={i18n.t('executionHistory')} className="flex max-w-64 shrink-0 items-center overflow-x-auto" data-testid="studio-executions">
    {entries.map((entry) => { const { execution: item, sequence } = entry; const title = `${label(entry)} ${sequence}`
      const resolved = resolvedAttempts?.has(item.id)
      const incomplete = item.businessStatus === 'incomplete'
      const partial = item.businessStatus === 'partial'
      const status = resolved || item.status !== 'succeeded' ? item.status : incomplete ? 'failed' : partial ? 'interrupted' : item.status
      const statusLabel = resolved ? i18n.t('attemptResolved') : partial ? i18n.t('sourceScanPartial') : incomplete ? i18n.t('extractionIncomplete') : executionLabel(item.status, i18n)
      return <ExecutionQuickView key={item.id} status={status} label={`${title} · ${statusLabel}`}>

      <div className="flex items-center justify-between gap-2"><strong>{title}</strong><StudioStatusBadge status={status}>{statusLabel}</StudioStatusBadge></div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2"><dt className="text-muted-foreground">{i18n.t('executionStarted')}</dt><dd>{new Date(item.createdAt).toLocaleString()}</dd><dt className="text-muted-foreground">{i18n.t(item.completedAt ? 'executionCompleted' : 'executionUpdated')}</dt><dd>{new Date(item.completedAt ?? item.updatedAt).toLocaleString()}</dd></dl>
      {resolved && <p role="status" className="text-muted-foreground">{i18n.t('attemptResolvedHint')}</p>}
      {!resolved && incomplete && <p role="status" className="text-destructive">{i18n.t('extractionIncompleteHint')}</p>}
      {!resolved && partial && <p role="status" className="text-muted-foreground">{i18n.t('sourceScanPartialHint')}</p>}
      {item.status === 'succeeded' && !incomplete && !partial && <p className="text-muted-foreground">{i18n.t('executionBusinessHint')}</p>}
      {item.errorMessage && !resolved && !partial && <p role="status" className="max-h-32 overflow-auto whitespace-pre-wrap break-words text-destructive">{item.errorMessage}</p>}
      {item.conversationId && <Button size="sm" variant="outline" className="h-7 w-full text-xs" onClick={() => void open(item)}>{i18n.t('openExecutionConversation')}</Button>}
      {errorId === item.id && <p role="alert" className="text-destructive">{i18n.t('executionOpenFailed')}</p>}
      <details><summary className="cursor-pointer text-muted-foreground">{i18n.t('executionDetails')}</summary>{(resolved || partial) && item.errorMessage && <p className="mt-2 break-words">{item.errorMessage}</p>}<p className="mt-2 select-text break-all font-mono">{item.nodeKey}</p>{item.executionId && <p className="mt-1 select-text break-all font-mono">{item.executionId}</p>}{item.executorAssistantTemplateKey && <p className="mt-1 break-all">{item.executorAssistantTemplateKey}</p>}</details>
    </ExecutionQuickView> })}
  </div>
}
