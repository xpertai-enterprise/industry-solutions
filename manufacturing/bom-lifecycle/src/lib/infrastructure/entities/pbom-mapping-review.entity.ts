import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { MappingDecision, MappingInputNode, MappingInputTarget } from '../../domain/pbom-mapping-confirmation'
import { LifecycleScopedEntity } from './base.entity'

@Entity(lifecycleTableName('pbom_mapping_review'))
@Index(['scopeKey', 'rootId', 'createdById', 'createdAt'])
export class PbomMappingReviewEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'varchar', length: 160 }) sourceHash!: string
  @Column({ type: 'varchar', length: 160 }) modelHash!: string
  @Column({ type: 'varchar', length: 24 }) status!: 'running' | 'completed' | 'cancelled' | 'expired'
  @Column({ type: 'jsonb' }) nodes!: MappingInputNode[]
  @Column({ type: 'jsonb' }) targets!: MappingInputTarget[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) decisions!: MappingDecision[]
  @Column({ type: 'timestamptz' }) expiresAt!: Date
}
