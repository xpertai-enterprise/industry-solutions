import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'
import type {
  DrawingCharacteristicStatus,
  DrawingEvidenceLocator,
  DrawingNormalizedValue,
  DrawingRunStatus
} from '../drawing-material/drawing-material.types'

export interface QuickQuotationScope {
  tenantId?: string
  organizationId?: string
  userId?: string
}

export type SuperBomVersionStatus = 'draft' | 'published' | 'retired'
export type SuperBomFeatureValueType = 'string' | 'number' | 'boolean' | 'enum' | 'multi_enum'
export type QuickQuoteFeatureMatchMode = 'exact' | 'set_contains' | 'numeric_range' | 'semantic'
export type QuickQuoteFeatureMissingPolicy = 'block' | 'warn' | 'ignore'
export type QuickQuoteFeatureSourceKind = 'drawing_characteristic' | 'document_attribute' | 'excel_attribute'
export type QuickQuoteFeatureConfirmationPolicy = 'manual' | 'trusted_source'
export type SuperBomNodeType = 'assembly' | 'material' | 'operation'
export type SuperBomRuleAction = 'include' | 'exclude' | 'replace' | 'derive'
export type QuickQuotationProjectStatus =
  | 'draft'
  | 'configuring'
  | 'pbom_review'
  | 'technical_review'
  | 'technical_locked'
  | 'costing'
  | 'priced'
  | 'closed'

export type ConfigurationFactSourceType =
  | 'manual'
  | 'project_copy'
  | 'drawing'
  | 'image'
  | 'technical_agreement'
  | 'excel'
  | 'default_rule'
  | 'derived_rule'

export type ConfigurationFactStatus = 'candidate' | 'confirmed' | 'rejected' | 'conflict'
export type ConfigurationFactReviewDecision = 'accept' | 'reject' | 'override'
export type QuickQuotationSourceDocumentType = 'drawing' | 'technical_agreement' | 'excel' | 'image' | 'other'
export type QuickQuotationSourceDocumentStatus = 'linked' | 'processing' | 'ready' | 'failed'
export type TechnicalBomRevisionStatus = 'draft' | 'validated' | 'locked' | 'superseded'
export type TechnicalBomLineStatus = 'active' | 'excluded' | 'replaced' | 'deleted'
export type TechnicalBomProjectionStatus = 'matched' | 'ancestor' | 'unmapped'
export type TechnicalBomChangeAction = 'add' | 'update' | 'delete' | 'replace' | 'regenerate' | 'lock'
export type QuickCostingRevisionStatus = 'draft' | 'validated' | 'locked' | 'superseded'
export type QuickQuotationRevisionStatus = 'draft' | 'priced' | 'locked' | 'superseded'

export type QuickQuotationScalar = string | number | boolean | null
export type QuickQuotationFactValue = QuickQuotationScalar | string[]

export interface QuickQuoteFeatureMatchPolicy {
  mode: QuickQuoteFeatureMatchMode
  requiredForMatch: boolean
  weight: number
  missingPolicy: QuickQuoteFeatureMissingPolicy
}

export interface SuperBomRuleConditionLeaf {
  factKey: string
  operator: 'eq' | 'neq' | 'in' | 'not_in' | 'exists' | 'not_exists' | 'gte' | 'lte' | 'contains'
  value?: QuickQuotationFactValue
}

export interface SuperBomRuleConditionGroup {
  all?: SuperBomRuleCondition[]
  any?: SuperBomRuleCondition[]
  not?: SuperBomRuleCondition
}

export type SuperBomRuleCondition = SuperBomRuleConditionLeaf | SuperBomRuleConditionGroup

export interface SuperBomRuleActionPayload {
  replacementNodeKey?: string
  description?: string
  specification?: string
  quantity?: number
  unit?: string
  derivedFacts?: Array<{ key: string; value: QuickQuotationFactValue }>
}

export interface QuickQuotationEvidenceReference {
  documentId?: string
  runId?: string
  characteristicId?: string
  page?: number
  evidenceText?: string
  box?: { x: number; y: number; width: number; height: number }
}

export interface TechnicalContextEvidenceReference {
  observationId: string
  page: number
  locator: DrawingEvidenceLocator
  evidenceText: string
  confidence: number
}

