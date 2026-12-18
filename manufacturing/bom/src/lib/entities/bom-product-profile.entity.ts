import { bomArtifactTableName } from '../constants'
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import type {
  BomMaterialAiProfileFields,
  BomProductProfileBasicAttribute,
  BomProductProfileComponentFact,
  BomProductProfileComponentRow,
  BomProductProfileStatus
} from '../types'
import type {
  PbomUnderstandingContractSnapshot,
  PbomUnderstandingValidation
} from '../pbom-understanding.types'

@Entity(bomArtifactTableName('product_profile'))
@Index(['tenantId', 'organizationId', 'rootId'])
@Index(['tenantId', 'organizationId', 'itemNumber', 'version'])
@Index(['tenantId', 'organizationId', 'profileSource'])
@Index(['tenantId', 'organizationId', 'profileKey'])
@Index(['tenantId', 'organizationId', 'status'])
export class BomProductProfile {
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
  @Column({ type: 'uuid', nullable: true, comment: '导入PBOM根节点ID；人工画像可为空' })
  rootId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '人工或业务画像键' })
  profileKey?: string

  @Column({ type: 'varchar', nullable: true, comment: '画像标题' })
  title?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '成品或根物料编码' })
  itemNumber?: string

  @Column({ type: 'varchar', nullable: true, comment: '版本' })
  version?: string

  @Column({ type: 'varchar', nullable: true, comment: '产品代码' })
  productCode?: string

  @Column({ type: 'varchar', nullable: true, comment: '画像来源' })
  profileSource?: 'imported_bom' | 'contract_reference' | 'manual' | string

  @Index()
  @Column({ type: 'varchar', default: 'pending', comment: '画像状态' })
  status?: BomProductProfileStatus

  @Column({ type: 'jsonb', nullable: true, comment: '根节点匹配摘要字段' })
  fields?: BomMaterialAiProfileFields

  @Column({ type: 'jsonb', nullable: true, comment: '协议或配置特征' })
  protocolFeatures?: string[]

  @Column({ type: 'jsonb', nullable: true, comment: '基础技术属性画像' })
  basicAttributes?: BomProductProfileBasicAttribute[]

  @Column({ type: 'jsonb', nullable: true, comment: 'BOM组件层级表格画像' })
  componentRows?: BomProductProfileComponentRow[]

  @Column({ type: 'jsonb', nullable: true, comment: 'BOM组件事实画像' })
  componentFacts?: BomProductProfileComponentFact[]

  @Index()
  @Column({ type: 'uuid', nullable: true, comment: '当前画像映射的超级BOM产品族ID' })
  superBomFamilyId?: string

  @Index()
  @Column({ type: 'uuid', nullable: true, comment: '当前画像映射的已发布超级BOM版本ID' })
  superBomVersionId?: string

  @Column({ type: 'jsonb', nullable: true, comment: 'PBOM理解时使用的超级BOM动态契约快照' })
  superBomContract?: PbomUnderstandingContractSnapshot

  @Column({ type: 'jsonb', nullable: true, comment: 'PBOM特征与结构角色映射完整性校验结果' })
  mappingValidation?: PbomUnderstandingValidation

  @Column({ type: 'jsonb', nullable: true, comment: 'BOM组件层级关系画像' })
  componentHierarchy?: Record<string, unknown>

  @Column({ type: 'text', nullable: true, comment: '基本技术属性画像文本' })
  basicProfileText?: string

  @Column({ type: 'text', nullable: true, comment: 'BOM组件层级关系画像文本' })
  relationProfileText?: string

  @Column({ type: 'text', nullable: true, comment: 'BOM组件层级表格画像文本' })
  tableProfileText?: string

  @Column({ type: 'text', nullable: true, comment: '画像摘要' })
  summary?: string

  @Column({ type: 'jsonb', nullable: true, comment: '证据片段' })
  evidence?: string[]

  @Column({ type: 'float', nullable: true, comment: '整体置信度' })
  confidence?: number

  @Column({ type: 'varchar', nullable: true, comment: '模型名称' })
  modelName?: string

  @Column({ type: 'text', nullable: true, comment: '模型理由' })
  modelRationale?: string

  @Column({ type: 'int', default: 1, comment: '画像版本' })
  profileVersion?: number

  @Column({ type: 'timestamptz', nullable: true, comment: '画像生成时间' })
  profiledAt?: Date

  @Column({ type: 'timestamptz', nullable: true, comment: '索引时间' })
  indexedAt?: Date

  @CreateDateColumn({ type: 'timestamptz', comment: '创建时间' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz', comment: '更新时间' })
  updatedAt?: Date
}
