export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
export interface JsonObject { [key: string]: JsonValue | undefined }
export type BridgeValue = JsonValue | ArrayBuffer | BridgeObject | BridgeValue[]
export interface BridgeObject { [key: string]: BridgeValue | undefined }

export type Locale = 'zh-Hans' | 'en-US'
export type ModuleKey = 'overview' | 'details' | 'customers' | 'exceptions' | 'rules' | 'runs'
export type SourceRole = 'golden_tax' | 'sap_invoice' | 'customer_master' | 'material_master'

export interface HostMessage extends JsonObject {
  channel: string
  protocolVersion: number
  instanceId?: string
  type: string
  requestId?: string
  message?: string
  locale?: string
  theme?: JsonValue
}

export interface Batch {
  workspaceProjectId?: string
  workspaceSyncStatus: string
  workspaceSyncError?: string
  canRetryProject: boolean
  projectName?: string
  id: string
  batchCode: string
  companyCode: string
  companyName: string
  fiscalYear: number
  period: number
  revisionNo: number
  status: string
  sourceReadiness: Record<string, JsonObject>
  totals: Totals
  sealedAt?: string
  rowVersion: number
}

export interface Totals {
  sapGross: number
  goldenGross: number
  differenceGross: number
  invoiceCount: number
  matchedCount: number
  exceptionCount: number
  blockingCount: number
  customerCount: number
}

export interface Invoice {
  id: string
  invoiceNo: string
  customerCode?: string
  customerName?: string
  customerTaxNo?: string
  invoiceDate?: string
  materialCode?: string
  materialName?: string
  grossAmount: number
  taxAmount: number
  netAmount: number
  materialGroup?: string
  invoiceUser?: string
  incomeType?: string
  status: string
  grossDifference: number
  taxDifference: number
  netDifference: number
  rowVersion: number
}

export interface ExceptionCase {
  id: string
  invoiceRecordId?: string
  type: string
  severity: 'high' | 'medium' | 'low'
  status: string
  title: string
  reason: string
  evidence: JsonObject
  aiSuggestion: string
  decision?: string
  ownerId?: string
  reviewNote?: string
  createdAt?: string
}

export interface Rule {
  id: string
  ruleCode: string
  name: string
  ruleType: 'matching' | 'enrichment' | 'exception'
  status: 'active' | 'paused' | 'draft'
  version: number
  priority: number
  effectiveFrom?: string
  effectiveTo?: string
  conditionJson: JsonObject
  actionJson: JsonObject
  description?: string
  updatedAt?: string
}

export interface ExecutionReference { conversationId: string; threadId?: string; executionId?: string }

export interface Run {
  execution?: ExecutionReference
  id: string
  status: string
  phase: string
  progress: number
  jobId?: string
  metrics?: JsonObject
  startedAt?: string
  finishedAt?: string
  errorMessage?: string
  createdAt?: string
}

export interface CustomerSummary {
  customerCode: string
  customerName: string
  invoiceCount: number
  sapGross: number
  goldenGross: number
  grossDifference: number
  sapTax: number
  goldenTax: number
  taxDifference: number
  sapNet: number
  goldenNet: number
  netDifference: number
}
