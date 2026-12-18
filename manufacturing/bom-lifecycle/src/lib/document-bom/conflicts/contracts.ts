import { conflictResearchSchema } from './investigation-contracts'
import { z } from 'zod/v3'
import { documentJsonSchema, documentStoredFeatureObservationSchema } from '../runtime/contracts'
export const conflictCandidateSchema = z.object({
  featureKey: z.string().min(1).max(160), selectedValue: documentJsonSchema,
  researchId: z.string().uuid().optional(),
  classification: z.enum(['scope_mismatch', 'contradiction', 'insufficient_evidence']).optional(),
  outcome: z.enum(['recommendation', 'undecidable']).optional(),
  rationale: z.string().trim().min(20).max(4000), limitations: z.string().trim().min(10).max(2000),
  signals: z.array(z.object({ value: documentJsonSchema, quoteContains: z.string().trim().min(4).max(500).describe('Copy a contiguous original quotation from the saved research value or scope evidence for this candidate. Never paraphrase.') }).strict()).max(20)
}).strict()
export const conflictAnalysisSchema = z.object({ candidate: conflictCandidateSchema, familyId: z.string().uuid(), definitionHash: z.string(),
  contextId: z.string().uuid(), caseKind: z.string(), conflictHash: z.string(), research: conflictResearchSchema.optional(), observations: z.array(documentStoredFeatureObservationSchema) }).strict()
export type ConflictCandidate = z.infer<typeof conflictCandidateSchema>
export type ConflictAnalysis = z.infer<typeof conflictAnalysisSchema>

/** Older adoptions remain readable, but only a recorded basis can protect a later rule recalculation. */
export const conflictResolutionSchema = z.object({
  featureKey: z.string(), previous: z.array(documentStoredFeatureObservationSchema), selected: documentStoredFeatureObservationSchema,
  requestId: z.string(), approvalId: z.string(), candidateHash: z.string(),
  basis: z.object({ contextId: z.string(), sourceHash: z.string(), derivationInputHash: z.string().optional() }).strict().optional()
}).strict()
