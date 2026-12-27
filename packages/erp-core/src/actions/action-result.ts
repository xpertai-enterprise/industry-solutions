import { z } from 'zod'
import { erpActionSchemaVersion } from '../version.js'
import { erpEvidenceRefSchema } from '../evidence/evidence-ref.js'
import { erpEntityRefSchema } from '../refs/entity-ref.js'
import { erpIdSchema } from '../ids.js'

export const erpAgentActionResultStatusSchema = z.enum([
  'succeeded',
  'rejected',
  'failed',
  'pending_confirmation',
  'conflict',
])

export type ErpAgentActionResultStatus = z.infer<typeof erpAgentActionResultStatusSchema>

export const erpAgentActionResultSchema = z
  .object({
    schemaVersion: z.literal(erpActionSchemaVersion),
    actionId: erpIdSchema,
    status: erpAgentActionResultStatusSchema,
    target: erpEntityRefSchema.optional(),
    message: z.string().trim().min(1).max(4000),
    output: z.unknown().optional(),
    evidence: z.array(erpEvidenceRefSchema),
  })
  .strict()

export type ErpAgentActionResult = z.infer<typeof erpAgentActionResultSchema>
