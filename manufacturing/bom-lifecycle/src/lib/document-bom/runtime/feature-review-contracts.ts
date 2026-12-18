import { z } from 'zod/v3'
import { featureDerivationProvenanceSchema } from '../../domain/feature-derivation-provenance'
import { documentEvidenceSchema, documentFeatureObservationSchema, documentJsonSchema, documentMutationSchema, documentStoredFeatureObservationSchema } from './contracts'

export const featureReviewDecisionSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('select'), value: documentJsonSchema, unit: z.string().max(40).optional() }).strict(),
  z.object({ mode: z.literal('custom'), value: documentJsonSchema, unit: z.string().max(40).optional(), evidence: z.array(documentEvidenceSchema).max(100).default([]) }).strict(),
  z.object({ mode: z.literal('not_applicable') }).strict()
])
export const reviewFeatureSchema = documentMutationSchema.extend({
  investigationId: z.string().uuid().optional(), featureKey: z.string().trim().min(1).max(160), reason: z.string().trim().min(1).max(2000), decision: featureReviewDecisionSchema
}).strict()
export type FeatureReviewInput = z.infer<typeof reviewFeatureSchema>
export const featureReviewRecordSchema = z.object({
  investigationId: z.string().uuid().optional(), featureKey: z.string(), mode: z.enum(['select', 'custom', 'not_applicable']), contextId: z.string(),
  sourceHash: z.string(), previous: z.array(documentStoredFeatureObservationSchema),
  derivationInputHash: z.string().optional(),
  selected: documentFeatureObservationSchema.extend({ evidence: z.array(documentEvidenceSchema).max(100), derivation: featureDerivationProvenanceSchema.optional() }).nullable(), reason: z.string(), reviewedById: z.string(), reviewedAt: z.string()
}).strict()
export type FeatureReviewRecord = z.infer<typeof featureReviewRecordSchema>
