import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'
import type { DrawingMaterialCategoryPurpose } from './drawing-category-purpose'

export const BUILTIN_DRAWING_MATERIAL_CATEGORY_CODES = [
  'shock_absorbing_ring',
  'lead_wire_assembly',
  'motor_assembly_bom',
  'motor_wiring_nameplate'
] as const
export type BuiltinDrawingMaterialCategoryCode = (typeof BUILTIN_DRAWING_MATERIAL_CATEGORY_CODES)[number]
/** Runtime category codes are governed by the registry; the built-in codes are seeds, not an enum ceiling. */
export type DrawingMaterialCategoryCode = string
export type DrawingRegistryVersionStatus = 'draft' | 'active' | 'archived'
export type DrawingRegistryVersionBump = 'patch' | 'minor' | 'major'
export type DrawingRegistrySyncStatus = 'previewed' | 'applied' | 'failed'
export type DrawingRegistrySyncDifferenceType = 'matched' | 'remote_new' | 'local_missing' | 'metadata_conflict'
export type DrawingOutputMappingStatus = 'draft' | 'active' | 'archived'
export type DrawingSourceFormat = 'pdf' | 'image' | 'dxf' | 'dwg'
export type DrawingExtractionMethod = 'vlm_transcription' | 'vlm_semantic' | 'rule' | 'human'
export type DrawingPageRotation = 0 | 90 | 180 | 270
export const DRAWING_PAGE_CROP_NAMES = [
  'title',
  'requirements',
  'geometry',
  'lead_parts',
  'lead_parts_rows_1_3',
  'lead_parts_rows_4_6',
  'lead_wiring',
  'geometry_section',
  'geometry_height',
  'geometry_outline',
  'geometry_structure',
  'assembly_parts_top',
  'assembly_parts_bottom',
  'assembly_parts_right'
] as const
export type DrawingPageCropName = (typeof DRAWING_PAGE_CROP_NAMES)[number]
export const DRAWING_NO_OBSERVATION_REASONS = [
  'no_clear_evidence',
  'target_not_present',
  'crop_unreadable',
  'not_applicable'
] as const
export type DrawingNoObservationReason = (typeof DRAWING_NO_OBSERVATION_REASONS)[number]
export interface DrawingCropInspection {
  crop: DrawingPageCropName
  outcome: 'observations_saved' | 'no_clear_observations'
  observationCount: number
  noObservationReason?: DrawingNoObservationReason
  inspectedAt: string
}
export type DrawingPageOrientation = {
  page: number
  recognitionRotation: DrawingPageRotation
  confidence: number
  source: 'vlm' | 'layout_heuristic'
  coordinateSpace: 'recognition_page_normalized_0_1'
  evidence?: string
  assemblyPartsLayout?: 'stacked_left' | 'single_right'
  assemblyPartsLayoutConfidence?: number
  assemblyPartsLayoutDensities?: {
    assembly_parts_top: number
    assembly_parts_bottom: number
    assembly_parts_right: number
  }
}
export type DrawingRunStatus =
  | 'uploaded'
  | 'queued'
  | 'classifying'
  | 'extracting'
  | 'finalizing'
  | 'validated'
  | 'needs_review'
  | 'failed'
  | 'skipped'
  | 'unsupported'
  | 'superseded'
export type DrawingCharacteristicStatus =
  | 'candidate'
  | 'validated'
  | 'needs_review'
  | 'rejected'
  | 'confirmed'
  | 'superseded'
export type DrawingRecognitionBatchStatus = 'draft' | 'processing' | 'review' | 'confirmed' | 'archived'
export type DrawingBatchCharacteristicStatus = 'candidate' | 'conflict' | 'validated' | 'confirmed'
export type DrawingLibraryIndexStatus = 'not_indexed' | 'queued' | 'indexing' | 'indexed' | 'failed' | 'not_configured'
export type DrawingSimilaritySearchStatus =
  | 'waiting_for_extraction'
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
export type DrawingReviewIssueType =
  | 'low_confidence'
  | 'conflict'
  | 'derived_value'
  | 'negative_assertion'
  | 'validation_failed'
  | 'missing_required'
  | 'unknown_attribute'
  | 'classification_ambiguous'
  | 'material_master_conflict'
  | 'unsupported_format'
  | 'ontology_sync_warning'

