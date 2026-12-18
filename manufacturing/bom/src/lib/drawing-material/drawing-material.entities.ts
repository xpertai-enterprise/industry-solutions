import { bomArtifactTableName } from '../constants'
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'
import type {
  DrawingCharacteristicStatus,
  DrawingBatchCharacteristicStatus,
  DrawingBatchQuoteSnapshotV1,
  DrawingEvidenceLocator,
  DrawingExtractionMethod,
  DrawingNormalizedValue,
  DrawingOutputMappingStatus,
  DrawingCropInspection,
  DrawingPageCropName,
  DrawingPageOrientation,
  DrawingRegistrySyncDifference,
  DrawingRegistryRule,
  DrawingRegistryValidationSummary,
  DrawingRegistryVersionBump,
  DrawingRegistryVersionStatus,
  DrawingRecognitionBatchStatus,
  DrawingReviewIssueType,
  DrawingRunStatus,
  DrawingLibraryIndexStatus,
  DrawingSimilarityCandidateDto,
  DrawingSimilaritySearchStatus,
  DrawingSourceFormat
} from './drawing-material.types'
import type { DrawingMaterialCategoryPurpose } from './drawing-category-purpose'

abstract class DrawingScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  organizationId?: string

  @Column({ type: 'varchar', nullable: true })
  createdById?: string

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}

@Entity(bomArtifactTableName('drawing_material_category'))
@Index(['tenantId', 'organizationId', 'code'], { unique: true })
export class DrawingMaterialCategory extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'text', nullable: true })
  description?: string

  @Column({ type: 'varchar', default: 'material_standardization' })
  purpose!: DrawingMaterialCategoryPurpose

  @Column({ type: 'varchar', default: 'active' })
  status!: 'active' | 'inactive'

  @Column({ type: 'varchar', nullable: true })
  activeVersion?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  classificationHints!: string[]

  @Column({ type: 'varchar', nullable: true })
  ontologyResourceId?: string

  @Column({ type: 'varchar', nullable: true })
  ontologySnapshotId?: string

  @Column({ type: 'varchar', nullable: true })
  ontologyGraphVersion?: string

  @Column({ type: 'timestamptz', nullable: true })
  ontologySyncedAt?: Date

  @Column({ type: 'jsonb', nullable: true })
  syncWarnings?: string[]
}

@Entity(bomArtifactTableName('drawing_registry_version'))
@Index(['tenantId', 'organizationId', 'categoryCode', 'version'], { unique: true })
@Index(['tenantId', 'organizationId', 'categoryCode', 'status'])
export class DrawingRegistryVersion extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  categoryCode!: string

  @Column({ type: 'varchar' })
  version!: string

  @Column({ type: 'varchar' })
  status!: DrawingRegistryVersionStatus

  @Column({ type: 'varchar', nullable: true })
  baseVersion?: string

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  contentHash?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  classificationHints!: string[]

  @Column({ type: 'text', nullable: true })
  changeSummary?: string

  @Column({ type: 'varchar', default: 'patch' })
  requiredBump!: DrawingRegistryVersionBump

  @Column({ type: 'jsonb', nullable: true })
  validationSummary?: DrawingRegistryValidationSummary

  @Column({ type: 'varchar', nullable: true })
  ontologyResourceId?: string

  @Column({ type: 'varchar', nullable: true })
  ontologySnapshotId?: string

  @Column({ type: 'varchar', nullable: true })
  ontologyGraphVersion?: string

  @Column({ type: 'varchar', nullable: true })
  publishedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt?: Date
}

@Entity(bomArtifactTableName('drawing_registry_sync_run'))
@Index(['tenantId', 'organizationId', 'categoryCode', 'createdAt'])
@Index(['tenantId', 'organizationId', 'status'])
export class DrawingRegistrySyncRun extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  categoryCode!: string

  @Column({ type: 'varchar' })
  status!: 'previewed' | 'applied' | 'failed'

  @Column({ type: 'varchar' })
  resourceId!: string

  @Column({ type: 'varchar', nullable: true })
  snapshotId?: string

  @Column({ type: 'varchar', nullable: true })
  graphVersion?: string

  @Column({ type: 'varchar', nullable: true })
  localVersion?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  differences!: DrawingRegistrySyncDifference[]

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  summary!: { matched: number; remoteNew: number; localMissing: number; metadataConflict: number }

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  warnings!: string[]

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'varchar', nullable: true })
  appliedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  appliedAt?: Date
}

