import { PRODUCT_ANALYSIS_WORKFLOW_KEY, SOURCE_SCAN_WORKFLOW_KEY } from '../../document-bom/workflow-keys'
import type { StudioProduct, StudioFeatureGroup } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import { presentFeature } from './feature-group-progress'

export const featureStates = ['unprocessed', 'blocking', 'review', 'optional', 'confirmed'] as const
export type FeatureState = typeof featureStates[number]
export type FeatureFilter = FeatureState | 'all'
type SearchReports = StudioRuntime['products'][number]['fieldSearchReports']
type Reviews = StudioRuntime['products'][number]['featureReviews']

export function featureState(field: StudioFeatureGroup['fields'][number], product: StudioProduct, reviews: Reviews = [], reports: SearchReports = []): FeatureState {
  const observations = product.features.filter(f => f.key === field.key && presentFeature(f))
  if (field.issues.some(issue => !['required_feature_missing', 'feature_value_missing'].includes(issue))) return 'blocking'
  if (reviews.some(r => r.featureKey === field.key && r.current && r.mode === 'not_applicable')) return 'confirmed'
  if (!observations.length && !reports.some(r => r.featureKey === field.key) && !product.features.some(f => f.key === field.key) && !reviews.some(r => r.featureKey === field.key && r.current)) return 'unprocessed'
  if (field.issues.length) return 'blocking'
  if (!observations.length) return field.required ? 'blocking' : 'optional'
  return observations.some(f => f.status === 'review') ? 'review' : 'confirmed'
}

export function featureProgress(product: StudioProduct, reviews: Reviews = [], reports: SearchReports = []) {
  const counts = { unprocessed: 0, blocking: 0, review: 0, optional: 0, confirmed: 0 }
  const fields = [...new Map(product.featureGroups.flatMap(g => g.fields).map(f => [f.key, f])).values()]
  for (const field of fields) counts[featureState(field, product, reviews, reports)]++
  return { ...counts, total: fields.length, processed: fields.length - counts.unprocessed, ready: counts.confirmed + counts.optional }
}

export function featureNextStep(product: StudioRuntime['products'][number], progress: ReturnType<typeof featureProgress>, coverage?: StudioRuntime['coverage'][number]) {
  if (!product.artifacts.context) return 'bind' as const
  if (product.artifacts.features) return 'matching' as const
  if (progress.unprocessed) return 'extract' as const
  if (progress.blocking) return (progress.confirmed || progress.review) ? 'resolve' as const : 'extract' as const
  if (coverage?.unavailableSourceIds.length) return 'sources' as const
  if (coverage && (coverage.missingChunkIds.length > 0 || coverage.reviewed < coverage.total)) return 'scan' as const
  // Pending values are confirmed together by the persisted product action.
  // Opening a subtab or filter never changes the next business step.
  return product.extractionComplete ? 'confirm' as const : 'check' as const
}

export const featureStateLabels = { unprocessed: 'progressUnprocessed', blocking: 'progressBlocking', review: 'progressReview', optional: 'progressOptional', confirmed: 'progressConfirmed' } as const
export const featureStepLabels = { bind: 'progressBind', extract: 'progressExtract', resolve: 'progressResolve', scan: 'progressScan', sources: 'progressSources', check: 'progressCheck', confirm: 'progressConfirm', matching: 'progressMatching' } as const
export const featureStepHints = { bind: 'progressBindHint', extract: 'progressExtractHint', resolve: 'progressResolveHint', scan: 'progressScanHint', sources: 'progressSourcesHint', check: 'progressCheckHint', confirm: 'progressConfirmHint', matching: 'progressMatchingHint' } as const

export function featureTaskForStep(step: ReturnType<typeof featureNextStep>) {
  if (step === 'extract') return PRODUCT_ANALYSIS_WORKFLOW_KEY
  if (step === 'scan') return SOURCE_SCAN_WORKFLOW_KEY
  return undefined
}