export interface DrawingScope {
  tenantId?: string
  organizationId?: string
  userId?: string
  xpertId?: string
  workspaceId?: string
  projectId?: string
}

export interface DrawingNormalizedBox {
  x: number
  y: number
  width: number
  height: number
}

export type DrawingEvidenceLocator =
  | {
      sourceType: 'pdf'
      page: number
      coordinateSpace: 'canonical_page_normalized_0_1'
      box: DrawingNormalizedBox
      pageWidth?: number
      pageHeight?: number
      recognitionRotation?: DrawingPageRotation
      orientationConfidence?: number
    }
  | {
      sourceType: 'image'
      page: 1
      coordinateSpace: 'image_normalized_0_1'
      box: DrawingNormalizedBox
      pageWidth?: number
      pageHeight?: number
    }
  | {
      sourceType: 'cad'
      sheet?: string
      layer?: string
      entityHandle?: string
    }

export type DrawingNormalizedValue =
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'enum'; code: string; label?: string; rawValue?: string }
  | { kind: 'dimension'; value: number; unit: string }
  | { kind: 'tolerance'; nominal?: number; lower: number; upper: number; unit?: string }
  | { kind: 'object'; value: { [key: string]: DrawingNormalizedValue } }
  | { kind: 'list'; items: DrawingNormalizedValue[] }

export type DrawingRegistryRule =
  | {
      type: 'unit_conversion'
      from: string
      to: string
      multiplier: number
    }
  | {
      type: 'enum_mapping'
      mapping: { [raw: string]: string }
    }
  | {
      type: 'compare'
      left: string
      operator: 'lt' | 'lte' | 'eq' | 'gte' | 'gt'
      right: string | number
      message: string
    }
  | {
      type: 'count'
      componentType: string
      operator: 'eq' | 'lte' | 'gte'
      expectedAttribute: string
      message: string
    }
  | {
      type: 'sum'
      sources: string[]
      target: string
      tolerance?: number
      message: string
    }
  | {
      type: 'derive'
      operation: 'copy' | 'sum' | 'count'
      sources: string[]
      target: string
      unit?: string
    }

export interface DrawingAttributeSeed {
  code: string
  label: string
  description?: string
  preciseLocation?: string
  imageLookupMethod?: string
  valueType: DrawingNormalizedValue['kind']
  componentType?: string
  defaultUnit?: string
  required?: boolean
  aliases?: string[]
  enumValues?: { code: string; labels: string[] }[]
  rules?: DrawingRegistryRule[]
}

export interface DrawingCategorySeed {
  code: BuiltinDrawingMaterialCategoryCode
  name: string
  purpose: DrawingMaterialCategoryPurpose
  version: string
  classificationHints: string[]
  attributes: DrawingAttributeSeed[]
}

export interface DrawingRegistryValidationIssue {
  severity: 'error' | 'warning'
  code: string
  message: string
  attributeCode?: string
  mappingId?: string
}

export interface DrawingRegistryValidationSummary {
  valid: boolean
  errors: number
  warnings: number
  issues: DrawingRegistryValidationIssue[]
  requiredBump: DrawingRegistryVersionBump
}

export interface DrawingRegistrySyncDifference {
  type: DrawingRegistrySyncDifferenceType
  attributeCode: string
  remote?: {
    label?: string
    valueType?: DrawingNormalizedValue['kind']
    defaultUnit?: string
  }
  local?: {
    label: string
    valueType: DrawingNormalizedValue['kind']
    defaultUnit?: string
  }
  fields?: string[]
}

