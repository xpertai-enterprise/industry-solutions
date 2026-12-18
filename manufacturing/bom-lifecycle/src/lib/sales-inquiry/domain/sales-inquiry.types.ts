import type { EvidenceReference, JsonObject, JsonValue, LifecycleScope, OperationReceipt } from '../../domain/types'

export type SalesInquiryStatus =
  | 'draft'
  | 'parameters_confirmed'
  | 'classified'
  | 'technical_reviewed'
  | 'candidate_selected'
  | 'agreement_approved'
  | 'handed_off'
  | 'ipd_handed_off'

export type SalesInquiryProductRoute = 'standard' | 'derivative' | 'new_product'
export type SalesInquiryDriveType = 'asynchronous' | 'synchronous' | 'dc' | 'other'
export type SalesInquiryValueSource = 'manual' | 'document' | 'agent'
export type SalesInquiryDeviationStatus = 'open' | 'accepted' | 'resolved' | 'rejected'
export type SalesInquiryHandoffTarget = 'bom_case' | 'ipd'

export interface SalesInquiryCommandContext {
  scope: LifecycleScope
  idempotencyKey: string
}

export interface SalesInquiryMutationCommand extends SalesInquiryCommandContext {
  caseId: string
  expectedRevision: number
  changeSummary: string
}

export interface CreateSalesInquiryCommand extends SalesInquiryCommandContext {
  caseNo: string
  title: string
  customerCode: string
  productFamily: string
  applicationScenario: string
  quantity: number
  requestedDeliveryDate?: string
  flowTemplateKey: 'sales_inquiry'
}

export interface UpdateSalesInquiryCommand extends SalesInquiryMutationCommand {
  title?: string
  customerCode?: string
  productFamily?: string
  applicationScenario?: string
  quantity?: number
  requestedDeliveryDate?: string
  salesOwnerId?: string
  notes?: string
}

export interface UpsertInquiryParameterCommand extends SalesInquiryMutationCommand {
  parameterKey: string
  rawValue: JsonValue
  normalizedValue: JsonValue
  unit?: string
  source: SalesInquiryValueSource
  confirmed: boolean
  evidence?: EvidenceReference[]
}

export interface ClassifySalesInquiryCommand extends SalesInquiryMutationCommand {
  productRoute: SalesInquiryProductRoute
  driveType: SalesInquiryDriveType
  confidence: number
  reason: string
}

export interface ReviewInquiryDeviationCommand extends SalesInquiryMutationCommand {
  deviationKey: string
  title: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  demandValue?: JsonValue
  referenceValue?: JsonValue
  disposition: string
  status: SalesInquiryDeviationStatus
}

export interface SelectInquiryCandidateCommand extends SalesInquiryMutationCommand {
  candidateId: string
  justification: string
}

export interface GenerateInquiryAgreementCommand extends SalesInquiryMutationCommand {}

export interface ApproveInquiryAgreementCommand extends SalesInquiryMutationCommand {
  agreementId: string
}

export interface HandoffInquiryToBomCommand extends SalesInquiryMutationCommand {
  targetCaseNo: string
  targetTitle?: string
}

export interface HandoffInquiryToIpdCommand extends SalesInquiryMutationCommand {
  targetReference: string
}

export interface SalesInquiryCandidateScore {
  score: number
  matchedCount: number
  mismatchCount: number
  missingCount: number
  differences: JsonObject[]
  breakdown: JsonObject
}

export interface SalesInquiryMutationResult extends OperationReceipt {
  targetCaseId?: string
  targetWorkspaceProjectId?: string
}
