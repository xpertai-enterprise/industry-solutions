import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import { LifecycleScopedEntity } from '../../infrastructure/entities/base.entity'
import type { PreparedWorkbenchStart } from './document-execution.service'

export interface FeatureExtractionBatchItem {
  productLineId: string
  revision: number
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped'
  operationId: string
  prepared?: PreparedWorkbenchStart
  executionOperationId?: string
  reason?: string
}

export interface FeatureExtractionBatchState {
  operationId: string
  userId: string
  requesterXpertId: string
  requesterAgentKey: string
  pipelineRoundId?: string
  items: FeatureExtractionBatchItem[]
}

@Entity(lifecycleTableName('feature_extraction_batch'))
@Index(['scopeKey', 'caseId'], { unique: true })
export class FeatureExtractionBatchEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 24 }) status!: 'running' | 'completed' | 'paused' | 'cancelled'
  @Column({ type: 'jsonb' }) state!: FeatureExtractionBatchState
  @Column({ type: 'varchar', length: 240, nullable: true }) reason?: string | null
}
