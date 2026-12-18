import { z } from 'zod/v3'
import { superBomFeatureDefinitionSchema, superBomFeatureAssignmentSchema } from '../../domain/super-bom-characteristics'
const base = { featureKey: z.string().min(1), definitionRevision: z.number().int().positive() }
const definition = superBomFeatureDefinitionSchema.shape, assignment = superBomFeatureAssignmentSchema.shape
export const featureRevisionSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('feature_definition_update'), change: z.discriminatedUnion('field', [
    z.object({ field: z.literal('valueType'), valueType: definition.valueType, unit: z.string().trim().min(1).nullable(), options: z.array(z.object({ value: z.string().min(1), label: z.string().min(1) }).strict()) }).strict(),
    z.object({ field: z.literal('valueDomain'), valueDomain: definition.valueDomain.unwrap().nullable() }).strict()
  ]) }).strict(),
  z.object({ ...base, kind: z.literal('feature_assignment_update'), change: z.discriminatedUnion('field', [
    z.object({ field: z.literal('required'), required: z.boolean() }).strict(),
    z.object({ field: z.literal('matchPolicy'), matchPolicy: assignment.matchPolicy }).strict(),
    z.object({ field: z.literal('valueConstraint'), valueConstraint: assignment.valueConstraint.unwrap().nullable() }).strict()
  ]) }).strict(),
  z.object({ ...base, kind: z.literal('enum_option_retire'), values: z.array(z.string().min(1)).min(1).max(100) }).strict()
])
export type FeatureRevision = z.infer<typeof featureRevisionSchema>
export function isFeatureRevision(value: { kind: string }): value is FeatureRevision {
  return ['feature_definition_update', 'feature_assignment_update', 'enum_option_retire'].includes(value.kind)
}
