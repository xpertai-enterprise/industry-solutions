import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { JsonObject } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

@Entity(lifecycleTableName('learning_event'))
@Index(['tenantId', 'organizationId', 'caseId', 'eventType'])
export class LearningEventEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'varchar' })
  eventType!: 'correction' | 'acceptance' | 'rejection' | 'exception' | 'outcome'

  @Column({ type: 'varchar' })
  aggregateType!: string

  @Column({ type: 'uuid', nullable: true })
  aggregateId?: string

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  beforeSnapshot!: JsonObject

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  afterSnapshot!: JsonObject

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  contextSnapshot!: JsonObject

  @Column({ type: 'varchar', default: 'pending' })
  trainingStatus!: 'pending' | 'approved' | 'indexed' | 'excluded'
}

@Entity(lifecycleTableName('outbox_event'))
@Index(['tenantId', 'organizationId', 'status', 'availableAt'])
@Index(['scopeKey', 'idempotencyKey'], { unique: true })
export class OutboxEventEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'varchar' })
  eventType!: string

  @Column({ type: 'varchar' })
  aggregateType!: string

  @Column({ type: 'uuid' })
  aggregateId!: string

  @Column({ type: 'varchar' })
  idempotencyKey!: string

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  payload!: JsonObject

  @Column({ type: 'varchar', default: 'pending' })
  status!: 'pending' | 'published' | 'failed'

  @Column({ type: 'int', default: 0 })
  attemptCount!: number

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  availableAt!: Date

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt?: Date
}
