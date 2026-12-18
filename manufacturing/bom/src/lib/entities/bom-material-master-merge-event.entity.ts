import { bomArtifactTableName } from '../constants'
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'
import type { BomMaterialMasterMergeEventPayload, BomMaterialMasterMergeEventType } from '../types'

@Entity(bomArtifactTableName('material_master_merge_event'))
@Index(['tenantId', 'organizationId', 'standardMaterialMasterId'])
@Index(['tenantId', 'organizationId', 'materialMasterId'])
@Index(['tenantId', 'organizationId', 'eventType'])
export class BomMaterialMasterMergeEvent {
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
  @Column({ type: 'varchar' })
  eventType?: BomMaterialMasterMergeEventType

  @Index()
  @Column({ type: 'uuid', nullable: true })
  standardMaterialMasterId?: string

  @Index()
  @Column({ type: 'uuid', nullable: true })
  materialMasterId?: string

  @Column({ type: 'uuid', nullable: true })
  mappingId?: string

  @Column({ type: 'jsonb' })
  payload?: BomMaterialMasterMergeEventPayload

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date
}
