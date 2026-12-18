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
  BomContractProductTechnicalAttribute,
  BomContractTechnicalDifferenceSeverity,
  BomContractTechnicalDifferenceStatus,
  BomContractTechnicalDifferenceType
} from '../types'

@Entity(bomArtifactTableName('contract_technical_difference'))
@Index(['tenantId', 'organizationId', 'contractId'])
@Index(['tenantId', 'organizationId', 'contractNo'])
@Index(['tenantId', 'organizationId', 'contractId', 'lineNo', 'attributeKey'])
export class BomContractTechnicalDifferenceEntity {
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
  @Column({ type: 'varchar' })
  lineNo?: string

  @Index()
  @Column({ type: 'varchar' })
  attributeKey?: string

  @Column({ type: 'varchar', nullable: true })
  label?: string

  @Column({ type: 'varchar', nullable: true })
  category?: string

  @Index()
  @Column({ type: 'varchar' })
  differenceType?: BomContractTechnicalDifferenceType

  @Column({ type: 'varchar', default: 'warning' })
  severity?: BomContractTechnicalDifferenceSeverity

  @Index()
  @Column({ type: 'varchar', default: 'pending' })
  status?: BomContractTechnicalDifferenceStatus

  @Column({ type: 'text', nullable: true })
  remarkValue?: string

  @Column({ type: 'text', nullable: true })
  agreementValue?: string

  @Column({ type: 'jsonb', nullable: true })
  remarkAttribute?: BomContractProductTechnicalAttribute

  @Column({ type: 'jsonb', nullable: true })
  agreementAttributes?: BomContractProductTechnicalAttribute[]

  @Column({ type: 'jsonb', nullable: true })
  evidence?: string[]

  @Column({ type: 'text', nullable: true })
  suggestion?: string

  @Column({ type: 'varchar', nullable: true })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date

  @Column({ type: 'text', nullable: true })
  reviewComment?: string

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
