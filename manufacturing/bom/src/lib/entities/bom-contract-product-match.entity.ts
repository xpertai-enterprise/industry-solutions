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
  BomMatchAgentReview,
  BomMatchDecision,
  BomMatchDifference,
  BomMatchEvidence,
  BomMatchRetrievalProvider,
  BomMatchReviewStatus,
  BomMatchScoreAnalysis,
  BomMatchTrace,
  BomReferenceCandidate
} from '../types'

@Entity(bomArtifactTableName('contract_product_match'))
@Index(['tenantId', 'organizationId', 'runId'])
@Index(['tenantId', 'organizationId', 'contractNo'])
@Index(['tenantId', 'organizationId', 'recommendedRootId'])
export class BomContractProductMatch {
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
  @Column({ type: 'varchar', nullable: true })
  contractNo?: string

  @Column({ type: 'varchar', nullable: true })
  documentName?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  documentHash?: string

  @Column({ type: 'varchar' })
  lineNo?: string

  @Column({ type: 'jsonb' })
  product?: BomContractProductLine

  @Column({ type: 'varchar', default: 'internal' })
  retrievalProvider?: BomMatchRetrievalProvider

  @Column({ type: 'varchar', nullable: true })
  requestedRetrievalProvider?: BomMatchRetrievalProvider

  @Index()
  @Column({ type: 'uuid', nullable: true })
  recommendedRootId?: string

  @Column({ type: 'varchar', nullable: true })
  recommendedCandidateKey?: string

  @Column({ type: 'varchar', nullable: true })
  recommendedItemNumber?: string

  @Column({ type: 'varchar', nullable: true })
  recommendedVersion?: string

  @Column({ type: 'varchar', nullable: true })
  recommendedName?: string

  @Column({ type: 'float', default: 0 })
  similarity?: number

  @Column({ type: 'float', default: 0 })
  confidence?: number

  @Column({ type: 'jsonb', nullable: true })
  scoreAnalysis?: BomMatchScoreAnalysis

  @Index()
  @Column({ type: 'varchar', default: 'no_recommendation' })
  decision?: BomMatchDecision

  @Column({ type: 'jsonb', nullable: true })
  candidates?: BomReferenceCandidate[]

  @Column({ type: 'jsonb', nullable: true })
  differences?: BomMatchDifference

  @Column({ type: 'jsonb', nullable: true })
  evidence?: BomMatchEvidence[]

  @Column({ type: 'jsonb', nullable: true })
  trace?: BomMatchTrace

  @Column({ type: 'text', nullable: true })
  reviewSuggestion?: string

  @Index()
  @Column({ type: 'varchar', default: 'pending' })
  reviewStatus?: BomMatchReviewStatus

  @Column({ type: 'uuid', nullable: true })
  selectedRootId?: string

  @Column({ type: 'varchar', nullable: true })
  selectedCandidateKey?: string

  @Column({ type: 'jsonb', nullable: true })
  agentReview?: BomMatchAgentReview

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
