import { Column, Entity, Index } from 'typeorm'
import type { AgentMiddlewareAssistantTaskResult } from '@xpert-ai/plugin-sdk'
import { lifecycleTableName } from '../../constants'
import type { ExtractionSnapshot, ExtractionClassification, ExtractionOutcome } from '../../domain/pbom-extraction-batch'
import { LifecycleScopedEntity } from './base.entity'

@Entity(lifecycleTableName('pbom_extraction_batch'))
@Index(['scopeKey', 'runId', 'sequence'], { unique: true })
@Index(['status', 'updatedAt'])
export class PbomExtractionBatchEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) runId!: string
  @Column({ type: 'integer' }) sequence!: number
  @Column({ type: 'integer', default: 1 }) attempt!: number
  @Column({ type: 'varchar', length: 24 }) status!: 'queued' | 'running' | 'succeeded' | 'failed'
  @Column({ type: 'jsonb' }) snapshot!: ExtractionSnapshot
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) classifications!: ExtractionClassification[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) outcomes!: ExtractionOutcome[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) readSources!: Array<{ sourceId: string; offset: number }>
  @Column({ type: 'jsonb', nullable: true }) task?: AgentMiddlewareAssistantTaskResult
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) attemptHistory!: Array<{ attempt: number; task?: AgentMiddlewareAssistantTaskResult; errorMessage?: string; startedAt?: string; endedAt: string }>
  @Column({ type: 'text', nullable: true }) errorMessage?: string
  @Column({ type: 'timestamptz', nullable: true }) startedAt?: Date
}
