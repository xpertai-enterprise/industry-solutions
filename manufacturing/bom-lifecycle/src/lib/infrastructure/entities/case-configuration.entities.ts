import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { JsonObject, JsonValue, ValidationIssue } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

export type CaseMasterDataSelectionMode = 'explicit_version' | 'case_declared' | 'single_published_candidate'

@Entity(lifecycleTableName('case_master_data_context'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
@Index(['scopeKey', 'caseId', 'current'])
export class CaseMasterDataContextEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'boolean', default: true })
  current!: boolean

  @Column({ type: 'varchar', length: 40 })
  selectionMode!: CaseMasterDataSelectionMode

  @Column({ type: 'text', nullable: true })
  selectionReason?: string

  @Column({ type: 'varchar', length: 120 })
  productFamily!: string

  @Column({ type: 'uuid' })
  superBomFamilyId!: string

  @Column({ type: 'varchar', length: 120 })
  superBomFamilyCode!: string

  @Column({ type: 'varchar', length: 240 })
  superBomFamilyName!: string

  @Column({ type: 'uuid' })
  superBomVersionId!: string

  @Column({ type: 'varchar', length: 80 })
  superBomVersion!: string

  @Column({ type: 'integer' })
  superBomRevision!: number

  @Column({ type: 'varchar', length: 160 })
  superBomContentHash!: string

  @Column({ type: 'uuid', nullable: true })
  ontologyDefinitionId?: string

  @Column({ type: 'varchar', length: 160, nullable: true })
  ontologyResourceId?: string

  @Column({ type: 'varchar', length: 80, nullable: true })
  ontologySemanticVersion?: string

  @Column({ type: 'integer', nullable: true })
  ontologyRevision?: number

  @Column({ type: 'varchar', length: 160, nullable: true })
  ontologyContentHash?: string

  @Column({ type: 'jsonb' })
  snapshot!: JsonObject

  @Column({ type: 'varchar', nullable: true })
  boundById?: string

  @Column({ type: 'timestamptz' })
  frozenAt!: Date
}

export type CaseFeatureSnapshotStatus = 'locked'
export type CaseFeatureItemStatus = 'confirmed' | 'missing' | 'invalid'

@Entity(lifecycleTableName('case_feature_snapshot'))
@Index(['scopeKey', 'baselineId'], { unique: true })
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
export class CaseFeatureSnapshotEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'uuid' })
  masterDataContextId!: string

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', length: 24, default: 'locked' })
  status!: CaseFeatureSnapshotStatus

  @Column({ type: 'uuid' })
  superBomVersionId!: string

  @Column({ type: 'varchar', length: 80 })
  superBomVersion!: string

  @Column({ type: 'varchar', length: 80, nullable: true })
  ontologyVersion?: string

  @Column({ type: 'varchar', length: 160 })
  contentHash!: string

  @Column({ type: 'integer', default: 0 })
  featureCount!: number

  @Column({ type: 'integer', default: 0 })
  confirmedCount!: number

  @Column({ type: 'integer', default: 0 })
  missingRequiredForMatchCount!: number

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  validationIssues!: ValidationIssue[]

  @Column({ type: 'timestamptz' })
  lockedAt!: Date
}

@Entity(lifecycleTableName('case_feature_item'))
@Index(['scopeKey', 'snapshotId', 'scopeId', 'featureKey'], { unique: true })
@Index(['scopeKey', 'caseId', 'baselineId'])
export class CaseFeatureItemEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  snapshotId!: string

  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'varchar', length: 180, default: 'case' })
  scopeId!: string

  @Column({ type: 'varchar', length: 160 })
  featureKey!: string

  @Column({ type: 'varchar', length: 240 })
  featureName!: string

  @Column({ type: 'jsonb', nullable: true })
  normalizedValue!: JsonValue | null

  @Column({ type: 'varchar', length: 40, nullable: true })
  unit?: string

  @Column({ type: 'varchar', length: 24 })
  status!: CaseFeatureItemStatus

  @Column({ type: 'boolean', default: false })
  requiredForMatch!: boolean

  @Column({ type: 'jsonb' })
  matchPolicy!: JsonObject

  @Column({ type: 'double precision', nullable: true })
  confidence?: number

  @Column({ type: 'varchar', length: 24, nullable: true })
  confidenceBand?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  requirementIds!: string[]

  @Column({ type: 'integer', default: 0 })
  evidenceCount!: number
}
