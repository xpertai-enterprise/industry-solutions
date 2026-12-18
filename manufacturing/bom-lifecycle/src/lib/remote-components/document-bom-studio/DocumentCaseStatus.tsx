import * as React from 'react'
import type { StudioSnapshot } from '../../document-bom/contracts'
import { caseProgressSummary, caseStatusPresentation } from '../shared/case-selector-model'
import type { StudioI18n } from './i18n'
import { StudioStatusBadge } from './StudioStatusBadge'

export function DocumentCaseStatus({ snapshot, i18n, showProgress = false }: {
  snapshot: Pick<StudioSnapshot, 'mode' | 'case'>; i18n: StudioI18n; showProgress?: boolean
}) {
  const preview = snapshot.mode === 'preview'
  const status = snapshot.case.progress?.status ?? snapshot.case.status
  const progress = snapshot.case.progress ? caseProgressSummary(snapshot.case.progress, i18n) : undefined
  return <>
    <StudioStatusBadge status={preview ? 'preview' : status === 'active' ? 'processing' : status} title={preview ? i18n.t('unavailable') : progress}>
      {preview ? i18n.t('preview') : i18n.t(caseStatusPresentation(status).messageKey)}
    </StudioStatusBadge>
    {showProgress && progress && <span className="text-xs text-muted-foreground" data-testid="case-progress-summary">{progress}</span>}
  </>
}
