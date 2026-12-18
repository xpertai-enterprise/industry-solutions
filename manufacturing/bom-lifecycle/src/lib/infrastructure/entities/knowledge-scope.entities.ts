import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { FourLayerKnowledgeKey } from '../../application/capabilities/knowledge/four-layer-knowledge.service'
import { LifecycleScopedEntity } from './base.entity'

export interface KnowledgeFolderReference {
  knowledgebaseId: string
  folderId: string
  folderPath: string
}

export type CaseKnowledgeLayerFolders = Partial<Record<FourLayerKnowledgeKey, KnowledgeFolderReference>>

@Entity(lifecycleTableName('customer_knowledge_folder'))
@Index(['scopeKey', 'customerCode', 'layer', 'folderKind'], { unique: true })
@Index(['tenantId', 'organizationId', 'knowledgebaseId', 'folderId'])
export class CustomerKnowledgeFolderEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 80 })
  customerCode!: string

  @Column({ type: 'varchar', length: 24 })
  layer!: FourLayerKnowledgeKey

  @Column({ type: 'varchar', length: 24, default: 'root' })
  folderKind!: 'root' | 'shared' | 'override'

  @Column({ type: 'varchar' })
  knowledgebaseId!: string

  @Column({ type: 'varchar' })
  folderId!: string

  @Column({ type: 'varchar', length: 1000 })
  folderPath!: string
}

@Entity(lifecycleTableName('case_knowledge_scope'))
@Index(['scopeKey', 'caseId'], { unique: true })
@Index(['tenantId', 'organizationId', 'customerCode', 'status'])
export class CaseKnowledgeScopeEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'varchar', length: 80 })
  customerCode!: string

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  layerFolders!: CaseKnowledgeLayerFolders

  @Column({ type: 'varchar', length: 24, default: 'active' })
  status!: 'active' | 'invalid' | 'disabled'

  @Column({ type: 'int', default: 1 })
  revision!: number

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  validationIssues!: string[]

  @Column({ type: 'timestamptz', nullable: true })
  lastValidatedAt?: Date
}
