import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { EvidenceReference, JsonObject, JsonValue, RiskLevel } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

export type RequirementExtractionRunStatus =
  | 'collecting'
  | 'resolving'
  | 'review_ready'
  | 'completed'
  | 'failed'
  | 'superseded'
  | 'discarded'

export type RequirementExtractionRunKind = 'initial' | 'supplemental'
export type RequirementExtractionRunMode = 'production' | 'test'
export type RequirementSupplementReason = 'missing' | 'low_confidence' | 'invalid' | 'user_requested'
export type RequirementObservationProvenance = 'original' | 'inherited' | 'new' | 'replacement'

export type RequirementObservationStatus = 'collected' | 'mapped' | 'unmapped' | 'invalid'
export type RequirementCandidateStatus = 'candidate' | 'conflict' | 'unmapped' | 'invalid'
export type RequirementExtractionSourceStatus = 'collecting' | 'completed' | 'failed'

@Entity(lifecycleTableName('requirement_extraction_contract'))
@Index(['scopeKey', 'baselineId'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId'])
export class RequirementExtractionContractEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'uuid', nullable: true })
  masterDataContextId?: string

  @Column({ type: 'varchar', length: 120 })
  productFamily!: string

  @Column({ type: 'varchar', length: 80 })
  contractVersion!: string

  @Column({ type: 'varchar', length: 120 })
  superBomVersionId!: string

  @Column({ type: 'varchar', length: 160 })
  superBomContentHash!: string

  @Column({ type: 'varchar', length: 80, nullable: true })
  ontologyVersion?: string

  @Column({ type: 'varchar', length: 160, nullable: true })
  ontologyContentHash?: string

  @Column({ type: 'varchar', length: 80 })
  requirementProfileVersion!: string

  @Column({ type: 'varchar', length: 80 })
  normalizationVersion!: string

  @Column({ type: 'jsonb' })
  snapshot!: JsonObject
}

@Entity(lifecycleTableName('requirement_extraction_run'))
@Index(['scopeKey', 'baselineId', 'createdAt'])
@Index(['scopeKey', 'baselineId', 'requestId'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId', 'status'])
export class RequirementExtractionRunEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'uuid' })
  contractId!: string

  @Column({ type: 'varchar', length: 40, default: 'collecting' })
  status!: RequirementExtractionRunStatus

  @Column({ type: 'varchar', length: 24, default: 'initial' })
  kind!: RequirementExtractionRunKind

  @Column({ type: 'varchar', length: 24, default: 'production' })
  mode!: RequirementExtractionRunMode

  @Column({ type: 'uuid', nullable: true })
  baseRunId?: string

  @Column({ type: 'uuid', nullable: true })
  rootRunId?: string

  @Column({ type: 'integer', default: 1 })
  sequence!: number

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  targetRequirementKeys!: string[]

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  targetSourceDocumentIds!: string[]

  @Column({ type: 'varchar', length: 32, nullable: true })
  supplementReason?: RequirementSupplementReason

  @Column({ type: 'varchar', length: 128 })
  requestId!: string

  @Column({ type: 'varchar', nullable: true })
  taskId?: string

  @Column({ type: 'varchar', nullable: true })
  executionId?: string

  @Column({ type: 'varchar', nullable: true })
  threadId?: string

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  diagnostics!: JsonObject

  @Column({ type: 'text', nullable: true })
  failureMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  promotedAt?: Date

  @Column({ type: 'varchar', nullable: true })
  promotedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  discardedAt?: Date

  @Column({ type: 'varchar', nullable: true })
  discardedById?: string
}

@Entity(lifecycleTableName('requirement_extraction_source'))
@Index(['scopeKey', 'runId', 'sourceDocumentId'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId', 'baselineId'])
@Index(['scopeKey', 'runId', 'status'])
export class RequirementExtractionSourceEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  runId!: string

  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'uuid' })
  sourceDocumentId!: string

  @Column({ type: 'uuid', nullable: true })
  inheritedFromSourceStateId?: string

  @Column({ type: 'varchar', length: 500 })
  sourceName!: string

  @Column({ type: 'varchar', length: 24, default: 'collecting' })
  status!: RequirementExtractionSourceStatus

  @Column({ type: 'integer', default: 0 })
  observationCount!: number

  @Column({ type: 'integer', default: 0 })
  retrievalAttemptCount!: number

  @Column({ type: 'integer', default: 0 })
  successfulRetrievalCount!: number

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  searchedRequirementKeys!: string[]

  @Column({ type: 'integer', default: 0 })
  gapSearchAttemptCount!: number

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  gapSearchRequirementKeys!: string[]

  @Column({ type: 'text' })
  changeSummary!: string

  @Column({ type: 'varchar', length: 160, nullable: true })
  errorCode?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  lastRetrievalAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}

