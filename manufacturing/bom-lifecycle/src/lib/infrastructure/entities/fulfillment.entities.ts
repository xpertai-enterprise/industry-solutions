import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { AggregateStatus, JsonObject } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

@Entity(lifecycleTableName('contract_package'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
export class ContractPackageEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  quotationId!: string

  @Column({ type: 'int' })
  revision!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: 'draft' | 'reviewing' | 'ready' | 'signed' | 'cancelled'

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  contractSnapshot!: JsonObject

  @Column({ type: 'varchar', nullable: true })
  externalContractId?: string

  @Column({ type: 'timestamptz', nullable: true })
  signedAt?: Date
}

@Entity(lifecycleTableName('production_release'))
@Index(['tenantId', 'organizationId', 'caseId', 'status'])
export class ProductionReleaseEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  contractId!: string

  @Column({ type: 'uuid' })
  technicalBomId!: string

  @Column({ type: 'varchar', default: 'draft' })
  status!: 'draft' | 'ready' | 'submitted' | 'accepted' | 'rejected' | 'cancelled'

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  releaseSnapshot!: JsonObject

  @Column({ type: 'varchar', nullable: true })
  externalProductionId?: string
}

@Entity(lifecycleTableName('technical_notice'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
export class TechnicalNoticeRevisionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  technicalBomId!: string

  @Column({ type: 'int' })
  revision!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: AggregateStatus

  @Column({ type: 'text' })
  reason!: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  changes!: JsonObject[]

  @Column({ type: 'timestamptz', nullable: true })
  lockedAt?: Date
}

@Entity(lifecycleTableName('process_dispatch'))
@Index(['scopeKey', 'caseId', 'targetSystem', 'idempotencyKey'], { unique: true })
export class ProcessDispatchEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'varchar' })
  targetSystem!: string

  @Column({ type: 'varchar' })
  operation!: string

  @Column({ type: 'varchar' })
  idempotencyKey!: string

  @Column({ type: 'varchar', default: 'pending' })
  status!: 'pending' | 'processing' | 'succeeded' | 'failed' | 'cancelled'

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  payload!: JsonObject

  @Column({ type: 'jsonb', nullable: true })
  result?: JsonObject

  @Column({ type: 'text', nullable: true })
  errorMessage?: string
}
