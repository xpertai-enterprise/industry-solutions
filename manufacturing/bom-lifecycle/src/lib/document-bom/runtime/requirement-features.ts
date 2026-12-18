import { getSuperBomFeatures, type SuperBomModel } from '../../domain/super-bom-model'

/** Explicit usage edges distinguish a position's input requirement from component master facts. */
export function documentRequirementFeatures(model: SuperBomModel) {
  const mappedParameters = new Set(model.featureUsages.flatMap(u => u.targetParameterKey && u.targetParameterKey !== u.sourceAssignmentRef ? [u.targetParameterKey] : []))
  return getSuperBomFeatures(model).filter(f => f.ownerKind === 'root' || f.purposes.includes('configuration_input') || !mappedParameters.has(f.key))
}
