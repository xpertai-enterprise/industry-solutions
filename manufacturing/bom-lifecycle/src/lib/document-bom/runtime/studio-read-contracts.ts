import { z } from 'zod/v3'
import { documentBomTabSchema } from '../contracts'

export const studioReadScopeSchema = z.object({
  tab: documentBomTabSchema, productLineId: z.string().optional(),
  page: z.number().int().positive(), pageSize: z.literal(20), total: z.number().int().nonnegative(),
  sourceTextLoaded: z.literal(false),
  history: z.object({ page: z.number(), pageSize: z.literal(50), total: z.number() }).optional()
})
export type StudioStepInput = { tab?: z.infer<typeof documentBomTabSchema>; productLineId?: string; page?: number }

export const studioSourceTextSchema = z.object({
  sourceId: z.string(), revision: z.string(), total: z.number(), page: z.number(), pageSize: z.number(),
  chunks: z.array(z.object({ id: z.string(), text: z.string(), page: z.number().optional() }))
})
