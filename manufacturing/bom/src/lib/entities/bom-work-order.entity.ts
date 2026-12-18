import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'
import type { BomSourceHighlight, BomWorkOrderStatus } from '../types'
import { BomChangeDetail } from './bom-change-detail.entity'

@Entity(bomArtifactTableName('work_order'))
@Index(['tenantId', 'organizationId', 'status'])
@Index(['tenantId', 'organizationId', 'workOrderNo'])
export class BomWorkOrder {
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

  @Index()
  @Column({ type: 'varchar', nullable: true })
  assistantId?: string

  @Column({ type: 'varchar', nullable: true })
  conversationId?: string

  @Index()
  @Column({ type: 'varchar' })
  workOrderNo?: string

  @Column({ type: 'varchar', nullable: true })
  motorModel?: string

  @Column({ type: 'varchar', nullable: true })
  ratedPower?: string

  @Column({ type: 'varchar', nullable: true })
  explosionProofMark?: string

  @Column({ type: 'varchar', nullable: true })
  wiringMode?: string

  @Column({ type: 'varchar', nullable: true })
  bearingBrand?: string

  @Column({ type: 'varchar', nullable: true })
  noticeDate?: string

  @Column({ type: 'varchar', nullable: true })
  documentName?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  documentHash?: string

  @Column({ type: 'text', nullable: true })
  documentText?: string

  @Column({ type: 'jsonb', nullable: true })
  sourceHighlights?: BomSourceHighlight[]

  @Index()
  @Column({ type: 'varchar', default: 'parsed' })
  status?: BomWorkOrderStatus

  @Column({ type: 'float', nullable: true })
  parseConfidence?: number

  @Column({ type: 'varchar', nullable: true })
  modelName?: string

  @Column({ type: 'text', nullable: true })
  modelRationale?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @OneToMany(() => BomChangeDetail, (detail) => detail.workOrder)
  details?: BomChangeDetail[]

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
