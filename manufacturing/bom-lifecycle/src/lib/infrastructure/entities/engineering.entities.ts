import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { AggregateStatus, JsonObject, ValidationIssue } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

@Entity(lifecycleTableName('technical_bom'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
export class TechnicalBomRevisionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid', nullable: true })
  productLineId?: string
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  baselineId!: string

  @Column({ type: 'uuid', nullable: true })
  configurationProjectionId?: string

  @Column({ type: 'uuid', nullable: true })
  bomChangePlanId?: string

  @Column({ type: 'uuid', nullable: true })
  technicalNoticeInterpretationId?: string

  @Column({ type: 'uuid' })
  pbomSelectionId!: string

  @Column({ type: 'uuid' })
  pbomRootId!: string

  @Column({ type: 'int' })
  revision!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: AggregateStatus

  @Column({ type: 'text' })
  changeSummary!: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  validationIssues!: ValidationIssue[]

  @Column({ type: 'timestamptz', nullable: true })
  lockedAt?: Date

  @Column({ type: 'varchar', nullable: true })
  lockedById?: string
}

@Entity(lifecycleTableName('technical_bom_line'))
@Index(['scopeKey', 'technicalBomId', 'lineKey'], { unique: true })
@Index(['tenantId', 'organizationId', 'technicalBomId', 'parentLineKey'])
export class TechnicalBomLineEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid', nullable: true })
  productLineId?: string
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  technicalBomId!: string

  @Column({ type: 'varchar' })
  lineKey!: string

  @Column({ type: 'varchar', nullable: true })
  parentLineKey?: string

  @Column({ type: 'int' })
  level!: number

  @Column({ type: 'varchar', nullable: true })
  componentRole?: string

  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'varchar', nullable: true })
  materialName?: string

  @Column({ type: 'varchar', default: 'placeholder' })
  materialReferenceStatus!: 'formal' | 'placeholder'

  @Column({ type: 'double precision' })
  quantity!: number

  @Column({ type: 'varchar' })
  unit!: string

  @Column({ type: 'varchar', default: 'active' })
  status!: 'active' | 'excluded' | 'replaced' | 'deleted'

  @Column({ type: 'jsonb', nullable: true })
  featureSnapshot?: JsonObject
}

@Entity(lifecycleTableName('material_request'))
@Index(['tenantId', 'organizationId', 'caseId', 'status'])
@Index(['scopeKey', 'caseId', 'placeholderKey'], { unique: true })
export class MaterialCreationRequestEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid', nullable: true })
  productLineId?: string
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  technicalBomId!: string

  @Column({ type: 'varchar' })
  placeholderKey!: string

  @Column({ type: 'varchar' })
  proposedName!: string

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  characteristics!: JsonObject

  @Column({ type: 'varchar', default: 'draft' })
  status!: 'draft' | 'submitted' | 'approved' | 'coded' | 'rejected' | 'cancelled'

  @Column({ type: 'varchar', nullable: true })
  materialNo?: string

  @Column({ type: 'varchar', nullable: true })
  externalRequestId?: string

  @Column({ type: 'varchar', nullable: true })
  externalSystem?: string

  @Column({ type: 'varchar', nullable: true })
  externalStatus?: string

  @Column({ type: 'jsonb', nullable: true })
  externalSnapshot?: JsonObject

  @Column({ type: 'timestamptz', nullable: true })
  submittedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  lastSyncedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt?: Date
}
