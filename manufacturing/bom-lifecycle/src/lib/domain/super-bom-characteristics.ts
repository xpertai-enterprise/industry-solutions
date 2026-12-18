import { z } from 'zod/v3'

const key = z.string().trim().min(1).max(160)
const evidence = z.array(key).max(100).default([])
const scalar = z.union([z.string(), z.number().finite(), z.boolean()])
export const superBomOwnerKindSchema = z.enum(['root', 'object_class', 'component_role', 'structure_node', 'material', 'node_instance'])
export const superBomApplicabilitySchema = z.object({
  all: z.array(z.object({ featureKey: key, operator: z.enum(['eq', 'in', 'gte', 'lte', 'exists']),
    value: z.union([scalar, z.array(scalar)]).optional() }).strict()).max(100)
}).strict().superRefine((condition, ctx) => {
  condition.all.forEach((term, index) => {
    const valid = term.operator === 'exists' ? term.value === undefined : term.operator === 'in' ? Array.isArray(term.value) && term.value.length > 0
      : term.operator === 'eq' ? term.value !== undefined && !Array.isArray(term.value) : typeof term.value === 'number'
    if (!valid) ctx.addIssue({ code: 'custom', path: ['all', index], message: 'applicability_operator_value_invalid' })
  })
})
export const superBomMatchPolicySchema = z.object({
  mode: z.enum(['exact', 'set_contains', 'numeric_range', 'semantic']).default('exact'),
  requiredForMatch: z.boolean().default(false), weight: z.number().positive().default(1),
  // Omitted on historical models; display/facet grouping does not define engineering importance.
  priority: z.enum(['core', 'standard']).optional(),
  missingPolicy: z.enum(['block', 'warn', 'ignore']).default('warn')
}).default({ mode: 'exact', requiredForMatch: false, weight: 1, missingPolicy: 'warn' })
export const superBomSelectionPolicySchema = z.object({
  visible: z.boolean().default(true), group: z.enum(['identity', 'core', 'configuration', 'advanced']).default('configuration'),
  priority: z.number().int().default(100), widget: z.enum(['select', 'multi_select', 'number_range', 'text']).optional()
}).strict()
export const superBomFeatureDefinitionSchema = z.object({
  key, revision: z.number().int().positive(), name: key, description: z.string().max(8000).optional(),
  aliases: z.array(key).max(100).default([]), unit: z.string().trim().min(1).max(40).optional(),
  categoryKey: key, requirementCategoryCode: key,
  purposes: z.array(z.enum(['configuration_input', 'selection_constraint', 'derived_output', 'substitution', 'inspection', 'display'])).min(1),
  valueType: z.enum(['string', 'number', 'boolean', 'enum', 'multi_enum']),
  valueDomain: z.object({ minimum: z.number().finite().optional(), maximum: z.number().finite().optional(),
    minimumInclusive: z.boolean().default(true), maximumInclusive: z.boolean().default(true), precision: z.number().int().min(0).max(12).optional() }).strict().optional(),
  position: z.number().int().default(0), options: z.array(z.record(z.unknown())).default([]),
  constraintValidationVersion: z.literal(1).optional(),
  retiredOptions: z.array(z.string()).optional(),
  optionValidation: z.enum(['block', 'warn']).default('block'), evidenceIds: evidence
}).strict()
export const superBomFeatureAssignmentSchema = z.object({
  key, definitionRef: key, definitionRevision: z.number().int().positive(),
  ownerKind: superBomOwnerKindSchema, ownerRef: key,
  applicability: superBomApplicabilitySchema.optional(), required: z.boolean().default(false),
  constraintValidationVersion: z.literal(1).optional(),
  matchPolicy: superBomMatchPolicySchema, selectionPolicy: superBomSelectionPolicySchema.optional(),
  valueConstraint: z.object({ minimum: z.number().finite().optional(), maximum: z.number().finite().optional(), allowedValues: z.array(scalar).optional() }).strict().optional(),
  evidenceIds: evidence
}).strict()
/** A use of an existing value in another component context; never changes value ownership. */
export const superBomFeatureUsageSchema = z.object({
  key, sourceAssignmentRef: key, targetOwnerKind: superBomOwnerKindSchema, targetOwnerRef: key,
  targetParameterKey: key.optional(),
  operator: z.enum(['equals', 'one_of', 'gte', 'lte', 'range']).optional(),
  tolerance: z.number().finite().nonnegative().optional(),
  quantitySemantics: z.enum(['per_parent', 'per_product']).optional(),
  purposes: z.array(z.enum(['selection', 'change_impact'])).min(1).max(2),
  applicability: superBomApplicabilitySchema.optional(), evidenceIds: evidence
}).strict()
export type SuperBomFeatureUsage = z.infer<typeof superBomFeatureUsageSchema>
export const superBomObjectClassSchema = z.object({
  key, revision: z.number().int().positive(), name: key, parentClassId: key.optional(),
  featureDefinitionRefs: z.array(key), description: z.string().optional(), evidenceIds: evidence
}).strict()
export const superBomComponentRoleSchema = z.object({
  key, name: key, allowedClassRefs: z.array(key), description: z.string().optional(), evidenceIds: evidence
}).strict()
export const superBomFeatureValueSchema = z.object({
  definitionRef: key, assignmentRef: key, ownerKind: superBomOwnerKindSchema, ownerRef: key, contextId: key,
  value: z.union([scalar, z.array(scalar), z.null()]), rawValue: z.string().optional(), unit: z.string().optional(),
  valueState: z.enum(['observed', 'missing', 'derived', 'confirmed']), evidenceRefs: z.array(key)
}).strict()
/** Resolved execution DTO. Storage and mutations use definitions and assignments separately. */
export const superBomFeatureSchema = superBomFeatureDefinitionSchema.omit({ key: true, evidenceIds: true })
  .merge(superBomFeatureAssignmentSchema)
