import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type {
  AggregateStatus,
  EvidenceReference,
  EvidenceSourceType,
  JsonObject,
  JsonValue,
  LifecycleBlocker,
  LifecycleCaseType,
  LifecycleStage,
  RequirementStatus,
  RiskLevel,
  VersionBundle
} from '../../domain/types'
import type { FlowRouteDecisionMap } from '../../domain/flow-template.registry'
import { LifecycleScopedEntity } from './base.entity'

export type LifecycleAgentWorkflow = 'requirement_extraction' | 'flow_node'

@Entity(lifecycleTableName('case'))
@Index(['scopeKey', 'caseNo'], { unique: true })
@Index(['tenantId', 'organizationId', 'stage'])
@Index('UQ_lifecycle_case_workspace_project', ['workspaceProjectId'], { unique: true })
export class LifecycleCaseEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid', nullable: true })
  workspaceProjectId?: string | null

  @Column({ type: 'varchar', length: 16, nullable: true })
  projectProvisioningStatus?: 'pending' | 'ready' | null

  // Legacy Cases may acquire their Project through a different user or Assistant.
  @Column({ type: 'varchar', nullable: true })
  projectProvisioningUserId?: string | null

  @Column({ type: 'varchar', nullable: true })
  projectProvisioningXpertId?: string | null

  @Column({ type: 'varchar', length: 80 })
  caseNo!: string

  @Column({ type: 'varchar', length: 240 })
  title!: string

  @Column({ type: 'varchar', length: 32, default: 'bom' })
  caseType!: LifecycleCaseType

  @Column({ type: 'varchar', nullable: true })
  customerCode?: string

  @Column({ type: 'varchar', nullable: true })
  productFamily?: string

  @Column({ type: 'varchar', default: 'inquiry_draft' })
  stage!: LifecycleStage

  @Column({ type: 'varchar', length: 120 })
  flowTemplateKey!: string

  @Column({ type: 'int' })
  flowTemplateVersion!: number

  @Column({ type: 'int', default: 0 })
  flowRouteRevision!: number

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  flowDecisions!: FlowRouteDecisionMap

  @Column({ type: 'varchar', default: 'draft' })
  status!: AggregateStatus

  @Column({ type: 'int', default: 1 })
  revision!: number

  @Column({ type: 'uuid', nullable: true })
  baselineId?: string

  @Column({ type: 'uuid', nullable: true })
  technicalBomId?: string

  @Column({ type: 'uuid', nullable: true })
  selectedPbomRootId?: string

  @Column({ type: 'uuid', nullable: true })
  pbomMatchRunId?: string

  @Column({ type: 'uuid', nullable: true })
  pbomSelectionId?: string

  @Column({ type: 'uuid', nullable: true })
  quotationId?: string

  @Column({ type: 'uuid', nullable: true })
  contractId?: string

  @Column({ type: 'uuid', nullable: true })
  productionReleaseId?: string

  @Column({ type: 'uuid', nullable: true })
  technicalNoticeId?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  blockers!: LifecycleBlocker[]

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  versionBundle!: VersionBundle
}

@Entity(lifecycleTableName('source_document'))
@Index(['tenantId', 'organizationId', 'caseId', 'sourceType'])
@Index(['tenantId', 'organizationId', 'contentHash'])
@Index(['scopeKey', 'caseId', 'knowledgeDocumentId'], { unique: true })
export class LifecycleSourceDocumentEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'varchar' })
  sourceType!: EvidenceSourceType

  @Column({ type: 'varchar', length: 300 })
  name!: string

  @Column({ type: 'varchar', nullable: true })
  fileId?: string

  @Column({ type: 'varchar', nullable: true })
  contentHash?: string

  @Column({ type: 'varchar', default: 'registered' })
  status!: 'registered' | 'recognizing' | 'processing' | 'recognized' | 'failed' | 'reviewed'

  @Column({ type: 'varchar', nullable: true })
  platformStatus?: string

  @Column({ type: 'double precision', nullable: true })
  processingProgress?: number

  @Column({ type: 'varchar', length: 500, nullable: true })
  processMessage?: string

  @Column({ type: 'varchar', length: 120, nullable: true })
  processorType?: string

  @Column({ type: 'varchar', length: 200, nullable: true })
  snapshotRevision?: string

  @Column({ type: 'int', nullable: true })
  chunkCount?: number

  @Column({ type: 'varchar', nullable: true })
  recognitionProvider?: string

  @Column({ type: 'double precision', nullable: true })
  recognitionConfidence?: number

  @Column({ type: 'jsonb', nullable: true })
  recognitionSnapshot?: JsonObject

  @Column({ type: 'varchar', nullable: true })
  knowledgebaseId?: string

  @Column({ type: 'varchar', nullable: true })
  knowledgeDocumentId?: string

  @Column({ type: 'varchar', nullable: true })
  folderId?: string

  @Column({ type: 'varchar', length: 1000, nullable: true })
  folderPathSnapshot?: string
}

