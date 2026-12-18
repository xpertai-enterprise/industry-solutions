import * as React from 'react'
import { ExecutionHistory, ExecutionStatusDot } from './ExecutionHistory'
import { featurePreparationHistory, featureProposalPreparationPresentation, featureTestHistory, featureTestPresentation } from '../../document-bom/evolution/execution-history'
import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import type { StudioExecution } from '../../document-bom/execution-history'
import type { StudioI18n } from './i18n'

export function FeatureEvolutionHistory({ executions, requests, productLineId, gapId, mergedGapIds, i18n, onOpen }: {
  executions: StudioExecution[]; requests: StudioEvolution['requests']; productLineId: string; gapId: string; mergedGapIds?: string[]; i18n: StudioI18n; onOpen: (requestId: string) => void
}) {
  const ids = [...new Set(mergedGapIds ?? [gapId])]
  const preparations = ids.flatMap(id => featurePreparationHistory(executions, productLineId, id)).sort((a, b) => a.execution.createdAt.localeCompare(b.execution.createdAt)).map((entry, index) => ({ ...entry, sequence: index + 1 }))
  const tests = ids.flatMap(id => featureTestHistory(requests, productLineId, id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const proposals = tests.filter(request => request.proposal)
  if (!preparations.length && !tests.length) return null
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" data-testid="feature-evolution-executions">
    {preparations.length > 0 && <div className="flex min-w-0 items-center gap-1"><span>{i18n.t('evolutionPreparation')}</span><ExecutionHistory entries={preparations} i18n={i18n} /></div>}
    {proposals.length > 0 && <div className="flex min-w-0 items-center gap-1"><span>{i18n.t('evolutionPreparation')}</span><div role="group" aria-label={i18n.t('evolutionPreparation')} className="flex max-w-64 items-center overflow-x-auto">{proposals.map(request => {
      const presentation = featureProposalPreparationPresentation(request)
      const label = `${i18n.t('evolutionPreparation')} ${request.attempt + 1} · ${i18n.localize(presentation.label)}`
      return <ExecutionStatusDot key={request.id} status={presentation.status} label={label} title={`${label} · ${new Date(request.createdAt).toLocaleString()}`} onClick={() => onOpen(request.id)} />
    })}</div></div>}
    {tests.length > 0 && <div className="flex min-w-0 items-center gap-1"><span>{i18n.t('evolutionTests')}</span><div role="group" aria-label={i18n.t('evolutionTestRecords')} className="flex max-w-64 items-center overflow-x-auto">{tests.map(request => {
      const presentation = featureTestPresentation(request)
      const label = `${i18n.t('evolutionTests')} ${request.attempt + 1} · ${i18n.localize(presentation.label)}`
      return <ExecutionStatusDot key={request.id} status={presentation.status} label={label} title={`${label} · ${new Date(request.createdAt).toLocaleString()}`} onClick={() => onOpen(request.id)} />
    })}</div></div>}
  </div>
}
