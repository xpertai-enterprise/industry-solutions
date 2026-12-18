export type BomWorkOrderStatus = 'parsed' | 'reviewing' | 'approved' | 'committed' | 'failed'
export type BomChangeOperationType = 'add' | 'modify' | 'delete'
export type BomChangeReviewStatus = 'pending' | 'confirmed' | 'modified' | 'rejected'
export type BomMatchRetrievalProvider = 'internal' | 'knowledgebase' | 'ontology' | 'dual' | 'multi'
export type BomRecallProviderName = 'internal' | 'knowledgebase' | 'ontology'
export type BomKnowledgebaseRetrievalMode = 'vector' | 'graph' | 'hybrid'
export type BomMatchDecision = 'auto_recommended' | 'needs_review' | 'no_recommendation'
export type BomMatchReviewStatus = 'pending' | 'accepted' | 'changed' | 'rejected'
export type BomMatchAgentReviewStatus = 'requested' | 'dispatched' | 'completed' | 'failed'
export type BomMatchAgentReviewDecision =
  | 'agree_with_algorithm'
  | 'override_algorithm'
  | 'no_recommendation'
  | 'needs_human_review'
export type BomComponentDifferenceStatus = '沿用' | '替换' | '新增' | '删除候选' | '数量调整' | '需确认' | '无法判断'
export type BomContractSourceDocumentRole = 'contract' | 'technical_agreement' | 'drawing' | 'other'
export type BomContractTechnicalDifferenceType =
  | 'value_conflict'
  | 'missing_in_remark'
  | 'missing_in_agreement'
  | 'scope_ambiguous'
  | 'source_uncertain'
export type BomContractTechnicalDifferenceStatus = 'pending' | 'confirmed' | 'ignored' | 'needs_correction'
export type BomContractTechnicalDifferenceSeverity = 'info' | 'warning' | 'error'
export type BomContractReparseJobStatus = 'queued' | 'running' | 'succeeded' | 'failed'
export type BomContractReparseDispatchMode = 'backend' | 'chatkit'
export type BomContractDocumentStatus = 'parsing' | 'parsed' | 'failed'
export type BomContractReferenceBindingMode = 'uploaded_sources' | 'reference_package' | 'auto_matched' | 'none'
export type BomContractReferenceBindingStatus = 'resolved' | 'unresolved' | 'ambiguous' | 'missing'
export type BomMaterialAiProfileStatus = 'requested' | 'dispatched' | 'completed' | 'failed'
export type BomProductProfileStatus = 'pending' | 'confirmed' | 'active' | 'archived' | 'failed'
export type BomProductProfileAttributeStatus = 'pending' | 'confirmed' | 'missing' | 'derived'
export type BomProductProfileTextField =
  | 'basicProfileText'
  | 'relationProfileText'
  | 'tableProfileText'
export type BomReferencePackageStatus = 'draft' | 'ingesting' | 'reviewing' | 'active' | 'archived' | 'failed'
export type BomReferenceSourceDocumentRole =
  | 'contract'
  | 'purchase_order'
  | 'production_order'
  | 'technical_spec'
  | 'datasheet'
  | 'drawing'
  | 'inspection'
  | 'certificate'
  | 'other'
export type BomReferenceSourceDocumentParseStatus =
  | 'not_linked'
  | 'pending'
  | 'processing'
  | 'parsed'
  | 'failed'
  | 'cancelled'
  | 'missing'
export type BomReferenceRequirementStatus = 'pending' | 'confirmed' | 'active' | 'discarded'
export type BomReferenceRequirementPriority = 'low' | 'normal' | 'high' | 'critical'
export type BomContractReferenceComparisonStatus =
  | 'satisfied'
  | 'conflict'
  | 'missing'
  | 'needs_review'
  | 'not_applicable'
export type BomContractReferenceComparisonReviewStatus = 'pending' | 'confirmed' | 'ignored' | 'needs_correction'
export type BomGeneratedPbomStatus = 'generated'
export type BomTechnicalNoticeStatus = 'parsing' | 'parsed' | 'reviewing' | 'confirmed' | 'failed'
export type BomTechnicalNoticeLineOperation = 'replace' | 'delete' | 'add'
export type BomTechnicalNoticeLineReviewStatus = 'pending' | 'confirmed' | 'modified' | 'rejected'
export type BomTechnicalNoticeMaterialMatchStatus = 'unmatched' | 'matched' | 'ambiguous' | 'not_required'
export type BomMaterialMasterStatus = 'active' | 'inactive'
export type BomMaterialMasterMergeRelationType = 'self' | 'merged'
export type BomMaterialMasterMergeStatus = 'active' | 'removed'
export type BomMaterialMasterAiSimilarityReviewStatus = 'requested' | 'dispatched' | 'completed' | 'failed'
export type BomMaterialMasterSimilarityRecommendationType =
  | 'same_material'
  | 'possible_same_material'
  | 'not_same_material'
  | 'uncertain'
export type BomMaterialMasterMergeEventType =
  | 'confirm_merge'
  | 'unmerge'
  | 'update_standard_material'
export type BomMaterialMasterStandardResolutionMethod =
  | 'material_master_merge_mapping'
  | 'self_standard'
  | 'none'

export interface BomSourceHighlight {
  text: string
  tokens?: string[]
  level?: 'info' | 'change' | 'warning'
}

export interface BomTechnicalNoticeInput {
  noticeId?: string
  noticeNo?: string
  workOrderNo?: string
  projectNo?: string
  contractNo?: string
  customerName?: string
  productModel?: string
  productSpec?: string
  quantity?: string
  originalBomCode?: string
  originalBomVersion?: string
  originalBomItemId?: string
  noticeDate?: string
  sourceFileName?: string
  sourceFileHash?: string
  documentText?: string
  documentSummary?: string
  technicalRequirementsText?: string
  status?: BomTechnicalNoticeStatus
  parseConfidence?: number
  modelName?: string
  modelRationale?: string
  errorMessage?: string
}

