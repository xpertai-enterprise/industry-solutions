import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { documentRequirementFeatures } from './requirement-features'
import { z } from 'zod/v3'
import { DomainRuleViolation } from '../../domain/errors'
import type { SuperBomModel } from '../../domain/super-bom-model'
import { documentFeatureObservationSchema, documentJsonSchema, type DocumentFeatureObservation } from './contracts'
import type { ProductRow } from './product-row-contracts'

export const FEATURE_BATCH_SIZE = 10
export const featureResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('identified'), observation: documentFeatureObservationSchema }).strict(),
  z.object({ status: z.literal('not_found'), featureKey: z.string().trim().min(1).max(160), reason: z.string().trim().min(10).max(1000) }).strict()
])
// Validate each member in its own transaction so malformed members cannot reject valid siblings.
export const featureBatchSchema = z.array(documentJsonSchema).min(1).max(FEATURE_BATCH_SIZE).describe('Up to 10 independent results. Each item is {status:"identified",observation:{featureKey,value,unit?,confidence,evidence}} or {status:"not_found",featureKey,reason}. Required absent fields use not_found; omit absent optional fields. Per-item validation errors do not undo successful siblings.')
export type FeatureResult = z.infer<typeof featureResultSchema>
export const resultKey = (item: FeatureResult) => item.status === 'identified' ? item.observation.featureKey : item.featureKey

export function prepareFeatureResult(model: SuperBomModel, result: FeatureResult, operationId: string): DocumentFeatureObservation {
  const key = resultKey(result), feature = getSuperBomFeatures(model).find(f => f.key === key)
  if (!feature) throw new DomainRuleViolation('feature_not_in_contract', `Feature ${key} is not in the frozen contract`, [key])
  if (!documentRequirementFeatures(model).some(f => f.key === key)) throw new DomainRuleViolation('component_parameter_requires_requirement', `Use the mapped input requirement for ${key}; a component parameter must not become a product-wide value`, [key])
  if (result.status === 'identified') {
    if (result.observation.value === null || result.observation.value === '') throw new DomainRuleViolation('feature_result_missing', `Use not_found for a required feature without a value: ${key}`, [key])
    return { ...result.observation, extraction: { operationId, status: 'identified' } }
  }
  if (!feature.required && !feature.matchPolicy.requiredForMatch) throw new DomainRuleViolation('optional_feature_omit_missing', `Omit ${key}: optional features without identified values do not need an update`, [key])
  return { featureKey: key, value: null, confidence: 0, evidence: [], ...(feature.unit ? { unit: feature.unit } : {}), extraction: { operationId, status: 'not_found', reason: result.reason } }
}

/** Only a verified, unambiguous source cell can supply an omitted unit. Never convert the value. */
export function withVerifiedRowUnit(model: SuperBomModel, observation: DocumentFeatureObservation, rows?: ProductRow[]): DocumentFeatureObservation {
  const { value, evidence } = observation
  if (observation.unit || !rows?.length || !evidence.length || (typeof value !== 'string' && typeof value !== 'number')) return observation
  const unit = getSuperBomFeatures(model).find(feature => feature.key === observation.featureKey)?.unit
  if (!unit) return observation
  for (const ref of evidence) {
    const scope = ref.productScope
    if (scope?.kind !== 'row' || ref.rowAssociation) return observation
    const row = rows.find(r => r.rowId === scope.rowId && r.sourceId === ref.sourceId && r.sourceRevision === ref.sourceRevision && r.chunkId === ref.chunkId)
    const cells = row?.cells.filter(cell => cell.rawValue === String(value))
    if (cells?.length !== 1 || cells[0].quote.trim() !== ref.quote.trim()) return observation
    const header = cells[0].columnPath.join(' ')
    const suffix = header.match(/^[^()（）]*(?:\(([^()（）]+)\)|（([^()（）]+)）)\s*$/)
    if ((suffix?.[1] ?? suffix?.[2])?.trim() !== unit) return observation
  }
  return { ...observation, unit }
}

export function unreportedRequiredFeatures(model: SuperBomModel, observations: DocumentFeatureObservation[], operationId: string, preservedManualKeys: ReadonlySet<string>) {
  return getSuperBomFeatures(model).filter(f => f.ownerKind === 'root' && (f.required || f.matchPolicy.requiredForMatch) && !preservedManualKeys.has(f.key) && !observations.some(o => o.featureKey === f.key && (hasFeatureValue(o) || o.extraction?.operationId === operationId))).map(f => f.key)
}

export function hasFeatureValue(observation: DocumentFeatureObservation) {
  return observation.extraction?.status !== 'not_found' && observation.value !== null && observation.value !== '' && (!Array.isArray(observation.value) || observation.value.length > 0)
}
