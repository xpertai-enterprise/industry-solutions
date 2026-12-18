import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import { LifecycleScopedEntity } from './base.entity'

export type SuperBomDrawingTrialTaskStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'interrupted'
  | 'unknown'

export type SuperBomDrawingTrialResultStatus = 'matched' | 'ambiguous' | 'not_found' | 'failed'

/**
 * Durable correlation between a Super BOM drawing-rule trial and the platform-owned Chat task.
 *
 * Chat messages and execution logs remain platform-owned. This table only keeps the identifiers,
 * lifecycle state and compact business outcome needed to render a recoverable Workbench history.
 */
@Entity(lifecycleTableName('super_bom_drawing_trial_execution'))
@Index(['scopeKey', 'versionId', 'featureKey', 'createdAt'])
@Index(['trialId'], { unique: true })
export class SuperBomDrawingTrialExecutionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  trialId!: string

  @Column({ type: 'uuid' })
  versionId!: string

  @Column({ type: 'varchar', length: 200 })
  featureKey!: string

  @Column({ type: 'varchar', length: 1_000 })
  sourceFileKey!: string

  @Column({ type: 'varchar', length: 500 })
  sourceFileName!: string

  @Column({ type: 'varchar', nullable: true })
  taskId?: string

  @Column({ type: 'varchar', nullable: true })
  executionId?: string

  @Column({ type: 'varchar', nullable: true })
  threadId?: string

  @Column({ type: 'varchar', length: 32, default: 'queued' })
  status!: SuperBomDrawingTrialTaskStatus

  @Column({ type: 'varchar', length: 32, nullable: true })
  resultStatus?: SuperBomDrawingTrialResultStatus

  @Column({ type: 'text', nullable: true })
  message?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}