@Entity(bomArtifactTableName('drawing_registry_audit_event'))
@Index(['tenantId', 'organizationId', 'categoryCode', 'createdAt'])
@Index(['tenantId', 'organizationId', 'action'])
export class DrawingRegistryAuditEvent extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  categoryCode!: string

  @Column({ type: 'varchar', nullable: true })
  version?: string

  @Column({ type: 'varchar' })
  action!: string

  @Column({ type: 'varchar', nullable: true })
  subjectType?: 'category' | 'version' | 'attribute' | 'proposal' | 'sync' | 'mapping'

  @Column({ type: 'varchar', nullable: true })
  subjectId?: string

  @Column({ type: 'jsonb', nullable: true })
  details?: { [key: string]: string | number | boolean | null | string[] }
}

@Entity(bomArtifactTableName('drawing_attribute_definition'))
@Index(['tenantId', 'organizationId', 'categoryCode', 'version', 'code'], { unique: true })
@Index(['tenantId', 'organizationId', 'categoryCode', 'version', 'active'])
export class DrawingAttributeDefinition extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  categoryCode!: string

  @Column({ type: 'varchar' })
  version!: string

  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  label!: string

  @Column({ type: 'text', nullable: true })
  description?: string

  @Column({ type: 'text', nullable: true })
  preciseLocation?: string

  @Column({ type: 'text', nullable: true })
  imageLookupMethod?: string

  @Column({ type: 'varchar' })
  valueType!: DrawingNormalizedValue['kind']

  @Column({ type: 'varchar', nullable: true })
  componentType?: string

  @Column({ type: 'varchar', default: 'single' })
  cardinality!: 'single' | 'repeatable'

  @Column({ type: 'varchar', nullable: true })
  defaultUnit?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  allowedUnits!: string[]

  @Column({ type: 'boolean', default: false })
  required!: boolean

  @Column({ type: 'boolean', default: true })
  active!: boolean

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  aliases!: string[]

  @Column({ type: 'jsonb', nullable: true })
  enumValues?: { code: string; labels: string[] }[]

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  rules!: DrawingRegistryRule[]

  @Column({ type: 'varchar', default: 'builtin' })
  origin!: 'builtin' | 'local' | 'data_xpert'

  @Column({ type: 'varchar', nullable: true })
  ontologyPropertyCode?: string
}

export interface DrawingOutputColumnMapping {
  column: string
  header: string
  attributeCode?: string
  componentPath?: string
  externalContextKey?: string
  formatter?: 'plain' | 'boolean_cn' | 'dimension' | 'tolerance' | 'joined_notes'
}

@Entity(bomArtifactTableName('drawing_output_mapping_profile'))
@Index(['tenantId', 'organizationId', 'categoryCode', 'target', 'version'], { unique: true })
export class DrawingOutputMappingProfile extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  categoryCode!: string

  @Column({ type: 'varchar' })
  target!: 'excel' | 'material_master' | 'erp' | 'plm'

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'varchar' })
  version!: string

  @Column({ type: 'boolean', default: true })
  active!: boolean

  @Column({ type: 'varchar', default: 'active' })
  status!: DrawingOutputMappingStatus

  @Column({ type: 'varchar', nullable: true })
  registryVersion?: string

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  templateRange?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  columns!: DrawingOutputColumnMapping[]

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  externalContextFields!: string[]

  @Column({ type: 'jsonb', nullable: true })
  componentExpansionLimits?: { [componentType: string]: number }
}

@Entity(bomArtifactTableName('drawing_attribute_proposal'))
@Index(['tenantId', 'organizationId', 'categoryCode', 'candidateCode', 'status'])
export class DrawingAttributeProposal extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  categoryCode!: string

  @Column({ type: 'varchar' })
  candidateCode!: string

  @Column({ type: 'varchar' })
  candidateLabel!: string

  @Column({ type: 'varchar' })
  source!: 'drawing_discovery' | 'external_schema'

  @Column({ type: 'varchar', default: 'draft' })
  status!: 'draft' | 'approved' | 'rejected' | 'merged' | 'published'

  @Column({ type: 'varchar', nullable: true })
  sourceDocumentId?: string

  @Column({ type: 'varchar', nullable: true })
  sourceRunId?: string

  @Column({ type: 'text', nullable: true })
  sampleEvidenceText?: string

  @Column({ type: 'text', nullable: true })
  sampleRawValue?: string

  @Column({ type: 'jsonb', nullable: true })
  proposedDefinition?: {
    valueType?: DrawingNormalizedValue['kind']
    defaultUnit?: string
    aliases?: string[]
    enumValues?: { code: string; labels: string[] }[]
    rules?: DrawingRegistryRule[]
  }

  @Column({ type: 'varchar', nullable: true })
  linkedDraftVersion?: string

  @Column({ type: 'varchar', nullable: true })
  linkedAttributeCode?: string

  @Column({ type: 'varchar', nullable: true })
  mergedIntoProposalId?: string

  @Column({ type: 'varchar', nullable: true })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date

  @Column({ type: 'text', nullable: true })
  reviewComment?: string
}

