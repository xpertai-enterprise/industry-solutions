import { z } from 'zod'
import { erpDocumentSchemaVersion } from '../version.js'
import { erpTimestampSchema } from '../ids.js'
import { erpDocumentRefSchema } from './document-ref.js'
import { erpDocumentRelationSchema } from './relation.js'

export const erpDocumentEnvelopeSchema = z
  .object({
    schemaVersion: z.literal(erpDocumentSchemaVersion),
    document: erpDocumentRefSchema,
    relations: z.array(erpDocumentRelationSchema),
    payload: z.unknown(),
    createdAt: erpTimestampSchema,
    updatedAt: erpTimestampSchema,
  })
  .strict()

type ErpDocumentEnvelopeBase = z.infer<typeof erpDocumentEnvelopeSchema>
export type ErpDocumentEnvelope<TPayload = unknown> = Omit<ErpDocumentEnvelopeBase, 'payload'> & {
  payload: TPayload
}

export type ErpDocumentEnvelopeInput<TPayload = unknown> = Omit<z.input<typeof erpDocumentEnvelopeSchema>, 'payload'> & {
  payload: TPayload
}

export function parseErpDocumentEnvelope<TPayload>(
  input: unknown,
  payloadSchema: z.ZodType<TPayload>,
): ErpDocumentEnvelope<TPayload> {
  const envelope = erpDocumentEnvelopeSchema.parse(input)
  return {
    ...envelope,
    payload: payloadSchema.parse(envelope.payload),
  }
}
