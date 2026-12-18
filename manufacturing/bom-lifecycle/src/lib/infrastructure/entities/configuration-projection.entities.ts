import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { JsonObject, JsonValue, RiskLevel } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

export type ConfigurationProjectionStatus = 'draft' | 'reviewing' | 'confirmed' | 'materialized' | 'superseded'
export type ConfigurationDifferenceType = 'add' | 'replace' | 'remove' | 'update' | 'conflict'
export type ConfigurationDecision = 'pending' | 'accepted' | 'modified' | 'ignored' | 'conflict'

@Entity(lifecycleTableName('configuration_projection'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
@Index(['scopeKey', 'caseId', 'current'])
export class ConfigurationProjectionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) baselineId!: string
  @Column({ type: 'uuid' }) featureSnapshotId!: string
  @Column({ type: 'varchar', length: 160 }) featureSnapshotHash!: string
  @Column({ type: 'uuid' }) pbomSelectionId!: string
  @Column({ type: 'uuid' }) pbomRootId!: string
  @Column({ type: 'varchar', length: 160 }) pbomContentHash!: string
  @Column({ type: 'integer' }) revision!: number
  @Column({ type: 'boolean', default: true }) current!: boolean
  @Column({ type: 'varchar', length: 24, default: 'draft' }) status!: ConfigurationProjectionStatus
  @Column({ type: 'varchar', length: 80, default: 'configuration-projection-v2' }) algorithmVersion!: string
  @Column({ type: 'varchar', length: 160 }) contentHash!: string
  @Column({ type: 'integer', default: 0 }) totalNodeCount!: number
  @Column({ type: 'integer', default: 0 }) unchangedNodeCount!: number
  @Column({ type: 'integer', default: 0 }) differenceCount!: number
  @Column({ type: 'integer', default: 0 }) pendingCount!: number
  @Column({ type: 'integer', default: 0 }) blockerCount!: number
  @Column({ type: 'integer', default: 0 }) newMaterialCount!: number
  @Column({ type: 'uuid', nullable: true }) technicalBomId?: string
  @Column({ type: 'timestamptz', nullable: true }) confirmedAt?: Date
  @Column({ type: 'varchar', length: 160, nullable: true }) confirmedById?: string
}

@Entity(lifecycleTableName('configuration_difference'))
@Index(['scopeKey', 'projectionId', 'featureKey'], { unique: true })
@Index(['scopeKey', 'caseId', 'decision'])
export class ConfigurationDifferenceEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) projectionId!: string
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 160 }) featureKey!: string
  @Column({ type: 'varchar', length: 240 }) featureName!: string
  @Column({ type: 'varchar', length: 24 }) differenceType!: ConfigurationDifferenceType
  @Column({ type: 'jsonb', nullable: true }) pbomValue?: JsonValue
  @Column({ type: 'jsonb', nullable: true }) targetValue?: JsonValue
  @Column({ type: 'varchar', length: 24, default: 'pending' }) decision!: ConfigurationDecision
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) resolution!: JsonObject
  @Column({ type: 'double precision', default: 0 }) confidence!: number
  @Column({ type: 'varchar', length: 16, default: 'medium' }) riskLevel!: RiskLevel
  @Column({ type: 'boolean', default: false }) requiresNewMaterial!: boolean
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) affectedNodeKeys!: string[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) requirementIds!: string[]
  @Column({ type: 'integer', default: 0 }) evidenceCount!: number
  @Column({ type: 'varchar', length: 160, nullable: true }) ruleCode?: string
  @Column({ type: 'varchar', length: 240, nullable: true }) ruleName?: string
  @Column({ type: 'text', nullable: true }) ruleExplanation?: string
  @Column({ type: 'varchar', length: 16, nullable: true }) decidedByType?: 'human' | 'agent'
  @Column({ type: 'varchar', length: 160, nullable: true }) decidedById?: string
  @Column({ type: 'text', nullable: true }) decisionComment?: string
  @Column({ type: 'timestamptz', nullable: true }) decidedAt?: Date
}
