import { z } from 'zod'
import { erpCoreErrorCodeSchema, ErpCoreError } from '../errors/error-codes.js'
import { erpEventEnvelopeSchema, type ErpEventEnvelope } from './event-envelope.js'
import { erpIdSchema, erpRevisionSchema, erpTimestampSchema } from '../ids.js'
import { ERP_OUTBOX_SCHEMA_VERSION } from '../version.js'

export const erpOutboxStatusSchema = z.enum(['pending', 'publishing', 'published', 'retryable', 'dead_letter'])
export type ErpOutboxStatus = z.infer<typeof erpOutboxStatusSchema>

export const erpOutboxFailureSchema = z
  .object({
    code: erpCoreErrorCodeSchema,
    message: z.string().trim().min(1).max(1000),
    occurredAt: erpTimestampSchema,
  })
  .strict()

export type ErpOutboxFailure = z.infer<typeof erpOutboxFailureSchema>

export const erpOutboxRecordSchema = z
  .object({
    schemaVersion: z.literal(ERP_OUTBOX_SCHEMA_VERSION),
    outboxId: erpIdSchema,
    event: erpEventEnvelopeSchema,
    status: erpOutboxStatusSchema,
    attempt: erpRevisionSchema,
    maxAttempts: z.number().int().positive().max(100),
    availableAt: erpTimestampSchema,
    createdAt: erpTimestampSchema,
    updatedAt: erpTimestampSchema,
    publishedAt: erpTimestampSchema.optional(),
    lastFailure: erpOutboxFailureSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.status === 'published' && !value.publishedAt) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['publishedAt'], message: 'Published outbox records require publishedAt' })
    }
    if ((value.status === 'retryable' || value.status === 'dead_letter') && !value.lastFailure) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['lastFailure'], message: 'Failed outbox records require lastFailure' })
    }
    if (value.status === 'dead_letter' && value.attempt < value.maxAttempts) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['attempt'], message: 'Dead-letter records must exhaust maxAttempts' })
    }
  })

export type ErpOutboxRecord = z.infer<typeof erpOutboxRecordSchema>
export type ErpOutboxRecordInput = Omit<ErpOutboxRecord, 'schemaVersion' | 'status' | 'attempt' | 'updatedAt'> & {
  status?: ErpOutboxStatus
  attempt?: number
  updatedAt?: string
}

export function createErpOutboxRecord(input: ErpOutboxRecordInput): ErpOutboxRecord {
  const createdAt = input.createdAt
  return erpOutboxRecordSchema.parse({
    ...input,
    schemaVersion: ERP_OUTBOX_SCHEMA_VERSION,
    status: input.status ?? 'pending',
    attempt: input.attempt ?? 0,
    updatedAt: input.updatedAt ?? createdAt,
  })
}

export function claimErpOutboxRecord(record: ErpOutboxRecord, now: string): ErpOutboxRecord {
  if (record.status !== 'pending' && record.status !== 'retryable') {
    throw new ErpCoreError('invalid_transition', `ERP outbox cannot be claimed from ${record.status}`, { outboxId: record.outboxId })
  }
  if (new Date(record.availableAt).getTime() > new Date(now).getTime()) return record
  return erpOutboxRecordSchema.parse({ ...record, status: 'publishing', attempt: record.attempt + 1, updatedAt: now })
}

export function markErpOutboxPublished(record: ErpOutboxRecord, now: string): ErpOutboxRecord {
  if (record.status !== 'publishing') {
    throw new ErpCoreError('invalid_transition', `ERP outbox cannot be published from ${record.status}`, { outboxId: record.outboxId })
  }
  return erpOutboxRecordSchema.parse({ ...record, status: 'published', publishedAt: now, updatedAt: now, lastFailure: undefined })
}

export function markErpOutboxFailed(record: ErpOutboxRecord, failure: ErpOutboxFailure, now: string): ErpOutboxRecord {
  if (record.status !== 'publishing') {
    throw new ErpCoreError('invalid_transition', `ERP outbox cannot fail from ${record.status}`, { outboxId: record.outboxId })
  }
  const status: ErpOutboxStatus = record.attempt >= record.maxAttempts ? 'dead_letter' : 'retryable'
  return erpOutboxRecordSchema.parse({
    ...record,
    status,
    lastFailure: failure,
    availableAt: now,
    updatedAt: now,
    publishedAt: undefined,
  })
}

export function parseErpOutboxRecord(input: unknown): ErpOutboxRecord {
  return erpOutboxRecordSchema.parse(input)
}

export type ErpOutboxEvent = ErpEventEnvelope
