import type {
  EvidenceReference,
  EvidenceSourceType,
  JsonObject,
  JsonValue,
  LifecycleCaseType,
  LifecycleScope,
  RequirementStatus,
  RiskLevel
} from '../../domain/types'
import type { PbomSelectionReasonCode } from '../../evolution/bom-evolution-event.service'

export interface CommandContext {
  scope: LifecycleScope
  idempotencyKey: string
}

export interface CreateLifecycleCaseCommand extends CommandContext {
  caseNo: string
  title: string
  customerCode?: string
  productFamily?: string
  caseType: LifecycleCaseType
  flowTemplateKey: string
}

export interface CaseMutationCommand extends CommandContext {
  caseId: string
  expectedRevision: number
  changeSummary: string
}

/**
 * A child-record upsert is idempotent on its own stable business key and does
 * not participate in the lifecycle Case optimistic-lock boundary.
 */
export interface CaseUpsertCommand extends CommandContext {
  caseId: string
  changeSummary: string
}

export interface RegisterSourceItem {
  sourceType: EvidenceSourceType
  name: string
  contentHash?: string
  knowledgebaseId: string
  knowledgeDocumentId: string
  platformStatus?: string
  processingProgress?: number
  processMessage?: string
  processorType?: string
  snapshotRevision?: string
  chunkCount?: number
  recognitionProvider?: string
  recognitionConfidence?: number
  folderId?: string
  folderPathSnapshot?: string
}

export interface RegisterSourceCommand extends CaseMutationCommand, RegisterSourceItem {}

export interface RegisterSourcesCommand extends CaseMutationCommand {
  sources: RegisterSourceItem[]
}

export interface SyncSourceCommand extends CaseMutationCommand {
  sourceDocumentId: string
  knowledgebaseId: string
  knowledgeDocumentId: string
  name: string
  contentHash?: string
  platformStatus?: string
  processingProgress?: number
  processMessage?: string
  processorType?: string
  snapshotRevision?: string
  chunkCount?: number
  recognitionProvider?: string
}

export interface StartBaselineCommand extends CaseMutationCommand {}

export interface BindCaseMasterDataContextCommand extends CaseMutationCommand {
  superBomVersionId?: string
}

export interface ReassignCaseMasterDataContextCommand extends CaseMutationCommand {
  superBomVersionId: string
}

export interface UpsertRequirementCommand extends CaseUpsertCommand {
  baselineId: string
  requirementKey: string
  scopeId?: string
  productLineKey?: string
  category: string
  rawValue: JsonValue
  normalizedValue: JsonValue
  unit?: string
  status: RequirementStatus
  riskLevel: RiskLevel
  confidence?: number
  evidence: EvidenceReference[]
}

export interface UpdateRequirementValueCommand extends CaseMutationCommand {
  requirementId: string
  normalizedValue: JsonValue
  comment: string
}

export interface CreateTechnicalBomCommand extends CaseMutationCommand {
  baselineId: string
  configurationProjectionId: string
}

export interface GenerateConfigurationProjectionCommand extends CaseMutationCommand {}

export interface ReviewConfigurationDifferenceCommand extends CaseMutationCommand {
  projectionId: string
  differenceId: string
  decision: 'accepted' | 'modified' | 'ignored' | 'conflict'
  resolution?: JsonObject
  comment: string
  decisionSource?: 'human' | 'agent'
}

export interface ConfirmConfigurationProjectionCommand extends CaseMutationCommand {
  projectionId: string
}

export interface RunPbomMatchCommand extends CaseMutationCommand {
  manualFilters?: JsonObject
  developmentOverride?: boolean
  selectionPolicy?: 'manual' | 'auto_best_eligible'
}

export interface SelectPbomCandidateCommand extends CaseMutationCommand {
  matchRunId: string
  candidateId: string
  justification: string
  reasonCode: PbomSelectionReasonCode
}

export interface UpsertBomLineCommand extends CaseMutationCommand {
  technicalBomId: string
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
  featureSnapshot?: JsonObject
}

export interface CreateMaterialRequestCommand extends CaseMutationCommand {
  technicalBomId: string
  placeholderKey: string
  proposedName: string
  characteristics: JsonObject
}

export interface SubmitMaterialRequestCommand extends CaseMutationCommand {
  materialRequestId: string
  externalRequestId?: string
}

export interface ResolveMaterialRequestCommand extends CaseMutationCommand {
  materialRequestId: string
  materialNo: string
  materialName?: string
  resolutionMode: 'reuse' | 'new_code'
}

export interface CancelMaterialRequestCommand extends CaseMutationCommand {
  materialRequestId: string
  reason: string
}

/** Development-only end-to-end simulation of the material-master approval flow. */
export interface SimulateApproveAllMaterialRequestsCommand extends CaseMutationCommand {
  technicalBomId: string
  developmentOverride: true
}

export interface CreateQuotationCommand extends CaseMutationCommand {
  technicalBomId: string
  currency: string
  totalAmount?: string
  pricingSnapshot: JsonObject
}

export interface PrepareContractCommand extends CaseMutationCommand {
  quotationId: string
  contractSnapshot: JsonObject
}

/** Persists the current ready contract package without advancing the Case revision. */
export interface UpdateContractDraftCommand extends CaseUpsertCommand {
  contractId: string
  contractSnapshot: JsonObject
}

export interface PrepareProductionCommand extends CaseMutationCommand {
  contractId: string
  technicalBomId: string
  releaseSnapshot: JsonObject
}

/** Persists the current ready production release without advancing the Case revision. */
export interface UpdateProductionDraftCommand extends CaseUpsertCommand {
  productionReleaseId: string
  releaseSnapshot: JsonObject
}
