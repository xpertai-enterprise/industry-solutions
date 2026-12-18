import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { JsonObject } from '../../domain/types'
import { LifecycleScopedEntity } from '../../infrastructure/entities'
import type { CaseOperationalPriority, CaseOperationalStatus, OperationsEventType, OperationsLaneState, OperationsNodeState } from '../domain/operations.types'

@Entity(lifecycleTableName('case_operations_state'))
@Index(['scopeKey', 'caseId'], { unique: true })
@Index(['tenantId', 'organizationId', 'operationalStatus', 'priority'])
export class CaseOperationsStateEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 32, default: 'active' }) operationalStatus!: CaseOperationalStatus
  @Column({ type: 'varchar', length: 24, default: 'normal' }) priority!: CaseOperationalPriority
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) tags!: string[]
  @Column({ type: 'text', nullable: true }) operationsSummary?: string
  @Column({ type: 'timestamptz', nullable: true }) promisedCompletionAt?: Date
  @Column({ type: 'varchar', length: 160, nullable: true }) responsibleAssistantQueue?: string
  @Column({ type: 'varchar', length: 120 }) calendarKey!: string
  @Column({ type: 'varchar', length: 120 }) slaPolicyKey!: string
  @Column({ type: 'int', default: 1 }) revision!: number
  @Column({ type: 'timestamptz', nullable: true }) pausedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) cancelledAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) archivedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) completedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) lastActivityAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) projectionStartedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) lastProjectedAt?: Date
  @Column({ type: 'boolean', default: false }) historicalEstimate!: boolean
  @Column({ type: 'varchar', length: 24, default: 'applied' }) projectionStatus!: 'applied' | 'failed'
  @Column({ type: 'text', nullable: true }) projectionError?: string
}

@Entity(lifecycleTableName('case_lane_operations'))
@Index(['scopeKey', 'caseId', 'laneKey'], { unique: true })
export class CaseLaneOperationsEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 160 }) laneKey!: string
  @Column({ type: 'varchar', length: 160 }) executionAssistantQueue!: string
  @Column({ type: 'varchar', length: 160 }) coordinationQueue!: string
  @Column({ type: 'varchar', length: 32, default: 'not_started' }) state!: OperationsLaneState
  @Column({ type: 'timestamptz', nullable: true }) readyAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) firstResponseAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) completedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) responseDueAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) completionDueAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) completionDueAtOverride?: Date
  @Column({ type: 'boolean', default: false }) takeoverActive!: boolean
  @Column({ type: 'varchar', length: 160, nullable: true }) takeoverAssistantQueue?: string
  @Column({ type: 'text', nullable: true }) takeoverReason?: string
  @Column({ type: 'int', default: 1 }) revision!: number
  @Column({ type: 'boolean', default: false }) historicalEstimate!: boolean
}

@Entity(lifecycleTableName('case_node_operations'))
@Index(['scopeKey', 'caseId', 'nodeKey'], { unique: true })
export class CaseNodeOperationsEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 160 }) nodeKey!: string
  @Column({ type: 'varchar', length: 160, nullable: true }) laneKey?: string
  @Column({ type: 'varchar', length: 24 }) slaClass!: 'standard' | 'extended' | 'none'
  @Column({ type: 'varchar', length: 40, default: 'not_started' }) state!: OperationsNodeState
  @Column({ type: 'timestamptz', nullable: true }) readyAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) firstResponseAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) startedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) blockedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) waitingExternalAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) completedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) responseDueAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) completionDueAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) completionDueAtOverride?: Date
  @Column({ type: 'int', default: 0 }) externalWaitMinutes!: number
  @Column({ type: 'varchar', length: 128, nullable: true }) flowFactsHash?: string
  @Column({ type: 'int', default: 1 }) revision!: number
  @Column({ type: 'boolean', default: false }) historicalEstimate!: boolean
}

@Entity(lifecycleTableName('case_operations_event'))
@Index(['scopeKey', 'caseId', 'createdAt'])
@Index(['scopeKey', 'idempotencyKey'], { unique: true })
export class CaseOperationsEventEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 80 }) eventType!: OperationsEventType
  @Column({ type: 'varchar', length: 160 }) action!: string
  @Column({ type: 'varchar', length: 128 }) idempotencyKey!: string
  @Column({ type: 'varchar', length: 160, nullable: true }) laneKey?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) nodeKey?: string
  @Column({ type: 'text' }) changeSummary!: string
  @Column({ type: 'text', nullable: true }) reason?: string
  @Column({ type: 'varchar', nullable: true }) actorId?: string
  @Column({ type: 'varchar', nullable: true }) assistantId?: string
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) beforeSnapshot!: JsonObject
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) afterSnapshot!: JsonObject
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) evidence!: JsonObject
}

@Entity(lifecycleTableName('operations_projection_checkpoint'))
@Index(['scopeKey', 'sourceEventId'], { unique: true })
export class OperationsProjectionCheckpointEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) sourceEventId!: string
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 32, default: 'applied' }) status!: 'applied' | 'failed'
  @Column({ type: 'int', default: 1 }) attemptCount!: number
  @Column({ type: 'timestamptz' }) projectedAt!: Date
  @Column({ type: 'text', nullable: true }) errorMessage?: string
}

export const OPERATIONS_ENTITIES = [
  CaseOperationsStateEntity,
  CaseLaneOperationsEntity,
  CaseNodeOperationsEntity,
  CaseOperationsEventEntity,
  OperationsProjectionCheckpointEntity
] as const
