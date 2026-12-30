import { isFeatureRevision } from './feature-revision-contracts'
import { applyFeatureRevision } from './feature-revision'
import { upsertSuperBomFeature } from '../../domain/super-bom-model'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { createHash } from 'node:crypto'
import { DomainRuleViolation } from '../../domain/errors'
import { parseSuperBomModel, type SuperBomFeature, type SuperBomModel, type SuperBomSourceEvidence } from '../../domain/super-bom-model'
import { documentPayload } from '../runtime/document-bom.store'
import type { FeatureChangeCandidate, FeatureGapInput } from './contracts'
import { optionalFeatureAbsence } from './optional-absence'
import type { FeatureChangeRequestEntity } from './entities'
import { hasUnresolvedRequirement, isCommercialReference } from './requirement-classification'

export function requireFeatureCandidate(request: FeatureChangeRequestEntity): FeatureChangeCandidate {
  if (!request.candidate || !request.candidateHash) throw new DomainRuleViolation('feature_candidate_pending', 'The submitted proposal has not produced a validated candidate yet')
  return request.candidate
}

export function semanticKey(value: string) { return value.normalize('NFKC').toLowerCase().replace(/[\s_.\-/]/g, '') }

export function classifyFeatureGap(model: SuperBomModel, gap: FeatureGapInput): FeatureGapInput {
  if (gap.modelChange) {
    if (gap.category !== gap.modelChange.kind || gap.featureKey !== gap.modelChange.featureKey) throw new DomainRuleViolation('feature_revision_target_mismatch', 'The reviewed change must match its requirement')
    return { ...gap, engineeringImpact: true }
  }
  const existing = getSuperBomFeatures(model).find((feature) => [feature.key, feature.name, ...feature.aliases].some((label) => semanticKey(label) === semanticKey(gap.label)) || feature.key === gap.featureKey)
  // Unresolved qualifications always require review, even for a financial clause.
  if (gap.category === 'clarification' || hasUnresolvedRequirement(gap)) return { ...gap, category: 'clarification', engineeringImpact: true, ...(existing ? { featureKey: existing.key } : {}) }
  // Qualification is evidence, not a review channel. Keep explicit business and
  // structural clauses distinct even when their labels resemble a model field.
  if (gap.category === 'business_info') return { ...gap, engineeringImpact: !isCommercialReference(gap) }
  if (gap.category === 'structure_change') return { ...gap, engineeringImpact: true }
  if (!existing) return { ...gap, engineeringImpact: true }
  if (gap.category === 'source_conflict') return { ...gap, engineeringImpact: true, featureKey: existing.key }
  if (gap.value === null && !['structure_change', 'business_info'].includes(gap.category)) {
    const absence = { ...gap, category: 'alias' as const, featureKey: existing.key }
    return { ...absence, engineeringImpact: !optionalFeatureAbsence(model, absence) }
  }
  const options = existing.options.map((option) => option['value'] ?? option['code'])
  if (['enum', 'multi_enum'].includes(existing.valueType) && (Array.isArray(gap.value) ? gap.value : [gap.value]).some((value) => !options.includes(value))) {
    return { ...gap, category: 'enum_extension', engineeringImpact: true, featureKey: existing.key }
  }
  return { ...gap, engineeringImpact: true, category: gap.unit && existing.unit && gap.unit !== existing.unit ? 'normalization' : 'alias', featureKey: existing.key }
}

