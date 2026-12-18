import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { JsonObject, JsonValue } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

@Entity(lifecycleTableName('pbom_feature_candidate'))
@Index(['scopeKey', 'rootId', 'nodeKey', 'featureKey'])
export class PbomFeatureCandidateEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'varchar', length: 180, default: '' }) nodeKey!: string
  @Column({ type: 'varchar', length: 160 }) featureKey!: string
  @Column({ type: 'jsonb' }) value!: JsonValue
  @Column({ type: 'varchar', length: 40, nullable: true }) unit?: string
  @Column({ type: 'jsonb' }) evidence!: JsonObject
  @Column({ type: 'uuid' }) runId!: string
  @Column({ type: 'varchar', length: 24, default: 'pending' }) status!: 'pending' | 'accepted' | 'rejected'
}
