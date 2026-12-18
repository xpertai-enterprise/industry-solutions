import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import { LifecycleScopedEntity } from './base.entity'
import type {
  ImportSource,
  ImportNode,
  ImportFeature,
  ImportIssue,
  ImportReceipt,
  ImportEvidence
} from '../../application/capabilities/master-data/pbom-document/contracts'
import type { JsonValue } from '../../domain/types'
@Entity(lifecycleTableName('pbom_document_import'))
export class PbomDocumentImportEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar' }) inputHash!: string
  @Column({ type: 'uuid' }) knowledgebaseId!: string
  @Column({ type: 'varchar', default: 'processing' }) status!:
    | 'processing'
    | 'draft'
    | 'blocked'
    | 'completed'
    | 'failed'
  @Column({ type: 'varchar', default: '解析文档' }) stage!: string
  @Column({ type: 'text' }) authorization!: string
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) sources!: ImportSource[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) sourceRequests!: Array<{ requestId: string; hash: string }>
  @Column({ type: 'text', nullable: true }) error?: string
}
@Entity(lifecycleTableName('pbom_document_draft'))
@Index(['scopeKey', 'importId'])
export class PbomDocumentDraftEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) importId!: string
  @Column({ type: 'varchar' }) inputHash!: string
  @Column({ type: 'integer', default: 1 }) revision!: number
  @Column({ type: 'varchar' }) mode!: 'new' | 'replace' | 'delta'
  @Column({ type: 'uuid', nullable: true }) baseRootId?: string
  @Column({ type: 'integer', nullable: true }) baseRevision?: number
  @Column({ type: 'varchar', nullable: true }) baseHash?: string
  @Column({ type: 'uuid' }) superBomVersionId!: string
  @Column({ type: 'varchar' }) superBomHash!: string
  @Column({ type: 'varchar' }) rootExternalKey!: string
  @Column({ type: 'varchar' }) itemNumber!: string
  @Column({ type: 'varchar' }) name!: string
  @Column({ type: 'varchar' }) sourceRevision!: string
  @Column({ type: 'jsonb' }) nodes!: ImportNode[]
  @Column({ type: 'jsonb' }) features!: ImportFeature[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) receipts!: ImportReceipt[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) issues!: ImportIssue[]
  @Column({ type: 'varchar', default: 'draft' }) status!: 'draft' | 'blocked' | 'ready' | 'completed'
  @Column({ type: 'uuid', nullable: true }) resultRootId?: string
  @Column({ type: 'text', nullable: true }) indexWarning?: string
}
@Entity(lifecycleTableName('pbom_node_feature'))
@Index(['scopeKey', 'rootId', 'nodeKey', 'featureKey'], { unique: true })
export class PbomNodeFeatureEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'varchar', length: 180 }) nodeKey!: string
  @Column({ type: 'varchar', length: 160 }) featureKey!: string
  @Column({ type: 'varchar', length: 240 }) featureName!: string
  @Column({ type: 'jsonb' }) normalizedValue!: JsonValue
  @Column({ type: 'varchar', length: 40, nullable: true }) unit?: string
  @Column({ type: 'varchar', default: 'agent:extraction' }) valueSource!: string
  @Column({ type: 'jsonb', nullable: true }) evidence?: ImportEvidence & { importId: string }
}
