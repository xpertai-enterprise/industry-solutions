import * as React from 'react'
import { Progress } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { StudioI18n } from './i18n'

type Props = { coverage: StudioRuntime['coverage'][number]; i18n: StudioI18n }
export function RequirementDiscoveryProgress({ coverage, i18n }: Props) {
  const complete = coverage.total > 0 && coverage.missingChunkIds.length === 0 && coverage.unavailableSourceIds.length === 0
  const percent = coverage.total ? Math.round(coverage.reviewed / coverage.total * 100) : 0
  return <div className="space-y-2" data-testid="requirement-discovery-progress">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-medium">{i18n.t('requirementDiscoveryTitle')}</h3>
      <span role="status" className="text-xs text-muted-foreground">{i18n.t(complete ? 'requirementDiscoveryComplete' : 'requirementDiscoveryPending', { reviewed: coverage.reviewed, total: coverage.total })}</span>
    </div>
    <Progress className="h-1.5" value={percent} aria-valuenow={percent} aria-valuetext={i18n.t('requirementDiscoveryPending', { reviewed: coverage.reviewed, total: coverage.total })} aria-label={i18n.t('requirementDiscoveryTitle')} />
    {coverage.unavailableSourceIds.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">{i18n.t('requirementDiscoveryUnavailable', { count: coverage.unavailableSourceIds.length })}</p>}
    <p className="text-xs leading-5 text-muted-foreground">{i18n.t(complete ? 'requirementDiscoveryCompleteHint' : 'requirementDiscoveryPendingHint')}</p>
  </div>
}
