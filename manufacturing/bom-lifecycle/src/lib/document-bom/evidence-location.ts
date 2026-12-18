import { z } from 'zod/v3'

/** Server-owned offsets refer to the unchanged source chunk, not normalized search text. */
export const evidenceLocationSchema = z.object({
  evidenceId: z.string().regex(/^[a-f0-9]{64}$/),
  mode: z.enum(['keywords', 'chunk']),
  start: z.number().int().nonnegative(), end: z.number().int().positive(),
  matchedQuotes: z.array(z.string()), unmatchedQuotes: z.array(z.string())
}).strict()
