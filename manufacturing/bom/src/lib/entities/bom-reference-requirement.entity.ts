import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'
import type {
  BomReferenceRequirementPriority,
  BomReferenceRequirementStatus
} from '../types'

@Entity(bomArtifactTableName('reference_requirement'))
@Index(['tenantId', 'organizationId', 'packageId'])
@Index(['tenantId', 'organizationId', 'packageId', 'requirementKey'])
@Index(['tenantId', 'organizationId', 'packageId', 'status'])
@Index(['tenantId', 'organizationId', 'packageId', 'category'])
export class BomReferenceRequirement {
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
  @Column({ type: 'uuid' })
  packageId?: string

  @Index()
  @Column({ type: 'uuid', nullable: true })
  sourceDocumentId?: string

  @Index()
  @Column({ type: 'varchar' })
  requirementKey?: string

  @Column({ type: 'varchar', nullable: true })
  title?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  category?: string

  @Column({ type: 'varchar', nullable: true })
  subcategory?: string

  @Column({ type: 'varchar', nullable: true })
  requirementType?: string

  @Column({ type: 'text' })
  content?: string

  @Column({ type: 'varchar', nullable: true })
  normalizedValue?: string

  @Column({ type: 'varchar', nullable: true })
  unit?: string

  @Column({ type: 'varchar', default: 'normal' })
  priority?: BomReferenceRequirementPriority

  @Index()
  @Column({ type: 'varchar', default: 'pending' })
  status?: BomReferenceRequirementStatus

  @Column({ type: 'float', nullable: true })
  confidence?: number

  @Column({ type: 'varchar', nullable: true })
  extractionMethod?: string

  @Column({ type: 'varchar', nullable: true })
  modelName?: string

  @Column({ type: 'text', nullable: true })
  modelRationale?: string

  @Column({ type: 'text', nullable: true })
  reviewComment?: string

  @Column({ type: 'varchar', nullable: true })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  indexedAt?: Date

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