export interface TechnicalContextCharacteristic {
  sourceDocumentId: string
  characteristicId: string
  attributeCode: string
  normalizedValue: DrawingNormalizedValue
  displayValue: string
  unit?: string
  status: Extract<DrawingCharacteristicStatus, 'validated' | 'confirmed'>
  confidence?: number
  origin: 'direct' | 'derived' | 'human'
  evidence: TechnicalContextEvidenceReference[]
}

export interface TechnicalBomComponentContextSnapshotV1 {
  schemaVersion: 1
  sources: Array<{
    sourceDocumentId: string
    drawingDocumentId: string
    extractionRunId: string
    categoryCode: string
    registryVersion: string
  }>
  components: Array<{
    sourceDocumentId: string
    componentPath: string
    occurrenceIndex?: number
    attributes: TechnicalContextCharacteristic[]
  }>
  supplementalAttributes: TechnicalContextCharacteristic[]
  excludedCounts: {
    unvalidated: number
    rejected: number
  }
}

export interface QuickQuotationSourceDocumentDto {
  id: string
  projectId: string
  type: QuickQuotationSourceDocumentType
  name: string
  drawingDocumentId?: string
  file?: WorkspacePortableFileReference
  understoodFileId?: string
  fileAssetId?: string
  extractionExecutionId?: string
  status: QuickQuotationSourceDocumentStatus
  errorCode?: string
  errorMessage?: string
  materialExtraction?: QuickQuotationMaterialExtractionSummary
  createdAt?: string
  updatedAt?: string
}

export interface QuickQuotationMaterialExtractionSummary {
  documentId: string
  runId: string
  status: DrawingRunStatus
  conversationId?: string
  threadId?: string
  executionId?: string
  categoryCode?: string
  registryVersion?: string
  observationCount: number
  characteristicCount: number
  issueCount: number
  confirmedCount: number
  startedAt?: string
  completedAt?: string
}

export interface SuperBomRuleTraceEntry {
  ruleId: string
  ruleCode: string
  action: SuperBomRuleAction
  targetNodeKey: string
  matched: boolean
  factKeys: string[]
  message?: string
}

export interface TechnicalBomValidationIssue {
  code:
    | 'missing_material_number'
    | 'invalid_quantity'
    | 'missing_parent'
    | 'unresolved_fact_conflict'
    | 'unpriced_material'
    | 'missing_required_role'
    | 'ambiguous_role_mapping'
    | 'unmapped_pbom_node'
  severity: 'warning' | 'error'
  lineId?: string
  factKey?: string
  message: string
}

export interface QuickCostingAssumptions {
  currency: string
  taxRate: number
  scrapRate: number
  laborCost: number
  depreciationCost: number
  energyCost: number
  otherManufacturingCost: number
  salesCost: number
  targetGrossMarginRate?: number
  copperPrice?: number
  steelPrice?: number
  aluminumPrice?: number
  materialPriceLocked?: boolean
}

export interface QuickCostingSummary {
  materialCost: number
  scrapCost: number
  manufacturingCost: number
  salesCost: number
  subtotal: number
  taxAmount: number
  total: number
  grossMarginAmount: number
  grossMarginRate: number
  unpricedLineCount: number
  estimatedPendingLineCount?: number
  estimatedConfirmedLineCount?: number
}

export interface SuperBomFamilyDto {
  id: string
  code: string
  name: string
  description?: string
  status: 'active' | 'inactive'
  activeVersionId?: string
  createdAt?: string
  updatedAt?: string
}

export interface SuperBomVersionDto {
  id: string
  familyId: string
  version: string
  status: SuperBomVersionStatus
  revision: number
  changeSummary?: string
  publishedAt?: string
  createdAt?: string
  updatedAt?: string
}

export interface SuperBomVersionLibraryDto extends SuperBomVersionDto {
  featureCount: number
  bindingCount: number
  nodeCount: number
  ruleCount: number
  quotationProjectCount: number
}

export interface SuperBomFamilyLibraryDto extends SuperBomFamilyDto {
  versions: SuperBomVersionLibraryDto[]
  quotationProjectCount: number
}

export interface SuperBomFeatureDefinitionDto {
  id: string
  versionId: string
  key: string
  name: string
  description?: string
  valueType: SuperBomFeatureValueType
  required: boolean
  matchPolicy: QuickQuoteFeatureMatchPolicy
  position: number
  options: SuperBomFeatureOptionDto[]
}

