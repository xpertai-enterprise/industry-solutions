import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'

export type ReconciliationScope = {
  tenantId?: string | null
  organizationId?: string | null
  userId?: string | null
  projectId?: string | null
  xpertId?: string | null
  conversationId?: string | null
  threadId?: string | null
  executionId?: string | null
}

export type BatchStatus = 'draft' | 'validating' | 'running' | 'reviewing' | 'sealed' | 'failed'
export type SourceRole = 'golden_tax' | 'sap_invoice' | 'customer_master' | 'material_master'
export type SourceStatus = 'uploaded' | 'valid' | 'invalid'
export type InvoiceSource = 'sap' | 'golden_tax'
export type InvoiceStatus = 'pending' | 'matched' | 'difference' | 'missing' | 'mapping'
export type ExceptionSeverity = 'high' | 'medium' | 'low'
export type ExceptionStatus = 'open' | 'reviewed' | 'resolved'
export type ReviewDecision = 'supplement' | 'carryover' | 'adjustment'
export type RuleStatus = 'active' | 'paused' | 'draft'
export type RunStatus = 'queued' | 'running' | 'success' | 'failed' | 'cancelled'

export type SourceReadiness = Record<SourceRole, {
  ready: boolean
  fileName?: string
  rowCount?: number
  message?: string
}>

export type BatchTotals = {
  sapGross: number
  goldenGross: number
  differenceGross: number
  invoiceCount: number
  matchedCount: number
  exceptionCount: number
  blockingCount: number
  customerCount: number
}

export type ImportedInvoiceRow = {
  businessKey: string
  sourceType: InvoiceSource
  invoiceNo: string
  referenceInvoiceNo?: string
  customerCode?: string
  customerName?: string
  customerTaxNo?: string
  invoiceDate?: string
  currency: string
  materialCode?: string
  materialName?: string
  quantity?: number
  grossAmount: number
  taxAmount: number
  netAmount: number
  materialGroup?: string
  invoiceUser?: string
  incomeType?: string
}

export type ImportedMasterRow = {
  entryKey: string
  data: Record<string, string | number | boolean | null>
}

export type MatchInvoiceInput = ImportedInvoiceRow & {
  id: string
}

export type MatchExceptionDraft = {
  invoiceRecordId?: string
  type: string
  severity: ExceptionSeverity
  title: string
  reason: string
  evidence: Record<string, unknown>
  aiSuggestion: string
}

export type MatchUpdate = {
  invoiceRecordId: string
  matchedRecordId?: string
  status: InvoiceStatus
  grossDifference: number
  taxDifference: number
  netDifference: number
  materialGroup?: string
  invoiceUser?: string
  incomeType?: string
}

export type ReconciliationComputation = {
  updates: MatchUpdate[]
  exceptions: MatchExceptionDraft[]
  totals: BatchTotals
}

export type QueueRunPayload = {
  batchId: string
  runId: string
  scope: ReconciliationScope
  actorId?: string | null
}

export type StoredFileReference = WorkspacePortableFileReference

export type PageRequest = {
  page?: number
  pageSize?: number
  search?: string
  status?: string
  customerCode?: string
  severity?: string
}

export type InvoiceDraftChange = {
  id: string
  baseRevision: number
  materialGroup?: string
  invoiceUser?: string
  incomeType?: string
}
