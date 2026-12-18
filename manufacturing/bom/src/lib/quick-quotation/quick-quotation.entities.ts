import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'
import { bomArtifactTableName } from '../constants'
import type { PricingEvidence, PricingStatus } from '../material-ontology/contracts'
import type {
  ConfigurationFactSourceType,
  ConfigurationFactStatus,
  QuickCostingAssumptions,
  QuickCostingRevisionStatus,
  QuickCostingSummary,
  QuickQuoteFeatureConfirmationPolicy,
  QuickQuoteFeatureMatchPolicy,
  QuickQuoteFeatureSourceKind,
  QuickQuotationEvidenceReference,
  QuickQuotationFactValue,
  QuickQuotationProjectStatus,
  QuickQuotationRevisionStatus,
  QuickQuotationSourceDocumentStatus,
  QuickQuotationSourceDocumentType,
  SuperBomFeatureValueType,
  SuperBomNodeType,
  SuperBomRuleAction,
  SuperBomRuleActionPayload,
  SuperBomRuleCondition,
  SuperBomRuleTraceEntry,
  SuperBomStructureIntentDto,
  SuperBomVersionStatus,
  TechnicalBomChangeAction,
  TechnicalBomComponentContextSnapshotV1,
  TechnicalBomLineStatus,
  TechnicalBomProjectionStatus,
  TechnicalBomRevisionStatus,
  TechnicalBomValidationIssue
} from './quick-quotation.types'

export abstract class QuickQuotationScopedEntity {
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

@Entity(bomArtifactTableName('quick_quote_super_bom_family'))
@Index(['tenantId', 'organizationId', 'code'], { unique: true })
@Index(['tenantId', 'organizationId', 'status'])
export class QuickQuoteSuperBomFamily extends QuickQuotationScopedEntity {
  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'text', nullable: true })
  description?: string

  @Column({ type: 'varchar', default: 'active' })
  status!: 'active' | 'inactive'

  @Column({ type: 'uuid', nullable: true })
  activeVersionId?: string
}

@Entity(bomArtifactTableName('quick_quote_super_bom_version'))
@Index(['tenantId', 'organizationId', 'familyId', 'version'], { unique: true })
@Index(['tenantId', 'organizationId', 'familyId', 'status'])
export class QuickQuoteSuperBomVersion extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  familyId!: string

  @Column({ type: 'varchar' })
  version!: string

  @Column({ type: 'varchar', default: 'draft' })
  status!: SuperBomVersionStatus

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'uuid', nullable: true })
  baseVersionId?: string

  @Column({ type: 'text', nullable: true })
  changeSummary?: string

  @Column({ type: 'varchar', nullable: true })
  contentHash?: string

  @Column({ type: 'varchar', nullable: true })
  publishedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt?: Date
}

@Entity(bomArtifactTableName('quick_quote_feature_definition'))
@Index(['tenantId', 'organizationId', 'versionId', 'key'], { unique: true })
export class QuickQuoteFeatureDefinition extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  versionId!: string

  @Column({ type: 'varchar' })
  key!: string

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'text', nullable: true })
  description?: string

  @Column({ type: 'varchar', default: 'string' })
  valueType!: SuperBomFeatureValueType

  @Column({ type: 'boolean', default: false })
  required!: boolean

  @Column({
    type: 'jsonb',
    default: () => `'${JSON.stringify({ mode: 'exact', requiredForMatch: false, weight: 1, missingPolicy: 'warn' })}'::jsonb`
  })
  matchPolicy!: QuickQuoteFeatureMatchPolicy

  @Column({ type: 'integer', default: 0 })
  position!: number

  @Column({ type: 'boolean', default: true })
  active!: boolean
}

