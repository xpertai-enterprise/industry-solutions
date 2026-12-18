import { z } from 'zod/v3'

/** Written by the deterministic evaluator, never accepted from extraction tools. */
export const featureDerivationProvenanceSchema = z.object({
  pendingReason: z.enum(['unmapped', 'ambiguous', 'source_conflict', 'condition_unresolved', 'invalid_input', 'invalid_output']).optional(),
  ruleId: z.string(), ruleName: z.string(), contextId: z.string(), inputHash: z.string().regex(/^[a-f0-9]{64}$/),
  sourceFeatureKey: z.string(), sourceValue: z.union([z.string(), z.number().finite(), z.boolean()]), sourceUnit: z.string().optional()
}).strict()
