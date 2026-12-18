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
  BomContractReferenceBindingMode,
  BomContractReferenceBindingStatus,
  BomContractReparseDispatchMode,
  BomContractReparseJobStatus,
  BomContractSourceDocument
} from '../types'

@Entity(bomArtifactTableName('contract_reparse_job'))
@Index(['tenantId', 'organizationId', 'contractId'])
@Index(['tenantId', 'organizationId', 'contractNo'])
export class BomContractReparseJob {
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
  @Column({ type: 'uuid' })
  contractId?: string

  @Index()
  @Column({ type: 'varchar' })
  contractNo?: string

  @Index()
  @Column({ type: 'varchar', default: 'queued' })
  status?: BomContractReparseJobStatus

  @Column({ type: 'varchar', nullable: true })
  dispatchMode?: BomContractReparseDispatchMode

  @Column({ type: 'jsonb', nullable: true })
  sourceDocuments?: BomContractSourceDocument[]

  @Index()
  @Column({ type: 'uuid', nullable: true })
  referencePackageId?: string

  @Column({ type: 'varchar', nullable: true })
  referencePackageCode?: string

  @Column({ type: 'varchar', nullable: true })
  referencePackageVersion?: string

  @Column({ type: 'varchar', nullable: true })
  referencePackageName?: string

  @Column({ type: 'varchar', nullable: true })
  referenceBindingMode?: BomContractReferenceBindingMode

  @Column({ type: 'varchar', nullable: true })
  referenceBindingStatus?: BomContractReferenceBindingStatus

  @Column({ type: 'text', nullable: true })
  referenceBindingReason?: string

  @Column({ type: 'varchar', nullable: true })
  taskId?: string

  @Column({ type: 'varchar', nullable: true })
  executionId?: string

  @Column({ type: 'varchar', nullable: true })
  threadId?: string

  @Column({ type: 'varchar', nullable: true })
  clientMessageId?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  startedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt?: Date

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