@Entity(bomArtifactTableName('quick_quote_feature_source_binding'))
@Index(
  ['tenantId', 'organizationId', 'versionId', 'sourceKind', 'sourceCategoryCode', 'sourceAttributeCode'],
  { unique: true }
)
@Index(['tenantId', 'organizationId', 'versionId', 'featureKey'])
export class QuickQuoteFeatureSourceBinding extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  versionId!: string

  @Column({ type: 'varchar' })
  featureKey!: string

  @Column({ type: 'varchar' })
  sourceKind!: QuickQuoteFeatureSourceKind

  @Column({ type: 'varchar', default: '' })
  sourceCategoryCode!: string

  @Column({ type: 'varchar' })
  sourceAttributeCode!: string

  @Column({ type: 'integer', default: 100 })
  priority!: number

  @Column({ type: 'varchar', default: 'manual' })
  confirmationPolicy!: QuickQuoteFeatureConfirmationPolicy

  @Column({ type: 'boolean', default: true })
  active!: boolean
}

@Entity(bomArtifactTableName('quick_quote_feature_option'))
@Index(['tenantId', 'organizationId', 'featureId', 'code'], { unique: true })
export class QuickQuoteFeatureOption extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  featureId!: string

  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  label!: string

  @Column({ type: 'jsonb' })
  value!: QuickQuotationFactValue

  @Column({ type: 'integer', default: 0 })
  position!: number

  @Column({ type: 'boolean', default: true })
  active!: boolean
}

@Entity(bomArtifactTableName('quick_quote_super_bom_node'))
@Index(['tenantId', 'organizationId', 'versionId', 'nodeKey'], { unique: true })
@Index(['tenantId', 'organizationId', 'versionId', 'parentNodeKey'])
export class QuickQuoteSuperBomNode extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  versionId!: string

  @Column({ type: 'varchar' })
  nodeKey!: string

  @Column({ type: 'varchar', nullable: true })
  parentNodeKey?: string

  @Column({ type: 'varchar', default: 'material' })
  nodeType!: SuperBomNodeType

  /**
   * @deprecated Historical storage only. Super BOM structures no longer own
   * concrete material numbers; Standard PBOM candidates do.
   */
  @Column({ type: 'varchar', nullable: true, select: false })
  materialNo?: string

  @Column({ type: 'text' })
  description!: string

  @Column({ type: 'text', nullable: true })
  specification?: string

  @Column({ type: 'double precision', default: 1 })
  quantity!: number

  @Column({ type: 'varchar', default: 'PC' })
  unit!: string

  @Column({ type: 'boolean', default: true })
  baseIncluded!: boolean

  @Column({ type: 'integer', default: 0 })
  position!: number

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  metadata!: Record<string, string | number | boolean | null>
}

@Entity(bomArtifactTableName('quick_quote_super_bom_rule'))
@Index(['tenantId', 'organizationId', 'versionId', 'code'], { unique: true })
@Index(['tenantId', 'organizationId', 'versionId', 'priority'])
export class QuickQuoteSuperBomRule extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  versionId!: string

  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'integer', default: 100 })
  priority!: number

  @Column({ type: 'varchar' })
  targetNodeKey!: string

  @Column({ type: 'varchar' })
  action!: SuperBomRuleAction

  @Column({ type: 'jsonb' })
  condition!: SuperBomRuleCondition

  @Column({ type: 'jsonb', nullable: true })
  payload?: SuperBomRuleActionPayload

  @Column({ type: 'boolean', default: true })
  active!: boolean

  @Column({ type: 'text', nullable: true })
  explanation?: string
}

