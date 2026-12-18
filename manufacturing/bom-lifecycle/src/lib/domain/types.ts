export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }
export type JsonObject = { [key: string]: JsonValue }

export interface LifecycleScope {
  tenantId?: string
  organizationId?: string
  userId?: string
  xpertId?: string
  /** Trusted executing Agent identity; never copied from business input or persisted as Case ownership. */
  agentKey?: string
  conversationId?: string
}

export type LifecycleCaseType = 'sales_inquiry' | 'bom'

export type LifecycleStage =
  | 'inquiry_draft'
  | 'evidence_processing'
  | 'difference_review'
  | 'baseline_locked'
  | 'bom_engineering'
  | 'pricing'
  | 'contract_ready'
  | 'contract_signed'
  | 'production_release'
  | 'notice_execution'
  | 'closed'

export type AggregateStatus = 'draft' | 'reviewing' | 'validated' | 'locked' | 'superseded' | 'failed'
export type RequirementStatus = 'candidate' | 'confirmed' | 'rejected' | 'conflict'
export type RiskLevel = 'low' | 'medium' | 'high' | 'critical'
export type ConfidenceBand = 'high' | 'medium' | 'low'
export type EvidenceSourceType =
  | 'sales_order'
  | 'purchase_order'
  | 'inquiry_form'
  | 'technical_agreement'
  | 'quotation'
  | 'technical_notice'
  | 'bom'
  | 'drawing'
  | 'datasheet'
  | 'contract'
  | 'plm'
  | 'sap'
  | 'human'
  | 'other'

export interface EvidenceAgentContext {
  xpertId?: string
  agentKey?: string
  conversationId?: string
  threadId?: string
  executionId?: string
  rootExecutionId?: string
  taskId?: string
  toolCallId?: string
  toolName: string
}

export interface EvidenceReference {
  sourceDocumentId?: string
  knowledgebaseId?: string
  knowledgeDocumentId?: string
  chunkId?: string
  sourceBlockIds?: string[]
  snapshotRevision?: string
  textHash?: string
  sourceType: EvidenceSourceType
  page?: number
  evidenceText: string
  locator?: JsonObject
  recognitionConfidence?: number
  /** Immutable platform execution locator injected by middleware, never accepted from model input. */
  agentContext?: EvidenceAgentContext
}

export interface RequirementFact {
  id?: string
  requirementKey: string
  productLineKey?: string
  category: string
  rawValue: JsonValue
  normalizedValue: JsonValue
  unit?: string
  status: RequirementStatus
  riskLevel: RiskLevel
  confidence?: number
  confidenceBand: ConfidenceBand
  evidence: EvidenceReference[]
}

export interface TechnicalBomLineFact {
  id?: string
  lineKey: string
  parentLineKey?: string
  level: number
  componentRole?: string
  materialNo?: string
  materialName?: string
  materialReferenceStatus: 'formal' | 'placeholder'
  quantity: number
  unit: string
  status: 'active' | 'excluded' | 'replaced' | 'deleted'
}

export interface MaterialRequestFact {
  id?: string
  placeholderKey: string
  status: 'draft' | 'submitted' | 'approved' | 'coded' | 'rejected' | 'cancelled'
}

export interface ValidationIssue {
  code: string
  severity: 'warning' | 'error'
  target?: string
  message: string
}

export interface VersionBundle {
  inquiryRevision?: number
  inquirySourceCaseRevision?: number
  inquiryHandoffId?: string
  inquiryHandoffContentHash?: string
  requirementBaselineRevision?: number
  sourceSnapshotRevision?: string
  ontologyRevision?: string
  domainRuleRevision?: string
  pbomVersion?: string
  pbomSelectionPolicyVersion?: string
  featureBindingVersion?: string
  skillVersion?: string
  modelVersion?: string
  confidencePolicyVersion?: string
  technicalBomRevision?: number
  quotationRevision?: number
  masterDataContextRevision?: number
  superBomVersion?: string
  superBomContentHash?: string
  ontologyContentHash?: string
  caseFeatureSnapshotRevision?: number
  pbomSelectionRevision?: number
  pbomRootRevision?: number
  pbomContentHash?: string
  pbomMatchAlgorithmVersion?: string
}

export interface LifecycleBlocker {
  code: string
  stage: LifecycleStage
  message: string
  targetId?: string
}

export interface OperationReceipt {
  workspaceProjectId?: string
  aggregateType: string
  aggregateId: string
  caseId: string
  revision: number
  status: string
  stage: LifecycleStage
  changedIds?: string[]
  blockers?: LifecycleBlocker[]
  nextAction?: string
}
