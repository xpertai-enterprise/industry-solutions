import { z } from 'zod'
import { erpActorSchema } from '../actor.js'
import { erpIdSchema, erpTimestampSchema } from '../ids.js'

export const erpConfirmationStateSchema = z.enum([
  'none',
  'human_required',
  'human_confirmed',
])

export type ErpConfirmationState = z.infer<typeof erpConfirmationStateSchema>

export const erpConfirmationSourceSchema = z.enum([
  'platform_confirmation',
  'domain_command',
  'human_action',
])

export type ErpConfirmationSource = z.infer<typeof erpConfirmationSourceSchema>

export const erpConfirmationSchema = z
  .object({
    state: erpConfirmationStateSchema,
    source: erpConfirmationSourceSchema.optional(),
    confirmationId: erpIdSchema.optional(),
    confirmedBy: erpActorSchema.optional(),
    confirmedAt: erpTimestampSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.state === 'human_confirmed') {
      if (value.source === undefined) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['source'], message: 'Human confirmation requires a source' })
      }
      if (value.confirmationId === undefined) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['confirmationId'], message: 'Human confirmation requires an id' })
      }
      if (value.confirmedBy === undefined) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['confirmedBy'], message: 'Human confirmation requires an actor' })
      }
      if (value.confirmedAt === undefined) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: ['confirmedAt'], message: 'Human confirmation requires a timestamp' })
      }
    }

    if (value.state !== 'human_confirmed' && value.confirmedBy !== undefined) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['confirmedBy'], message: 'Only confirmed actions may include a confirmer' })
    }
  })

export type ErpConfirmation = z.infer<typeof erpConfirmationSchema>

export const noErpConfirmation: ErpConfirmation = { state: 'none' }
