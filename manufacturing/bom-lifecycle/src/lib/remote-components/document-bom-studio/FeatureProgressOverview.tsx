import * as React from 'react'
import { Button, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioI18n } from './i18n'
import { featureStates, featureStateLabels, featureStepHints, type FeatureFilter, type featureProgress, type featureNextStep } from './feature-progress'

const colors = { unprocessed: 'text-muted-foreground', blocking: 'text-destructive', review: 'text-amber-600 dark:text-amber-400', optional: 'text-muted-foreground', confirmed: 'text-emerald-600 dark:text-emerald-400' }
type Props = { progress: ReturnType<typeof featureProgress>; step: ReturnType<typeof featureNextStep>; filter: FeatureFilter; onFilter: (value: FeatureFilter) => void; i18n: StudioI18n; engineeringCount: number; onRequirements: () => void; scan?: React.ReactNode }

/** One always-visible band for both completion tracks: field states plus the source requirement scan. */
export function FeatureProgressOverview({ progress, step, filter, onFilter, i18n, engineeringCount, onRequirements, scan }: Props) {
  let offset = 0
  const slices = featureStates.map(state => { const size = progress.total ? progress[state] / progress.total * 100 : 0; const start = offset; offset += size; return { state, size, start } })
  const percent = progress.total ? Math.round(progress.processed / progress.total * 100) : 0
  return <section data-testid="feature-progress" className="min-w-0 border-b pb-3" aria-label={i18n.t('progressTitle')}>
    <div className="flex flex-wrap items-start gap-x-6 gap-y-3 pt-3">
      <div className="relative size-24 shrink-0" role="img" aria-label={`${i18n.t('progressSearched')} ${percent}%. ${featureStates.map(s => `${i18n.t(featureStateLabels[s])} ${progress[s]}`).join('; ')}`}>
        <svg className="size-full -rotate-90" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50" fill="none" stroke="currentColor" strokeWidth="13" className="text-muted" />{slices.filter(s => s.size > 0).map(s => <circle key={s.state} cx="60" cy="60" r="50" pathLength="100" fill="none" stroke="currentColor" strokeWidth={filter === s.state ? 16 : 13} strokeDasharray={`${s.size} ${100-s.size}`} strokeDashoffset={-s.start} className={colors[s.state]} />)}</svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><strong className="text-lg tabular-nums">{percent}%</strong><span className="text-xs text-muted-foreground">{i18n.t('progressSearched')}</span></div>
      </div>
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-1 sm:max-w-xs">{featureStates.map(state => <Button key={state} variant="ghost" className={cn('h-auto min-h-10 min-w-0 justify-start whitespace-normal px-2.5 py-1.5 text-left', filter === state && 'bg-muted ring-1 ring-inset ring-border')} aria-pressed={filter === state} onClick={() => onFilter(filter === state ? 'all' : state)} data-testid={`feature-filter-${state}`}><span className={cn('size-2 shrink-0 rounded-full bg-current', colors[state])} aria-hidden="true" /><span className="min-w-0 flex-1 text-xs font-normal">{i18n.t(featureStateLabels[state])}</span><strong className="text-base tabular-nums">{progress[state]}</strong></Button>)}</div>
      <div className="flex min-w-0 flex-1 flex-col gap-2 lg:border-l lg:px-4">
        <p className="text-sm leading-5"><span className="mr-1.5 font-medium">{i18n.t('progressNext')}</span><span className="text-muted-foreground">{i18n.t(featureStepHints[step], { count: progress.blocking })}</span></p>
        {scan}
        {engineeringCount > 0 && <div className="flex flex-wrap items-center gap-2 text-xs"><span className="text-amber-700 dark:text-amber-400">{i18n.t('progressEngineering', { count: engineeringCount })}</span><Button variant="link" size="sm" className="h-6 px-0 text-xs" onClick={onRequirements}>{i18n.t('progressRequirements')}</Button></div>}
      </div>
    </div>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><p className="min-w-0 flex-1 text-xs leading-5 text-muted-foreground">{i18n.t('progressHint')}</p><span className="shrink-0 text-xs text-muted-foreground">{i18n.t('progressTotal', { count: progress.total })}</span></div>
  </section>
}