@Entity(lifecycleTableName('requirement_observation'))
@Index(['scopeKey', 'runId', 'observationKey'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId', 'baselineId'])
@Index(['scopeKey', 'runId', 'sourceDocumentId'])
export class RequirementObservationEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  runId!: string

  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'uuid' })
  sourceDocumentId!: string

  @Column({ type: 'varchar', length: 128 })
  observationKey!: string

  @Column({ type: 'uuid', nullable: true })
  originObservationId?: string

  @Column({ type: 'uuid', nullable: true })
  supersedesObservationId?: string

  @Column({ type: 'varchar', length: 24, default: 'original' })
  provenance!: RequirementObservationProvenance

  @Column({ type: 'varchar', length: 240 })
  rawAttribute!: string

  @Column({ type: 'varchar', length: 160, nullable: true })
  suggestedRequirementKey?: string

  @Column({ type: 'varchar', length: 160, nullable: true })
  mappedRequirementKey?: string

  @Column({ type: 'jsonb' })
  rawValue!: JsonValue

  @Column({ type: 'varchar', length: 40, nullable: true })
  rawUnit?: string

  @Column({ type: 'varchar', length: 180, default: 'case' })
  scopeId!: string

  @Column({ type: 'varchar', length: 120, nullable: true })
  productLineKey?: string

  @Column({ type: 'varchar', length: 120, nullable: true })
  equipmentTag?: string

  @Column({ type: 'varchar', length: 24, default: 'asserted' })
  polarity!: 'asserted' | 'negated' | 'exception'

  @Column({ type: 'double precision', nullable: true })
  recognitionConfidence?: number

  @Column({ type: 'double precision', nullable: true })
  agentMappingConfidence?: number

  @Column({ type: 'varchar', length: 24, default: 'collected' })
  status!: RequirementObservationStatus

  @Column({ type: 'jsonb' })
  evidence!: EvidenceReference

  @Column({ type: 'text', nullable: true })
  validationMessage?: string
}

@Entity(lifecycleTableName('requirement_candidate'))
@Index(['scopeKey', 'runId', 'candidateKey'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId', 'baselineId'])
export class RequirementCandidateEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  runId!: string

  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'varchar', length: 240 })
  candidateKey!: string

  @Column({ type: 'varchar', length: 180 })
  scopeId!: string

  @Column({ type: 'varchar', length: 120, nullable: true })
  productLineKey?: string

  @Column({ type: 'varchar', length: 160 })
  requirementKey!: string

  @Column({ type: 'varchar', length: 120 })
  category!: string

  @Column({ type: 'jsonb' })
  rawValues!: JsonValue[]

  @Column({ type: 'jsonb' })
  normalizedValue!: JsonValue

  @Column({ type: 'varchar', length: 40, nullable: true })
  unit?: string

  @Column({ type: 'varchar', length: 24 })
  status!: RequirementCandidateStatus

  @Column({ type: 'varchar', length: 24 })
  riskLevel!: RiskLevel

  @Column({ type: 'double precision' })
  decisionConfidence!: number

  @Column({ type: 'jsonb' })
  confidenceBreakdown!: JsonObject

  @Column({ type: 'jsonb' })
  observationIds!: string[]

  @Column({ type: 'jsonb' })
  evidence!: EvidenceReference[]

  @Column({ type: 'boolean', default: true })
  active!: boolean
}

@Entity(lifecycleTableName('requirement_conflict_group'))
@Index(['scopeKey', 'runId', 'conflictKey'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId', 'baselineId'])
export class RequirementConflictGroupEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  runId!: string

  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'varchar', length: 240 })
  conflictKey!: string

  @Column({ type: 'varchar', length: 180 })
  scopeId!: string

  @Column({ type: 'varchar', length: 160 })
  requirementKey!: string

  @Column({ type: 'jsonb' })
  candidateIds!: string[]

  @Column({ type: 'varchar', length: 80 })
  reasonCode!: string

  @Column({ type: 'text' })
  reason!: string

  @Column({ type: 'varchar', length: 24, default: 'open' })
  status!: 'open' | 'resolved'

  @Column({ type: 'boolean', default: true })
  active!: boolean
}
