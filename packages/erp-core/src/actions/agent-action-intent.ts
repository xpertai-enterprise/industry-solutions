import { z } from 'zod'
import { erpActorSchema } from '../actor.js'
import { erpActionSchemaVersion } from '../version.js'
import { erpConfirmationSchema } from '../approval/confirmation.js'
import { erpEvidenceRefSchema } from '../evidence/evidence-ref.js'
import { erpEntityRefSchema } from '../refs/entity-ref.js'
import { erpIdSchema, erpKindSchema, erpRevisionSchema } from '../ids.js'
import { erpScopeSchema, isErpScopeWithin } from '../scope.js'

export const erpAgentActionModeSchema = z.enum(['query', 'draft', 'execute'])
export type ErpAgentActionMode = z.infer<typeof erpAgentActionModeSchema>

const erpAgentActionIntentBaseSchema = z
  .object({
    schemaVersion: z.literal(erpActionSchemaVersion),
    actionId: erpIdSchema,
    mode: erpAgentActionModeSchema,
    operation: erpKindSchema,
    target: erpEntityRefSchema.optional(),
    requestedBy: erpActorSchema,
    scope: erpScopeSchema,
    expectedRevision: erpRevisionSchema.optional(),
    confirmation: erpConfirmationSchema,
    evidence: z.array(erpEvidenceRefSchema),
  })
  .strict()

type ErpAgentActionIntentBase = z.infer<typeof erpAgentActionIntentBaseSchema>

export const erpAgentActionIntentSchema = erpAgentActionIntentBaseSchema.superRefine(
  (value: ErpAgentActionIntentBase, context) => {
    if (value.mode === 'execute' && value.confirmation.state === 'none') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmation'],
        message: 'Execute actions must declare a confirmation state',
      })
    }

    if (value.target !== undefined && !isErpScopeWithin(value.scope, value.target.scope)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['target', 'scope'],
        message: 'Action target must be within the action scope',
      })
    }
  },
)

export type ErpAgentActionIntent = z.infer<typeof erpAgentActionIntentSchema>
