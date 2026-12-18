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
  BomContractProductLine,
  BomContractReferenceComparisonReviewStatus,
  BomContractReferenceComparisonStatus,
  BomKnowledgebaseRetrievalMode
} from '../types'

@Entity(bomArtifactTableName('contract_reference_comparison'))
@Index(['tenantId', 'organizationId', 'runId'])
@Index(['tenantId', 'organizationId', 'packageId', 'contractNo'])
@Index(['tenantId', 'organizationId', 'packageId', 'requirementId'])
export class BomContractReferenceComparison {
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
  runId?: string

  @Index()
  @Column({ type: 'uuid' })
  packageId?: string

  @Column({ type: 'uuid', nullable: true })
  contractId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  contractNo?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  lineNo?: string

  @Column({ type: 'jsonb' })
  product?: BomContractProductLine

  @Index()
  @Column({ type: 'uuid', nullable: true })
  requirementId?: string

  @Column({ type: 'varchar', nullable: true })
  requirementKey?: string

  @Column({ type: 'varchar', nullable: true })
  requirementTitle?: string

  @Index()
  @Column({ type: 'varchar', default: 'needs_review' })
  status?: BomContractReferenceComparisonStatus

  @Column({ type: 'varchar', nullable: true })
  severity?: 'info' | 'warning' | 'error'

  @Column({ type: 'text', nullable: true })
  contractValue?: string

  @Column({ type: 'text', nullable: true })
  referenceValue?: string

  @Column({ type: 'jsonb', nullable: true })
  evidence?: Array<Record<string, unknown>>

  @Column({ type: 'text', nullable: true })
  rationale?: string

  @Column({ type: 'varchar', nullable: true })
  requestedRetrievalMode?: BomKnowledgebaseRetrievalMode

  @Column({ type: 'varchar', nullable: true })
  retrievalMode?: BomKnowledgebaseRetrievalMode

  @Column({ type: 'jsonb', nullable: true })
  warnings?: string[]

  @Index()
  @Column({ type: 'varchar', default: 'pending' })
  reviewStatus?: BomContractReferenceComparisonReviewStatus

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
