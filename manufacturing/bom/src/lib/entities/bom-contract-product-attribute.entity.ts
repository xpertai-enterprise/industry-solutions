import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'
import type { BomContractProductTechnicalAttribute, BomContractSourceDocumentRole } from '../types'

@Entity(bomArtifactTableName('contract_product_attribute'))
@Index(['tenantId', 'organizationId', 'contractId'])
@Index(['tenantId', 'organizationId', 'contractNo'])
@Index(['tenantId', 'organizationId', 'contractId', 'lineNo', 'attributeKey'])
export class BomContractProductAttribute {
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

  @Column({ type: 'text' })
  value?: string

  @Column({ type: 'varchar', nullable: true })
  normalizedValue?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  sourceRole?: BomContractSourceDocumentRole

  @Column({ type: 'varchar', nullable: true })
  sourceDocumentName?: string

  @Column({ type: 'varchar', nullable: true })
  page?: string

  @Column({ type: 'varchar', nullable: true })
  sourceLocation?: string

  @Column({ type: 'text', nullable: true })
  evidenceText?: string

  @Column({ type: 'float', nullable: true })
  confidence?: number

  @Column({ type: 'jsonb', nullable: true })
  appliesToLineNos?: Array<string | number>

  @Column({ type: 'jsonb', nullable: true })
  rawAttribute?: BomContractProductTechnicalAttribute

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
