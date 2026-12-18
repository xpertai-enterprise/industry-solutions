import { getSuperBomFeatures, selectSuperBomFeatures } from '../../domain/super-bom-model'
import type { SuperBomModel } from '../../domain/super-bom-model'
import type { DocumentFeatureObservation } from '../runtime/contracts'
import { documentHash } from '../runtime/document-bom.store'
import { featureValidation } from '../runtime/engineering'
import type { FeatureGapInput } from './contracts'

/** A versioned warning policy only covers an evidenced, valid observation of this exact requirement. */
export function advisoryEnumRequirement(model: SuperBomModel, gap: FeatureGapInput, observations: DocumentFeatureObservation[]) {
  if (gap.category !== 'enum_extension') return false
  const feature = getSuperBomFeatures(model).find(item => item.key === gap.featureKey)
  if (feature?.retiredOptions?.some(value => (Array.isArray(gap.value) ? gap.value : [gap.value]).includes(value))) return false
  if (!feature || feature.optionValidation !== 'warn' || !['enum', 'multi_enum'].includes(feature.valueType)) return false
  const values = observations.filter(item => item.featureKey === feature.key)
  if (featureValidation(selectSuperBomFeatures(model, [feature.key]), values).blockers.length) return false
  return values.some(observation => documentHash({ value: observation.value }) === documentHash({ value: gap.value }) &&
    (!gap.unit || gap.unit === observation.unit) && gap.evidence.every(evidence => observation.evidence.some(item =>
      item.sourceId === evidence.sourceId && item.sourceRevision === evidence.sourceRevision && item.chunkId === evidence.chunkId && item.quote.includes(evidence.quote))))
}