@Entity(bomArtifactTableName('drawing_source_document'))
@Index(['tenantId', 'organizationId', 'sha256'])
@Index(['tenantId', 'organizationId', 'materialNo'])
@Index(['tenantId', 'organizationId', 'status'])
export class DrawingSourceDocument extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  fileName!: string

  @Column({ type: 'varchar', nullable: true })
  mimeType?: string

  @Column({ type: 'bigint', nullable: true })
  fileSize?: number

  @Column({ type: 'varchar' })
  sha256!: string

  @Column({ type: 'varchar' })
  format!: DrawingSourceFormat

  @Column({ type: 'jsonb' })
  fileRef!: WorkspacePortableFileReference

  @Column({ type: 'varchar', nullable: true })
  understoodFileId?: string

  @Column({ type: 'varchar', nullable: true })
  fileAssetId?: string

  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'varchar', nullable: true })
  latestRunId?: string

  @Column({ type: 'varchar', default: 'uploaded' })
  status!: DrawingRunStatus

  @Column({ type: 'varchar', default: 'not_indexed' })
  similarityIndexStatus!: DrawingLibraryIndexStatus

  @Column({ type: 'varchar', nullable: true })
  similarityKnowledgebaseId?: string

  @Column({ type: 'varchar', nullable: true })
  similarityIndexedRunId?: string

  @Column({ type: 'timestamptz', nullable: true })
  similarityIndexedAt?: Date

  @Column({ type: 'text', nullable: true })
  similarityIndexError?: string
}

@Entity(bomArtifactTableName('drawing_extraction_run'))
@Index(['tenantId', 'organizationId', 'documentId', 'sequence'], { unique: true })
@Index(['tenantId', 'organizationId', 'status'])
export class DrawingExtractionRun extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  documentId!: string

  @Column({ type: 'integer' })
  sequence!: number

  @Column({ type: 'boolean', default: true })
  current!: boolean

  @Column({ type: 'varchar', nullable: true })
  supersedesRunId?: string

  @Column({ type: 'varchar', default: 'uploaded' })
  status!: DrawingRunStatus

  @Column({ type: 'varchar', nullable: true })
  categoryCode?: string

  @Column({ type: 'real', nullable: true })
  classificationConfidence?: number

  @Column({ type: 'real', nullable: true })
  secondCandidateConfidence?: number

  @Column({ type: 'jsonb', nullable: true })
  classificationCandidates?: { categoryCode: string; confidence: number }[]

  @Column({ type: 'text', nullable: true })
  classificationEvidenceText?: string

  @Column({ type: 'jsonb', nullable: true })
  classificationEvidenceLocator?: DrawingEvidenceLocator

  @Column({ type: 'jsonb', nullable: true })
  pageOrientations?: { [page: string]: DrawingPageOrientation }

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  cropInspections!: Partial<Record<DrawingPageCropName, DrawingCropInspection>>

  @Column({ type: 'varchar', nullable: true })
  registryVersion?: string

  @Column({ type: 'varchar', nullable: true })
  ontologyResourceId?: string

  @Column({ type: 'varchar', nullable: true })
  ontologySnapshotId?: string

  @Column({ type: 'varchar', nullable: true })
  ontologyGraphVersion?: string

  @Column({ type: 'varchar', nullable: true })
  assistantTaskId?: string

  @Column({ type: 'varchar', nullable: true })
  queueJobId?: string

  @Column({ type: 'timestamptz', nullable: true })
  queuedAt?: Date

  @Column({ type: 'varchar', nullable: true })
  assistantConversationId?: string

  @Column({ type: 'varchar', nullable: true })
  assistantThreadId?: string

  @Column({ type: 'varchar', nullable: true })
  assistantExecutionId?: string

  @Column({ type: 'varchar', nullable: true })
  modelName?: string

  @Column({ type: 'integer', default: 0 })
  observationCount!: number

  @Column({ type: 'integer', default: 0 })
  characteristicCount!: number

  @Column({ type: 'integer', default: 0 })
  issueCount!: number

  @Column({ type: 'text', nullable: true })
  errorCode?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  startedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}

