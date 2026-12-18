import { featureRevisionSchema } from './feature-revision-contracts'
import { requirementDetailSchema } from '../investigations/requirement-detail'
import { z } from 'zod/v3'
import { superBomFeatureSchema, superBomFeatureBindingSchema } from '../../domain/super-bom-model'
import { documentEvidenceSchema, documentJsonSchema } from '../runtime/contracts'

export const featureGapSchema = z.object({
  label: z.string().trim().min(1).max(160),
  category: z.enum(['alias', 'normalization', 'enum_extension', 'new_feature', 'business_info', 'structure_change', 'source_conflict', 'clarification', 'feature_definition_update', 'feature_assignment_update', 'enum_option_retire']),
  modelChange: featureRevisionSchema.optional(),
  detail: requirementDetailSchema.optional(),
  featureKey: z.string().trim().max(160).optional(),
  value: documentJsonSchema,
  unit: z.string().max(40).optional(),
  engineeringImpact: z.boolean().default(true),
  explanation: z.string().min(1).max(2000),
  suggestion: z.string().trim().min(1).max(2000).optional(),
  // Repeated scans accumulate provenance; the persisted requirement must retain every occurrence.
  evidence: z.array(documentEvidenceSchema).min(1)
}).strict()
export const discoveredFeatureGapSchema = featureGapSchema.omit({ modelChange: true }).extend({
  category: z.enum(['alias', 'normalization', 'enum_extension', 'new_feature', 'business_info', 'structure_change', 'source_conflict', 'clarification'])
}).strict()
export type FeatureGapInput = z.infer<typeof featureGapSchema>

export const featureChangeCandidateSchema = z.discriminatedUnion('kind', [
  ...featureRevisionSchema.options,
  z.object({ kind: z.literal('new_feature'), feature: superBomFeatureSchema, bindings: z.array(superBomFeatureBindingSchema).min(1).max(20) }).strict(),
  z.object({ kind: z.literal('enum_extension'), featureKey: z.string().min(1).max(160), options: z.array(z.object({ value: z.string().min(1), label: z.string().min(1) }).strict()).min(1).max(100), bindings: z.array(superBomFeatureBindingSchema).max(20) }).strict()
])
export type FeatureChangeCandidate = z.infer<typeof featureChangeCandidateSchema>
export interface PbomProjectionValue {
  featureKey: string
  value: z.infer<typeof documentJsonSchema>
  unit?: string
  source: 'pbom_feature' | 'pbom_root_attribute' | 'verified_reference'
  evidenceRef: string
  verifiedById?: string
}

/** Some model providers serialize nested tool arguments. Decode JSON, then enforce the identical domain schema. */
export const featureCandidateArgumentSchema = z.preprocess((value) => {
  if (typeof value !== 'string' || value.length > 64000) return value
  try { return JSON.parse(value) as unknown } catch { return value }
}, featureChangeCandidateSchema)