export type SuperBomFeatureDefinition = z.infer<typeof superBomFeatureDefinitionSchema>
export type SuperBomFeatureAssignment = z.infer<typeof superBomFeatureAssignmentSchema>
export type SuperBomFeature = z.infer<typeof superBomFeatureSchema>
export type SuperBomFeatureValue = z.infer<typeof superBomFeatureValueSchema>

export function evaluateSuperBomApplicability(condition: z.infer<typeof superBomApplicabilitySchema> | undefined,
  values: Record<string, string | number | boolean | null>): 'applicable' | 'inapplicable' | 'unresolved' {
  if (!condition) return 'applicable'
  let unresolved = false
  for (const term of condition.all) {
    const value = values[term.featureKey]
    if (term.operator === 'exists') { if (value === null || value === undefined) return 'inapplicable'; continue }
    if (value === null || value === undefined) { unresolved = true; continue }
    const accepted = term.operator === 'eq' ? value === term.value : term.operator === 'in' ? Array.isArray(term.value) && term.value.includes(value)
      : typeof value === 'number' && typeof term.value === 'number' && (term.operator === 'gte' ? value >= term.value : value <= term.value)
    if (!accepted) return 'inapplicable'
  }
  return unresolved ? 'unresolved' : 'applicable'
}

export function featureConstraintErrors(definition: SuperBomFeatureDefinition, assignment?: SuperBomFeatureAssignment): string[] {
  const errors: string[] = [], domain = definition.valueDomain, constraint = assignment?.valueConstraint
  if (domain && definition.valueType !== 'number') errors.push('numeric_domain_requires_number')
  if (domain?.minimum !== undefined && domain.maximum !== undefined && (domain.minimum > domain.maximum || domain.minimum === domain.maximum && (!domain.minimumInclusive || !domain.maximumInclusive))) errors.push('feature_domain_empty')
  if (constraint?.minimum !== undefined && constraint.maximum !== undefined && constraint.minimum > constraint.maximum) errors.push('feature_constraint_empty')
  if (constraint && (constraint.minimum !== undefined || constraint.maximum !== undefined) && definition.valueType !== 'number') errors.push('numeric_constraint_requires_number')
  if (domain?.minimum !== undefined && constraint?.minimum !== undefined && constraint.minimum < domain.minimum || domain?.maximum !== undefined && constraint?.maximum !== undefined && constraint.maximum > domain.maximum) errors.push('feature_constraint_cannot_widen_domain')
  if (constraint?.allowedValues?.length === 0) errors.push('feature_allowed_values_empty')
  const lower = Math.max(domain?.minimum ?? -Infinity, constraint?.minimum ?? -Infinity)
  const upper = Math.min(domain?.maximum ?? Infinity, constraint?.maximum ?? Infinity)
  if (lower > upper || lower === upper && (domain?.minimum === lower && !domain.minimumInclusive || domain?.maximum === upper && !domain.maximumInclusive)) errors.push('feature_constraint_intersection_empty')
  for (const value of constraint?.allowedValues ?? []) {
    if (definition.valueType === 'number' && typeof value !== 'number' || definition.valueType === 'boolean' && typeof value !== 'boolean' || ['string', 'enum', 'multi_enum'].includes(definition.valueType) && typeof value !== 'string') errors.push('feature_constraint_value_type')
    if (typeof value === 'number' && numericDomainError(definition, assignment, value)) errors.push('feature_constraint_value_outside_domain')
  }
  return errors
}
export function assignmentTightens(parent: SuperBomFeatureAssignment, child: SuperBomFeatureAssignment) {
  const a = parent.valueConstraint, b = child.valueConstraint
  if (!a || !b) return true
  if (a.minimum !== undefined && b.minimum !== undefined && b.minimum < a.minimum || a.maximum !== undefined && b.maximum !== undefined && b.maximum > a.maximum) return false
  if (Math.max(a.minimum ?? -Infinity, b.minimum ?? -Infinity) > Math.min(a.maximum ?? Infinity, b.maximum ?? Infinity)) return false
  if (a.allowedValues && b.allowedValues?.some(value => !a.allowedValues!.includes(value))) return false
  return true
}
function numericDomainError(definition: SuperBomFeatureDefinition, assignment: SuperBomFeatureAssignment | undefined, value: number) {
  const domain = definition.valueDomain, constraint = assignment?.valueConstraint
  if (domain?.minimum !== undefined && (value < domain.minimum || value === domain.minimum && !domain.minimumInclusive) || domain?.maximum !== undefined && (value > domain.maximum || value === domain.maximum && !domain.maximumInclusive)) return 'feature_value_outside_domain'
  if (constraint?.minimum !== undefined && value < constraint.minimum || constraint?.maximum !== undefined && value > constraint.maximum) return 'feature_value_outside_assignment_constraint'
  if (domain?.precision !== undefined) { const scaled = value * 10 ** domain.precision; if (Math.abs(scaled - Math.round(scaled)) > Number.EPSILON * Math.max(1, Math.abs(scaled)) * 4) return 'feature_value_precision' }
  return undefined
}
export function validateSuperBomValueConstraints(feature: SuperBomFeature, value: string | number | boolean | (string | number | boolean)[] | null) {
  if (value === null) return
  for (const item of Array.isArray(value) ? value : [value]) {
    if (feature.retiredOptions?.includes(String(item))) throw new Error('feature_option_retired')
    if (typeof item === 'number') { const error = numericDomainError({ ...feature, key: feature.definitionRef }, feature, item); if (error) throw new Error(error) }
    if (feature.valueConstraint?.allowedValues && !feature.valueConstraint.allowedValues.includes(item)) throw new Error('feature_value_outside_allowed_values')
  }
}