@Entity(bomArtifactTableName('quick_quotation_project'))
@Index(['tenantId', 'organizationId', 'projectNo'], { unique: true })
@Index(['tenantId', 'organizationId', 'status', 'updatedAt'])
export class QuickQuotationProject extends QuickQuotationScopedEntity {
  @Column({ type: 'varchar' })
  projectNo!: string

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'varchar', nullable: true })
  customerName?: string

  @Column({ type: 'uuid', nullable: true })
  copiedFromProjectId?: string

  @Column({ type: 'uuid' })
  familyId!: string

  @Column({ type: 'uuid' })
  superBomVersionId!: string

  @Column({ type: 'varchar', default: 'draft' })
  status!: QuickQuotationProjectStatus

  @Column({ type: 'double precision', default: 1 })
  quantity!: number

  @Column({ type: 'uuid', nullable: true })
  currentPbomMatchRunId?: string

  @Column({ type: 'uuid', nullable: true })
  currentPbomMatchId?: string

  @Column({ type: 'uuid', nullable: true })
  selectedPbomRootId?: string

  @Column({ type: 'varchar', nullable: true })
  selectedPbomCandidateKey?: string

  @Column({ type: 'uuid', nullable: true })
  currentTechnicalRevisionId?: string

  @Column({ type: 'uuid', nullable: true })
  currentCostingRevisionId?: string

  @Column({ type: 'uuid', nullable: true })
  currentQuotationRevisionId?: string

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('quick_quote_source_document'))
@Index(['tenantId', 'organizationId', 'projectId', 'createdAt'])
@Index(['tenantId', 'organizationId', 'drawingDocumentId'])
export class QuickQuotationSourceDocument extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  projectId!: string

  @Column({ type: 'varchar' })
  type!: QuickQuotationSourceDocumentType

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'uuid', nullable: true })
  drawingDocumentId?: string

  @Column({ type: 'jsonb', nullable: true })
  file?: WorkspacePortableFileReference

  @Column({ type: 'varchar', nullable: true })
  understoodFileId?: string

  @Column({ type: 'varchar', nullable: true })
  fileAssetId?: string

  @Column({ type: 'uuid', nullable: true })
  extractionExecutionId?: string

  @Column({ type: 'varchar', default: 'linked' })
  status!: QuickQuotationSourceDocumentStatus

  @Column({ type: 'varchar', nullable: true })
  errorCode?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string
}

@Entity(bomArtifactTableName('quick_quote_configuration_fact'))
@Index(['tenantId', 'organizationId', 'projectId', 'key', 'sourceType', 'sourceReference'], { unique: true })
@Index(['tenantId', 'organizationId', 'projectId', 'status'])
export class QuickQuotationConfigurationFact extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  projectId!: string

  @Column({ type: 'varchar' })
  key!: string

  @Column({ type: 'jsonb' })
  value!: QuickQuotationFactValue

  @Column({ type: 'varchar' })
  sourceType!: ConfigurationFactSourceType

  @Column({ type: 'varchar', default: 'candidate' })
  status!: ConfigurationFactStatus

  @Column({ type: 'real', nullable: true })
  confidence?: number

  @Column({ type: 'jsonb', nullable: true })
  evidence?: QuickQuotationEvidenceReference

  @Column({ type: 'varchar', default: '' })
  sourceReference!: string

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date
}

@Entity(bomArtifactTableName('quick_quote_technical_bom_revision'))
@Index(['tenantId', 'organizationId', 'projectId', 'revisionNo'], { unique: true })
@Index(['tenantId', 'organizationId', 'projectId', 'status'])
export class QuickQuoteTechnicalBomRevision extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  projectId!: string

  @Column({ type: 'integer' })
  revisionNo!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: TechnicalBomRevisionStatus

  @Column({ type: 'uuid' })
  sourceSuperBomVersionId!: string

  @Column({ type: 'uuid' })
  sourcePbomRootId!: string

  @Column({ type: 'uuid' })
  sourcePbomMatchRunId!: string

  @Column({ type: 'uuid' })
  sourcePbomMatchId!: string

  @Column({ type: 'varchar' })
  sourcePbomCandidateKey!: string

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  structureSnapshot!: SuperBomStructureIntentDto

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  factSnapshot!: Array<{ key: string; value: QuickQuotationFactValue; sourceType: ConfigurationFactSourceType }>

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  componentContextSnapshot!: TechnicalBomComponentContextSnapshotV1

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  validationIssues!: TechnicalBomValidationIssue[]

  @Column({ type: 'integer', default: 0 })
  lineCount!: number

  @Column({ type: 'varchar', nullable: true })
  lockedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  lockedAt?: Date
}

