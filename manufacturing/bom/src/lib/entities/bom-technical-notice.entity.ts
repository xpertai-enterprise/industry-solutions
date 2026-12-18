import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'
import type { BomTechnicalNoticeStatus } from '../types'
import { BomMaterialItem } from './bom-material-item.entity'
import { BomTechnicalNoticeChangeLine } from './bom-technical-notice-change-line.entity'

@Entity(bomArtifactTableName('technical_notice'))
@Index(['tenantId', 'organizationId', 'noticeNo'])
@Index(['tenantId', 'organizationId', 'workOrderNo'])
@Index(['tenantId', 'organizationId', 'status'])
@Index(['tenantId', 'organizationId', 'sourceFileHash'])
@Index(['tenantId', 'organizationId', 'originalBomItemId'])
export class BomTechnicalNotice {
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

  @Column({ type: 'varchar', nullable: true, comment: '对话ID' })
  conversationId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '通知单编号' })
  noticeNo?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '工作号' })
  workOrderNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '项目号' })
  projectNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '合同号' })
  contractNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '客户名称' })
  customerName?: string

  @Column({ type: 'varchar', nullable: true, comment: '产品型号' })
  productModel?: string

  @Column({ type: 'text', nullable: true, comment: '产品规格/特征' })
  productSpec?: string

  @Column({ type: 'varchar', nullable: true, comment: '数量' })
  quantity?: string

  @Column({ type: 'varchar', nullable: true, comment: '原BOM编码' })
  originalBomCode?: string

  @Column({ type: 'varchar', nullable: true, comment: '原BOM版本' })
  originalBomVersion?: string

  @Index()
  @Column({ type: 'uuid', nullable: true, comment: '关联导入BOM根节点ID' })
  originalBomItemId?: string

  @ManyToOne(() => BomMaterialItem, {
    nullable: true,
    onDelete: 'SET NULL'
  })
  @JoinColumn({ name: 'originalBomItemId' })
  originalBomItem?: BomMaterialItem

  @Column({ type: 'varchar', nullable: true, comment: '通知单日期' })
  noticeDate?: string

  @Column({ type: 'varchar', nullable: true, comment: '来源文件名' })
  sourceFileName?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '来源文件哈希' })
  sourceFileHash?: string

  @Column({ type: 'text', nullable: true, comment: '通知单原文' })
  documentText?: string

  @Column({ type: 'text', nullable: true, comment: '通知单摘要' })
  documentSummary?: string

  @Column({ type: 'text', nullable: true, comment: '非物料技术要求文本' })
  technicalRequirementsText?: string

  @Index()
  @Column({ type: 'varchar', default: 'parsing', comment: '解析状态' })
  status?: BomTechnicalNoticeStatus

  @Column({ type: 'float', nullable: true, comment: '解析置信度' })
  parseConfidence?: number

  @Column({ type: 'varchar', nullable: true, comment: '模型名称' })
  modelName?: string

  @Column({ type: 'text', nullable: true, comment: '模型理由' })
  modelRationale?: string

  @Column({ type: 'text', nullable: true, comment: '失败原因' })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true, comment: '完成时间' })
  finalizedAt?: Date

  @OneToMany(() => BomTechnicalNoticeChangeLine, (line) => line.notice)
  changeLines?: BomTechnicalNoticeChangeLine[]

  @CreateDateColumn({ type: 'timestamptz', comment: '创建时间' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz', comment: '更新时间' })
  updatedAt?: Date
}
