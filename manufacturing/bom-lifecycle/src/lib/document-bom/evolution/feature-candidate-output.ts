import { z } from 'zod/v3'
import { superBomFeatureSchema } from '../../domain/super-bom-characteristics'
import { featureChangeCandidateSchema } from './contracts'
import { FEATURE_DISPLAY_NAME_DESCRIPTION } from './feature-candidate-naming'

// The model transport is closed and fully required. Optional business fields use
// null on the wire, then are omitted before the unchanged domain validation.
const scalar = z.union([z.string(), z.number().finite(), z.boolean()])
const option = z.object({ value: scalar, label: z.string().min(1) }).strict()
const definition = superBomFeatureSchema.shape
const applicability = z.object({ all: z.array(z.object({
  featureKey: z.string().min(1), operator: z.enum(['eq', 'in', 'gte', 'lte', 'exists']),
  value: z.union([scalar, z.array(scalar)]).nullable()
}).strict()).max(100) }).strict()
const feature = z.object({
  key: definition.key, revision: definition.revision, name: definition.name.describe(FEATURE_DISPLAY_NAME_DESCRIPTION),
  definitionRef: definition.definitionRef, definitionRevision: definition.definitionRevision,
  description: definition.description.unwrap().nullable(), unit: definition.unit.unwrap().nullable(),
  aliases: definition.aliases.removeDefault(), categoryKey: definition.categoryKey,
  requirementCategoryCode: definition.requirementCategoryCode, purposes: definition.purposes,
  valueType: definition.valueType, position: definition.position.removeDefault(),
  options: z.array(option), optionValidation: definition.optionValidation.removeDefault(),
  valueDomain: z.object({ minimum: z.number().finite().nullable(), maximum: z.number().finite().nullable(),
    minimumInclusive: z.boolean(), maximumInclusive: z.boolean(), precision: z.number().int().min(0).max(12).nullable() }).strict().nullable(),
  ownerKind: definition.ownerKind, ownerRef: definition.ownerRef, required: z.boolean(),
  applicability: applicability.nullable(),
  matchPolicy: z.object({ mode: z.enum(['exact', 'set_contains', 'numeric_range', 'semantic']),
    requiredForMatch: z.boolean(), weight: z.number().positive(), missingPolicy: z.enum(['block', 'warn', 'ignore']) }).strict(),
  selectionPolicy: z.object({ visible: z.boolean(), group: z.enum(['identity', 'core', 'configuration', 'advanced']),
    priority: z.number().int(), widget: z.enum(['select', 'multi_select', 'number_range', 'text']).nullable() }).strict().nullable(),
  valueConstraint: z.object({ minimum: z.number().finite().nullable(), maximum: z.number().finite().nullable(),
    allowedValues: z.array(scalar).nullable() }).strict().nullable(),
  evidenceIds: z.array(z.string())
}).strict()
const binding = z.object({
  featureKey: z.string().min(1), sourceKind: z.literal('document_attribute'), sourceAttributeCode: z.string().min(1),
  sourceCategoryCode: z.string().nullable(), priority: z.number().int(), confirmationPolicy: z.literal('manual'),
  active: z.literal(true), evidenceIds: z.array(z.string())
}).strict()

export const featureCandidateOutputSchema = z.object({ candidate: z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('new_feature'), feature, bindings: z.array(binding).min(1).max(20) }).strict(),
  z.object({ kind: z.literal('enum_extension'), featureKey: z.string().min(1).max(160),
    options: z.array(z.object({ value: z.string().min(1), label: z.string().min(1) }).strict()).min(1).max(100),
    bindings: z.array(binding).max(20) }).strict()
]) }).strict()

export function parseFeatureCandidateOutput(value: unknown) {
  const parsed = featureCandidateOutputSchema.parse(value)
  // Only object properties use null for absence. Array elements retain their
  // meaning and still pass the business validators (including applicability).
  const omitAbsent = (item: unknown): unknown => Array.isArray(item) ? item.map(omitAbsent)
    : item !== null && typeof item === 'object' ? Object.fromEntries(Object.entries(item).filter(([, child]) => child !== null).map(([key, child]) => [key, omitAbsent(child)]))
      : item
  return featureChangeCandidateSchema.parse(omitAbsent(parsed.candidate))
}
