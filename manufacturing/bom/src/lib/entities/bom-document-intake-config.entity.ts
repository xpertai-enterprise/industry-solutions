import { bomArtifactTableName } from '../constants'
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import type { BomDocumentIntakePluginConfig } from '../bom-document-intake.config'

@Entity(bomArtifactTableName('document_intake_config'))
@Index(['tenantId', 'organizationId', 'configKey'])
export class BomDocumentIntakeConfig {
  @PrimaryGeneratedColumn('uuid', { comment: '主键ID' })
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '租户ID' })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '组织ID' })
  organizationId?: string

  @Index()
  @Column({ type: 'varchar', comment: '配置键' })
  configKey!: string

  @Column({ type: 'text', comment: 'YAML配置原文' })
  yaml!: string

  @Column({ type: 'jsonb', nullable: true, comment: '解析后的插件配置' })
  parsedConfig?: BomDocumentIntakePluginConfig

  @Column({ type: 'varchar', nullable: true, comment: '更新者ID' })
  updatedById?: string

  @CreateDateColumn({ type: 'timestamptz', comment: '创建时间' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz', comment: '更新时间' })
  updatedAt?: Date
}
