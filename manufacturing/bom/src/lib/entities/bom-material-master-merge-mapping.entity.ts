import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'
import type { BomMaterialMasterMergeRelationType, BomMaterialMasterMergeStatus } from '../types'
import { BomMaterialMaster } from './bom-material-master.entity'

@Entity(bomArtifactTableName('material_master_merge_mapping'))
@Index(['tenantId', 'organizationId', 'standardMaterialMasterId', 'status'])
@Index(['tenantId', 'organizationId', 'materialMasterId', 'status'])
@Index(['tenantId', 'organizationId', 'materialNo', 'status'])
export class BomMaterialMasterMergeMapping {
  @PrimaryGeneratedColumn('uuid')
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  organizationId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  assistantId?: string

  @Column({ type: 'varchar', nullable: true })
  createdById?: string

  @Index()
  @Column({ type: 'uuid' })
  standardMaterialMasterId?: string

  @ManyToOne(() => BomMaterialMaster, {
    nullable: false,
    onDelete: 'CASCADE'
  })
  @JoinColumn({ name: 'standardMaterialMasterId' })
  standardMaterialMaster?: BomMaterialMaster

  @Index()
  @Column({ type: 'uuid' })
  materialMasterId?: string

  @ManyToOne(() => BomMaterialMaster, {
    nullable: false,
    onDelete: 'CASCADE'
  })
  @JoinColumn({ name: 'materialMasterId' })
  materialMaster?: BomMaterialMaster

  @Index()
  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'varchar', nullable: true })
  materialName?: string

  @Column({ type: 'varchar', nullable: true })
  standardMaterialNo?: string

  @Column({ type: 'varchar', nullable: true })
  standardMaterialName?: string

  @Index()
  @Column({ type: 'varchar', default: 'merged' })
  relationType?: BomMaterialMasterMergeRelationType

  @Index()
  @Column({ type: 'varchar', default: 'active' })
  status?: BomMaterialMasterMergeStatus

  @Column({ type: 'varchar', nullable: true })
  mergedById?: string

  @Column({ type: 'varchar', nullable: true })
  removedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  removedAt?: Date

  @Column({ type: 'uuid', nullable: true })
  technicalNoticeLineId?: string

  @Column({ type: 'uuid', nullable: true })
  contractMatchId?: string

  @Column({ type: 'varchar', nullable: true })
  candidateKey?: string

  @Column({ type: 'text', nullable: true })
  reviewComment?: string

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