export interface SuperBomFeatureSourceBindingDto {
  id: string
  versionId: string
  featureKey: string
  sourceKind: QuickQuoteFeatureSourceKind
  sourceCategoryCode?: string
  sourceAttributeCode: string
  priority: number
  confirmationPolicy: QuickQuoteFeatureConfirmationPolicy
  active: boolean
}

export interface SuperBomFeatureOptionDto {
  id: string
  featureId: string
  code: string
  label: string
  value: QuickQuotationFactValue
  position: number
  active: boolean
}

export interface SuperBomNodeDto {
  id: string
  versionId: string
  nodeKey: string
  parentNodeKey?: string
  nodeType: SuperBomNodeType
  description: string
  specification?: string
  quantity: number
  unit: string
  baseIncluded: boolean
  position: number
  metadata?: Record<string, string | number | boolean | null>
}

export interface SuperBomRuleDto {
  id: string
  versionId: string
  code: string
  name: string
  priority: number
  targetNodeKey: string
  action: SuperBomRuleAction
  condition: SuperBomRuleCondition
  payload?: SuperBomRuleActionPayload
  active: boolean
  explanation?: string
}

export interface QuickQuotationProjectDto {
  id: string
  projectNo: string
  name: string
  customerName?: string
  copiedFromProjectId?: string
  familyId: string
  superBomVersionId: string
  status: QuickQuotationProjectStatus
  quantity: number
  revision: number
  currentPbomMatchRunId?: string
  currentPbomMatchId?: string
  selectedPbomRootId?: string
  selectedPbomCandidateKey?: string
  currentTechnicalRevisionId?: string
  currentCostingRevisionId?: string
  currentQuotationRevisionId?: string
  createdAt?: string
  updatedAt?: string
}

export interface ConfigurationFactDto {
  id: string
  projectId: string
  key: string
  value: QuickQuotationFactValue
  sourceType: ConfigurationFactSourceType
  status: ConfigurationFactStatus
  confidence?: number
  evidence?: QuickQuotationEvidenceReference
  sourceReference?: string
  revision: number
  reviewedById?: string
  reviewedAt?: string
  createdAt?: string
  updatedAt?: string
}

export interface TechnicalBomLineDto {
  id: string
  revisionId: string
  lineKey: string
  parentLineKey?: string
  sourceNodeKey?: string
  sourceRoleKey?: string
  projectionStatus?: TechnicalBomProjectionStatus
  projectionEvidence: string[]
  nodeType: SuperBomNodeType
  materialNo?: string
  description: string
  specification?: string
  quantity: number
  unit: string
  position: number
  level: number
  status: TechnicalBomLineStatus
  sourceType: 'pbom' | 'drawing' | 'manual'
  sourceReferences: string[]
  ruleTrace: SuperBomRuleTraceEntry[]
  revision: number
}

export interface TechnicalBomRevisionDto {
  id: string
  projectId: string
  revisionNo: number
  status: TechnicalBomRevisionStatus
  sourceSuperBomVersionId: string
  sourcePbomRootId: string
  sourcePbomMatchRunId: string
  sourcePbomMatchId: string
  sourcePbomCandidateKey: string
  structureSnapshot: SuperBomStructureIntentDto
  factSnapshot: Array<{ key: string; value: QuickQuotationFactValue; sourceType: ConfigurationFactSourceType }>
  componentContextSnapshot: TechnicalBomComponentContextSnapshotV1
  validationIssues: TechnicalBomValidationIssue[]
  lineCount: number
  lockedAt?: string
  createdAt?: string
  updatedAt?: string
  lines?: TechnicalBomLineDto[]
}

export interface SuperBomStructureIntentNodeDto {
  nodeKey: string
  parentNodeKey?: string
  nodeType: SuperBomNodeType
  description: string
  specification?: string
  quantity: number
  unit: string
  level: number
  sourceReferences: string[]
  ruleTrace: SuperBomRuleTraceEntry[]
}

/**
 * A Super BOM resolves configuration into a structure intent only. Actual
 * material numbers are selected from the customer-owned Standard PBOM library.
 */
