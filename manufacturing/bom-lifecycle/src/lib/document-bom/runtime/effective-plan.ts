import { createFeatureValueMatcher } from '../../domain/feature-value-comparison'
import { getSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'
import type { EngineeringOperation, EngineeringPlan } from './engineering'

/** Also covers plans saved before comparison rules were unified, without rewriting artifacts. */
export function effectivePlanOperations(model: SuperBomModel, operations: EngineeringOperation[]) {
  const features = new Map(getSuperBomFeatures(model).map(feature => [feature.key, feature]))
  const equivalent = createFeatureValueMatcher(model.terminology)
  return operations.filter(operation => {
    if (!['update_root_attribute', 'update_component_attribute'].includes(operation.type) || !operation.featureKey || operation.oldValue == null || operation.newValue == null) return true
    const feature = features.get(operation.featureKey)
    return !feature || !equivalent(feature, operation.newValue, operation.oldValue)
  })
}

export function effectiveDocumentPlan(model: SuperBomModel, plan: EngineeringPlan): EngineeringPlan {
  return { ...plan, operations: effectivePlanOperations(model, plan.operations) }
}

/** Evaluate the effective plan, never the empty placeholder in a partially loaded view. */
export function isReusablePlan(plan: EngineeringPlan) {
  return plan.evaluationComplete && plan.blockers.length === 0 && plan.operations.length === 0
}
