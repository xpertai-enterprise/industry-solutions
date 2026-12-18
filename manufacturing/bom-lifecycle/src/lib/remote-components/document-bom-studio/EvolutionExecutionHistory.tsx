import * as React from 'react'
import { Button } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import type { StudioExecution } from '../../document-bom/execution-history'
import { ExecutionQuickView } from '../shared/ExecutionQuickView'
import { EvolutionConversationButton } from './EvolutionConversationButton'
import { FeatureChangeDetails } from './FeatureChangeDetails'
import { evolutionExecutionHistory, evolutionRunHint, evolutionRunStages } from './evolution-execution-history'
import { failureAdvice } from './feature-guidance'
import type { StudioI18n } from './i18n'

export function EvolutionExecutionHistory({ evolution, productLineId, executions, i18n, sourceNames, featureNames, onInspect }: {
  evolution: StudioEvolution; productLineId: string; executions: StudioExecution[]; i18n: StudioI18n
  sourceNames: Record<string, string>; featureNames: Record<string, string>; onInspect: (key: string) => void
}) {
  const [selectedId, setSelectedId] = React.useState<string>()
  const runs = evolutionExecutionHistory(evolution, productLineId)
  const selected = runs.find(run => run.id === selectedId)
  if (!runs.length) return null
  return <div role="group" aria-label={i18n.t('evolutionRuns')} className="flex max-w-64 items-center" data-testid="evolution-executions">
    <span className="shrink-0 text-xs text-muted-foreground">{i18n.t('evolutionRuns')}</span>
    <div className="flex min-w-0 items-center overflow-x-auto">
      {runs.map(run => {
        const conversation = run.request?.executionConversation ?? executions.find(item => item.id === run.request?.preparationExecutionId && item.conversationId)
        const title = `${run.gap.input.label} · ${run.request ? i18n.t('evolutionAttempt', { count: run.request.attempt + 1 }) : i18n.t('evolutionDispatchRecord')}`
        return <ExecutionQuickView key={run.id} status={run.status} label={`${title} · ${i18n.t(evolutionRunHint(run))}`}>
          <strong>{title}</strong>
          <p>{i18n.t(evolutionRunHint(run))}</p>
          <p>{i18n.t('analysisStarted', { time: new Date(run.createdAt).toLocaleString() })}</p>
          <p>{i18n.t('analysisUpdated', { time: new Date(run.updatedAt).toLocaleString() })}</p>
          <ol className="space-y-1">{evolutionRunStages(run).map(step => <li key={step.label}>{i18n.t(step.label)}：{i18n.t(step.state)}</li>)}</ol>
          {run.status === 'failed' && <><p className="text-destructive">{i18n.t(failureAdvice(run.request, run.gap))}</p>{(run.request ? run.request.failureReasons : run.gap.taskError ? [run.gap.taskError] : []).map((reason, index) => <p key={index} className="whitespace-pre-wrap break-words">{reason}</p>)}</>}
          {!conversation && <p className="text-muted-foreground">{i18n.t('evolutionNoConversation')}</p>}
          {conversation?.conversationId && <EvolutionConversationButton conversation={{ conversationId: conversation.conversationId, threadId: conversation.threadId, executionId: conversation.executionId }} i18n={i18n} />}
          <Button size="sm" variant="outline" className="w-full" onClick={() => setSelectedId(run.id)}>{i18n.t('evolutionOpenDetails')}</Button>
        </ExecutionQuickView>
      })}
    </div>
    {selected && <FeatureChangeDetails gap={selected.gap} request={selected.request} adopted={selected.adopted} current={selected.current} editable={false} busy={false} canRetry={false} focusFailure={selected.status === 'failed'} submitting={false} i18n={i18n} sourceNames={sourceNames} featureNames={featureNames} onClose={() => setSelectedId(undefined)} onInspect={onInspect} onRetry={async () => false} readOnly />}
  </div>
}
