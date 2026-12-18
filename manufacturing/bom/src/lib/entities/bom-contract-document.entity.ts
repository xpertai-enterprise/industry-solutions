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
  BomContractDocumentStatus,
  BomContractInfo,
  BomContractProductLine,
  BomContractReferenceBindingMode,
  BomContractReferenceBindingStatus,
  BomContractSourceDocument
} from '../types'

@Entity(bomArtifactTableName('contract_document'))
@Index(['tenantId', 'organizationId', 'contractNo'])
@Index(['tenantId', 'organizationId', 'documentHash'])
export class BomContractDocument {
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
  contractNo?: string

  @Column({ type: 'varchar', nullable: true })
  seller?: string

  @Column({ type: 'varchar', nullable: true })
  buyer?: string

  @Column({ type: 'varchar', nullable: true })
  projectName?: string

  @Column({ type: 'varchar', nullable: true })
  endCustomer?: string

  @Column({ type: 'varchar', nullable: true })
  signedLocation?: string

  @Column({ type: 'varchar', nullable: true })
  signedDate?: string

  @Column({ type: 'varchar', nullable: true })
  documentName?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  documentHash?: string

  @Column({ type: 'text', nullable: true })
  documentText?: string

  @Column({ type: 'jsonb', nullable: true })
  sourceDocuments?: BomContractSourceDocument[]

  @Index()
  @Column({ type: 'uuid', nullable: true })
  referencePackageId?: string

  @Index()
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

  @Column({ type: 'jsonb' })
  products?: BomContractProductLine[]

  @Column({ type: 'float', nullable: true })
  parseConfidence?: number

  @Column({ type: 'varchar', nullable: true })
  modelName?: string

  @Column({ type: 'text', nullable: true })
  modelRationale?: string

  @Column({ type: 'varchar', default: 'parsed' })
  status?: BomContractDocumentStatus

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}

export type BomContractDocumentInput = BomContractInfo & {
  contractNo: string
}
