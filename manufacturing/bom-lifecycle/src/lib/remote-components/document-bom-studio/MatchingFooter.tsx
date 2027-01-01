import * as React from 'react'
import { ArrowRight02Icon, Loading02Icon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import { activeMatchCandidate, canAssessCandidate, candidateAssessmentKey } from './matching-workspace-state'
import type { StudioI18n } from './i18n'

export function MatchingFooter({ product, runtime, candidateId, busy, permissions, i18n, onMatch, onAdopt, onReview }: {
  product: StudioProduct; runtime: StudioRuntime['products'][number]; candidateId?: string; busy: boolean; permissions: string[]; i18n: StudioI18n
  onMatch: () => void; onAdopt: (searchId:string,rootId:string) => void; onReview: () => void
}) {
  const candidate = activeMatchCandidate(product,candidateId), editable = ['features_confirmed','matched','plan_draft'].includes(runtime.phase)
  const adopted = candidate?.selected && Boolean(runtime.artifacts.plan)
  const assessable = canAssessCandidate(candidate)
  const hint = !assessable && !adopted
    ? candidate?.assessment?.reason === 'structure_invalid' ? 'matchUnavailableHelp' : 'matchRematchHelp'
    : runtime.artifacts.plan && !adopted ? 'matchExistingPlan' : 'matchAssessmentFooter'
  return <>
    <div className="min-w-0 flex-1 text-xs">
      <p className="break-words font-medium">{candidate ? adopted ? `${i18n.t('matchAdopted')} ${candidate.code} · ${candidate.version}` : assessable ? i18n.t('matchWillAdopt', { bom: `${candidate.code} · ${candidate.version}` }) : i18n.t(candidateAssessmentKey(candidate)) : i18n.t('matchNoCandidates')}</p>
      {(candidate || runtime.artifacts.matchSearch || runtime.artifacts.match) && <p className="mt-1 text-xs text-muted-foreground">{i18n.t(hint)}</p>}
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2">
      {busy && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}
      {editable && permissions.includes('match_pbom') && <Button variant={runtime.artifacts.matchSearch ? 'outline' : 'default'} disabled={busy} onClick={onMatch}>{i18n.t(runtime.artifacts.matchSearch || runtime.artifacts.match ? 'matchRematch' : 'matchStart')}</Button>}
      {adopted ? <Button disabled={busy} onClick={onReview}>{i18n.t('matchOpenReview')}<Icon icon={ArrowRight02Icon} className="size-4" /></Button>
        : editable && runtime.artifacts.matchSearch && permissions.includes('adopt_reference') && <Button disabled={busy || !assessable} onClick={() => { if (candidate && assessable) onAdopt(runtime.artifacts.matchSearch!, candidate.id) }}>{i18n.t('matchAdopt')}<Icon icon={ArrowRight02Icon} className="size-4" /></Button>}
    </div>
  </>
}
