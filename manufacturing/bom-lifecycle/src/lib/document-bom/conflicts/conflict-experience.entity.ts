import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import { LifecycleScopedEntity } from '../../infrastructure/entities/base.entity'
import type { EvolutionChangeEvaluation, EvolutionPublicationReceipt } from '@xpert-ai/contracts'

/** Published rows are the scoped experience table. Draft rows are never available to retrieval. */
@Entity(lifecycleTableName('conflict_experience'))
@Index(['scopeKey', 'analysisId'], { unique: true })
@Index(['tenantId', 'organizationId', 'familyId', 'featureKey', 'status'])
export class ConflictExperienceEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) analysisId!: string
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) productLineId!: string
  @Column({ type: 'uuid' }) familyId!: string
  @Column({ type: 'varchar', length: 160 }) featureKey!: string
  @Column({ type: 'varchar', length: 64 }) candidateHash!: string
  @Column({ type: 'varchar', length: 40, default: 'prepared' }) status!: string
  @Column({ type: 'varchar', nullable: true }) platformChangeId?: string | null
  @Column({ type: 'jsonb', nullable: true }) evaluation?: EvolutionChangeEvaluation | null
  @Column({ type: 'jsonb', nullable: true }) receipt?: EvolutionPublicationReceipt | null
}
