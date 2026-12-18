import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'

@Entity(bomArtifactTableName('reference_evidence'))
@Index(['tenantId', 'organizationId', 'packageId'])
@Index(['tenantId', 'organizationId', 'requirementId'])
@Index(['tenantId', 'organizationId', 'sourceDocumentId'])
export class BomReferenceEvidence {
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
  @Column({ type: 'uuid', nullable: true })
  sourceDocumentId?: string

  @Column({ type: 'varchar', nullable: true })
  sourceDocumentName?: string

  @Column({ type: 'varchar', nullable: true })
  page?: string

  @Column({ type: 'int', nullable: true })
  pageStart?: number

  @Column({ type: 'int', nullable: true })
  pageEnd?: number

  @Column({ type: 'varchar', nullable: true })
  chunkId?: string

  @Column({ type: 'varchar', nullable: true })
  artifactId?: string

  @Column({ type: 'text' })
  evidenceText?: string

  @Column({ type: 'float', nullable: true })
  confidence?: number

  @Column({ type: 'jsonb', nullable: true })
  locator?: Record<string, unknown>

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