@Entity(bomArtifactTableName('drawing_attribute_observation'))
@Index(['tenantId', 'organizationId', 'runId', 'attributeCode'])
@Index(['tenantId', 'organizationId', 'runId', 'componentPath'])
export class DrawingAttributeObservation extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  documentId!: string

  @Column({ type: 'varchar' })
  runId!: string

  @Column({ type: 'varchar' })
  rawAttributeName!: string

  @Column({ type: 'text' })
  rawValue!: string

  @Column({ type: 'varchar', nullable: true })
  rawUnit?: string

  @Column({ type: 'text' })
  evidenceText!: string

  @Column({ type: 'varchar', nullable: true })
  attributeCode?: string

  @Column({ type: 'varchar', nullable: true })
  componentPath?: string

  @Column({ type: 'integer', default: 1 })
  occurrenceIndex!: number

  @Column({ type: 'varchar' })
  region!: string

  @Column({ type: 'varchar' })
  method!: DrawingExtractionMethod

  @Column({ type: 'real' })
  confidence!: number

  @Column({ type: 'varchar', default: 'positive' })
  polarity!: 'positive' | 'negative' | 'uncertain'

  @Column({ type: 'integer' })
  page!: number

  @Column({ type: 'jsonb' })
  locator!: DrawingEvidenceLocator

  @Column({ type: 'varchar', nullable: true })
  mappingStatus?: 'exact' | 'alias' | 'ambiguous' | 'unknown'
}

@Entity(bomArtifactTableName('drawing_material_characteristic'))
@Index(['tenantId', 'organizationId', 'runId', 'attributeCode', 'componentPath'])
@Index(['tenantId', 'organizationId', 'materialNo', 'status'])
export class DrawingMaterialCharacteristic extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  documentId!: string

  @Column({ type: 'varchar' })
  runId!: string

  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'varchar' })
  categoryCode!: string

  @Column({ type: 'varchar' })
  registryVersion!: string

  @Column({ type: 'varchar' })
  attributeCode!: string

  @Column({ type: 'varchar', nullable: true })
  componentPath?: string

  @Column({ type: 'jsonb' })
  normalizedValue!: DrawingNormalizedValue

  @Column({ type: 'text' })
  displayValue!: string

  @Column({ type: 'varchar', nullable: true })
  unit?: string

  @Column({ type: 'varchar', default: 'candidate' })
  status!: DrawingCharacteristicStatus

  @Column({ type: 'real', nullable: true })
  confidence?: number

  @Column({ type: 'varchar', default: 'direct' })
  origin!: 'direct' | 'derived' | 'human'

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  sourceObservationIds!: string[]

  @Column({ type: 'jsonb', nullable: true })
  derivationRule?: DrawingRegistryRule

  @Column({ type: 'varchar', nullable: true })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date

  @Column({ type: 'text', nullable: true })
  reviewComment?: string
}

@Entity(bomArtifactTableName('drawing_review_issue'))
@Index(['tenantId', 'organizationId', 'runId', 'status'])
@Index(['tenantId', 'organizationId', 'type'])
export class DrawingReviewIssue extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  documentId!: string

  @Column({ type: 'varchar' })
  runId!: string

  @Column({ type: 'varchar' })
  type!: DrawingReviewIssueType

  @Column({ type: 'varchar', default: 'warning' })
  severity!: 'info' | 'warning' | 'error'

  @Column({ type: 'varchar', default: 'open' })
  status!: 'open' | 'resolved' | 'rejected'

  @Column({ type: 'varchar', nullable: true })
  attributeCode?: string

  @Column({ type: 'varchar', nullable: true })
  componentPath?: string

  @Column({ type: 'varchar', nullable: true })
  characteristicId?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  observationIds!: string[]

  @Column({ type: 'text' })
  message!: string

  @Column({ type: 'jsonb', nullable: true })
  details?: { [key: string]: string | number | boolean | null | string[] }

  @Column({ type: 'varchar', nullable: true })
  resolvedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt?: Date

  @Column({ type: 'text', nullable: true })
  resolutionComment?: string
}