export interface UpsertBomTechnicalNoticeInput extends BomTechnicalNoticeInput {
  replaceExistingLines?: boolean
}

export interface BomTechnicalNoticeChangeLineInput {
  lineId?: string
  noticeId?: string
  noticeNo?: string
  workOrderNo?: string
  lineNo?: string | number
  operationType: BomTechnicalNoticeLineOperation
  bomSection?: string
  componentContext?: string
  originalMaterialNo?: string
  originalMaterialName?: string
  targetMaterialNo?: string
  targetMaterialName?: string
  targetMaterialSpec?: string
  quantity?: string
  unit?: string
  evidenceText?: string
  confidence?: number
  aiJudgement?: string
  reviewSuggestion?: string
}

export interface FinalizeBomTechnicalNoticeInput {
  noticeId?: string
  noticeNo?: string
  workOrderNo?: string
  status?: BomTechnicalNoticeStatus
  parseConfidence?: number
  modelName?: string
  modelRationale?: string
}

export interface MatchBomTechnicalNoticeMaterialsInput {
  noticeId?: string
  noticeNo?: string
  workOrderNo?: string
  lineIds?: string[]
  topK?: number
  retrievalProvider?: Exclude<BomMatchRetrievalProvider, 'ontology'>
  knowledgebaseIds?: string[]
  retrievalMode?: BomKnowledgebaseRetrievalMode
  scoreThreshold?: number
}

export interface SaveBomTechnicalNoticeLineReviewInput {
  lineId: string
  reviewStatus: BomTechnicalNoticeLineReviewStatus
  reviewComment?: string
  finalOriginalMaterialNo?: string
  finalOriginalMaterialName?: string
  finalTargetMaterialNo?: string
  finalTargetMaterialName?: string
  finalQuantity?: string
  finalUnit?: string
  matchedMaterialMasterId?: string
}

export interface ReportBomTechnicalNoticeFailureInput {
  noticeId?: string
  noticeNo?: string
  workOrderNo?: string
  sourceFileName?: string
  sourceFileHash?: string
  errorMessage: string
  modelName?: string
  modelRationale?: string
}

export interface BomMaterialMasterInput {
  materialId?: string
  materialNo?: string
  materialName?: string
  specification?: string
  category?: string
  unit?: string
  status?: BomMaterialMasterStatus
  isStandard?: boolean
  aliases?: string[]
  keywords?: string[]
  characteristics?: BomMaterialCharacteristic[]
  description?: string
  sourceNote?: string
}

export interface SearchBomMaterialMasterInput {
  query?: string
  materialNo?: string
  materialName?: string
  status?: BomMaterialMasterStatus
  standardOnly?: boolean
  limit?: number
}

export interface FindSimilarBomMaterialMastersInput {
  materialMasterId?: string
  materialNo?: string
  query?: string
  topK?: number
  clientMessageId?: string
}

export interface BomMaterialMasterSimilarityRecommendationCandidate {
  materialMasterId?: string
  materialNo?: string
  materialName?: string
  confidence: number
  reason: string
  recommendationType: BomMaterialMasterSimilarityRecommendationType
  rank?: number
  score?: number
}

export interface BomMaterialMasterAiSimilarityReview {
  status: BomMaterialMasterAiSimilarityReviewStatus
  clientMessageId: string
  sourceMaterialMasterId?: string
  sourceMaterialNo?: string
  recommendedCandidates?: BomMaterialMasterSimilarityRecommendationCandidate[]
  rejectedCandidates?: BomMaterialMasterSimilarityRecommendationCandidate[]
  summary?: string
  openQuestions?: string[]
  requestedAt?: string
  dispatchedAt?: string
  completedAt?: string
  failedAt?: string
  errorMessage?: string
}

export interface SubmitBomMaterialMasterSimilarityRecommendationInput {
  clientMessageId: string
  sourceMaterialMasterId?: string
  sourceMaterialNo?: string
  recommendedCandidates: BomMaterialMasterSimilarityRecommendationCandidate[]
  rejectedCandidates?: BomMaterialMasterSimilarityRecommendationCandidate[]
  summary?: string
  openQuestions?: string[]
}

export interface GetBomMaterialMasterSimilarityReviewInput {
  materialMasterId?: string
  materialNo?: string
  clientMessageId?: string
}

export interface MarkBomMaterialMasterSimilarityDispatchedInput {
  materialMasterId?: string
  materialNo?: string
  clientMessageId: string
  conversationId?: string
  threadId?: string
}

export interface MarkBomMaterialMasterSimilarityFailedInput {
  materialMasterId?: string
  materialNo?: string
  clientMessageId: string
  errorMessage?: string
}

export interface BomMaterialCharacteristic {
  key: string
  label?: string
  value: string
  unit?: string
  category?: string
  source?: string
}

export interface BomMaterialMasterProfilePatch {
  materialName?: string
  specification?: string
  category?: string
  unit?: string
  aliases?: string[]
  keywords?: string[]
  characteristics?: BomMaterialCharacteristic[]
  description?: string
  sourceNote?: string
}

export interface BomMaterialMasterMergeSource {
  technicalNoticeLineId?: string
  contractMatchId?: string
  candidateKey?: string
  reviewComment?: string
}

export interface ConfirmBomMaterialMasterMergeInput {
  standardMaterialMasterId?: string
  standardMaterialNo?: string
  mergeMaterialMasterIds?: string[]
  mergeMaterialNos?: string[]
  profilePatch?: BomMaterialMasterProfilePatch
  source?: BomMaterialMasterMergeSource
  reviewComment?: string
}

export interface UnmergeBomMaterialMasterInput {
  mappingId?: string
  materialMasterId?: string
  materialNo?: string
  reviewComment?: string
}

