import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../constants'
import type { JsonObject } from '../domain/types'
import { LifecycleScopedEntity } from '../infrastructure/entities/base.entity'

export type BomEvolutionArtifactState = 'baseline' | 'candidate' | 'installed'

@Entity(lifecycleTableName('evolution_artifact'))
@Index(['scopeKey', 'targetId', 'artifactHash'], { unique: true })
@Index(['tenantId', 'organizationId', 'targetId', 'state'])
export class BomEvolutionArtifactEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 120 })
  targetId!: string

  @Column({ type: 'varchar', length: 40 })
  state!: BomEvolutionArtifactState

  @Column({ type: 'varchar', length: 80 })
  schemaVersion!: string

  @Column({ type: 'varchar', length: 64 })
  artifactHash!: string

  @Column({ type: 'jsonb' })
  content!: JsonObject

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  manifest!: JsonObject

  @Column({ type: 'varchar', length: 160, nullable: true })
  baseVersionId?: string

  @Column({ type: 'varchar', length: 160, nullable: true })
  installedVersionId?: string

  @Column({ type: 'varchar', length: 160, nullable: true })
  proposalId?: string

  @Column({ type: 'varchar', length: 160 })
  providerTraceId!: string
}

@Entity(lifecycleTableName('evolution_execution_bundle'))
@Index(['scopeKey', 'executionId'], { unique: true })
@Index(['tenantId', 'organizationId', 'subjectKey', 'createdAt'])
export class BomEvolutionExecutionBundleEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 160 })
  executionId!: string

  @Column({ type: 'varchar', length: 200 })
  subjectKey!: string

  @Column({ type: 'varchar', length: 160 })
  bundleId!: string

  // Platform hashes include the algorithm prefix (for example `sha256:`),
  // so a SHA-256 bundle hash is 71 characters rather than 64.
  @Column({ type: 'varchar', length: 160 })
  bundleHash!: string

  @Column({ type: 'varchar', length: 40 })
  executionMode!: 'production' | 'shadow' | 'canary'

  @Column({ type: 'jsonb' })
  plan!: JsonObject
}

@Entity(lifecycleTableName('evolution_outbox'))
@Index(['tenantId', 'organizationId', 'status', 'availableAt'])
@Index(['scopeKey', 'idempotencyKey'], { unique: true })
export class BomEvolutionOutboxEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'varchar', length: 120 })
  targetId!: string

  @Column({ type: 'varchar', length: 160 })
  idempotencyKey!: string

  @Column({ type: 'varchar', default: 'learning_event' })
  eventKind!: 'learning_event' | 'runtime_observation'

  @Column({ type: 'jsonb' })
  event!: JsonObject

  @Column({ type: 'varchar', length: 24, default: 'pending' })
  status!: 'pending' | 'queued' | 'published' | 'failed'

  @Column({ type: 'integer', default: 0 })
  attemptCount!: number

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  availableAt!: Date

  @Column({ type: 'varchar', length: 200, nullable: true })
  queueJobId?: string

  @Column({ type: 'varchar', length: 120, nullable: true })
  lastErrorCode?: string

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt?: Date
}
