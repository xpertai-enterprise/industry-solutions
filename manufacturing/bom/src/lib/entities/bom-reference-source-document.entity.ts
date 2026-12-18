import { bomArtifactTableName } from '../constants'
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import type { BomReferenceSourceDocumentParseStatus, BomReferenceSourceDocumentRole } from '../types'

@Entity(bomArtifactTableName('reference_source_document'))
@Index(['tenantId', 'organizationId', 'packageId'])
@Index(['tenantId', 'organizationId', 'packageId', 'role'])
@Index(['tenantId', 'organizationId', 'packageId', 'hash'])
export class BomReferenceSourceDocument {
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
  @Column({ type: 'varchar', default: 'other' })
  role?: BomReferenceSourceDocumentRole

  @Column({ type: 'varchar' })
  fileName?: string

  @Column({ type: 'text', nullable: true })
  relativePath?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  hash?: string

  @Column({ type: 'varchar', nullable: true })
  version?: string

  @Column({ type: 'varchar', nullable: true })
  mimeType?: string

  @Column({ type: 'int', nullable: true })
  size?: number

  @Column({ type: 'varchar', nullable: true })
  pages?: string

  @Column({ type: 'varchar', nullable: true })
  fileId?: string

  @Column({ type: 'varchar', nullable: true })
  fileAssetId?: string

  @Column({ type: 'varchar', nullable: true })
  storageFileId?: string

  @Column({ type: 'varchar', nullable: true })
  knowledgeDocumentId?: string

  @Column({ type: 'varchar', nullable: true })
  knowledgebaseId?: string

  @Column({ type: 'text', nullable: true })
  textDigest?: string

  @Column({ type: 'varchar', default: 'pending' })
  parseStatus?: BomReferenceSourceDocumentParseStatus

  @Column({ type: 'varchar', nullable: true })
  kbStatus?: string

  @Column({ type: 'float', nullable: true })
  kbProgress?: number

  @Column({ type: 'text', nullable: true })
  kbProcessMsg?: string

  @Column({ type: 'timestamptz', nullable: true })
  kbSyncedAt?: Date

  @Column({ type: 'jsonb', nullable: true })
  warnings?: string[]

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