@Entity(bomArtifactTableName('drawing_delivery_record'))
@Index(['tenantId', 'organizationId', 'documentId', 'target'])
@Index(['tenantId', 'organizationId', 'batchId', 'target'])
@Index(['tenantId', 'organizationId', 'status'])
export class DrawingDeliveryRecord extends DrawingScopedEntity {
  @Column({ type: 'varchar', nullable: true })
  documentId?: string

  @Column({ type: 'varchar', nullable: true })
  runId?: string

  @Column({ type: 'varchar', nullable: true })
  batchId?: string

  @Column({ type: 'varchar', nullable: true })
  snapshotId?: string

  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'varchar' })
  target!: 'material_master' | 'excel' | 'erp' | 'plm'

  @Column({ type: 'varchar', default: 'pending' })
  status!: 'pending' | 'succeeded' | 'failed' | 'not_configured'

  @Column({ type: 'jsonb', nullable: true })
  requestSummary?: { [key: string]: string | number | boolean | null }

  @Column({ type: 'varchar', nullable: true })
  targetReference?: string

  @Column({ type: 'jsonb', nullable: true })
  outputFileRef?: WorkspacePortableFileReference

  @Column({ type: 'varchar', nullable: true })
  errorCode?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt?: Date
}

@Entity(bomArtifactTableName('drawing_recognition_batch'))
@Index(['tenantId', 'organizationId', 'status'])
@Index(['tenantId', 'organizationId', 'parentBatchId', 'batchRevision'])
export class DrawingRecognitionBatch extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'integer', default: 1 })
  batchRevision!: number

  @Column({ type: 'varchar', nullable: true })
  parentBatchId?: string

  @Column({ type: 'varchar', default: 'draft' })
  status!: DrawingRecognitionBatchStatus

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  snapshotId?: string

  @Column({ type: 'varchar', nullable: true })
  sealedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  sealedAt?: Date
}

@Entity(bomArtifactTableName('drawing_recognition_batch_item'))
@Index(['tenantId', 'organizationId', 'batchId', 'documentId'], { unique: true })
@Index(['tenantId', 'organizationId', 'documentId'])
export class DrawingRecognitionBatchItem extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  batchId!: string

  @Column({ type: 'varchar' })
  documentId!: string

  @Column({ type: 'varchar', nullable: true })
  trackedRunId?: string

  @Column({ type: 'varchar', nullable: true })
  materialNoOverride?: string
}

@Entity(bomArtifactTableName('drawing_batch_material_characteristic'))
@Index(['tenantId', 'organizationId', 'batchId', 'categoryCode', 'registryVersion', 'materialKey', 'cellKey'], {
  unique: true
})
@Index(['tenantId', 'organizationId', 'batchId', 'status'])
export class DrawingBatchMaterialCharacteristic extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  batchId!: string

  @Column({ type: 'varchar' })
  materialKey!: string

  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'varchar' })
  categoryCode!: string

  @Column({ type: 'varchar' })
  registryVersion!: string

  @Column({ type: 'varchar' })
  attributeCode!: string

  @Column({ type: 'varchar', nullable: true })
  componentPath?: string

  @Column({ type: 'varchar' })
  cellKey!: string

  @Column({ type: 'jsonb', nullable: true })
  normalizedValue?: DrawingNormalizedValue

  @Column({ type: 'text', nullable: true })
  displayValue?: string

  @Column({ type: 'varchar', nullable: true })
  unit?: string

  @Column({ type: 'varchar', default: 'candidate' })
  status!: DrawingBatchCharacteristicStatus

  @Column({ type: 'real', nullable: true })
  confidence?: number

  @Column({ type: 'varchar', default: 'source' })
  origin!: 'source' | 'human'

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  sourceCharacteristicIds!: string[]

  @Column({ type: 'varchar', nullable: true })
  selectedSourceCharacteristicId?: string

  @Column({ type: 'varchar', default: '' })
  sourceFingerprint!: string

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date
}

