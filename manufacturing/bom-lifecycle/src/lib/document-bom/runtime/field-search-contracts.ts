import { z } from 'zod/v3'
export const fieldSearchReportSchema = z.object({ featureKey: z.string(), status: z.literal('not_found'), reason: z.string() }).strict()