export interface SuperBomStructureIntentDto {
  superBomVersionId: string
  nodes: SuperBomStructureIntentNodeDto[]
  derivedFacts: Array<{ key: string; value: QuickQuotationFactValue; ruleId: string }>
}

export interface QuickQuotePbomCandidateDto {
  rank: number
  candidateKey: string
  localRootId?: string
  detailAvailable: boolean
  itemNumber?: string
  name?: string
  chineseDescription?: string
  version?: string
  productCode?: string
  score: number
  confidence: number
  decision: string
  differenceCount: number
  eligible: boolean
  disqualificationReasons: string[]
  featureDifferences: Array<{
    featureKey: string
    targetValue?: string
    pbomValue?: string
    status: string
    requiredForMatch: boolean
  }>
  roleCoverage: {
    required: number
    matched: number
    missingRoleKeys: string[]
  }
}

export interface QuickQuotePbomMatchDto {
  runId: string
  matchId: string
  status: 'pending' | 'selected'
  selectedRootId?: string
  selectedCandidateKey?: string
  warnings: string[]
  candidates: QuickQuotePbomCandidateDto[]
}

export interface QuickCostingLineDto {
  id: string
  costingRevisionId: string
  technicalBomLineId: string
  materialNo?: string
  description: string
  quantity: number
  unit: string
  unitPrice?: number
  priceListId?: string
  priceEntryId?: string
  canonicalMaterialId?: string
  matchDecisionId?: string
  matchedReferenceMaterialId?: string
  priceConditionId?: string
  matchRelationType?: string
  matchScore?: number
  matchConfidence?: number
  sourceUnitPrice?: number
  adjustmentRate?: number
  pricingEvidence?: import('../material-ontology/contracts').PricingEvidence
  materialCost: number
  scrapCost: number
  totalCost: number
  pricingStatus: import('../material-ontology/contracts').PricingStatus
}

export interface QuickCostingPreviewLineDto {
  technicalBomLineId: string
  materialNo?: string
  description: string
  quantity: number
  unit: string
  matchedUnitPrice?: number
  effectiveUnitPrice?: number
  priceListId?: string
  priceListName?: string
  priceSourceType?: string
  effectiveFrom?: string
  effectiveTo?: string
  canonicalMaterialId?: string
  matchDecisionId?: string
  matchedReferenceMaterialId?: string
  priceConditionId?: string
  matchRelationType?: string
  matchScore?: number
  matchConfidence?: number
  sourceUnitPrice?: number
  adjustmentRate?: number
  pricingEvidence?: import('../material-ontology/contracts').PricingEvidence
  pricingStatus: import('../material-ontology/contracts').PricingStatus
}

export interface QuickCostingPreviewDto {
  projectId: string
  technicalBomRevisionId: string
  assumptions: QuickCostingAssumptions
  summary: QuickCostingSummary
  lines: QuickCostingPreviewLineDto[]
}

export interface QuickCostingRevisionDto {
  id: string
  projectId: string
  technicalBomRevisionId: string
  revisionNo: number
  status: QuickCostingRevisionStatus
  assumptions: QuickCostingAssumptions
  summary: QuickCostingSummary
  lockedAt?: string
  createdAt?: string
  updatedAt?: string
  lines?: QuickCostingLineDto[]
}

export interface QuickQuotationRevisionDto {
  id: string
  projectId: string
  costingRevisionId: string
  quotationNo: string
  revisionNo: number
  status: QuickQuotationRevisionStatus
  customerName?: string
  validUntil?: string
  currency: string
  amount: number
  taxAmount: number
  total: number
  grossMarginRate: number
  lockedAt?: string
  createdAt?: string
  updatedAt?: string
}

export interface QuickQuotationProjectDetailDto extends QuickQuotationProjectDto {
  family?: SuperBomFamilyDto
  version?: SuperBomVersionDto
  features: SuperBomFeatureDefinitionDto[]
  featureBindings: SuperBomFeatureSourceBindingDto[]
  facts: ConfigurationFactDto[]
  sources: QuickQuotationSourceDocumentDto[]
  pbomMatch?: QuickQuotePbomMatchDto
  technicalBom?: TechnicalBomRevisionDto
  costing?: QuickCostingRevisionDto
  quotation?: QuickQuotationRevisionDto
}
