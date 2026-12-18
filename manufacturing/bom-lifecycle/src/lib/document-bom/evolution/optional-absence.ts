import { getSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'
import type { FeatureGapInput } from './contracts'

/** Missing optional data is not a request to expand the model vocabulary. */
export function optionalFeatureAbsence(model: SuperBomModel, gap: FeatureGapInput): boolean {
  if (gap.detail || gap.value !== null || !['alias', 'normalization', 'enum_extension'].includes(gap.category)) return false
  const feature = getSuperBomFeatures(model).find(item => item.key === gap.featureKey)
  return Boolean(feature && !feature.required && !feature.matchPolicy.requiredForMatch && feature.matchPolicy.missingPolicy !== 'block')
}

/** Keep distinct values and source clauses separate; only identical requirements share attention. */
export function requirementIdentity(gap: FeatureGapInput): string {
  return JSON.stringify([gap.featureKey ?? gap.label, gap.category, gap.value, gap.unit ?? '', gap.detail ?? null,
    gap.evidence.map(e => JSON.stringify([e.sourceId, e.sourceRevision, e.chunkId, e.quote])).sort()])
}
