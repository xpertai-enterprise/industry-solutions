import { formatFeatureUnit } from '../../domain/feature-value-format'
import * as React from 'react'
import { Badge } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioProduct } from '../../document-bom/contracts'
import type { PbomFeatureComparison } from '../../domain/pbom-priority-matching'
import type { StudioI18n } from './i18n'

type Candidate = StudioProduct['candidates'][number]
export function comparisonStatusKey(status: PbomFeatureComparison['status']) {
  return ({ matched: 'comparisonMatched', case_missing: 'comparisonCaseMissing', reference_missing: 'comparisonReferenceMissing',
    value_mismatch: 'comparisonValueMismatch', unit_mismatch: 'comparisonUnitMismatch' } as const)[status]
}

export function CandidateSummary({ candidate, i18n }: { candidate: Candidate; i18n: StudioI18n }) {
  const first = candidate.comparisons?.find(row => row.featureKey === candidate.summary?.firstDifferenceKey)
  return <div className="mt-2 space-y-2 text-xs text-muted-foreground">
    {candidate.summary && <p className="flex flex-wrap gap-x-4 gap-y-1">
      <span>{i18n.t('sequenceProgress')} {candidate.summary.sequenceMatchedCount}/{candidate.summary.comparedCount}</span>
      <span>{i18n.t('requiredProgress')} {candidate.summary.requiredMatchedCount}/{candidate.summary.requiredCount}</span>
      <span>{i18n.t('overallMatchScore')} {Math.round(candidate.summary.totalScore * 10000) / 100}%</span>
    </p>}
    {first && <p>{i18n.t('firstDifference')}：{first.order}. {first.featureName} · {i18n.t(comparisonStatusKey(first.status))}</p>}
    {candidate.comparisons?.filter(row => row.status !== 'matched').slice(0, 2).map(row => <p key={row.featureKey} className="break-words">
      <span className="font-medium text-foreground">{row.featureName}</span>：{i18n.t('caseTarget')} {formatComparisonValue(row.caseValue, row.caseUnit, i18n)}
      {' / '}{i18n.t('referenceValue')} {formatComparisonValue(row.referenceValue, row.referenceUnit, i18n)}
    </p>)}
  </div>
}

export function CandidateComparison({ candidate, i18n }: { candidate: Candidate; i18n: StudioI18n }) {
  const [differencesOnly, setDifferencesOnly] = React.useState(true)
  const rows = candidate.comparisons ?? []
  const differences = rows.filter(row => row.status !== 'matched')
  const visible = differencesOnly ? differences : rows
  return <section className="min-w-0" data-testid="candidate-comparison">
    <h3 className="break-all font-mono text-sm font-semibold">{candidate.code} · {candidate.version}</h3>
    <CandidateSummary candidate={candidate} i18n={i18n} />
    <p className="mt-3 text-xs leading-5 text-muted-foreground">{i18n.t(candidate.summary ? 'priorityScoreExplanation' : 'historicalMatchExplanation')}</p>
    <label className="my-4 flex items-center gap-2 text-sm">
      <input type="checkbox" checked={differencesOnly} onChange={event => setDifferencesOnly(event.target.checked)} />
      {i18n.t('onlyDifferences')} ({differences.length})
    </label>
    <div className="divide-y rounded-lg border">
      {visible.length ? visible.map(row => <div key={row.featureKey} className="min-w-0 p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{row.order}. {row.featureName}</span>
          {row.required && <Badge variant="outline">{i18n.t('requiredMatchFeature')}</Badge>}
          <Badge variant="secondary">{i18n.t(comparisonStatusKey(row.status))}</Badge>
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-3 text-xs">
          <div className="min-w-0"><p className="text-muted-foreground">{i18n.t('caseTarget')}</p><p className="mt-1 break-words font-medium">{formatComparisonValue(row.caseValue, row.caseUnit, i18n)}</p></div>
          <div className="min-w-0"><p className="text-muted-foreground">{i18n.t('referenceValue')}</p><p className="mt-1 break-words font-medium">{formatComparisonValue(row.referenceValue, row.referenceUnit, i18n)}</p></div>
        </div>
        {candidate.summary && <p className="mt-2 text-xs text-muted-foreground">{i18n.t('importanceWeight')} {row.weight} · {i18n.t('sequenceScoreAtStep')} {Math.round(row.cumulativeScore * 10000) / 100}%</p>}
      </div>) : <p className="p-4 text-sm text-muted-foreground">{i18n.t(rows.length ? 'noFeatureDifferences' : 'historicalDetailsUnavailable')}</p>}
    </div>
  </section>
}
function formatComparisonValue(value: string | null, unit: string | null, i18n: StudioI18n) {
  return value === null ? i18n.t('notProvided') : formatFeatureUnit(value, unit)
}