@Entity(bomArtifactTableName('drawing_batch_material_edit_event'))
@Index(['tenantId', 'organizationId', 'batchId', 'createdAt'])
export class DrawingBatchMaterialEditEvent extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  batchId!: string

  @Column({ type: 'varchar' })
  action!: 'material_no_changed' | 'characteristic_changed' | 'source_selected'

  @Column({ type: 'varchar', nullable: true })
  subjectId?: string

  @Column({ type: 'varchar', nullable: true })
  materialKey?: string

  @Column({ type: 'jsonb', nullable: true })
  before?: { [key: string]: string | number | boolean | null }

  @Column({ type: 'jsonb', nullable: true })
  after?: { [key: string]: string | number | boolean | null }

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  sourceCharacteristicIds!: string[]

  @Column({ type: 'text', nullable: true })
  comment?: string

  @Column({ type: 'integer' })
  revision!: number
}

@Entity(bomArtifactTableName('drawing_batch_snapshot'))
@Index(['tenantId', 'organizationId', 'batchId', 'batchRevision'], { unique: true })
@Index(['tenantId', 'organizationId', 'contentHash'])
export class DrawingBatchSnapshot extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  batchId!: string

  @Column({ type: 'integer' })
  batchRevision!: number

  @Column({ type: 'integer', default: 1 })
  schemaVersion!: 1

  @Column({ type: 'varchar' })
  contentHash!: string

  @Column({ type: 'jsonb' })
  payload!: DrawingBatchQuoteSnapshotV1
}

@Entity(bomArtifactTableName('drawing_standardization_case'))
@Index(['tenantId', 'organizationId', 'snapshotId'], { unique: true })
@Index(['tenantId', 'organizationId', 'status', 'createdAt'])
export class DrawingStandardizationCase extends DrawingScopedEntity {
  @Column({ type: 'uuid' })
  batchId!: string

  @Column({ type: 'uuid' })
  snapshotId!: string

  @Column({ type: 'varchar' })
  snapshotContentHash!: string

  @Column({ type: 'uuid', nullable: true })
  importBatchId?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  sourceRecordIds!: string[]

  @Column({ type: 'varchar', default: 'submitted' })
  status!: 'submitted' | 'review_required' | 'standardized' | 'failed' | 'cancelled'

  @Column({ type: 'integer', default: 0 })
  materialCount!: number

  @Column({ type: 'integer', default: 0 })
  evidenceCount!: number

  @Column({ type: 'varchar', nullable: true })
  errorCode?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('drawing_similarity_search_run'))
@Index(['tenantId', 'organizationId', 'queryDocumentId', 'createdAt'])
@Index(['tenantId', 'organizationId', 'status'])
export class DrawingSimilaritySearchRun extends DrawingScopedEntity {
  @Column({ type: 'varchar' })
  queryDocumentId!: string

  @Column({ type: 'varchar', nullable: true })
  queryRunId?: string

  @Column({ type: 'varchar', default: 'waiting_for_extraction' })
  status!: DrawingSimilaritySearchStatus

  @Column({ type: 'varchar', nullable: true })
  queueJobId?: string

  @Column({ type: 'integer', default: 10 })
  topK!: number

  @Column({ type: 'real', default: 0.25 })
  minScore!: number

  @Column({ type: 'jsonb' })
  configSnapshot!: {
    knowledgebaseId?: string
    structuredWeight: number
    semanticWeight: number
    needsReviewPenalty: number
  }

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  candidates!: DrawingSimilarityCandidateDto[]

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  warnings!: string[]

  @Column({ type: 'text', nullable: true })
  errorCode?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  requestedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  startedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}

export const DRAWING_MATERIAL_CHARACTERISTIC_ENTITIES = [
  DrawingMaterialCategory,
  DrawingRegistryVersion,
  DrawingRegistrySyncRun,
  DrawingRegistryAuditEvent,
  DrawingAttributeDefinition,
  DrawingOutputMappingProfile,
  DrawingAttributeProposal,
  DrawingSourceDocument,
  DrawingExtractionRun,
  DrawingAttributeObservation,
  DrawingMaterialCharacteristic,
  DrawingReviewIssue,
  DrawingDeliveryRecord,
  DrawingRecognitionBatch,
  DrawingRecognitionBatchItem,
  DrawingBatchMaterialCharacteristic,
  DrawingBatchMaterialEditEvent,
  DrawingBatchSnapshot,
  DrawingStandardizationCase,
  DrawingSimilaritySearchRun
]

// Compatibility aliases for callers that have not yet adopted the pricing-domain names.
export {
  MaterialPriceCondition as DrawingMaterialPriceEntry,
  MaterialPriceList as DrawingMaterialPriceList
} from '../material-pricing/material-pricing.entities'