export interface GetBomMaterialMasterMergeGroupInput {
  standardMaterialMasterId?: string
  standardMaterialNo?: string
  materialMasterId?: string
  materialNo?: string
}

export interface ResolveBomMaterialMasterStandardInput {
  materialMasterId?: string
  materialNo?: string
}

export interface BomMaterialMasterMergeEventPayload {
  eventType: BomMaterialMasterMergeEventType
  standardMaterialMasterId?: string
  materialMasterIds?: string[]
  materialNos?: string[]
  removedMappingId?: string
  profilePatch?: BomMaterialMasterProfilePatch
  source?: BomMaterialMasterMergeSource
  reviewComment?: string
}

export interface BomMaterialMasterStandardResolution {
  materialMasterId?: string
  materialNo?: string
  standardMaterialMasterId?: string
  standardMaterialNo?: string
  mappingId?: string
  relationType?: BomMaterialMasterMergeRelationType
  method: BomMaterialMasterStandardResolutionMethod
}

export interface SearchImportedBomRootsInput {
  bomItemId?: string
  originalBomCode?: string
  originalBomVersion?: string
  workOrderNo?: string
  productModel?: string
  sourceFileName?: string
  sourceFileHash?: string
  query?: string
  limit?: number
}

export interface BindTechnicalNoticeOriginalBomInput {
  noticeId: string
  originalBomItemId: string
  originalBomCode?: string
  originalBomVersion?: string
}

export interface ImportedBomRootSearchResult {
  bomItemId: string
  itemNumber?: string
  code?: string
  productCode?: string
  name?: string
  chineseDescription?: string
  version?: string
  sourceFileName?: string
  sourceFileHash?: string
  worksheetName?: string
  importedAt?: Date
  updatedAt?: Date
  workOrderId?: string
  matchScore?: number
  matchReason?: string
}

export interface BomTechnicalNoticeMaterialMatchCandidate {
  rank: number
  candidateKey: string
  provider?: BomRecallProviderName
  providers?: BomRecallProviderName[]
  materialMasterId: string
  materialNo?: string
  materialName?: string
  specification?: string
  category?: string
  unit?: string
  standardMaterialMasterId?: string
  standardMaterialNo?: string
  standardMaterialName?: string
  sourceMaterialMasterId?: string
  sourceMaterialNo?: string
  sourceMaterialName?: string
  mergeRelationType?: BomMaterialMasterMergeRelationType
  standardResolutionMethod?: BomMaterialMasterStandardResolutionMethod
  confidence: number
  score: number
  reason?: string
  evidence: BomMatchEvidence[]
  retrievalScores?: Partial<Record<BomRecallProviderName, number>>
  scoreBreakdown?: BomCandidateScoreBreakdown
  scoreAnalysis?: BomMatchScoreAnalysis
}

export type BomTechnicalNoticeMaterialMatchTrace = Omit<BomMatchTrace, 'productQuery' | 'lineNo'> & {
  noticeId: string
  lineId: string
  lineNo: string
  targetQuery?: string
}

export interface ReindexBomMaterialMastersToKnowledgebaseInput {
  knowledgebaseIds?: string[]
}

export interface BomMaterialMasterKnowledgebaseIndexResult {
  knowledgebaseId: string
  indexedMaterialCount: number
  chunkCount: number
  createdCount: number
  skippedCount: number
  deletedChunkCount?: number
  warnings: string[]
}

export interface BomWorkOrderInput {
  workOrderNo: string
  motorModel?: string
  ratedPower?: string
  explosionProofMark?: string
  wiringMode?: string
  bearingBrand?: string
  noticeDate?: string
  documentName?: string
  documentHash?: string
  documentText?: string
  sourceHighlights?: BomSourceHighlight[]
  status?: BomWorkOrderStatus
  parseConfidence?: number
  modelName?: string
  modelRationale?: string
  errorMessage?: string
}

export interface BomChangeDetailInput {
  bomSection: string
  operationType: BomChangeOperationType
  beforeCode?: string
  afterCode?: string
  quantity?: string
  unit?: string
  confidence?: number
  evidenceText?: string
  aiJudgement?: string
  reviewSuggestion?: string
}

export interface SaveParsedBomWorkOrderInput {
  workOrder: BomWorkOrderInput
  changes: BomChangeDetailInput[]
  replaceExistingDetails?: boolean
}

export interface BomDocumentScope {
  tenantId: string
  organizationId?: string | null
  userId?: string | null
  assistantId?: string | null
  conversationId?: string | null
}

export interface BomReviewStats {
  total: number
  pending: number
  confirmed: number
  modified: number
  rejected: number
}

export interface BomReviewWarning {
  level: 'warning' | 'error' | 'info'
  message: string
  changeId?: string
}

export interface BomContractInfo {
  contractNo?: string
  seller?: string
  buyer?: string
  projectName?: string
  endCustomer?: string
  signedLocation?: string
  signedDate?: string
  documentName?: string
  documentHash?: string
  documentText?: string
  sourceDocuments?: BomContractSourceDocument[]
  referencePackageId?: string
  referencePackageCode?: string
  referencePackageVersion?: string
  referencePackageName?: string
  referenceBindingMode?: BomContractReferenceBindingMode
  referenceBindingStatus?: BomContractReferenceBindingStatus
  referenceBindingReason?: string
}

export interface BomContractSourceDocument {
  role: BomContractSourceDocumentRole
  name?: string
  hash?: string
  pages?: string | number
  textDigest?: string
  fileId?: string
  fileAssetId?: string
  storageFileId?: string
  url?: string
  fileUrl?: string
  previewUrl?: string
  mimeType?: string
  size?: number
}

export interface SaveParsedBomContractInput {
  contract: BomContractInfo & {
    contractNo: string
  }
  products: BomContractProductLine[]
  technicalDifferences?: BomContractTechnicalDifference[]
  parseConfidence?: number
  modelName?: string
  modelRationale?: string
  status?: BomContractDocumentStatus
  errorMessage?: string
  replaceContractId?: string
  reparseJobId?: string
}

