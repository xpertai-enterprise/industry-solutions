import { z } from 'zod'
import { erpDocumentRefSchema } from '../document/document-ref.js'
import { erpEvidenceRefSchema } from '../evidence/evidence-ref.js'
import { erpArtifactNamespaceSchema, erpContractRefSchema, erpIdSchema, erpRevisionSchema, erpTimestampSchema } from '../ids.js'
import { erpEntityRefSchema } from '../refs/entity-ref.js'
import { erpScopeSchema } from '../scope.js'
import { ERP_PIPELINE_RECEIPT_SCHEMA_VERSION } from '../version.js'

export const erpPipelineReceiptStatusSchema = z.enum([
  'pending',
  'running',
  'succeeded',
  'failed',
  'cancelled',
  'unknown',
])
export type ErpPipelineReceiptStatus = z.infer<typeof erpPipelineReceiptStatusSchema>

export const erpPipelineReceiptOutcomeSchema = z.enum(['succeeded', 'failed', 'cancelled', 'unknown'])
export type ErpPipelineReceiptOutcome = z.infer<typeof erpPipelineReceiptOutcomeSchema>

export const erpPipelineOutputRefSchema = z
  .object({
    resolverRef: erpContractRefSchema,
    objectKey: z.string().trim().min(1).max(512),
    version: z.string().trim().min(1).max(128),
    digest: z.string().trim().min(1).max(256),
    schemaRef: erpContractRefSchema,
    producerOperationId: erpIdSchema.optional(),
  })
  .strict()

export type ErpPipelineOutputRef = z.infer<typeof erpPipelineOutputRefSchema>

export const erpPipelineExecutionIdentitySchema = z
  .object({
    instanceId: erpIdSchema,
    runId: erpIdSchema,
    roundId: erpIdSchema,
    nodeInstanceId: erpIdSchema,
    operationId: erpIdSchema,
    generation: erpRevisionSchema,
    attempt: erpRevisionSchema,
  })
  .strict()

export type ErpPipelineExecutionIdentity = z.infer<typeof erpPipelineExecutionIdentitySchema>

export const erpPipelineExecutionErrorSchema = z
  .object({
    code: erpIdSchema,
    message: z.string().trim().min(1).max(1000),
  })
  .strict()

export type ErpPipelineExecutionError = z.infer<typeof erpPipelineExecutionErrorSchema>

/**
 * Business-owned execution evidence. Platform pipeline state remains the
 * scheduler's source of truth. This receipt binds the operation to the exact
 * adapter, idempotency key, subject, generation, outputs, and evidence that a
 * Plugin accepted.
 */
export const erpPipelineExecutionReceiptSchema = z
  .object({
    schemaVersion: z.literal(ERP_PIPELINE_RECEIPT_SCHEMA_VERSION),
    receiptId: erpIdSchema,
    idempotencyKey: z.string().trim().min(1).max(512),
    plugin: erpArtifactNamespaceSchema,
    adapterRef: erpContractRefSchema,
    operationRef: erpContractRefSchema,
    scope: erpScopeSchema,
    // A pipeline subject can be a generic entity or a document-owned entity
    // with lifecycle metadata. The latter is the normal shape for document
    // review operations such as Procurement comparison cases.
    subject: z.union([erpEntityRefSchema, erpDocumentRefSchema]).optional(),
    execution: erpPipelineExecutionIdentitySchema,
    status: erpPipelineReceiptStatusSchema,
    outcome: erpPipelineReceiptOutcomeSchema.optional(),
    outputs: z.record(z.string().trim().min(1).max(128), erpPipelineOutputRefSchema),
    evidence: z.array(erpEvidenceRefSchema),
    error: erpPipelineExecutionErrorSchema.optional(),
    observedAt: erpTimestampSchema,
    completedAt: erpTimestampSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.status === 'succeeded' && value.outcome !== 'succeeded') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['outcome'], message: 'Succeeded receipts require a succeeded outcome' })
    }
    if (value.status === 'failed' && value.outcome !== 'failed') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['outcome'], message: 'Failed receipts require a failed outcome' })
    }
    if (value.status === 'cancelled' && value.outcome !== 'cancelled') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['outcome'], message: 'Cancelled receipts require a cancelled outcome' })
    }
    if (value.status === 'succeeded' && Object.keys(value.outputs).length === 0) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['outputs'], message: 'Succeeded receipts require at least one output' })
    }
    if (value.status === 'failed' && !value.error) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['error'], message: 'Failed receipts require a stable error' })
    }
  })

export type ErpPipelineExecutionReceipt = z.infer<typeof erpPipelineExecutionReceiptSchema>
export type ErpPipelineExecutionReceiptInput = z.input<typeof erpPipelineExecutionReceiptSchema>

export function createErpPipelineExecutionReceipt(input: ErpPipelineExecutionReceiptInput): ErpPipelineExecutionReceipt {
  return erpPipelineExecutionReceiptSchema.parse(input)
}
