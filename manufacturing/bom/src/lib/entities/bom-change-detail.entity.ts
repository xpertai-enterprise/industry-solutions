import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'
import type { BomChangeOperationType, BomChangeReviewStatus } from '../types'
import { BomWorkOrder } from './bom-work-order.entity'

@Entity(bomArtifactTableName('change_detail'))
@Index(['workOrderId'])
@Index(['tenantId', 'organizationId', 'workOrderId'])
export class BomChangeDetail {
  @PrimaryGeneratedColumn('uuid')
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  organizationId?: string

  @Column({ type: 'uuid' })
  workOrderId?: string

  @ManyToOne(() => BomWorkOrder, (workOrder) => workOrder.details, {
    nullable: false,
    onDelete: 'CASCADE'
  })
  @JoinColumn({ name: 'workOrderId' })
  workOrder?: BomWorkOrder

  @Column({ type: 'varchar' })
  bomSection?: string

  @Column({ type: 'varchar' })
  operationType?: BomChangeOperationType

  @Column({ type: 'varchar', nullable: true })
  beforeCode?: string

  @Column({ type: 'varchar', nullable: true })
  afterCode?: string

  @Column({ type: 'varchar', nullable: true })
  quantity?: string

  @Column({ type: 'varchar', nullable: true })
  unit?: string

  @Column({ type: 'float', nullable: true })
  confidence?: number

  @Column({ type: 'text', nullable: true })
  evidenceText?: string

  @Column({ type: 'text', nullable: true })
  aiJudgement?: string

  @Column({ type: 'text', nullable: true })
  reviewSuggestion?: string

  @Index()
  @Column({ type: 'varchar', default: 'pending' })
  reviewStatus?: BomChangeReviewStatus

  @Column({ type: 'varchar', nullable: true })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date

  @Column({ type: 'text', nullable: true })
  reviewComment?: string

  @Column({ type: 'varchar', nullable: true })
  finalBeforeCode?: string

  @Column({ type: 'varchar', nullable: true })
  finalAfterCode?: string

  @Column({ type: 'varchar', nullable: true })
  finalQuantity?: string

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