export interface UpsertParsedBomContractInput {
  contract: BomContractInfo & {
    contractNo: string
  }
  replaceContractId?: string
  referencePackageId?: string
  referencePackageCode?: string
  referencePackageVersion?: string
  referenceBindingMode?: BomContractReferenceBindingMode
  forceReferencePackage?: boolean
}

export interface UpsertBomContractProductLineInput {
  contractId?: string
  contractNo?: string
  product: BomContractProductLine
}

export interface FinalizeParsedBomContractInput {
  contractId?: string
  contractNo?: string
  reparseJobId?: string
  parseConfidence?: number
  modelName?: string
  modelRationale?: string
}

export interface BomContractProductLine {
  /** Structured matching skips legacy description heuristics and uses typed technicalAttributes only. */
  matchingMode?: 'legacy' | 'structured'
  lineNo?: string | number
  productName?: string
  model?: string
  frameSize?: string
  capacityKw?: string
  power?: string
  poles?: string
  voltage?: string
  frequency?: string
  insulationClass?: string
  explosionProofGrade?: string
  coolingMethod?: string
  environment?: string
  protectionGrade?: string
  mountingMode?: string
  rotationDirection?: string
  terminalBoxInletMode?: string
  terminalBoxPosition?: string
  quantity?: string
  deliveryDate?: string
  unitPrice?: string
  totalPrice?: string
  remark?: string
  technicalAgreement?: string
  protocolFeatures?: string[]
  technicalAttributes?: BomContractProductTechnicalAttribute[]
  technicalDifferences?: BomContractTechnicalDifference[]
  rawText?: string
}

export interface BomContractProductTechnicalAttribute {
  id?: string
  contractId?: string
  contractNo?: string
  lineNo?: string
  key: string
  label?: string
  value: string
  normalizedValue?: string
  category?: string
  sourceRole?: BomContractSourceDocumentRole
  sourceDocumentName?: string
  page?: string | number
  sourceLocation?: string
  evidenceText?: string
  confidence?: number
  appliesToLineNos?: Array<string | number>
  matchMode?: 'exact' | 'set_contains' | 'numeric_range' | 'semantic'
  requiredForMatch?: boolean
  matchWeight?: number
  missingPolicy?: 'block' | 'warn' | 'ignore'
}

export interface BomMaterialAiProfileFields {
  model?: string
  frameSize?: string
  powerKw?: string
  poles?: string
  voltage?: string
  frequency?: string
  insulationClass?: string
  explosionProofGrade?: string
  coolingMethod?: string
  environment?: string
  protectionGrade?: string
  mountingMode?: string
  rotationDirection?: string
  terminalBoxInletMode?: string
  terminalBoxPosition?: string
}

export interface BomProductProfileBasicAttribute {
  key: string
  label?: string
  value: string
  normalizedValue?: string
  unit?: string
  category?: string
  source?:
    | 'root_name'
    | 'root_description'
    | 'bom_row'
    | 'contract'
    | 'technical_agreement'
    | 'drawing'
    | 'agent'
    | string
  status?: BomProductProfileAttributeStatus
  description?: string
  evidenceText?: string
  confidence?: number
}

export interface BomProductProfileComponentRow {
  levelPath?: string
  parentNode?: string
  componentSystem?: string
  assemblyNode?: string
  materialRole?: string
  materialFeatures?: string
  sapCandidateMaterial?: string
  partDescription?: string
  sourceItemId?: string
  itemNumber?: string
  quantity?: string
  unit?: string
  evidenceText?: string
  confidence?: number
  roleKey?: string
  roleCardinality?: 'single' | 'repeatable'
}

export interface BomProductProfileComponentFact {
  componentSystem?: string
  assemblyNode?: string
  materialRole?: string
  key: string
  value: string
  normalizedValue?: string
  sourceItemId?: string
  itemNumber?: string
  evidenceText?: string
  confidence?: number
}

export interface BomMaterialAiProfile {
  status?: BomMaterialAiProfileStatus
  fields?: BomMaterialAiProfileFields
  protocolFeatures?: string[]
  technicalAttributes?: BomContractProductTechnicalAttribute[]
  basicAttributes?: BomProductProfileBasicAttribute[]
  componentRows?: BomProductProfileComponentRow[]
  componentFacts?: BomProductProfileComponentFact[]
  componentHierarchy?: Record<string, unknown>
  basicProfileText?: string
  relationProfileText?: string
  tableProfileText?: string
  summary?: string
  confidence?: number
  evidence?: string[]
  modelName?: string
  modelRationale?: string
  requestedAt?: Date | string
  dispatchedAt?: Date | string
  completedAt?: Date | string
  failedAt?: Date | string
  updatedAt?: Date | string
  clientMessageId?: string
  conversationId?: string
  threadId?: string
  errorMessage?: string
}

export interface UpdateImportedBomProfileInput {
  rootId: string
  productProfile: BomMaterialAiProfile
  writeMode?: 'replace' | 'merge'
  finalize?: boolean
}

export interface UpsertImportedBomProfileFieldInput {
  rootId: string
  field: keyof BomMaterialAiProfileFields
  value: string
}

export interface UpsertImportedBomProfileBasicAttributeInput {
  rootId: string
  attribute: BomProductProfileBasicAttribute
}

export interface UpsertImportedBomProfileComponentRowInput {
  rootId: string
  row: BomProductProfileComponentRow & {
    sourceItemId: string
    roleKey: string
  }
}

export interface UpsertImportedBomProfileComponentFactInput {
  rootId: string
  fact: BomProductProfileComponentFact
}

