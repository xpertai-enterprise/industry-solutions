import type { LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import type { FeatureChangeRequestEntity, ProductModelAdoptionEntity, ProductRequirementGapEntity } from './entities'
import { documentHash } from '../runtime/document-bom.store'

export function requirementAdoptionProgress(gap: ProductRequirementGapEntity, request: FeatureChangeRequestEntity | undefined,
  adoption: ProductModelAdoptionEntity | undefined, product: LifecycleCaseProductEntity | undefined): 'needs_extraction' | 'needs_review' | 'confirmed' | undefined {
  if (gap.status !== 'adopted' || !adoption || !product || product.artifacts.context !== adoption.contextId) return undefined
  const key = request?.candidate?.kind === 'new_feature' ? request.candidate.feature.key : request?.candidate?.featureKey ?? gap.input.featureKey
  const matched = product.observations.some(item => item.featureKey === key && (!gap.input.unit || item.unit === gap.input.unit) &&
    documentHash({ value: item.value }) === documentHash({ value: gap.input.value }) &&
    item.evidence.some(source => gap.input.evidence.some(original => source.sourceId === original.sourceId && source.sourceRevision === original.sourceRevision && source.chunkId === original.chunkId)))
  if (product.artifacts.features && matched) return 'confirmed'
  return product.extractionComplete ? 'needs_review' : 'needs_extraction'
}
