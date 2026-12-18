import { z } from 'zod/v3'
import { evaluateFeatureDerivations, featureDerivationInputKeys, featureDerivationSchema } from './feature-derivation'
import { getSuperBomFeatures, type SuperBomFeature, type SuperBomModel } from './super-bom-model'
import { valuesMatch, type PbomCandidateFeature } from './pbom-matching'
import type { JsonValue } from './types'
import { createTerminologyValueNormalizer } from './super-bom-terminology'

/** Comparison evidence belongs to the frozen search, never to the PBOM library. */
export const referenceMappingSchema = z.object({
  rule: featureDerivationSchema, sourceFeatureKey: z.string(), targetFeatureKey: z.string(),
  status: z.enum(['derived', 'unmapped', 'ambiguous', 'source_conflict', 'condition_unresolved', 'invalid_input', 'invalid_output', 'value_conflict', 'contract_mismatch']),
  inputs: z.array(z.object({ featureKey: z.string(), featureName: z.string(), value: z.string().nullable(), unit: z.string().optional(), evidence: z.string().optional() }).strict()),
  proposedValue: z.string().nullable(), proposedUnit: z.string().optional()
}).strict()
export type ReferenceMapping = z.infer<typeof referenceMappingSchema>
export interface MappedReferenceFeature extends PbomCandidateFeature { referenceEvidence?: string; referenceMappings?: ReferenceMapping[] }
export const referenceMappingPending = (value: Pick<MappedReferenceFeature, 'referenceMappings'>) => value.referenceMappings?.some(m => m.status !== 'derived') === true
const present = (value: JsonValue) => value !== null && !(typeof value === 'string' && !value.trim()) && !(Array.isArray(value) && !value.length)
const display = (value: JsonValue) => !present(value) ? null : typeof value === 'string' ? value : JSON.stringify(value)

/** Missing numeric unit metadata may be reconciled only by explicit, equal fact units. */
export function compatibleReferenceFeature(feature: SuperBomFeature, reference: SuperBomFeature | undefined, caseUnit?: string, referenceUnit?: string) {
  if (!reference || reference.definitionRef !== feature.definitionRef || reference.definitionRevision !== feature.definitionRevision || reference.ownerKind !== feature.ownerKind || reference.ownerRef !== feature.ownerRef || reference.valueType !== feature.valueType) return false
  const a = feature.unit?.trim() ?? '', b = reference.unit?.trim() ?? ''
  if (a === b) return true
  if (feature.valueType !== 'number' || (a && b)) return false
  const observed = caseUnit?.trim(), referenced = referenceUnit?.trim()
  return Boolean(observed && referenced && observed === referenced && observed === (a || b))
}

/** Use only independent facts from this reference and the case's frozen rules. No case value is an input. */
export function mapReferenceFeatures(model: SuperBomModel, referenceModel: SuperBomModel | undefined, raw: readonly MappedReferenceFeature[]): MappedReferenceFeature[] {
  const direct = raw.filter(v => !v.referenceMappings?.length)
  const output: MappedReferenceFeature[] = direct.map(v => ({ ...v }))
  const fields = getSuperBomFeatures(model), referenceFields = referenceModel ? getSuperBomFeatures(referenceModel) : []
  const normalizeTerm = createTerminologyValueNormalizer(model.terminology)
  const results = (model.featureDerivations ?? []).flatMap(rule => {
    const numeric = rule.kind === 'numeric_mapping' || rule.kind === 'horsepower_power'
    const inputs = direct.map(v => {
      // Older PBOM imports store numbers in numeric-text fields. Adapt only the
      // numeric rule's inputs; keep the reference fact and its unit unchanged.
      const numericText = numeric && [rule.sourceAssignmentRef, rule.targetAssignmentRef].includes(v.featureKey) && fields.find(f => f.key === v.featureKey)?.valueType === 'string' && typeof v.normalizedValue === 'number' && Number.isFinite(v.normalizedValue)
      return { featureKey: v.featureKey, value: numericText ? String(v.normalizedValue) : v.normalizedValue, ...(v.unit ? { unit: v.unit } : {}) }
    })
    return evaluateFeatureDerivations([rule], fields, inputs, model.terminology)
  })
  for (const result of results) {
    if (['source_missing', 'inapplicable', 'consistent'].includes(result.status)) continue
    const target = fields.find(f => f.key === result.targetFeatureKey)!
    const keys = featureDerivationInputKeys(result.rule, fields, target.key)
    const contractKeys = [...keys, target.key]
    const compatible = contractKeys.every(key => {
      const feature = fields.find(f => f.key === key)
      const facts = direct.filter(v => v.featureKey === key && present(v.normalizedValue))
      return feature?.ownerKind === 'root' && compatibleReferenceFeature(feature, referenceFields.find(f => f.key === key), feature.unit ?? facts[0]?.unit, facts[0]?.unit)
    })
    const actual = direct.filter(v => v.featureKey === target.key && present(v.normalizedValue))
    const normalize = result.rule.kind === 'value_mapping' || result.rule.kind === 'rotation_plate' ? normalizeTerm : (v: JsonValue) => v
    let status: ReferenceMapping['status']
    if (!compatible) status = 'contract_mismatch'
    else if (result.status === 'derived') {
      if (actual.length && actual.every(v => valuesMatch('exact', normalize(result.value), normalize(v.normalizedValue)) && (v.unit ?? '') === (result.unit ?? ''))) continue
      status = actual.length ? 'value_conflict' : 'derived'
    } else if (result.status === 'source_missing' || result.status === 'inapplicable' || result.status === 'consistent') continue
    else status = result.status
    const previous = output.find(v => v.featureKey === target.key && v.referenceMappings?.length)
    if (status === 'derived' && result.status === 'derived' && previous && (referenceMappingPending(previous) || !valuesMatch('exact', normalize(result.value), normalize(previous.normalizedValue)) || (result.unit ?? '') !== (previous.unit ?? ''))) status = 'ambiguous'
    const mapping: ReferenceMapping = { rule: structuredClone(result.rule), sourceFeatureKey: result.sourceFeatureKey, targetFeatureKey: target.key, status,
      inputs: keys.flatMap(key => {
        const values = direct.filter(v => v.featureKey === key)
        const featureName = fields.find(f => f.key === key)?.name ?? key
        return values.length ? values.map(v => ({ featureKey: key, featureName, value: display(v.normalizedValue), ...(v.unit ? { unit: v.unit } : {}), ...(v.referenceEvidence ? { evidence: v.referenceEvidence } : {}) })) : [{ featureKey: key, featureName, value: null }]
      }), proposedValue: result.status === 'derived' && compatible ? display(result.value) : null,
      ...(result.status === 'derived' && compatible && result.unit ? { proposedUnit: result.unit } : {}) }
    const indexes = output.flatMap((v, i) => v.featureKey === target.key ? [i] : [])
    if (indexes.length) {
      for (const i of indexes) output[i] = { ...output[i], ...(status === 'derived' && result.status === 'derived' ? { normalizedValue: result.value, ...(result.unit ? { unit: result.unit } : {}) } : !actual.length ? { normalizedValue: null } : {}), referenceMappings: [...(output[i].referenceMappings ?? []), mapping] }
    } else output.push({ featureKey: target.key, featureName: target.name, normalizedValue: status === 'derived' && result.status === 'derived' ? result.value : null,
      ...(status === 'derived' && result.status === 'derived' && result.unit ? { unit: result.unit } : {}), referenceMappings: [mapping] })
  }
  return output
}