export function buildFeatureCandidate(baseline: SuperBomModel, candidate: FeatureChangeCandidate, evidence: SuperBomSourceEvidence[]) {
  const model = parseSuperBomModel(documentPayload(baseline))
  const evidenceIds = evidence.map((item) => item.id)
  for (const item of evidence) if (!model.sourceEvidence.some((prior) => prior.id === item.id)) model.sourceEvidence.push(item)
  const featureKey = candidate.kind === 'new_feature' ? candidate.feature.key : candidate.featureKey
  if (!isFeatureRevision(candidate) && !/^[a-z][a-z0-9_]{1,100}$/.test(featureKey)) throw new DomainRuleViolation('feature_key_invalid', 'Use a stable lowercase feature key')
  if (candidate.kind === 'new_feature') {
    const feature = candidate.feature
    const terms = [feature.key, feature.name, ...feature.aliases].map(semanticKey)
    const orderIdentityTerms = ['equipmentTag', 'equipmentTagNo', 'equipmentTagNumber', 'deviceTag', 'tagNo', '设备位号', '位号'].map(semanticKey)
    if (terms.some((term) => orderIdentityTerms.includes(term))) {
      throw new DomainRuleViolation('order_identity_not_feature', 'Save the order equipment tag in product.equipmentTag, not as a Super BOM feature or family default. Equipment-tag plate requirements are separate engineering requirements.')
    }
    if (getSuperBomFeatures(model).some((existing) => [existing.key, existing.name, ...existing.aliases].some((term) => terms.includes(semanticKey(term))))) {
      throw new DomainRuleViolation('duplicate_feature_semantics', 'Use the existing feature or alias governance channel')
    }
    if (feature.required || feature.matchPolicy.requiredForMatch || feature.matchPolicy.missingPolicy === 'block') {
      throw new DomainRuleViolation('global_feature_policy_forbidden', 'New features must remain optional and cannot create a global matching constraint')
    }
    if (feature.ownerKind !== 'root') throw new DomainRuleViolation('structural_feature_review_required', 'Component-scoped structural changes need a separately maintained engineering rule')
    if (feature.unit && isPlaceholderFeatureUnit(feature.unit)) {
      throw new DomainRuleViolation('feature_unit_placeholder', 'Omit unit when the source requirement has no engineering unit. Do not write N/A or -.')
    }
    upsertSuperBomFeature(model, { ...feature, evidenceIds })
  } else if (isFeatureRevision(candidate)) {
    applyFeatureRevision(model, candidate, evidenceIds)
  } else {
    const feature = getSuperBomFeatures(model).find((item) => item.key === candidate.featureKey)
    if (!feature || !['enum', 'multi_enum'].includes(feature.valueType)) throw new DomainRuleViolation('enum_feature_required', 'Enum extension requires an existing enum feature')
    for (const option of candidate.options) {
      if (feature.options.some((item) => semanticKey(String(item['value'] ?? item['code'])) === semanticKey(option.value))) throw new DomainRuleViolation('enum_option_exists', 'This enum value already exists')
      if (feature.retiredOptions?.includes(option.value)) throw new DomainRuleViolation('enum_option_retired', 'A retired option cannot be appended as a new value')
      feature.options.push(option)
    }
    feature.evidenceIds = [...new Set([...feature.evidenceIds, ...evidenceIds])]
    upsertSuperBomFeature(model, feature)
  }
  for (const binding of isFeatureRevision(candidate) ? [] : candidate.bindings) {
    if (binding.featureKey !== featureKey || binding.sourceKind !== 'document_attribute' || binding.confirmationPolicy !== 'manual' || !binding.active) {
      throw new DomainRuleViolation('feature_binding_scope_invalid', 'Only active manually confirmed document bindings for the changed feature are allowed')
    }
    if (!model.featureBindings.some((existing) => existing.featureKey === featureKey && existing.sourceKind === binding.sourceKind && existing.sourceAttributeCode === binding.sourceAttributeCode)) {
      model.featureBindings.push({ ...binding, evidenceIds })
    }
  }
  return parseSuperBomModel(documentPayload(model))
}

const PLACEHOLDER_FEATURE_UNITS = new Set(['n/a', 'na', '-', '—', '–', 'none', 'null', 'nil', 'tbd', 'unknown', '无'])

export function isPlaceholderFeatureUnit(unit: string): boolean {
  return PLACEHOLDER_FEATURE_UNITS.has(unit.trim().toLowerCase())
}

export function assertFeatureCandidateAgainstGap(model: SuperBomModel, candidate: FeatureChangeCandidate, gap: FeatureGapInput) {
  if (candidate.kind !== 'new_feature') return
  const codes = model.requirementCategories.map((item) => item.code)
  if (!codes.includes(candidate.feature.requirementCategoryCode)) {
    throw new DomainRuleViolation('feature_category_unknown', `Use an existing model category code (${codes.join(', ')}); do not invent ${candidate.feature.requirementCategoryCode}`)
  }
  const unit = candidate.feature.unit
  if (!unit) return
  if (isPlaceholderFeatureUnit(unit) || !gap.unit) {
    throw new DomainRuleViolation('feature_unit_unspecified', 'This requirement has no unit; omit feature.unit')
  }
  if (gap.unit !== unit) throw new DomainRuleViolation('feature_unit_mismatch', `Feature unit must match the gap unit ${gap.unit}`)
}

export interface FeatureDraftContextPayload {
  gap: { id: string; status: string; input: FeatureGapInput }
  product: { id: string; lineNo: string; model: string }
  requirementCategories: Array<{ code: string; name: string }>
  existingFeatures: Array<{ key: string; name: string; aliases: string[]; options: SuperBomFeature['options']; valueType: SuperBomFeature['valueType']; unit?: string; requirementCategoryCode: string }>
  baseline: { versionId: string; familyId: string; version: string; contentHash: string }
}

export function compactFeatureGapContext(input: {
  gap: FeatureDraftContextPayload['gap']
  product: { id: string; input: { lineNo: string; model: string } }
  baseline: FeatureDraftContextPayload['baseline']
  model: SuperBomModel
}): FeatureDraftContextPayload {
  return {
    gap: input.gap,
    product: { id: input.product.id, lineNo: input.product.input.lineNo, model: input.product.input.model },
    requirementCategories: input.model.requirementCategories.map((item) => ({ code: item.code, name: item.name })),
    existingFeatures: getSuperBomFeatures(input.model).map((feature) => ({
      key: feature.key, name: feature.name, aliases: feature.aliases, options: feature.options, valueType: feature.valueType, ...(feature.unit ? { unit: feature.unit } : {}), requirementCategoryCode: feature.requirementCategoryCode
    })),
    baseline: input.baseline
  }
}

/** SuperBomService uses the exact normalized model serialization for published hashes. */
export function superBomContentHash(model: SuperBomModel) { return createHash('sha256').update(JSON.stringify(parseSuperBomModel(documentPayload(model)))).digest('hex') }
