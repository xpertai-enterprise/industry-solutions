import { Check, Column, Entity, Index } from 'typeorm'
import type { ProjectPipelineEvidenceRef } from '@xpert-ai/contracts'
import { lifecycleTableName } from '../constants'
import { LifecycleScopedEntity } from '../infrastructure/entities/base.entity'
import type { BomSopWorkOutput } from './service'

/** Durable receipt and reservation ledger for native platform SOP executions. */
@Entity(lifecycleTableName('sop_pipeline_receipt'))
@Index('bom_sop_pipeline_receipt_identity', ['scopeKey', 'projectId', 'operationId'], { unique: true })
@Index('bom_sop_pipeline_receipt_op_lookup', ['scopeKey', 'operationId'])
@Check('bom_sop_pipeline_receipt_kind', `"kind" IN ('assistant', 'service')`)
@Check('bom_sop_pipeline_receipt_status', `"status" IN ('pending', 'accepted')`)
export class BomSopReceiptEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 160 })
  projectId!: string

  @Column({ type: 'varchar', length: 160 })
  operationId!: string

  @Column({ type: 'varchar', length: 120 })
  sopKey!: string

  @Column({ type: 'varchar', length: 160 })
  operationRef!: string

  @Column({ type: 'varchar', length: 120 })
  nodeKey!: string

  @Column({ type: 'varchar', length: 32 })
  kind!: 'assistant' | 'service'

  @Column({ type: 'varchar', length: 32, default: 'pending' })
  status!: 'pending' | 'accepted'

  @Column({ type: 'varchar', length: 160 })
  roundId!: string

  @Column({ type: 'integer' })
  generation!: number

  @Column({ type: 'varchar', length: 160 })
  inputDigest!: string

  @Column({ type: 'varchar', length: 320, nullable: true })
  subjectObjectKey!: string | null

  @Column({ type: 'varchar', length: 160, nullable: true })
  executorXpertId!: string | null

  @Column({ type: 'varchar', length: 160, nullable: true })
  executorExecutionId!: string | null

  @Column({ type: 'jsonb', nullable: true })
  allowedOutcomes!: string[] | null

  @Column({ type: 'jsonb', nullable: true })
  evidenceRef!: ProjectPipelineEvidenceRef | null

  @Column({ type: 'jsonb', nullable: true })
  output!: BomSopWorkOutput | null
}
