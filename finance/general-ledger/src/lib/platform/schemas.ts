import { payrollSchema } from '../../domain/payroll.js'
import { controlSchema } from '../../domain/controls.js'
import { migrationSchema } from '../../domain/migration.js'
import { accessSchema } from '../../domain/access.js'
import { bankingSchema } from '../../domain/banking.js'
import { documentsSchema } from '../../domain/documents.js'
import { subledgerSchema } from '../../domain/subledger.js'
import { operationsSchema } from '../../domain/operations.js'
import { z } from 'zod'
import type { Command } from '../../domain/types.js'

const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !value.includes('\0'))
const required = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !value.includes('\0'))
const identifier = (max: number) => text(max).refine((value) => value.length > 0 && value === value.trim())
const key = identifier(128)
const requestId = identifier(160)
const revision = z.number().int().nonnegative().max(2147483646)
const cents = z.number().int().nonnegative().max(9_999_999_999_999)
const reason = text(2000)
const ids = z.array(key).min(1).max(500)
const flow = z.enum([
  'sales',
  'vendor',
  'staff',
  'otherIn',
  'otherOut',
  'investIn',
  'investOut',
  'financeIn',
  'financeOut',
  'transfer'
])
const entry = z
  .object({
    code: text(8),
    debit: cents,
    credit: cents,
    aux: text(240).optional(),
    memo: text(1000).optional(),
    flow: flow.optional()
  })
  .strict()
const draft = z
  .object({
    date: text(10),
    summary: text(1000),
    evidence: text(4000),
    attachmentCount: z.number().int().min(0).max(9999).optional(),
    note: text(2000).optional(),
    entries: z.array(entry).max(500)
  })
  .strict()
const accountCode = z.string().regex(/^\d{4,8}$/)
const cashInput = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    summary: required(1000),
    category: required(120),
    party: text(240).optional(),
    account: accountCode,
    counter: accountCode,
    aux: text(240).optional(),
    income: cents,
    expense: cents,
    flow,
    document: text(120).optional()
  })
  .strict()
  .refine((line) => line.income > 0 !== line.expense > 0 && line.account !== line.counter)
const account = z
  .object({
    code: accountCode,
    name: required(160),
    category: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
    aux: z.enum(['customer', 'supplier', 'department']).optional(),
    cash: z.boolean().optional()
  })
  .strict()

const batch = <T extends 'approve' | 'post' | 'submit' | 'reject'>(type: T) =>
  z.object({ type: z.literal(type), ids, reason: reason.optional() }).strict()

// A page submits a business command, never a Book snapshot, a role or an approval record.
const command: z.ZodType<Command> = z
  .discriminatedUnion('type', [
    payrollSchema,
    controlSchema,
    migrationSchema,
    accessSchema,
    bankingSchema,
    documentsSchema,
    subledgerSchema,
    operationsSchema,
    z
      .object({
        type: z.literal('decision'),
        customer: required(240),
        basis: text(65536),
        step: z.enum(['assign', 'reconcile', 'verify', 'analyze', 'adopt', 'defer']),
        note: text(2000)
      })
      .strict(),
    z.object({ type: z.literal('generate'), sources: ids }).strict(),
    z.object({ type: z.literal('cashAdd'), records: z.array(cashInput).min(1).max(500) }).strict(),
    z
      .object({
        type: z.literal('cashBatch'),
        rows: z
          .array(z.object({ id: key, revision: revision.positive() }).strict())
          .min(1)
          .max(500)
          .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
        change: z.discriminatedUnion('type', [
          z.object({ type: z.literal('delete') }).strict(),
          z.object({ type: z.literal('summary'), value: required(1000) }).strict(),
          z.object({ type: z.literal('category'), value: required(120) }).strict(),
          z.object({ type: z.literal('party'), value: text(240) }).strict()
        ])
      })
      .strict(),
    z.object({ type: z.literal('cashEdit'), id: key, revision, record: cashInput }).strict(),
    z.object({ type: z.literal('cashDelete'), id: key, revision }).strict(),
    z.object({ type: z.literal('cashGenerate'), recordIds: ids }).strict(),
    z.object({ type: z.literal('cashLink'), id: key, voucherId: key }).strict(),
    z.object({ type: z.literal('cashUnlink'), id: key }).strict(),
    z
      .object({
        type: z.literal('save'),
        draft,
        id: key.optional(),
        revision: revision.optional(),
        submit: z.boolean().optional()
      })
      .strict(),
    batch('submit'),
    batch('approve'),
    batch('post'),
    batch('reject'),
    z.object({ type: z.literal('discard'), id: key }).strict(),
    z.object({ type: z.literal('correct'), id: key, reason }).strict(),
    z.object({ type: z.literal('closing') }).strict(),
    z.object({ type: z.literal('withdrawReturnedClosing'), id: key, revision }).strict(),
    z.object({ type: z.literal('close') }).strict(),
    z.object({ type: z.literal('publish') }).strict(),
    z.object({ type: z.literal('opening'), entries: z.array(entry).max(1000), activate: z.boolean() }).strict(),
    z.object({ type: z.literal('account'), account }).strict()
  ])
  .refine((value) => value.type !== 'save' || (value.id === undefined) === (value.revision === undefined))

export const inspectionSchema = z
  .object({ bookId: key, entityId: key, revision, lookup: requestId.optional() })
  .strict()
export const scopeSchema = z.object({ tenantId: key, organizationId: key, userId: key }).strict()
export type FinanceScope = z.infer<typeof scopeSchema>

export const createSchema = z
  .object({
    requestId,
    company: required(160),
    name: required(120),
    sample: z.boolean(),
    entityId: key.optional(),
    preset: z.boolean().optional(),
    shared: z.boolean().optional(),
    start: z
      .string()
      .regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/)
      .refine((s) => s < '9999-12')
      .optional()
  })
  .strict()
  .refine((v) => (!v.start && !v.shared) || (!v.sample && !v.preset))
export type CreatePayload = z.infer<typeof createSchema>

export const runSchema = z
  .object({
    requestId,
    bookId: key,
    entityId: key,
    periodId: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
    expectedRevision: revision,
    command,
    locale: z.enum(['zh-CN', 'en-US']).optional()
  })
  .strict()
export type RunPayload = z.infer<typeof runSchema>
