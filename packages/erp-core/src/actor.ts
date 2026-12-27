import { z } from 'zod'
import { erpIdSchema } from './ids.js'

export const erpActorSchema = z
  .object({
    userId: erpIdSchema,
    assistantId: erpIdSchema.optional(),
    sessionId: erpIdSchema.optional(),
  })
  .strict()

export type ErpActor = z.infer<typeof erpActorSchema>
