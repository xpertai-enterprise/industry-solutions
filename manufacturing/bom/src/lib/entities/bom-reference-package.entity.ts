import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'
import type { BomReferencePackageStatus } from '../types'

@Entity(bomArtifactTableName('reference_package'))
@Index(['tenantId', 'organizationId', 'packageCode', 'version'])
@Index(['tenantId', 'organizationId', 'packageCode', 'active'])
@Index(['tenantId', 'organizationId', 'customerId', 'projectNo'])
export class BomReferencePackage {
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
  @Column({ type: 'varchar' })
  packageCode?: string

  @Column({ type: 'varchar', nullable: true })
  name?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  customerId?: string

  @Column({ type: 'varchar', nullable: true })
  customerName?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  projectNo?: string

  @Column({ type: 'varchar', nullable: true })
  projectName?: string

  @Column({ type: 'varchar', nullable: true })
  endCustomer?: string

  @Index()
  @Column({ type: 'varchar', default: 'v1' })
  version?: string

  @Column({ type: 'text', nullable: true })
  description?: string

  @Column({ type: 'text', nullable: true })
  sourceRootPath?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  sourceHash?: string

  @Column({ type: 'varchar', nullable: true })
  fileHashDigest?: string

  @Index()
  @Column({ type: 'uuid', nullable: true })
  boundProductProfileId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  boundProductProfileKey?: string

  @Index()
  @Column({ type: 'uuid', nullable: true })
  boundProductProfileRootId?: string

  @Index()
  @Column({ type: 'varchar', default: 'draft' })
  status?: BomReferencePackageStatus

  @Index()
  @Column({ type: 'boolean', default: false })
  active?: boolean

  @Column({ type: 'varchar', nullable: true })
  knowledgebaseId?: string

  @Column({ type: 'varchar', nullable: true })
  indexStatus?: 'pending' | 'indexed' | 'failed'

  @Column({ type: 'int', default: 1 })
  indexVersion?: number

  @Column({ type: 'int', default: 0 })
  sourceDocumentCount?: number

  @Column({ type: 'int', default: 0 })
  requirementCount?: number

  @Column({ type: 'int', default: 0 })
  confirmedRequirementCount?: number

  @Column({ type: 'jsonb', nullable: true })
  warnings?: string[]

  @Column({ type: 'timestamptz', nullable: true })
  indexedAt?: Date

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