export interface UpsertManualBomProductProfileInput {
  profileId?: string
  profileKey?: string
  title?: string
  rootId?: string
  itemNumber?: string
  version?: string
  productCode?: string
  basicProfileText?: string
  relationProfileText?: string
  tableProfileText?: string
  basicAttributes?: BomProductProfileBasicAttribute[]
  summary?: string
  status?: BomProductProfileStatus
  sourceNote?: string
}

export interface UpdateBomProductProfileTextFieldInput {
  profileId: string
  field: BomProductProfileTextField
  value: string
  summary?: string
  status?: BomProductProfileStatus
  sourceNote?: string
}

export interface GetBomProductProfileContextInput {
  profileId?: string
  profileKey?: string
  productCode?: string
  itemNumber?: string
  version?: string
  query?: string
  statuses?: BomProductProfileStatus[]
  includeImported?: boolean
  limit?: number
}

export interface BomProductProfileContextEntry {
  profileId?: string
  profileKey?: string
  title?: string
  rootId?: string
  itemNumber?: string
  version?: string
  productCode?: string
  profileSource?: string
  status?: BomProductProfileStatus
  summary?: string
  basicProfileText?: string
  relationProfileText?: string
  tableProfileText?: string
  contextText: string
  updatedAt?: Date
}

export interface BomProductProfileContextResult {
  profiles: BomProductProfileContextEntry[]
  contextText: string
}

export interface BomMaterialProfileUnderstandingChatMessage {
  rootId: string
  commandKey: 'assistant.chat.send_message'
  payload: {
    text: string
    clientMessageId: string
    files: []
    attachments: []
    references: Array<{
      type: 'quote'
      label: string
      source: string
      text: string
    }>
    followUpMode: 'queue'
    state: {
      bomDocumentIntake: {
        action: 'understand_imported_bom_profile'
        rootId: string
        superBomVersionId?: string
        clientMessageId: string
      }
    }
  }
}

export interface BomContractTechnicalDifference {
  id?: string
  contractId?: string
  contractNo?: string
  lineNo?: string
  attributeKey: string
  label?: string
  category?: string
  differenceType: BomContractTechnicalDifferenceType
  severity: BomContractTechnicalDifferenceSeverity
  status: BomContractTechnicalDifferenceStatus
  remarkValue?: string
  agreementValue?: string
  remarkAttribute?: BomContractProductTechnicalAttribute
  agreementAttributes?: BomContractProductTechnicalAttribute[]
  evidence?: string[]
  suggestion?: string
  reviewComment?: string
  createdAt?: Date
  updatedAt?: Date
}

export interface BomContractOption {
  id: string
  contractNo: string
  label: string
  status?: BomContractDocumentStatus
  documentName?: string
  signedDate?: string
  buyer?: string
  productCount: number
  updatedAt?: Date
  contract: BomContractInfo
  products: BomContractProductLine[]
  sourceDocuments?: BomContractSourceDocument[]
  technicalAttributes?: BomContractProductTechnicalAttribute[]
  technicalDifferences?: BomContractTechnicalDifference[]
  technicalSummary?: BomContractTechnicalSummary
  reparseJob?: BomContractReparseJobInfo
  referencePackageId?: string
  referencePackageCode?: string
  referencePackageVersion?: string
  referencePackageName?: string
  referenceBindingMode?: BomContractReferenceBindingMode
  referenceBindingStatus?: BomContractReferenceBindingStatus
  referenceBindingReason?: string
}

export interface BomContractTechnicalSummary {
  attributeCount: number
  differenceCount: number
  pendingDifferenceCount: number
}

export interface BomContractReparseJobInfo {
  id?: string
  contractId?: string
  contractNo?: string
  status: BomContractReparseJobStatus
  dispatchMode?: BomContractReparseDispatchMode
  taskId?: string
  executionId?: string
  conversationId?: string
  threadId?: string
  clientMessageId?: string
  errorMessage?: string
  referencePackageId?: string
  referencePackageCode?: string
  referencePackageVersion?: string
  referencePackageName?: string
  referenceBindingMode?: BomContractReferenceBindingMode
  referenceBindingStatus?: BomContractReferenceBindingStatus
  referenceBindingReason?: string
  startedAt?: Date
  finishedAt?: Date
  createdAt?: Date
  updatedAt?: Date
}

export interface BomReferencePackageOption {
  id: string
  packageCode?: string
  version?: string
  name?: string
  customerName?: string
  projectNo?: string
  projectName?: string
  endCustomer?: string
  status?: BomReferencePackageStatus
  active?: boolean
  knowledgebaseId?: string
  boundProductProfileId?: string
  boundProductProfileKey?: string
  boundProductProfileRootId?: string
}

export interface BomContractReparseChatMessage {
  job: BomContractReparseJobInfo
  commandKey: 'assistant.chat.send_message'
  payload: {
    text: string
    clientMessageId: string
    files: Array<{
      id?: string
      fileId?: string
      fileAssetId?: string
      storageFileId?: string
      originalName?: string
      name?: string
      mimeType?: string
      mimetype?: string
      size?: number
      role?: string
    }>
    attachments: Array<{
      type: 'file'
      id: string
      name: string
      mime_type: string
    }>
    references: Array<{
      type: 'quote'
      label: string
      source: string
      text: string
    }>
    followUpMode: 'queue'
    state: Record<string, unknown>
  }
}

export interface BomMatchAgentCandidateAssessment {
  candidateKey: string
  rank?: number
  itemNumber?: string
  summary?: string
  strengths?: string[]
  risks?: string[]
  differenceSummary?: string
}

export interface BomMatchAgentDifferenceReason {
  category?: string
  field?: string
  component?: string
  targetValue?: string
  bomValue?: string
  status?: BomComponentDifferenceStatus | string
  reason: string
  evidence?: string[]
}