export interface DrawingRegistryAttributeInput {
  id?: string
  code: string
  label: string
  description?: string
  preciseLocation?: string
  imageLookupMethod?: string
  valueType: DrawingNormalizedValue['kind']
  cardinality: 'single' | 'repeatable'
  componentType?: string
  defaultUnit?: string
  allowedUnits: string[]
  required: boolean
  active: boolean
  aliases: string[]
  enumValues?: { code: string; labels: string[] }[]
  rules: DrawingRegistryRule[]
  origin?: 'builtin' | 'local' | 'data_xpert'
  ontologyPropertyCode?: string
}

export interface DrawingSourceDescriptor {
  format: DrawingSourceFormat
  fileName: string
  mimeType?: string
  fileRef: WorkspacePortableFileReference
}

export interface DrawingSourcePreparation {
  status: 'ready' | 'unsupported'
  reasonCode?: string
  locatorCapabilities: string[]
}

export interface DrawingSourceAdapter {
  supports(input: DrawingSourceDescriptor): boolean
  prepare(input: DrawingSourceDescriptor): Promise<DrawingSourcePreparation>
}

export interface DrawingPublicationRequest {
  documentId: string
  runId: string
  materialNo: string
  scope: DrawingScope
  context?: { [key: string]: string | number | boolean | null }
}

export interface DrawingPublicationResult {
  status: 'succeeded' | 'failed' | 'not_configured'
  targetReference?: string
  fileRef?: WorkspacePortableFileReference
  errorCode?: string
  errorMessage?: string
}

export interface DrawingCharacteristicPublisher {
  readonly target: 'material_master' | 'excel' | 'erp' | 'plm'
  publish(input: DrawingPublicationRequest): Promise<DrawingPublicationResult>
}

export interface BeginDrawingExtractionInput {
  fileName: string
  mimeType?: string
  size?: number
  materialNo?: string
  fileRef: WorkspacePortableFileReference
  sha256: string
  understoodFileId?: string
  fileAssetId?: string
}

export interface SaveDrawingClassificationInput {
  documentId: string
  runId: string
  materialNo?: string
  categoryCode: DrawingMaterialCategoryCode
  confidence: number
  secondCandidateConfidence?: number
  evidenceText: string
  page: number
  box: DrawingNormalizedBox
  candidates?: { categoryCode: string; confidence: number }[]
}

export interface SaveDrawingPageOrientationInput {
  documentId: string
  runId: string
  page: number
  recognitionRotation: DrawingPageRotation
  confidence: number
  source?: DrawingPageOrientation['source']
  evidence?: string
}

export interface SaveDrawingObservationInput {
  documentId: string
  runId: string
  rawAttributeName: string
  rawValue: string
  rawUnit?: string
  evidenceText: string
  page: number
  box: DrawingNormalizedBox
  region: string
  method: Extract<DrawingExtractionMethod, 'vlm_transcription' | 'vlm_semantic'>
  confidence: number
  attributeCode?: string
  componentPath?: string
  occurrenceIndex: number
  polarity?: 'positive' | 'negative' | 'uncertain'
}

export interface DrawingCharacteristicViewRow {
  id: string
  documentId: string
  runId: string
  materialNo?: string
  categoryCode?: string
  attributeCode: string
  componentPath?: string
  displayValue: string
  unit?: string
  status: DrawingCharacteristicStatus
  confidence?: number
  evidenceCount: number
  updatedAt?: Date
}

export interface DrawingMaterialAssociationDto {
  materialNo?: string
  categoryCode: string
  registryVersion: string
  characteristicCount: number
  confirmedCount: number
}

export interface DrawingLibraryKnowledgebaseLinkDto {
  enabled: boolean
  id?: string
}

export interface DrawingLibraryDocumentDto {
  id: string
  fileName: string
  mimeType?: string
  format: DrawingSourceFormat
  fileSize?: number
  sha256: string
  materialNo?: string
  status: DrawingRunStatus
  latestRunId?: string
  runStatus?: DrawingRunStatus
  categoryCode?: string
  registryVersion?: string
  characteristicCount: number
  confirmedCount: number
  issueCount: number
  materials: DrawingMaterialAssociationDto[]
  indexStatus: DrawingLibraryIndexStatus
  indexedRunId?: string
  indexedAt?: string
  batchCount: number
  updatedAt?: string
}

