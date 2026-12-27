import { z } from 'zod'
import { erpActorSchema } from '../actor.js'
import { erpEventSchemaVersion } from '../version.js'
import { erpEvidenceRefSchema } from '../evidence/evidence-ref.js'
import { erpEventTypeSchema, erpEventVersionSchema } from './event-types.js'
import { erpIdSchema, erpTimestampSchema } from '../ids.js'
import { erpEntityRefSchema } from '../refs/entity-ref.js'
import { erpScopeSchema, isErpScopeWithin } from '../scope.js'

export const erpEventEnvelopeSchema = z
  .object({
    schemaVersion: z.literal(erpEventSchemaVersion),
    eventId: erpIdSchema,
    eventType: erpEventTypeSchema,
    eventVersion: erpEventVersionSchema,
    occurredAt: erpTimestampSchema,
    scope: erpScopeSchema,
    actor: erpActorSchema,
    aggregate: erpEntityRefSchema,
    correlationId: erpIdSchema,
    causationId: erpIdSchema.optional(),
    payload: z.unknown(),
    evidence: z.array(erpEvidenceRefSchema),
  })
  .strict()
  .superRefine((value, context) => {
    if (!isErpScopeWithin(value.scope, value.aggregate.scope)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['aggregate', 'scope'],
        message: 'Event aggregate must be within the event scope',
      })
    }
  })

type ErpEventEnvelopeBase = z.infer<typeof erpEventEnvelopeSchema>
export type ErpEventEnvelope<TPayload = unknown> = Omit<ErpEventEnvelopeBase, 'payload'> & {
  payload: TPayload
}

export type ErpEventEnvelopeInput<TPayload = unknown> = Omit<z.input<typeof erpEventEnvelopeSchema>, 'payload'> & {
  payload: TPayload
}

export function parseErpEventEnvelope<TPayload>(
  input: unknown,
  payloadSchema: z.ZodType<TPayload>,
): ErpEventEnvelope<TPayload> {
  const envelope = erpEventEnvelopeSchema.parse(input)
  return {
    ...envelope,
    payload: payloadSchema.parse(envelope.payload),
  }
}

export function createErpEventEnvelope<TPayload>(
  input: ErpEventEnvelopeInput<TPayload>,
  payloadSchema: z.ZodType<TPayload>,
): ErpEventEnvelope<TPayload> {
  return parseErpEventEnvelope(input, payloadSchema)
}