@Entity(bomArtifactTableName('quick_quote_technical_bom_line'))
@Index(['tenantId', 'organizationId', 'revisionId', 'lineKey'], { unique: true })
@Index(['tenantId', 'organizationId', 'revisionId', 'parentLineKey'])
@Index(['tenantId', 'organizationId', 'materialNo'])
export class QuickQuoteTechnicalBomLine extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  revisionId!: string

  @Column({ type: 'varchar' })
  lineKey!: string

  @Column({ type: 'varchar', nullable: true })
  parentLineKey?: string

  @Column({ type: 'varchar', nullable: true })
  sourceNodeKey?: string

  @Column({ type: 'varchar', nullable: true })
  sourceRoleKey?: string

  @Column({ type: 'varchar', nullable: true })
  projectionStatus?: TechnicalBomProjectionStatus

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  projectionEvidence!: string[]

  @Column({ type: 'varchar', default: 'material' })
  nodeType!: SuperBomNodeType

  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'text' })
  description!: string

  @Column({ type: 'text', nullable: true })
  specification?: string

  @Column({ type: 'double precision', default: 1 })
  quantity!: number

  @Column({ type: 'varchar', default: 'PC' })
  unit!: string

  @Column({ type: 'integer', default: 0 })
  position!: number

  @Column({ type: 'integer', default: 0 })
  level!: number

  @Column({ type: 'varchar', default: 'active' })
  status!: TechnicalBomLineStatus

  @Column({ type: 'varchar', default: 'pbom' })
  sourceType!: 'pbom' | 'drawing' | 'manual'

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  sourceReferences!: string[]

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  ruleTrace!: SuperBomRuleTraceEntry[]

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('quick_quote_technical_bom_change'))
@Index(['tenantId', 'organizationId', 'technicalRevisionId', 'createdAt'])
export class QuickQuoteTechnicalBomChange extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  technicalRevisionId!: string

  @Column({ type: 'uuid', nullable: true })
  lineId?: string

  @Column({ type: 'varchar' })
  action!: TechnicalBomChangeAction

  @Column({ type: 'jsonb', nullable: true })
  before?: Record<string, string | number | boolean | null>

  @Column({ type: 'jsonb', nullable: true })
  after?: Record<string, string | number | boolean | null>

  @Column({ type: 'text', nullable: true })
  comment?: string
}

@Entity(bomArtifactTableName('quick_quote_costing_revision'))
@Index(['tenantId', 'organizationId', 'projectId', 'revisionNo'], { unique: true })
@Index(['tenantId', 'organizationId', 'projectId', 'status'])
export class QuickQuoteCostingRevision extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  projectId!: string

  @Column({ type: 'uuid' })
  technicalBomRevisionId!: string

  @Column({ type: 'integer' })
  revisionNo!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: QuickCostingRevisionStatus

  @Column({ type: 'jsonb' })
  assumptions!: QuickCostingAssumptions

  @Column({ type: 'jsonb' })
  summary!: QuickCostingSummary

  @Column({ type: 'varchar', nullable: true })
  lockedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  lockedAt?: Date
}

@Entity(bomArtifactTableName('quick_quote_costing_line'))
@Index(['tenantId', 'organizationId', 'costingRevisionId', 'technicalBomLineId'], { unique: true })
@Index(['tenantId', 'organizationId', 'materialNo'])
export class QuickQuoteCostingLine extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  costingRevisionId!: string

  @Column({ type: 'uuid' })
  technicalBomLineId!: string

  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'text' })
  description!: string

  @Column({ type: 'double precision', default: 1 })
  quantity!: number

  @Column({ type: 'varchar', default: 'PC' })
  unit!: string

  @Column({ type: 'double precision', nullable: true })
  unitPrice?: number

  @Column({ type: 'uuid', nullable: true })
  priceListId?: string

  @Column({ type: 'uuid', nullable: true })
  priceEntryId?: string

  @Column({ type: 'uuid', nullable: true })
  canonicalMaterialId?: string

  @Column({ type: 'uuid', nullable: true })
  matchDecisionId?: string

  @Column({ type: 'uuid', nullable: true })
  matchedReferenceMaterialId?: string

  @Column({ type: 'uuid', nullable: true })
  priceConditionId?: string

  @Column({ type: 'varchar', nullable: true })
  matchRelationType?: string

  @Column({ type: 'double precision', nullable: true })
  matchScore?: number

  @Column({ type: 'double precision', nullable: true })
  matchConfidence?: number

  @Column({ type: 'double precision', nullable: true })
  sourceUnitPrice?: number

  @Column({ type: 'double precision', default: 0 })
  adjustmentRate!: number

  @Column({ type: 'jsonb', nullable: true })
  pricingEvidence?: PricingEvidence

  @Column({ type: 'double precision', default: 0 })
  materialCost!: number

  @Column({ type: 'double precision', default: 0 })
  scrapCost!: number

  @Column({ type: 'double precision', default: 0 })
  totalCost!: number

  @Column({ type: 'varchar', default: 'unpriced' })
  pricingStatus!: PricingStatus | 'priced'
}

