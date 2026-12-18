import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { bomArtifactTableName } from '../constants'

export type AutonomousDrawingRequestStatus = 'processing' | 'completed'
export type AutonomousDrawingCompletionMode = 'agent_poll' | 'background_summary'
export type AutonomousDrawingItemStatus =
  | 'queued'
  | 'processing'
  | 'validated'
  | 'needs_review'
  | 'skipped'
  | 'unsupported'
  | 'failed'

abstract class AutonomousDrawingScopedEntity {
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

@Entity(bomArtifactTableName('autonomous_drawing_request'))
@Index(['tenantId', 'organizationId', 'conversationId', 'createdAt'])
export class AutonomousDrawingRequest extends AutonomousDrawingScopedEntity {
  @Column({ type: 'varchar' })
  xpertId!: string

  @Column({ type: 'varchar' })
  conversationId!: string

  @Column({ type: 'varchar', nullable: true })
  workspaceId?: string

  @Column({ type: 'varchar', nullable: true })
  projectId?: string

  @Column({ type: 'varchar', default: 'processing' })
  status!: AutonomousDrawingRequestStatus

  @Column({ type: 'integer' })
  totalCount!: number

  @Column({ type: 'integer', default: 0 })
  completedCount!: number

  @Column({ type: 'varchar', default: 'background_summary' })
  completionMode!: AutonomousDrawingCompletionMode

  @Column({ type: 'uuid' })
  summaryExecutionId!: string

  @Column({ type: 'timestamptz', nullable: true })
  summaryDispatchStartedAt?: Date

  @Column({ type: 'varchar', nullable: true })
  summaryTaskId?: string

  @Column({ type: 'text', nullable: true })
  summaryError?: string

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}

@Entity(bomArtifactTableName('autonomous_drawing_request_item'))
@Index(['tenantId', 'organizationId', 'requestId', 'ordinal'], { unique: true })
@Index(['tenantId', 'organizationId', 'runId'])
export class AutonomousDrawingRequestItem extends AutonomousDrawingScopedEntity {
  @Column({ type: 'uuid' })
  requestId!: string

  @Column({ type: 'integer' })
  ordinal!: number

  @Column({ type: 'varchar' })
  fileName!: string

  @Column({ type: 'uuid', nullable: true })
  documentId?: string

  @Column({ type: 'uuid', nullable: true })
  runId?: string

  @Column({ type: 'varchar', default: 'queued' })
  status!: AutonomousDrawingItemStatus

  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'varchar', nullable: true })
  categoryCode?: string

  @Column({ type: 'integer', default: 0 })
  characteristicCount!: number

  @Column({ type: 'integer', default: 0 })
  issueCount!: number

  @Column({ type: 'varchar', nullable: true })
  errorCode?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'text', nullable: true })
  reviewSummary?: string

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}

export const AUTONOMOUS_DRAWING_MATERIAL_ENTITIES = [
  AutonomousDrawingRequest,
  AutonomousDrawingRequestItem
] as const