export interface BomMatchAgentReview {
  status: BomMatchAgentReviewStatus
  recommendedCandidateKey?: string
  decision?: BomMatchAgentReviewDecision
  confidence?: number
  summary?: string
  candidateAssessments?: BomMatchAgentCandidateAssessment[]
  differenceReasons?: BomMatchAgentDifferenceReason[]
  openQuestions?: string[]
  clientMessageId?: string
  conversationId?: string
  threadId?: string
  requestedAt?: Date | string
  dispatchedAt?: Date | string
  completedAt?: Date | string
  errorMessage?: string
}

export interface BomMatchAiReviewChatMessage {
  matchId: string
  commandKey: 'assistant.chat.send_message'
  payload: {
    text: string
    clientMessageId: string
    files: []
    attachments: []
    references: Array<{
      type: 'quote'
      label: string
      source: string
      text: string
    }>
    followUpMode: 'queue'
    state: Record<string, unknown>
  }
}

export interface BomMatchFieldDifference {
  field: string
  label: string
  contractValue?: string
  bomValue?: string
  score: number
  matched: boolean
}

export interface BomComponentDifference {
  component: string
  componentKey?: string
  subcomponent?: string
  featureKey: string
  targetValue?: string
  bomValue?: string
  quantity?: string
  bomQuantity?: string
  bomItemId?: string
  bomItemNumber?: string
  bomItemName?: string
  bomItemPath?: string
  status: BomComponentDifferenceStatus
  suggestion?: string
  evidence?: string[]
  targetEvidence?: string[]
  bomEvidence?: string[]
  matchMode?: 'exact' | 'set_contains' | 'numeric_range' | 'semantic'
  requiredForMatch?: boolean
  matchWeight?: number
  missingPolicy?: 'block' | 'warn' | 'ignore'
}

export interface BomMatchDifference {
  baseSpecifications: BomMatchFieldDifference[]
  protocolFeatures: {
    requested: string[]
    matched: string[]
    missing: string[]
    uncertain?: string[]
    conflicts?: string[]
  }
  bomComponents: {
    requested: string[]
    matched: string[]
    missing: string[]
    uncertain?: string[]
    conflicts?: string[]
  }
  missingInformation: string[]
  conflicts: BomMatchFieldDifference[]
  contractTechnicalDifferences?: BomContractTechnicalDifference[]
  componentDifferences?: BomComponentDifference[]
}

export interface BomMatchEvidence {
  field?: string
  label?: string
  contractValue?: string
  bomValue?: string
  source?: string
  text?: string
}

export interface BomCandidateScoreBreakdown {
  baseScore: number
  componentScore: number
  featureCoverage: number
  retrievalScore: number
  statusBonus: number
  penalty: number
  finalSimilarity: number
}

export interface BomScoreFormulaTerm {
  key: string
  label: string
  value: number
  weight?: number
  cappedValue?: number
  contribution?: number
  operator?: 'add' | 'subtract'
  description?: string
  detailGroups?: Array<{
    label: string
    count: number
    items: string[]
  }>
}

export interface BomScoreFormula {
  label: string
  expression: string
  value: number
  rawValue?: number
  terms: BomScoreFormulaTerm[]
}

export interface BomMatchScoreAnalysis {
  similarity: BomScoreFormula
  confidence: BomScoreFormula
}

export type BomTraceMetadataValue = string | number | boolean | string[] | null

export interface BomKnowledgebaseGraphState {
  graphRagEnabled?: boolean
  graphStatus?: string | null
  retrievalMode?: BomKnowledgebaseRetrievalMode
}

export interface BomKnowledgebaseRecallDocumentTrace {
  rank: number
  score: number
  title?: string
  rootId?: string
  itemNumber?: string
  version?: string
  productCode?: string
  chunkType?: string
  componentGroup?: string
  contentPreview?: string
  metadata?: Record<string, BomTraceMetadataValue>
  mappingMethod?: 'rootId' | 'itemNumberVersion' | 'productCode' | 'externalMetadata' | 'none'
  mappedCandidateKey?: string
  mappingStatus?: 'local_profile' | 'external_metadata' | 'skipped'
  standardMaterialResolution?: BomMaterialMasterStandardResolutionTrace
}

export interface BomProviderRecallTrace {
  provider: BomRecallProviderName
  requested: boolean
  skipped?: boolean
  skipReason?: string
  query?: string
  filter?: Record<string, BomTraceMetadataValue>
  k?: number
  scoreThreshold?: number
  requestedRetrievalMode?: BomKnowledgebaseRetrievalMode
  retrievalMode?: BomKnowledgebaseRetrievalMode
  graphWeight?: number
  graphStatuses?: Record<string, BomKnowledgebaseGraphState>
  recalledCount: number
  candidateCount: number
  documents?: BomKnowledgebaseRecallDocumentTrace[]
  warnings?: string[]
}

export interface BomCandidateMergeTrace {
  candidateKey: string
  dedupeKey: string
  providers: BomRecallProviderName[]
  providerScores?: Partial<Record<BomRecallProviderName, number>>
  selectedProvider?: BomRecallProviderName
  existingCandidateKey?: string
  incomingCandidateKey?: string
  beforeScore?: number
  incomingScore?: number
  finalScore: number
  finalConfidence: number
  mergeBonus: number
  reason: string
}

export interface BomMatchTrace {
  runId: string
  lineNo: string
  requestedRetrievalProvider: BomMatchRetrievalProvider
  retrievalProvider: BomMatchRetrievalProvider
  recallProviders: BomRecallProviderName[]
  knowledgebaseIds: string[]
  requestedRetrievalMode?: BomKnowledgebaseRetrievalMode
  retrievalMode?: BomKnowledgebaseRetrievalMode
  graphStatuses?: Record<string, BomKnowledgebaseGraphState>
  productQuery?: string
  topK: number
  scoreThreshold?: number
  providers: BomProviderRecallTrace[]
  merges: BomCandidateMergeTrace[]
  selectedCandidateKey?: string
  recommendedCandidateKey?: string
  standardMaterialResolution?: BomMaterialMasterStandardResolutionTrace
  finalDecision: BomMatchDecision
  warnings: string[]
}

