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
import type {
  BomTechnicalNoticeLineOperation,
  BomTechnicalNoticeLineReviewStatus,
  BomTechnicalNoticeMaterialMatchCandidate,
  BomTechnicalNoticeMaterialMatchTrace,
  BomTechnicalNoticeMaterialMatchStatus
} from '../types'
import { BomMaterialMaster } from './bom-material-master.entity'
import { BomTechnicalNotice } from './bom-technical-notice.entity'

@Entity(bomArtifactTableName('technical_notice_change_line'))
@Index(['tenantId', 'organizationId', 'noticeId'])
@Index(['tenantId', 'organizationId', 'noticeId', 'lineNo'])
@Index(['tenantId', 'organizationId', 'operationType'])
@Index(['tenantId', 'organizationId', 'reviewStatus'])
@Index(['tenantId', 'organizationId', 'matchStatus'])
export class BomTechnicalNoticeChangeLine {
  @PrimaryGeneratedColumn('uuid', { comment: '主键ID' })
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '租户ID' })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '组织ID' })
  organizationId?: string

  @Column({ type: 'uuid', comment: '技术通知单ID' })
  noticeId?: string

  @ManyToOne(() => BomTechnicalNotice, (notice) => notice.changeLines, {
    nullable: false,
    onDelete: 'CASCADE'
  })
  @JoinColumn({ name: 'noticeId' })
  notice?: BomTechnicalNotice

  @Column({ type: 'varchar', nullable: true, comment: '行号' })
  lineNo?: string

  @Index()
  @Column({ type: 'varchar', comment: '操作类型' })
  operationType?: BomTechnicalNoticeLineOperation

  @Column({ type: 'varchar', nullable: true, comment: 'BOM区块' })
  bomSection?: string

  @Column({ type: 'text', nullable: true, comment: '组件上下文/层级' })
  componentContext?: string

  @Column({ type: 'varchar', nullable: true, comment: '原物料号' })
  originalMaterialNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '原物料名称' })
  originalMaterialName?: string

  @Column({ type: 'varchar', nullable: true, comment: '目标物料号' })
  targetMaterialNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '目标物料名称' })
  targetMaterialName?: string

  @Column({ type: 'varchar', nullable: true, comment: '目标物料规格' })
  targetMaterialSpec?: string

  @Column({ type: 'varchar', nullable: true, comment: '数量' })
  quantity?: string

  @Column({ type: 'varchar', nullable: true, comment: '单位' })
  unit?: string

  @Column({ type: 'text', nullable: true, comment: '原文证据' })
  evidenceText?: string

  @Column({ type: 'float', nullable: true, comment: '置信度' })
  confidence?: number

  @Column({ type: 'text', nullable: true, comment: 'AI判断' })
  aiJudgement?: string

  @Column({ type: 'text', nullable: true, comment: '审核建议' })
  reviewSuggestion?: string

  @Index()
  @Column({ type: 'varchar', default: 'unmatched', comment: '物料匹配状态' })
  matchStatus?: BomTechnicalNoticeMaterialMatchStatus

  @Column({ type: 'uuid', nullable: true, comment: '匹配物料主数据ID' })
  matchedMaterialMasterId?: string

  @ManyToOne(() => BomMaterialMaster, {
    nullable: true,
    onDelete: 'SET NULL'
  })
  @JoinColumn({ name: 'matchedMaterialMasterId' })
  matchedMaterialMaster?: BomMaterialMaster

  @Column({ type: 'float', nullable: true, comment: '匹配分' })
  matchScore?: number

  @Column({ type: 'text', nullable: true, comment: '匹配理由' })
  matchRationale?: string

  @Column({ type: 'jsonb', nullable: true, comment: '匹配候选' })
  matchCandidates?: BomTechnicalNoticeMaterialMatchCandidate[]

  @Column({ type: 'jsonb', nullable: true, comment: '匹配Trace' })
  matchTrace?: BomTechnicalNoticeMaterialMatchTrace

  @Column({ type: 'timestamptz', nullable: true, comment: '匹配执行时间' })
  matchExecutedAt?: Date

  @Column({ type: 'varchar', nullable: true, comment: '实际召回方式' })
  matchRetrievalProvider?: string

  @Column({ type: 'varchar', nullable: true, comment: '请求召回方式' })
  matchRequestedRetrievalProvider?: string

  @Column({ type: 'jsonb', nullable: true, comment: '本次匹配使用的知识库ID列表' })
  matchKnowledgebaseIds?: string[]

  @Index()
  @Column({ type: 'varchar', default: 'pending', comment: '人工审核状态' })
  reviewStatus?: BomTechnicalNoticeLineReviewStatus

  @Column({ type: 'varchar', nullable: true, comment: '审核人ID' })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true, comment: '审核时间' })
  reviewedAt?: Date

  @Column({ type: 'text', nullable: true, comment: '审核备注' })
  reviewComment?: string

  @Column({ type: 'varchar', nullable: true, comment: '最终原物料号' })
  finalOriginalMaterialNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '最终原物料名称' })
  finalOriginalMaterialName?: string

  @Column({ type: 'varchar', nullable: true, comment: '最终目标物料号' })
  finalTargetMaterialNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '最终目标物料名称' })
  finalTargetMaterialName?: string

  @Column({ type: 'varchar', nullable: true, comment: '最终数量' })
  finalQuantity?: string

  @Column({ type: 'varchar', nullable: true, comment: '最终单位' })
  finalUnit?: string

  @CreateDateColumn({ type: 'timestamptz', comment: '创建时间' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz', comment: '更新时间' })
  updatedAt?: Date
}
