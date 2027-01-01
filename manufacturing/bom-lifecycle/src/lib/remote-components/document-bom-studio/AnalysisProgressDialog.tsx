import * as React from 'react'
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioExecution } from '../../document-bom/execution-history'
import type { StudioI18n } from './i18n'
import { executionLabel } from './ExecutionHistory'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { checkResponse } from './action-failure'

export function AnalysisProgressDialog({ executions, fields, coverage, i18n, onClose, resolvedAttempts }: {
  resolvedAttempts?: ReadonlySet<string>
  executions: StudioExecution[]; fields: { processed: number; total: number }; coverage?: { reviewed: number; total: number }; i18n: StudioI18n; onClose: () => void
}) {
  const [error, setError] = React.useState('')
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
    <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{i18n.t('analysisProgress')}</DialogTitle></DialogHeader>
    <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="min-w-0 max-w-full space-y-4 px-4 pb-4 pt-1 [overflow-wrap:anywhere]" aria-live="polite">
      <p>{i18n.t('analysisFields', { done: fields.processed, total: fields.total })}</p>
      {coverage && <p>{i18n.t('analysisSources', { done: coverage.reviewed, total: coverage.total })}</p>}
      <p className="text-sm text-muted-foreground">{i18n.t('analysisIndependent')}</p>
      {!executions.length && <p>{i18n.t('analysisNoExecution')}</p>}
      {executions.slice().reverse().map(execution => <article key={execution.id} className="space-y-2 border-t pt-3 text-sm">
        <strong>{resolvedAttempts?.has(execution.id) ? i18n.t('attemptResolved') : execution.businessStatus === 'partial' ? i18n.t('sourceScanPartial') : execution.businessStatus === 'incomplete' ? i18n.t('extractionIncomplete') : executionLabel(execution.status, i18n)}</strong>
        <p>{i18n.t('analysisStarted', { time: i18n.formatDate(execution.createdAt, { dateStyle: 'short', timeStyle: 'medium' }) })}</p>
        <p>{i18n.t('analysisUpdated', { time: i18n.formatDate(execution.completedAt ?? execution.updatedAt, { dateStyle: 'short', timeStyle: 'medium' }) })}</p>
        {resolvedAttempts?.has(execution.id) ? <details><summary>{i18n.t('attemptResolvedHint')}</summary>{execution.errorMessage}</details> : execution.errorMessage && <p className="text-destructive">{execution.errorMessage}</p>}
        {execution.conversationId && <Button variant="outline" size="sm" onClick={async () => { try { checkResponse(await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'assistant.conversation', conversationId: execution.conversationId, threadId: execution.threadId, executionId: execution.executionId })); setError('') } catch { setError(i18n.t('executionOpenFailed')) } }}>{i18n.t('openExecutionConversation')}</Button>}
      </article>)}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div></div>
  </DialogContent></Dialog>
}
