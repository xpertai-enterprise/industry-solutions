import { referenceMappingPending } from '../../domain/pbom-reference-mapping'
import { ownsPbomFeature, pbomNodeOwner } from '../../domain/pbom-feature-ownership'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { DomainRuleViolation } from '../../domain/errors'
import type { SuperBomModel } from '../../domain/super-bom-model'
import type { DocumentFeatureObservation } from './contracts'
import type { EngineeringMatch, EngineeringOperation } from './engineering'
import type { PlanReviewDecision, PlanReviewRecord } from './plan-review-contracts'

/** Validation is deliberately independent of UI controls; decisions never modify the PBOM. */
export function validatePlanReview(model: SuperBomModel, observations: DocumentFeatureObservation[], match: EngineeringMatch, review: PlanReviewDecision) {
  const feature = getSuperBomFeatures(model).find(f => f.key === review.featureKey)
  const observation = observations.find(o => o.featureKey === review.featureKey)
  if (!feature || !observation || observation.value === null) throw new DomainRuleViolation('plan_feature_missing', '当前特征没有已确认的目标值')
  const reference = review.reference
  const original = matchReferenceFeatures(match).find(f => f.featureKey === review.featureKey)
  if (reference.mode === 'original' && original && referenceMappingPending(original)) throw new DomainRuleViolation('reference_mapping_review_required', '参考值与映射规则尚未核实，请填写核实后的参考原值或确认原值未知')
  if (reference.mode === 'unknown' && original && original.normalizedValue !== null) throw new DomainRuleViolation('reference_value_already_known', '已有参考值不能标为未知；请核实原值或选择处理方式')
  if (reference.mode === 'known') {
    const v = reference.value
    const valid = v !== null && (feature.valueType === 'number' ? typeof v === 'number' : feature.valueType === 'boolean' ? typeof v === 'boolean' : feature.valueType === 'multi_enum' ? Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string' && x.trim()) : typeof v === 'string' && Boolean(v.trim()))
    if (!valid) throw new DomainRuleViolation('reference_value_type_invalid', '参考原值类型不正确')
    if ((reference.unit ?? '') !== (observation.unit ?? '')) throw new DomainRuleViolation('reference_unit_invalid', '请将核实后的参考原值换算为当前目标值的单位')
  }
  const change = review.change
  if (change.mode === 'automatic') return
  if (feature.ownerKind !== 'root' && change.mode === 'root_attribute') throw new DomainRuleViolation('plan_feature_owner_invalid', '组件特征不能改写整机属性')
  const targetKey = change.mode === 'add_component' ? change.parentNodeKey : 'targetNodeKey' in change ? change.targetNodeKey : undefined
  const target = targetKey ? match.lines.find(n => n.key === targetKey && n.status === 'active') : match.lines.find(n => !n.parentKey)
  if (target && feature.ownerKind !== 'root' && change.mode !== 'add_component' && !ownsPbomFeature(feature, pbomNodeOwner({ nodeKey: target.key, attributes: target.attributes }), model)) throw new DomainRuleViolation('plan_feature_owner_invalid', '所选组件不属于此特征的归属对象')
  if (!target) throw new DomainRuleViolation('plan_target_missing', '请选择当前参考 BOM 中的有效节点')
  if (['remove_component', 'replace_component'].includes(change.mode) && !target.parentKey) throw new DomainRuleViolation('plan_root_structure_forbidden', '不能删除或替换整棵参考 BOM 的根节点')
}

export function unknownReferenceFeatureKeys(input: { observations: readonly { featureKey: string; value: unknown }[]; rootFeatureKeys: ReadonlySet<string>; referenceValues: readonly { featureKey: string; normalizedValue: unknown }[]; reviewedUnknownKeys: ReadonlySet<string> }): string[] {
  const known = new Set(input.referenceValues.filter((value) => value.normalizedValue !== null).map((value) => value.featureKey))
  return input.observations.flatMap((observation) => observation.value == null || !input.rootFeatureKeys.has(observation.featureKey) || known.has(observation.featureKey) || input.reviewedUnknownKeys.has(observation.featureKey) ? [] : [observation.featureKey])
}
export function matchReferenceFeatures(match: EngineeringMatch) {
  const values = [...match.features]
  for (const row of match.candidates.find(c => c.id === match.selectedRootId)?.objectComparisons ?? []) {
    if (row.ownerKind === 'root' || !row.nodeKey || row.referenceValue === null) continue
    const value = match.lines.find(n => n.key === row.nodeKey)?.attributes[row.featureKey]
    if (value !== undefined) values.push({ featureKey: row.featureKey, featureName: row.featureName, normalizedValue: value, ...(row.referenceUnit ? { unit: row.referenceUnit } : {}) })
  }
  return values
}

export function reviewedReference(match: EngineeringMatch, reviews: PlanReviewRecord[]): EngineeringMatch {
  const features = match.features.map(f => ({ ...f }))
  const lines = match.lines.map(n => ({ ...n, attributes: { ...n.attributes } }))
  const comparisons = match.candidates.find(c => c.id === match.selectedRootId)?.objectComparisons ?? []
  for (const review of reviews) if (review.reference.mode === 'known') {
    const row = comparisons.find(r => r.featureKey === review.featureKey)
    if (row && row.ownerKind !== 'root') {
      const key = 'targetNodeKey' in review.change ? review.change.targetNodeKey : row.nodeKey
      const node = lines.find(n => n.key === key)
      if (node) node.attributes[review.featureKey] = review.reference.value
      continue
    }
    const value = { featureKey: review.featureKey, featureName: review.featureKey, normalizedValue: review.reference.value, unit: review.reference.unit }
    const index = features.findIndex(f => f.featureKey === review.featureKey)
    if (index < 0) features.push(value); else features[index] = { ...features[index], ...value }
  }
  return { ...match, features, lines }
}

export function reviewedOperations(match: EngineeringMatch, observation: DocumentFeatureObservation, review: PlanReviewRecord, includeRootAttribute = true): EngineeringOperation[] {
  const change = review.change
  if (change.mode === 'automatic') return []
  const root = match.lines.find(n => !n.parentKey)!
  const shared = { evidence: observation.evidence, humanReview: { artifactId: review.id, reviewedById: review.reviewedById, reviewedAt: review.reviewedAt, reason: review.reason }, status: 'pending' as const, origin: 'feature_delta' as const }
  const rootOperation: EngineeringOperation = { ...shared, id: `review:${review.featureKey}:attribute`, type: 'update_root_attribute', targetNodeKey: root.key, featureKey: review.featureKey, oldValue: match.features.find(f => f.featureKey === review.featureKey)?.normalizedValue ?? null, newValue: observation.value }
  if (change.mode === 'root_attribute') return [rootOperation]
  const target = match.lines.find(n => n.key === (change.mode === 'add_component' ? change.parentNodeKey : change.targetNodeKey))!
  const structural: EngineeringOperation = { ...shared, id: `review:${review.featureKey}:structure`, type: change.mode, targetNodeKey: target.key, oldValue: target.materialNo,
    ...(change.mode === 'add_component' ? { parentNodeKey: target.key, quantity: change.quantity, unit: change.unit, oldValue: null } : {}),
    ...('materialName' in change ? { materialName: change.materialName, ...(change.materialNo ? { materialNo: change.materialNo } : {}) } : {}),
    ...(change.mode === 'update_component_attribute' ? { featureKey: review.featureKey, oldValue: target.attributes[review.featureKey] ?? null, newValue: observation.value } : {}) }
  return includeRootAttribute ? [rootOperation, structural] : [structural]
}
