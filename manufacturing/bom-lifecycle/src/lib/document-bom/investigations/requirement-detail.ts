import { z } from 'zod/v3'

/** Preserve qualification separately from an engineering value. Unknown is never false. */
export const requirementDetailSchema = z.object({
  subject: z.string().trim().min(1).max(500),
  condition: z.string().trim().max(2000),
  applicability: z.enum(['applies', 'does_not_apply', 'unknown']),
  strength: z.enum(['mandatory', 'recommended', 'optional', 'unknown']),
  relation: z.enum(['supplements', 'tightens', 'replaces', 'exception', 'conflicts', 'refers_to', 'standalone']),
  relatedClause: z.string().trim().max(2000),
  constraint: z.string().trim().max(2000),
  unresolved: z.array(z.string().trim().min(1).max(500)).max(20)
}).strict()
