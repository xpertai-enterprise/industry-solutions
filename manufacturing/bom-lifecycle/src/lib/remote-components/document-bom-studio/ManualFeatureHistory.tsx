import * as React from 'react'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { StudioI18n } from './i18n'
import { StudioStatusBadge } from './StudioStatusBadge'

export function ManualFeatureHistory({ product, i18n }: { product: StudioRuntime['products'][number]; i18n: StudioI18n }) {
  if (!product.featureReviews.length) return null
  return <section className="space-y-3 border-t pt-4"><h3 className="font-medium">{i18n.t('manualFeatureHistory')}</h3>{[...product.featureReviews].reverse().map(review => <details key={review.id} className="rounded-lg border p-3 text-sm">
    <summary className="cursor-pointer"><span className="mr-3 font-medium">{product.featureContract.find(f => f.key === review.featureKey)?.name ?? review.featureKey}</span><StudioStatusBadge status={review.current ? 'confirmed' : 'neutral'}>{i18n.t(review.current ? 'manualCurrent' : 'manualHistorical')}</StudioStatusBadge><span className="ml-3 text-xs text-muted-foreground">{review.reviewedAt}</span></summary>
    <div className="mt-3 space-y-2 break-words"><p>{i18n.t('manualPrevious')}：{review.previous.map(o => JSON.stringify(o.value)).join(' / ') || '—'}</p><p>{i18n.t('humanFeatureValue')}：{review.mode === 'not_applicable' ? i18n.t('featureNotApplicable') : JSON.stringify(review.selected?.value)}</p><p className="whitespace-pre-wrap">{i18n.t('manualFeatureReason')}：{review.reason}</p><p className="break-all text-xs text-muted-foreground">{review.reviewedById} · {review.id}</p></div>
  </details>)}</section>
}
