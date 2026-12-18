import { z } from 'zod/v3'

/** Draft assessment eligibility is separate from feature equality and production approval. */
export const referenceAssessmentSchema = z.object({
  state: z.enum(['matched', 'changes', 'unavailable']),
  reason: z.enum(['features_matched', 'differences_require_review', 'snapshot_missing', 'structure_invalid', 'comparisons_missing', 'required_constraint_conflict', 'required_constraint_unresolved'])
}).strict()
export type ReferenceAssessment = z.infer<typeof referenceAssessmentSchema>
