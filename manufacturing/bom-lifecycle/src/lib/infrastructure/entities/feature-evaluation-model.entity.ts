import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import { LifecycleScopedEntity } from './base.entity'

@Entity(lifecycleTableName('feature_evaluation_model'))
@Index('UQ_bom_lifecycle_feature_evaluation_model_scope', ['scopeKey'], { unique: true })
@Index(['tenantId', 'organizationId'])
export class FeatureEvaluationModelEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  copilotId!: string

  @Column({ type: 'varchar', length: 200 })
  model!: string
}
