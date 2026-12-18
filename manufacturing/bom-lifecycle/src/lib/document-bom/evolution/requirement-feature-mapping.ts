import { getSuperBomFeatures, selectSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'
import type { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import type { LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import type { ProductRequirementGapEntity } from './entities'
import { featureValidation } from '../runtime/engineering'
import { documentHash } from '../runtime/document-bom.store'
import { hasUnresolvedRequirement } from './requirement-classification'

function sameClauseText(left: string, right: string): boolean {
  const normalize = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ')
  return normalize(left) === normalize(right)
}

export type RequirementFeatureMapping = {
  featureKey: string
  state: 'available' | 'identified' | 'confirmed'
  qualified: boolean
}

/** A source requirement and a reusable rule defect are distinct. This association
 *  records only the field value; standards, conditions and human decisions remain intact. */
export function requirementFeatureMapping(model: SuperBomModel, gap: ProductRequirementGapEntity,
  product: LifecycleCaseProductEntity, sources: Pick<LifecycleSourceDocumentEntity, 'id' | 'snapshotRevision' | 'status'>[]): RequirementFeatureMapping | undefined {
  const input = gap.input
  if (input.category !== 'alias' || input.modelChange || hasUnresolvedRequirement(input) || gap.requestId ||
    ['dismissed', 'resolved'].includes(gap.status) ||
    gap.caseId !== product.caseId || gap.productLineId !== product.id || gap.contextArtifactId !== product.artifacts.context) return undefined
  const feature = getSuperBomFeatures(model).find(item => item.key === input.featureKey)
  if (!feature || feature.ownerKind !== 'root' || input.value === null || !input.evidence.length) return undefined
  if (!input.evidence.every(evidence => product.input.sourceReferences.some(ref => ref.sourceId === evidence.sourceId) &&
    sources.some(source => source.id === evidence.sourceId && source.snapshotRevision === evidence.sourceRevision && ['recognized', 'reviewed'].includes(source.status)))) return undefined
  const contract = selectSuperBomFeatures(model, [feature.key])
  const expected = { featureKey: feature.key, value: input.value, confidence: 1, evidence: input.evidence, ...(input.unit ? { unit: input.unit } : {}) }
  if (featureValidation(contract, [expected]).blockers.length) return undefined
  const options = feature.options.filter(option => option['active'] !== false).map(option => option['value'] ?? option['code'])
  if (['enum', 'multi_enum'].includes(feature.valueType) && feature.options.length && (Array.isArray(input.value) ? input.value : [input.value]).some(value => !options.includes(value))) return undefined
  const observations = product.observations.filter(item => item.featureKey === feature.key)
  if (observations.length && featureValidation(contract, observations).blockers.length) return undefined
  const matched = observations.some(observation => (!input.unit || input.unit === observation.unit) &&
    documentHash({ value: observation.value }) === documentHash({ value: input.value }) &&
    input.evidence.every(evidence => observation.evidence.some(item => item.sourceId === evidence.sourceId &&
      item.sourceRevision === evidence.sourceRevision && item.chunkId === evidence.chunkId && sameClauseText(item.quote, evidence.quote))))
  const qualified = Boolean(input.detail && (input.detail.condition || input.detail.constraint || input.detail.relation !== 'standalone'))
  const confirmed = matched && gap.status === 'adopted' && Boolean(gap.resolvedById && product.artifacts.features)
  return { featureKey: feature.key, state: confirmed ? 'confirmed' : matched ? 'identified' : 'available', qualified }
}
