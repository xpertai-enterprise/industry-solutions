import { Column, Entity, Index } from 'typeorm'
import type { ProjectPipelineProjection } from '@xpert-ai/contracts'
import type { ProjectPipelineProjectionLinks } from '@xpert-ai/plugin-sdk'
import { LifecycleScopedEntity } from '../../infrastructure/entities/base.entity'
import { lifecycleTableName } from '../../constants'

/** Projection cursor only. Case, products, artifacts and execution attempts remain authoritative. */
@Entity(lifecycleTableName('pipeline_projection'))
@Index(['scopeKey', 'caseId'], { unique: true })
export class BomPipelineProjectionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) projectId!: string
  @Column({ type: 'jsonb' }) snapshot!: ProjectPipelineProjection
  @Column({ type: 'varchar', length: 64 }) digest!: string
  @Column({ type: 'jsonb', nullable: true }) links!: ProjectPipelineProjectionLinks | null
}

/** Durable handoff to the platform's projection outbox; never contains an execution request. */
@Entity(lifecycleTableName('pipeline_refresh'))
export class BomPipelineRefreshEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) projectId!: string
  @Column({ type: 'varchar', default: 'pending' }) status!: 'pending' | 'delivered'
  @Column({ type: 'timestamptz', nullable: true }) deliveredAt!: Date | null
}
