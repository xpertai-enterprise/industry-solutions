import { z } from 'zod'
import { erpEventTypeSchema } from '../events/event-types.js'
import { erpContractRefSchema, erpIdSchema, erpTimestampSchema } from '../ids.js'
import { erpScopeSchema, isErpScopeWithin } from '../scope.js'
import { ERP_RECEIPT_LINK_SCHEMA_VERSION } from '../version.js'
import type { ErpPipelineExecutionReceipt } from './execution-receipt.js'

export const erpPipelineReceiptLinkKindSchema = z.enum(['evidence', 'event'])
export type ErpPipelineReceiptLinkKind = z.infer<typeof erpPipelineReceiptLinkKindSchema>

export const erpPipelineReceiptLinkRelationSchema = z.enum([
  'receipt',
  'output',
  'pipeline_run',
  'pipeline_operation',
  'outbox_event',
])
export type ErpPipelineReceiptLinkRelation = z.infer<typeof erpPipelineReceiptLinkRelationSchema>

/**
 * A stable, read-only pointer that a Workbench can render beside a business
 * receipt. The resolver remains owned by the producing App or host runtime.
 */
export const erpPipelineReceiptLinkSchema = z
  .object({
    schemaVersion: z.literal(ERP_RECEIPT_LINK_SCHEMA_VERSION),
    receiptId: erpIdSchema,
    scope: erpScopeSchema,
    kind: erpPipelineReceiptLinkKindSchema,
    relation: erpPipelineReceiptLinkRelationSchema,
    label: z.string().trim().min(1).max(256),
    resolverRef: erpContractRefSchema,
    objectKey: z.string().trim().min(1).max(512),
    version: z.string().trim().min(1).max(128),
    digest: z.string().trim().min(8).max(256).optional(),
    eventType: erpEventTypeSchema.optional(),
    correlationId: erpIdSchema.optional(),
    causationId: erpIdSchema.optional(),
    observedAt: erpTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.kind === 'evidence' && value.digest === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['digest'],
        message: 'Evidence links require a digest',
      })
    }
    if (value.kind === 'event' && value.eventType === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['eventType'],
        message: 'Event links require an event type',
      })
    }
    if (value.kind === 'event' && value.relation === 'outbox_event' && value.correlationId === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['correlationId'],
        message: 'Outbox event links require a correlation id',
      })
    }
  })

export type ErpPipelineReceiptLink = z.infer<typeof erpPipelineReceiptLinkSchema>

export const erpPipelineReceiptLinksSchema = z
  .object({
    schemaVersion: z.literal(ERP_RECEIPT_LINK_SCHEMA_VERSION),
    receiptId: erpIdSchema,
    scope: erpScopeSchema,
    generatedAt: erpTimestampSchema,
    links: z.array(erpPipelineReceiptLinkSchema),
  })
  .strict()

export type ErpPipelineReceiptLinks = z.infer<typeof erpPipelineReceiptLinksSchema>

export function createErpPipelineReceiptLinks(
  receipt: ErpPipelineExecutionReceipt,
  receiptDigest: string,
  generatedAt = new Date().toISOString(),
): ErpPipelineReceiptLinks {
  const observedAt = receipt.completedAt ?? receipt.observedAt
  const links: Array<z.input<typeof erpPipelineReceiptLinkSchema>> = [
    {
      schemaVersion: ERP_RECEIPT_LINK_SCHEMA_VERSION,
      receiptId: receipt.receiptId,
      scope: receipt.scope,
      kind: 'evidence',
      relation: 'receipt',
      label: 'ERP execution receipt',
      resolverRef: 'erp.pipeline_receipt@1',
      objectKey: receipt.idempotencyKey,
      version: String(receipt.execution.generation),
      digest: receiptDigest,
      observedAt,
    },
    ...Object.entries(receipt.outputs).map(([name, output]) => ({
      schemaVersion: ERP_RECEIPT_LINK_SCHEMA_VERSION,
      receiptId: receipt.receiptId,
      scope: receipt.scope,
      kind: 'evidence' as const,
      relation: 'output' as const,
      label: `Output: ${name}`,
      resolverRef: output.resolverRef,
      objectKey: output.objectKey,
      version: output.version,
      digest: output.digest,
      observedAt,
    })),
    {
      schemaVersion: ERP_RECEIPT_LINK_SCHEMA_VERSION,
      receiptId: receipt.receiptId,
      scope: receipt.scope,
      kind: 'event',
      relation: 'pipeline_run',
      label: 'Project Pipeline run',
      resolverRef: 'erp.project_pipeline_run@1',
      objectKey: receipt.execution.runId,
      version: String(receipt.execution.generation),
      eventType: 'erp.project_pipeline.run_completed',
      correlationId: receipt.execution.instanceId,
      observedAt,
    },
    {
      schemaVersion: ERP_RECEIPT_LINK_SCHEMA_VERSION,
      receiptId: receipt.receiptId,
      scope: receipt.scope,
      kind: 'event',
      relation: 'pipeline_operation',
      label: 'Project Pipeline operation',
      resolverRef: 'erp.project_pipeline_operation@1',
      objectKey: receipt.execution.operationId,
      version: String(receipt.execution.attempt),
      eventType: 'erp.project_pipeline.operation_completed',
      correlationId: receipt.execution.instanceId,
      causationId: receipt.execution.operationId,
      observedAt,
    },
  ]

  return erpPipelineReceiptLinksSchema.parse({
    schemaVersion: ERP_RECEIPT_LINK_SCHEMA_VERSION,
    receiptId: receipt.receiptId,
    scope: receipt.scope,
    generatedAt,
    links,
  })
}

export function receiptLinkMatchesScope(links: ErpPipelineReceiptLinks, scope: ErpPipelineReceiptLinks['scope']): boolean {
  return isErpScopeWithin(scope, links.scope)
}
