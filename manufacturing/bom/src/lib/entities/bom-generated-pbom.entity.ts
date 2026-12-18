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
  BomGeneratedPbomSnapshot,
  BomGeneratedPbomStatus
} from '../types'

@Entity(bomArtifactTableName('generated_pbom'))
@Index(['tenantId', 'organizationId', 'contractId', 'sourceRunId'])
@Index(['tenantId', 'organizationId', 'contractNo'])
export class BomGeneratedPbom {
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
  @Column({ type: 'uuid', nullable: true })
  contractId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  contractNo?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  sourceRunId?: string

  @Index()
  @Column({ type: 'varchar' })
  pbomNo?: string

  @Index()
  @Column({ type: 'varchar', default: 'generated' })
  status?: BomGeneratedPbomStatus

  @Column({ type: 'jsonb' })
  snapshot?: BomGeneratedPbomSnapshot

  @Column({ type: 'jsonb', nullable: true })
  sourceMatchIds?: string[]

  @Column({ type: 'jsonb', nullable: true })
  warnings?: string[]

  @Column({ type: 'timestamptz' })
  generatedAt?: Date

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
