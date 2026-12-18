import { bomArtifactTableName } from '../constants'
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import type {
  BomMaterialCharacteristic,
  BomMaterialMasterAiSimilarityReview,
  BomMaterialMasterStatus
} from '../types'
import type { MaterialClassificationAssignment, MaterialKind } from '../material-ontology/contracts'

@Entity(bomArtifactTableName('material_master'))
@Index(['tenantId', 'organizationId', 'materialNo'])
@Index(['tenantId', 'organizationId', 'status'])
@Index(['tenantId', 'organizationId', 'category'])
@Index(['tenantId', 'organizationId', 'isStandard'])
@Index(['tenantId', 'organizationId', 'primaryCategoryId'])
@Index(['tenantId', 'organizationId', 'governanceStatus'])
export class BomMaterialMaster {
  @PrimaryGeneratedColumn('uuid', { comment: '主键ID' })
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '租户ID' })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '组织ID' })
  organizationId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '助手ID' })
  assistantId?: string

  @Column({ type: 'varchar', nullable: true, comment: '创建者ID' })
  createdById?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '物料号' })
  materialNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '物料名称' })
  materialName?: string

  @Column({ type: 'varchar', nullable: true, comment: '规格型号' })
  specification?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '物料分类' })
  category?: string

  @Column({ type: 'varchar', nullable: true, comment: '企业物料治理类型' })
  materialKind?: MaterialKind

  @Column({ type: 'uuid', nullable: true, comment: '版本化主分类ID' })
  primaryCategoryId?: string

  @Column({ type: 'varchar', nullable: true, comment: '稳定主分类路径' })
  primaryCategoryCode?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb", comment: '外部分类版本化映射' })
  classificationAssignments?: MaterialClassificationAssignment[]

  @Column({ type: 'varchar', nullable: true, comment: '单位' })
  unit?: string

  @Column({ type: 'varchar', nullable: true, comment: '标准基本单位代码' })
  baseUnitCode?: string

  @Column({ type: 'varchar', default: 'draft', comment: '治理发布状态' })
  governanceStatus?: 'draft' | 'review_required' | 'published' | 'retired'

  @Column({ type: 'varchar', nullable: true, comment: '发布时使用的物料本体版本' })
  ontologyVersion?: string

  @Column({ type: 'integer', default: 1, comment: 'Canonical 聚合修订号' })
  canonicalRevision?: number

  @Column({ type: 'varchar', nullable: true, comment: '标准对象确定性指纹' })
  normalizedFingerprint?: string

  @Column({ type: 'double precision', nullable: true, comment: '主数据质量评分' })
  qualityScore?: number

  @Index()
  @Column({ type: 'varchar', default: 'active', comment: '状态' })
  status?: BomMaterialMasterStatus

  @Index()
  @Column({ type: 'boolean', default: false, comment: '是否作为标准物料' })
  isStandard?: boolean

  @Column({ type: 'timestamptz', nullable: true, comment: '标准化确认时间' })
  standardizedAt?: Date

  @Column({ type: 'varchar', nullable: true, comment: '标准化确认人ID' })
  standardizedById?: string

  @Column({ type: 'jsonb', nullable: true, comment: '物料别名' })
  aliases?: string[]

  @Column({ type: 'jsonb', nullable: true, comment: '匹配关键词' })
  keywords?: string[]

  @Column({ type: 'jsonb', nullable: true, comment: '标准物料分类特性' })
  characteristics?: BomMaterialCharacteristic[]

  @Column({ type: 'jsonb', nullable: true, comment: 'AI相似物料推荐会话' })
  aiSimilarityReview?: BomMaterialMasterAiSimilarityReview

  @Column({ type: 'text', nullable: true, comment: '说明' })
  description?: string

  @Column({ type: 'text', nullable: true, comment: '来源备注' })
  sourceNote?: string

  @CreateDateColumn({ type: 'timestamptz', comment: '创建时间' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz', comment: '更新时间' })
  updatedAt?: Date
}
