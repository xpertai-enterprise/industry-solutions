import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'

@Entity(bomArtifactTableName('reference_applicability'))
@Index(['tenantId', 'organizationId', 'packageId'])
@Index(['tenantId', 'organizationId', 'requirementId'])
@Index(['tenantId', 'organizationId', 'packageId', 'model', 'frameSize'])
export class BomReferenceApplicability {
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
  @Column({ type: 'uuid' })
  requirementId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  customerId?: string

  @Column({ type: 'varchar', nullable: true })
  customerName?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  projectNo?: string

  @Column({ type: 'varchar', nullable: true })
  productSeries?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  model?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  frameSize?: string

  @Column({ type: 'float', nullable: true })
  powerKwMin?: number

  @Column({ type: 'float', nullable: true })
  powerKwMax?: number

  @Column({ type: 'varchar', nullable: true })
  voltage?: string

  @Column({ type: 'varchar', nullable: true })
  explosionProofGrade?: string

  @Column({ type: 'varchar', nullable: true })
  drawingNo?: string

  @Column({ type: 'varchar', nullable: true })
  productLineNo?: string

  @Column({ type: 'text', nullable: true })
  scopeText?: string

  @Column({ type: 'jsonb', nullable: true })
  tags?: string[]

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
