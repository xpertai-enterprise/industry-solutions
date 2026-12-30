import { z } from 'zod/v3'
import type { AgentMiddlewareAssistantTaskInput } from '@xpert-ai/plugin-sdk'
import type { ProjectPipelineProviderActionCommand } from '@xpert-ai/contracts'

export interface ProductIntakeRowState {
  sourceRevision: string
  status: 'pending' | 'automatic' | 'review' | 'resolved'
  revision: number
  executionOperationId?: string
  productLineId?: string
  reason?: string
}

const ref = z.string().regex(/^[a-f0-9]{64}$/)
export const productScopeReviewSchema = z.object({
  fingerprint: ref,
  excludedTableIds: z.array(ref).max(500).default([]),
  excludedRowIds: z.array(ref).max(10000).default([]),
  excludedFragmentIds: z.array(ref).max(500).optional(),
  reviewedSourceIds: z.array(z.string().uuid()).max(100).default([]),
  reason: z.string().trim().min(5).max(1000),
}).strict()
export type ProductScopeReview = z.infer<typeof productScopeReviewSchema>
export interface StoredProductScopeReview extends ProductScopeReview { reviewedBy: string; reviewedAt: string }

export const productCoverageSummarySchema = z.object({
  status: z.enum(['needs_attention', 'in_progress', 'ready_for_review']),
  canConfirm: z.boolean(), fingerprint: z.string(), mode: z.enum(['rows', 'evidence']),
  totalRows: z.number(), assignedRows: z.number(), excludedRows: z.number(), pendingRows: z.number(),
  reviewRows: z.number().default(0), automaticRows: z.number().default(0),
  totals: z.object({
    modelCount: z.number().int().nonnegative(), namesUsingModel: z.number().int().nonnegative(), unquantified: z.number().int().nonnegative(),
    quantities: z.array(z.object({ unit: z.string(), quantity: z.string() }).strict())
  }).strict().optional(),
  productCount: z.number(), blockers: z.array(z.string()), warnings: z.array(z.string()),
  unassignedSourceCount: z.number(), unreadableSourceCount: z.number(),
  missingProductRows: z.array(z.string()), staleRows: z.array(z.string()),
  unassignedRows: z.object({ count: z.number(), sample: z.array(z.string()) }),
  nextAction: z.enum(['read_next_batch', 'resolve_issues', 'human_confirmation']),
}).strict()
export type ProductCoverageSummary = z.infer<typeof productCoverageSummarySchema>
export const productScopePageSchema = z.object({
  summary: productCoverageSummarySchema,
  tables: z.array(z.object({ tableId: z.string(), sourceName: z.string(), rowCount: z.number(), headers: z.array(z.string()), assigned: z.boolean() })),
  sources: z.array(z.object({ id: z.string(), name: z.string() })),
  fragments: z.array(z.object({ fragmentId: ref, sourceName: z.string(), page: z.number().optional(),
    reason: z.enum(['table_fragment_without_header', 'ordinal_conflict', 'product_row_not_projected']),
    rowCount: z.number(), excerpt: z.string(), truncated: z.boolean(), excluded: z.boolean() })).default([]),
  rows: z.array(z.object({ rowId: z.string(), tableId: z.string(), lineNo: z.string(), cells: z.array(z.string()), assigned: z.boolean(),
    status: z.enum(['pending', 'automatic', 'review', 'resolved']).optional(), revision: z.number().int().positive().optional(), reason: z.string().optional() })),
  total: z.number(), page: z.number(), pageSize: z.number(), review: productScopeReviewSchema.nullable(),
}).strict()
export type ProductScopePage = z.infer<typeof productScopePageSchema>

export const productColumnMappingSchema = z.object({
  name: z.number().int().min(0).max(99).optional(),
  model: z.number().int().min(0).max(99).optional(),
  orderQuantity: z.number().int().min(0).max(99).optional(),
  unit: z.number().int().min(0).max(99).optional(),
  equipmentTag: z.number().int().min(0).max(99).optional(),
}).strict()
export type ProductColumnMapping = z.infer<typeof productColumnMappingSchema>
export const productRowsWriteSchema = z.object({
  batchRef: ref.describe('Copy productBatch.batchRef from document_context.'),
  rowIds: z.array(ref).max(20).describe('Rows judged to be ordered products.'),
  reviewRows: z.array(z.object({ rowId: ref, reason: z.string().trim().min(1).max(1000) }).strict()).max(20).optional()
    .describe('First check the row with document_read_source and look for supporting clauses. Hand off only rows still unresolved after that check, with the specific missing evidence.'),
  columns: productColumnMappingSchema.optional().describe('Only ambiguous column selections, zero based; one table per call when supplied. Values and citations are restored by the server.'),
}).strict().refine(value => {
  const ids = [...value.rowIds, ...(value.reviewRows ?? []).map(row => row.rowId)]
  return ids.length > 0 && ids.length <= 20 && new Set(ids).size === ids.length
}, { path: ['rowIds'], message: 'Select each row only once, between one and twenty rows across saving and review' })

export interface ProductIntakeTaskState {
  fingerprint: string
  workflowKey: string
  requesterXpertId: string
  requesterAgentKey: string
  userId: string
  executionOperationId: string
  rootOperationId: string
  attempt: number
  /** Retained only to read existing task JSON; progress, not a cumulative budget, controls continuation. */
  maxAttempts?: number
  lastAssigned: number
  noProgress: number
  startedAt: string
  rows?: Record<string, ProductIntakeRowState>
  lastProgress?: number
  nextInput?: { operationId: string; expectedRevision: number; pipelineCommand?: ProjectPipelineProviderActionCommand }
  dispatch?: { input: AgentMiddlewareAssistantTaskInput; claimed: boolean; pipelinePrepared?: boolean }
}
