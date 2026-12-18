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
  PbomUnderstandingContractSnapshot,
  PbomUnderstandingValidation
} from '../pbom-understanding.types'
import type {
  BomProductProfileBasicAttribute,
  BomProductProfileComponentRow
} from '../types'

/**
 * 保存一套标准 PBOM 针对某个已发布 Super BOM 版本的版本化理解与映射结果。
 *
 * BomProductProfile 表示当前生效的 PBOM 产品画像；本实体按
 * rootId + superBomVersionId 保留对应版本的动态契约快照、特征值、
 * PBOM 行到结构角色的映射及完整性校验结果，支持切换 Super BOM
 * 版本后恢复已有映射，避免重新理解或用新契约解释旧结果。
 *
 * 本表不保存 PBOM 原始物料树，也不保存 Super BOM 结构定义本身。
 */
@Entity(bomArtifactTableName('pbom_understanding'))
@Index(['tenantId', 'organizationId', 'rootId', 'superBomVersionId'], { unique: true })
@Index(['tenantId', 'organizationId', 'superBomFamilyId'])
export class BomPbomUnderstanding {
  @PrimaryGeneratedColumn('uuid')
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  organizationId?: string

  @Index()
  @Column({ type: 'uuid', comment: '被理解和映射的标准 PBOM 根节点ID' })
  rootId!: string

  @Column({ type: 'uuid', comment: '该映射所依据的 Super BOM 产品族ID' })
  superBomFamilyId!: string

  @Column({ type: 'uuid', comment: '该映射所依据的已发布 Super BOM 版本ID' })
  superBomVersionId!: string

  @Column({ type: 'jsonb', comment: '执行本次 PBOM 理解时使用的 Super BOM 动态契约快照' })
  contract!: PbomUnderstandingContractSnapshot

  @Column({ type: 'jsonb', nullable: true, comment: '符合动态契约的 PBOM 产品特征映射结果' })
  basicAttributes?: BomProductProfileBasicAttribute[]

  @Column({ type: 'jsonb', nullable: true, comment: 'PBOM 物料行到 Super BOM 结构角色的映射结果' })
  componentRows?: BomProductProfileComponentRow[]

  @Column({ type: 'jsonb', comment: '特征、结构角色、基数和来源物料行的完整性校验结果' })
  validation!: PbomUnderstandingValidation

  @Column({ type: 'varchar', default: 'pending', comment: '版本化映射状态：pending=待完善，complete=契约完整' })
  status!: 'pending' | 'complete'

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}