export interface DrawingSimilarityAttributeComparisonDto {
  attributeCode: string
  componentPath?: string
  label?: string
  queryValue?: string
  candidateValue?: string
  score: number
}

export interface DrawingSimilarityCandidateDto {
  documentId: string
  runId: string
  fileName: string
  materialNo?: string
  categoryCode?: string
  registryVersion?: string
  status: DrawingRunStatus
  score: number
  structuredScore: number
  semanticScore: number
  exactDuplicate: boolean
  matches: DrawingSimilarityAttributeComparisonDto[]
  differences: DrawingSimilarityAttributeComparisonDto[]
  missing: DrawingSimilarityAttributeComparisonDto[]
  riskFlags: string[]
}

export interface DrawingSimilaritySearchDto {
  id: string
  queryDocumentId: string
  queryRunId?: string
  status: DrawingSimilaritySearchStatus
  topK: number
  minScore: number
  candidates: DrawingSimilarityCandidateDto[]
  warnings: string[]
  queueJobId?: string
  errorCode?: string
  errorMessage?: string
  requestedAt?: string
  startedAt?: string
  completedAt?: string
}

export interface DrawingBatchQuoteSnapshotCharacteristicV1 {
  attributeCode: string
  componentPath?: string
  displayValue: string
  normalizedValue: DrawingNormalizedValue
  unit?: string
  sourceCharacteristicIds: string[]
  sourceObservationIds: string[]
}

export interface DrawingBatchQuoteSnapshotMaterialV1 {
  materialNo: string
  categoryCode: string
  registryVersion: string
  sourceDocumentIds: string[]
  sourceRunIds: string[]
  characteristics: DrawingBatchQuoteSnapshotCharacteristicV1[]
}

/** Immutable, versioned hand-off contract for the future quotation module. */
export interface DrawingBatchQuoteSnapshotV1 {
  schemaVersion: 1
  snapshotId: string
  batchId: string
  batchRevision: number
  batchName: string
  confirmedAt: string
  materials: DrawingBatchQuoteSnapshotMaterialV1[]
}

export type DrawingMaterialPriceSourceType = 'manual' | 'external' | 'simulated'
export type DrawingMaterialPriceListStatus = 'active' | 'inactive'

export interface DrawingMaterialPriceCharacteristicV1 {
  attributeCode: string
  componentPath?: string
  displayValue: string
  normalizedValue: DrawingNormalizedValue
  unit?: string
}

export interface DrawingMaterialPriceListDto {
  id: string
  name: string
  currency: string
  sourceType: DrawingMaterialPriceSourceType
  externalSystem?: string
  status: DrawingMaterialPriceListStatus
  revision: number
  entryCount: number
  importedFileName?: string
  importedAt?: string
  syncedAt?: string
  updatedAt?: string
}

export interface DrawingMaterialPriceEntryDto {
  id: string
  priceListId: string
  priceListName: string
  materialNo: string
  materialMasterId?: string
  sourceMaterialRecordId?: string
  mappingStatus?: 'pending_mapping' | 'mapped' | 'ambiguous' | 'rejected'
  description?: string
  specification?: string
  categoryCode?: string
  unit: string
  currency: string
  unitPrice: number
  priceType?: import('../material-ontology/contracts').MaterialPriceType
  priceBaseQuantity?: number
  priceUnit?: string
  minimumQuantity?: number
  referenceDocumentId?: string
  referenceFileName?: string
  externalReference?: string
  sourceType: DrawingMaterialPriceSourceType
  characteristicCount: number
  status: 'active' | 'inactive'
  updatedAt?: string
}

export type DrawingBatchEditChange =
  | {
      kind: 'material_no'
      itemId: string
      materialNo: string
    }
  | {
      kind: 'characteristic'
      materialKey: string
      categoryCode: string
      registryVersion: string
      attributeCode: string
      componentPath?: string
      displayValue?: string
      unit?: string
      selectedSourceCharacteristicId?: string
      expectedRevision?: number
      comment?: string
    }