@Entity(bomArtifactTableName('quick_quote_price_decision'))
@Index(['tenantId', 'organizationId', 'matchRunId', 'candidateMaterialId'], { unique: true })
@Index(['tenantId', 'organizationId', 'projectId', 'technicalBomLineId', 'status'])
export class QuickQuotePriceDecision extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  projectId!: string

  @Column({ type: 'uuid' })
  technicalBomLineId!: string

  @Column({ type: 'uuid' })
  matchRunId!: string

  @Column({ type: 'uuid' })
  candidateMaterialId!: string

  @Column({ type: 'uuid', nullable: true })
  agentJudgementId?: string

  @Column({ type: 'uuid' })
  priceConditionId!: string

  @Column({ type: 'varchar' })
  relationType!: 'substitute' | 'quote_analog'

  @Column({ type: 'double precision' })
  matchConfidence!: number

  @Column({ type: 'double precision' })
  sourceUnitPrice!: number

  @Column({ type: 'double precision', default: 0 })
  adjustmentRate!: number

  @Column({ type: 'double precision' })
  finalUnitPrice!: number

  @Column({ type: 'varchar' })
  currency!: string

  @Column({ type: 'integer' })
  matchRunRevision!: number

  @Column({ type: 'integer' })
  candidateRevision!: number

  @Column({ type: 'integer' })
  priceConditionRevision!: number

  @Column({ type: 'varchar', default: 'confirmed' })
  status!: 'confirmed' | 'rejected' | 'superseded' | 'stale'

  @Column({ type: 'varchar', nullable: true })
  confirmedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt?: Date

  @Column({ type: 'text' })
  comment!: string

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('quick_quote_quotation_revision'))
@Index(['tenantId', 'organizationId', 'projectId', 'revisionNo'], { unique: true })
@Index(['tenantId', 'organizationId', 'quotationNo'], { unique: true })
export class QuickQuoteQuotationRevision extends QuickQuotationScopedEntity {
  @Column({ type: 'uuid' })
  projectId!: string

  @Column({ type: 'uuid' })
  costingRevisionId!: string

  @Column({ type: 'varchar' })
  quotationNo!: string

  @Column({ type: 'integer' })
  revisionNo!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: QuickQuotationRevisionStatus

  @Column({ type: 'varchar', nullable: true })
  customerName?: string

  @Column({ type: 'timestamptz', nullable: true })
  validUntil?: Date

  @Column({ type: 'varchar', default: 'CNY' })
  currency!: string

  @Column({ type: 'double precision', default: 0 })
  amount!: number

  @Column({ type: 'double precision', default: 0 })
  taxAmount!: number

  @Column({ type: 'double precision', default: 0 })
  total!: number

  @Column({ type: 'double precision', default: 0 })
  grossMarginRate!: number

  @Column({ type: 'varchar', nullable: true })
  lockedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  lockedAt?: Date
}

export const QUICK_QUOTATION_ENTITIES = [
  QuickQuoteSuperBomFamily,
  QuickQuoteSuperBomVersion,
  QuickQuoteFeatureDefinition,
  QuickQuoteFeatureOption,
  QuickQuoteFeatureSourceBinding,
  QuickQuoteSuperBomNode,
  QuickQuoteSuperBomRule,
  QuickQuotationProject,
  QuickQuotationSourceDocument,
  QuickQuotationConfigurationFact,
  QuickQuoteTechnicalBomRevision,
  QuickQuoteTechnicalBomLine,
  QuickQuoteTechnicalBomChange,
  QuickQuoteCostingRevision,
  QuickQuoteCostingLine,
  QuickQuotePriceDecision,
  QuickQuoteQuotationRevision
] as const
