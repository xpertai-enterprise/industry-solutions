import type { LifecycleCaseProductEntity } from './document-bom.entities'
import type { FeatureExtractionBatchEntity } from './feature-extraction-batch.entity'

export function featureExtractionSkipReason(product: Pick<LifecycleCaseProductEntity, 'phase' | 'artifacts' | 'extractionComplete' | 'observations'>) {
  if (product.extractionComplete || !['identified', 'features_draft'].includes(product.phase)) return 'already_completed'
  if (product.observations.some(item => item.humanReview)) return 'manual_features_preserved'
  if (product.phase !== 'features_draft' || !product.artifacts.context) return 'feature_context_required'
  return undefined
}

export function featureExtractionBatchView(batch: FeatureExtractionBatchEntity | null, eligible: number, page = 1) {
  const items = batch?.state.items ?? []
  const count = (status: typeof items[number]['status']) => items.filter(item => item.status === status).length
  const failures = items.filter(item => item.status === 'failed')
  const pageSize = 20
  const totalPages = Math.max(1, Math.ceil(failures.length / pageSize))
  const currentPage = Math.min(totalPages, Number.isSafeInteger(page) && page > 0 ? page : 1)
  return { status: batch?.status ?? 'idle', eligible, total: items.length, pending: count('pending'), running: count('running'),
    completed: count('completed'), failed: count('failed'), skipped: count('skipped'), reason: batch?.reason ?? undefined,
    page: currentPage, pageSize, totalPages,
    items: failures.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(({ productLineId, status, reason }) => ({ productLineId, status, reason })) }
}
