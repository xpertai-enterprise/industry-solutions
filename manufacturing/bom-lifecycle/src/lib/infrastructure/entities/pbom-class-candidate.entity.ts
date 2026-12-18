import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { ExtractionClassification } from '../../domain/pbom-extraction-batch'
import { LifecycleScopedEntity } from './base.entity'

@Entity(lifecycleTableName('pbom_class_candidate'))
@Index(['scopeKey', 'rootId', 'nodeKey'])
export class PbomClassCandidateEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'uuid' }) runId!: string
  @Column({ type: 'varchar', length: 180 }) nodeKey!: string
  @Column({ type: 'varchar', length: 160 }) objectClassRef!: string
  @Column({ type: 'jsonb' }) evidence!: ExtractionClassification
  @Column({ type: 'varchar', length: 24 }) status!: 'pending' | 'accepted' | 'rejected'
}