export interface BomMaterialMasterStandardResolutionTrace {
  method: BomMaterialMasterStandardResolutionMethod
  sourceMaterialMasterId?: string
  sourceMaterialNo?: string
  standardMaterialMasterId?: string
  standardMaterialNo?: string
  mappingId?: string
}

export interface BomReferenceCandidate {
  rank: number
  provider?: BomRecallProviderName
  providers?: BomRecallProviderName[]
  candidateKey: string
  localRootId?: string
  externalRootId?: string
  detailAvailable?: boolean
  rootId: string
  itemNumber?: string
  name?: string
  chineseDescription?: string
  version?: string
  productCode?: string
  standardMaterialMasterId?: string
  standardMaterialNo?: string
  standardMaterialName?: string
  sourceMaterialNo?: string
  standardResolutionMethod?: BomMaterialMasterStandardResolutionMethod
  score: number
  confidence: number
  decision: BomMatchDecision
  differences: BomMatchDifference
  evidence: BomMatchEvidence[]
  scoreBreakdown?: BomCandidateScoreBreakdown
  scoreAnalysis?: BomMatchScoreAnalysis
  evidenceCoverage?: number
  retrievalScores?: Partial<Record<BomRecallProviderName, number>>
  eligible?: boolean
  disqualificationReasons?: string[]
}

export interface BomReferenceMatch {
  id?: string
  runId: string
  contractNo?: string
  documentName?: string
  lineNo: string
  product: BomContractProductLine
  retrievalProvider: BomMatchRetrievalProvider
  requestedRetrievalProvider?: BomMatchRetrievalProvider
  recommendedRootId?: string
  recommendedCandidateKey?: string
  recommendedItemNumber?: string
  recommendedVersion?: string
  recommendedName?: string
  similarity: number
  confidence: number
  decision: BomMatchDecision
  topCandidates: BomReferenceCandidate[]
  scoreAnalysis?: BomMatchScoreAnalysis
  differences: BomMatchDifference
  evidence: BomMatchEvidence[]
  trace?: BomMatchTrace
  reviewSuggestion: string
  reviewStatus?: BomMatchReviewStatus
  selectedRootId?: string
  selectedCandidateKey?: string
  agentReview?: BomMatchAgentReview
  reviewComment?: string
  createdAt?: Date
  updatedAt?: Date
}

export interface MatchContractProductsInput {
  contractId?: string
  contract?: BomContractInfo
  products: BomContractProductLine[]
  retrievalProvider?: BomMatchRetrievalProvider
  knowledgebaseIds?: string[]
  ontologyResourceId?: string
  retrievalMode?: BomKnowledgebaseRetrievalMode
  knowledgebaseGraphStatuses?: Record<string, BomKnowledgebaseGraphState>
  scoreThreshold?: number
  topK?: number
  persist?: boolean
}

export interface GenerateContractPbomInput {
  contractId?: string
  contractNo?: string
  runId?: string
  force?: boolean
}

export interface BomGeneratedPbomProductSnapshot {
  lineNo: string
  product: BomContractProductLine
  sourceMatchId: string
  selectedRootId: string
  selectedCandidateKey?: string
  selectedCandidate?: BomReferenceCandidate
  bomRoot?: Record<string, unknown>
  bomItems: Record<string, unknown>[]
  differences?: BomMatchDifference
}

export interface BomGeneratedPbomSnapshot {
  schemaVersion: 1
  generatedAt: string
  contract: BomContractInfo & {
    id?: string
    status?: BomContractDocumentStatus
    productCount?: number
  }
  sourceRunId: string
  products: BomGeneratedPbomProductSnapshot[]
  statistics: {
    productCount: number
    bomRootCount: number
    sourceMatchCount: number
  }
  warnings: string[]
}

export interface BomGeneratedPbomInfo {
  id?: string
  contractId?: string
  contractNo?: string
  sourceRunId?: string
  pbomNo?: string
  status?: BomGeneratedPbomStatus
  snapshot?: BomGeneratedPbomSnapshot
  sourceMatchIds?: string[]
  warnings?: string[]
  generatedAt?: Date
  createdAt?: Date
  updatedAt?: Date
}

export interface BomContractProductMatchResult {
  runId: string
  retrievalProvider: BomMatchRetrievalProvider
  requestedRetrievalProvider?: BomMatchRetrievalProvider
  recallProviders: BomRecallProviderName[]
  warnings: string[]
  total: number
  matches: BomReferenceMatch[]
}

export interface BomKnowledgebaseIndexInput {
  knowledgebaseId?: string
  rootIds?: string[]
  limit?: number
  indexVersion?: 2
  chunkMode?: 'root'
}

export interface BomKnowledgebaseIndexResult {
  knowledgebaseId: string
  indexedRootCount: number
  chunkCount: number
  createdCount: number
  skippedCount: number
  deletedChunkCount?: number
  warnings: string[]
}

export interface BomReferencePackageInput {
  packageId?: string
  packageCode?: string
  name?: string
  customerId?: string
  customerName?: string
  projectNo?: string
  projectName?: string
  endCustomer?: string
  version?: string
  description?: string
  sourceRootPath?: string
  sourceHash?: string
  fileHashDigest?: string
  boundProductProfileId?: string
  boundProductProfileKey?: string
  boundProductProfileRootId?: string
  knowledgebaseId?: string
  status?: BomReferencePackageStatus
  active?: boolean
}

