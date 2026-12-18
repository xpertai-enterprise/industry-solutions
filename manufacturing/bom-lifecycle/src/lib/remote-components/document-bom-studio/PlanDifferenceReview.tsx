import * as React from 'react'
import { Button } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { PlanReviewDecision } from '../../document-bom/runtime/plan-review-contracts'
import type { StudioI18n } from './i18n'
import { planReviewRows } from './plan-review-state'
import { PlanReviewEditor } from './PlanReviewForm'
export { PlanReviewEditor } from './PlanReviewForm'
import { StudioActionTooltip } from './StudioActionTooltip'

type RuntimeProduct = StudioRuntime['products'][number]
import { showPlanValue, changeLabels, issueText, showReferenceUnit, planReviewStatus } from './plan-review-presentation'

export function PlanDifferenceReview({ product, runtime, i18n, onSave, disabled, serverError, featureKeys, showSummary = true }: { product: StudioProduct; runtime: RuntimeProduct; i18n: StudioI18n; onSave?: (review: PlanReviewDecision) => Promise<boolean>; disabled?: boolean; serverError?: string; featureKeys?: string[]; showSummary?: boolean }) {
  const [editing, setEditing] = React.useState<string | null>(null)
  const allRows = planReviewRows(product, runtime)
  const rows = allRows.filter(row => !featureKeys || featureKeys.includes(row.key))
  const row = rows.find(r => r.key === editing)
  const ungrouped = product.blockers.filter(b => !allRows.some(r => r.issues.includes(b.en_US || b.zh_Hans || '')))
  return <section className="space-y-3" data-testid="plan-difference-review">
    {showSummary && product.blockers.length > 0 && <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4"><p className="font-medium">{i18n.t('planBlocked')} · {product.blockers.length}</p><p className="mt-1 text-sm text-muted-foreground">{i18n.t('planBlockedHint')}</p></div>}
    {rows.map(item => <article key={item.key} className="min-w-0 rounded-lg border p-4" data-testid={`plan-difference-${item.key}`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">{item.comparison?.ownerKind !== 'root' && item.comparison ? `${item.comparison.objectName} / ` : ''}{item.feature?.name ?? item.key}</h3><span className="text-xs text-muted-foreground">{i18n.t(planReviewStatus(item))}</span></div>
      <dl className="my-3 grid min-w-0 grid-cols-2 gap-3 text-sm"><div><dt className="text-muted-foreground">{i18n.t('planReference')}</dt><dd className="mt-1 break-words">{showPlanValue(item.review?.reference.mode === 'known' ? item.review.reference.value : item.reference?.normalizedValue, i18n)} {showReferenceUnit(item.review?.reference.mode === 'known' ? item.review.reference.unit : item.reference?.unit, item.observation?.unit, i18n)}</dd></div><div><dt className="text-muted-foreground">{i18n.t('planTarget')}</dt><dd className="mt-1 break-words">{showPlanValue(item.observation?.value, i18n)} {item.observation?.unit}</dd></div></dl>
      {item.issues.map(code => <p className="mb-2 text-sm text-amber-700 dark:text-amber-400" key={code}>{issueText(code, i18n)}</p>)}
      {item.review && <div className="my-2 text-xs leading-6 text-muted-foreground"><p>{i18n.t(changeLabels[item.review.change.mode])} · {item.review.reviewedAt}</p><p className="[overflow-wrap:anywhere]">{item.review.reason}</p>{item.review.reference.mode === 'unknown' && <p>{i18n.t('planUnknownWarning')}</p>}</div>}
      {onSave && <StudioActionTooltip label={i18n.t('planReviewEdit')} description={i18n.t('planReviewEditHelp')} disabled={disabled}><Button variant="outline" size="sm" disabled={disabled} onClick={() => setEditing(item.key)}>{i18n.t('planReviewEdit')}</Button></StudioActionTooltip>}
    </article>)}
    {ungrouped.length > 0 && <div className="rounded-lg border p-4 text-sm">{ungrouped.map((b,index) => <p className="[overflow-wrap:anywhere]" key={index}>{issueText(i18n.localize(b), i18n)}</p>)}</div>}
    {row && onSave && <PlanReviewEditor key={`${runtime.id}:${row.key}`} row={row} product={product} runtime={runtime} i18n={i18n} disabled={disabled} onClose={() => setEditing(null)} onSave={onSave} serverError={serverError} />}
  </section>
}