@Entity(lifecycleTableName('requirement_baseline'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
export class RequirementBaselineEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'int' })
  revision!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: AggregateStatus

  @Column({ type: 'text' })
  changeSummary!: string

  /** The immutable completed/initial extraction snapshot currently shown to users and downstream gates. */
  @Column({ type: 'uuid', nullable: true })
  activeExtractionRunId?: string

  @Column({ type: 'timestamptz', nullable: true })
  lockedAt?: Date

  @Column({ type: 'varchar', nullable: true })
  lockedById?: string
}

@Entity(lifecycleTableName('requirement_item'))
@Index(['scopeKey', 'baselineId', 'scopeId', 'requirementKey'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId', 'status'])
export class RequirementItemEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'varchar' })
  requirementKey!: string

  @Column({ type: 'varchar', length: 180, default: 'case' })
  scopeId!: string

  @Column({ type: 'varchar', nullable: true })
  productLineKey?: string

  @Column({ type: 'varchar' })
  category!: string

  @Column({ type: 'jsonb' })
  rawValue!: JsonValue

  @Column({ type: 'jsonb' })
  normalizedValue!: JsonValue

  @Column({ type: 'varchar', nullable: true })
  unit?: string

  @Column({ type: 'varchar', default: 'candidate' })
  status!: RequirementStatus

  @Column({ type: 'varchar', default: 'medium' })
  riskLevel!: RiskLevel

  @Column({ type: 'double precision', nullable: true })
  confidence?: number

  @Column({ type: 'jsonb', nullable: true })
  confidenceBreakdown?: JsonObject

  @Column({ type: 'varchar', default: 'low' })
  confidenceBand!: 'high' | 'medium' | 'low'

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  evidence!: EvidenceReference[]

  @Column({ type: 'uuid', nullable: true })
  extractionRunId?: string

  @Column({ type: 'uuid', nullable: true })
  extractionContractId?: string

  @Column({ type: 'varchar', nullable: true })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date

  @Column({ type: 'text', nullable: true })
  reviewComment?: string
}

/**
 * Durable correlation between a lifecycle Case and a platform Assistant run.
 *
 * The conversation and execution themselves remain platform-owned. This table
 * only keeps the identifiers required for audit traceability and for reopening
 * the exact run in the host ChatKit.
 */
@Entity(lifecycleTableName('agent_execution'))
@Index(['scopeKey', 'caseId', 'workflow', 'createdAt'])
@Index(['scopeKey', 'requestId'])
export class LifecycleAgentExecutionEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 64, nullable: true })
  dispatchInputDigest?: string

  @Column({ type: 'varchar', length: 240, nullable: true })
  dispatchClientMessageId?: string

  @Column({ type: 'timestamptz', nullable: true })
  dispatchStartedAt?: Date

  @Column({ type: 'uuid', nullable: true })
  productLineId?: string

  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid', nullable: true })
  baselineId?: string

  @Column({ type: 'varchar', length: 80 })
  workflow!: LifecycleAgentWorkflow

  @Column({ type: 'varchar', length: 120, nullable: true })
  flowTemplateKey?: string

  @Column({ type: 'int', nullable: true })
  flowTemplateVersion?: number

  @Column({ type: 'varchar', length: 160, nullable: true })
  nodeKey?: string

  @Column({ type: 'varchar', length: 120, nullable: true })
  executionProfileKey?: string

  @Column({ type: 'int', nullable: true })
  flowRouteRevision?: number

  @Column({ type: 'int', nullable: true })
  expectedCaseRevision?: number

  @Column({ type: 'int', nullable: true })
  resultCaseRevision?: number

  @Column({ type: 'varchar', length: 128, nullable: true })
  operationId?: string

  @Column({ type: 'varchar', length: 120, nullable: true })
  agentKey?: string

  @Column({ type: 'varchar', nullable: true })
  requestingXpertId?: string

  @Column({ type: 'varchar', nullable: true })
  executorXpertId?: string

  @Column({ type: 'varchar', length: 160, nullable: true })
  executorAssistantTemplateKey?: string

  @Column({ type: 'varchar', length: 240, nullable: true })
  executorAssistantTitle?: string

  @Column({ type: 'varchar', length: 80, nullable: true })
  executorPublishedVersion?: string

  @Column({ type: 'varchar', length: 40, nullable: true })
  dispatchMode?: 'current_primary' | 'workbench_external' | 'chat_external'

  @Column({ type: 'varchar', length: 40, nullable: true })
  runtimeBinding?: 'current_primary' | 'external_assistant' | 'orchestrator_child'

  @Column({ type: 'varchar', nullable: true })
  parentExecutionId?: string

  @Column({ type: 'varchar', length: 128 })
  requestId!: string

  @Column({ type: 'varchar', nullable: true })
  taskId?: string

  @Column({ type: 'varchar', nullable: true })
  executionId?: string

  @Column({ type: 'varchar', nullable: true })
  threadId?: string

  @Column({ type: 'varchar', length: 32, default: 'queued' })
  status!: 'queued' | 'running' | 'succeeded' | 'failed' | 'interrupted' | 'unknown'

  @Column({ type: 'text', nullable: true })
  errorMessage?: string | null

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}