export interface BomReferenceSourceDocumentInput {
  id?: string
  packageId?: string
  packageCode?: string
  packageVersion?: string
  role?: BomReferenceSourceDocumentRole
  fileName?: string
  relativePath?: string
  hash?: string
  version?: string
  mimeType?: string
  size?: number
  pages?: number | string
  fileId?: string
  fileAssetId?: string
  storageFileId?: string
  knowledgeDocumentId?: string
  knowledgebaseId?: string
  textDigest?: string
  parseStatus?: BomReferenceSourceDocumentParseStatus
  kbStatus?: string
  kbProgress?: number
  kbProcessMsg?: string
  kbSyncedAt?: Date | string
  warnings?: string[]
}

export interface BomReferenceEvidenceInput {
  id?: string
  sourceDocumentId?: string
  sourceDocumentName?: string
  page?: number | string
  pageStart?: number
  pageEnd?: number
  chunkId?: string
  artifactId?: string
  evidenceText?: string
  confidence?: number
  locator?: Record<string, unknown>
}

export interface BomReferenceApplicabilityInput {
  id?: string
  customerId?: string
  customerName?: string
  projectNo?: string
  productSeries?: string
  model?: string
  frameSize?: string
  powerKwMin?: number
  powerKwMax?: number
  voltage?: string
  explosionProofGrade?: string
  drawingNo?: string
  productLineNo?: string | number
  scopeText?: string
  tags?: string[]
}

export interface BomReferenceRequirementInput {
  id?: string
  packageId?: string
  packageCode?: string
  packageVersion?: string
  sourceDocumentId?: string
  sourceDocumentName?: string
  requirementKey?: string
  title?: string
  category?: string
  subcategory?: string
  requirementType?: string
  content?: string
  normalizedValue?: string
  unit?: string
  priority?: BomReferenceRequirementPriority
  status?: BomReferenceRequirementStatus
  confidence?: number
  extractionMethod?: string
  modelName?: string
  modelRationale?: string
  reviewComment?: string
  evidence?: BomReferenceEvidenceInput[]
  applicability?: BomReferenceApplicabilityInput[]
}

export interface BomReferenceRequirementReviewInput {
  requirementId?: string
  status: BomReferenceRequirementStatus
  reviewComment?: string
}

export interface BomReferenceFinalizePackageInput {
  packageId?: string
  packageCode?: string
  packageVersion?: string
  status?: BomReferencePackageStatus
  active?: boolean
  reviewComment?: string
}

export interface BomReferenceDeletePackageInput {
  packageId?: string
  packageCode?: string
  packageVersion?: string
}

export interface BomReferenceDeleteSourceDocumentInput {
  sourceDocumentId?: string
}

export interface BomReferenceReprocessSourceDocumentInput {
  sourceDocumentId?: string
}

export interface BomReferenceReprocessSourceDocumentResult {
  packageId?: string
  sourceDocumentId?: string
  knowledgebaseId?: string
  knowledgeDocumentId?: string
  processingStarted: boolean
  documents: Array<Record<string, unknown>>
  warnings: string[]
}

export interface BomReferenceDeleteRequirementInput {
  requirementId?: string
}

export interface BomReferenceDeleteResult {
  packageId?: string
  sourceDocumentId?: string
  requirementId?: string
  deletedPackageCount?: number
  deletedSourceDocumentCount?: number
  deletedKnowledgeDocumentCount?: number
  deletedRequirementCount?: number
  deletedEvidenceCount?: number
  deletedApplicabilityCount?: number
  deletedComparisonCount?: number
  deletedRequirementIndexChunkCount?: number
  warnings: string[]
}

export interface BomReferenceKnowledgebaseIndexInput {
  packageId?: string
  packageCode?: string
  packageVersion?: string
  knowledgebaseId?: string
  requirementIds?: string[]
  statuses?: BomReferenceRequirementStatus[]
  limit?: number
  indexVersion?: 1
}

export interface BomReferenceKnowledgebaseIndexResult {
  knowledgebaseId: string
  packageId: string
  packageCode?: string
  indexedRequirementCount: number
  chunkCount: number
  createdCount: number
  skippedCount: number
  deletedChunkCount?: number
  warnings: string[]
}

export interface BomSearchReferenceRequirementsInput {
  packageId?: string
  packageCode?: string
  packageVersion?: string
  query?: string
  categories?: string[]
  sourceRoles?: BomReferenceSourceDocumentRole[]
  statuses?: BomReferenceRequirementStatus[]
  customerId?: string
  customerName?: string
  projectNo?: string
  productSeries?: string
  model?: string
  frameSize?: string
  powerKw?: string | number
  voltage?: string
  explosionProofGrade?: string
  drawingNo?: string
  knowledgebaseIds?: string[]
  retrievalMode?: BomKnowledgebaseRetrievalMode
  knowledgebaseGraphStatuses?: Record<string, BomKnowledgebaseGraphState>
  scoreThreshold?: number
  topK?: number
}

export interface BomReferenceSearchResult {
  requirements: Array<Record<string, unknown>>
  knowledgebaseDocuments: Array<Record<string, unknown>>
  selectedPackage?: Record<string, unknown>
  retrievalMode?: BomKnowledgebaseRetrievalMode
  requestedRetrievalMode?: BomKnowledgebaseRetrievalMode
  warnings: string[]
  total: number
}

export interface BomCompareContractLineWithReferencePackageInput {
  packageId?: string
  packageCode?: string
  packageVersion?: string
  contractId?: string
  contractNo?: string
  lineNo?: string | number
  product: BomContractProductLine
  knowledgebaseIds?: string[]
  retrievalMode?: BomKnowledgebaseRetrievalMode
  knowledgebaseGraphStatuses?: Record<string, BomKnowledgebaseGraphState>
  topK?: number
  persist?: boolean
}

export interface BomContractReferenceComparisonResult {
  runId: string
  packageId: string
  packageCode?: string
  contractNo?: string
  lineNo?: string
  comparisonCount: number
  comparisons: Array<Record<string, unknown>>
  knowledgebaseDocuments?: Array<Record<string, unknown>>
  warnings: string[]
}
