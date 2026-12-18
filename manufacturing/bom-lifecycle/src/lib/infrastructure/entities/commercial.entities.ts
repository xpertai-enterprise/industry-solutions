import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { AggregateStatus, JsonObject } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

export type MaterialPriceSourceType = 'manual' | 'external' | 'simulated'
export type MaterialPriceListStatus = 'active' | 'inactive'
export type PriceSource = 'price_list' | 'manual' | 'unpriced'

@Entity(lifecycleTableName('material_price_list'))
@Index(['tenantId', 'organizationId', 'status', 'updatedAt'])
export class MaterialPriceListEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 240 })
  name!: string

  @Column({ type: 'varchar', length: 3, default: 'CNY' })
  currency!: string

  @Column({ type: 'varchar', default: 'manual' })
  sourceType!: MaterialPriceSourceType

  @Column({ type: 'varchar', nullable: true })
  externalSystem?: string

  @Column({ type: 'varchar', default: 'active' })
  status!: MaterialPriceListStatus

  @Column({ type: 'int', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  importedFileName?: string

  @Column({ type: 'timestamptz', nullable: true })
  importedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  syncedAt?: Date
}

@Entity(lifecycleTableName('material_price_condition'))
@Index(['scopeKey', 'priceListId', 'conditionKey'], { unique: true })
@Index(['tenantId', 'organizationId', 'materialNo', 'status'])
export class MaterialPriceConditionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  priceListId!: string

  @Column({ type: 'varchar', length: 160 })
  conditionKey!: string

  @Column({ type: 'varchar', length: 160 })
  materialNo!: string

  @Column({ type: 'text', nullable: true })
  description?: string

  @Column({ type: 'text', nullable: true })
  specification?: string

  @Column({ type: 'varchar', length: 40, default: 'EA' })
  unit!: string

  @Column({ type: 'varchar', length: 3, default: 'CNY' })
  currency!: string

  @Column({ type: 'decimal', precision: 20, scale: 6 })
  unitPrice!: string

  @Column({ type: 'double precision', default: 1 })
  priceBaseQuantity!: number

  @Column({ type: 'double precision', nullable: true })
  minimumQuantity?: number

  @Column({ type: 'varchar', nullable: true })
  supplierCode?: string

  @Column({ type: 'varchar', nullable: true })
  plantCode?: string

  @Column({ type: 'boolean', default: false })
  taxIncluded!: boolean

  @Column({ type: 'varchar', default: 'active' })
  status!: 'active' | 'inactive'

  @Column({ type: 'int', default: 1 })
  revision!: number

  @Column({ type: 'timestamptz', nullable: true })
  effectiveFrom?: Date

  @Column({ type: 'timestamptz', nullable: true })
  effectiveTo?: Date
}

@Entity(lifecycleTableName('sourcing_request'))
@Index(['tenantId', 'organizationId', 'caseId', 'status'])
export class SourcingRequestEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  technicalBomId!: string

  @Column({ type: 'varchar', default: 'draft' })
  status!: 'draft' | 'submitted' | 'partially_quoted' | 'completed' | 'cancelled'

  @Column({ type: 'varchar', nullable: true })
  externalRequestId?: string

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  requestSnapshot!: JsonObject
}

@Entity(lifecycleTableName('costing_revision'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
export class CostingRevisionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  technicalBomId!: string

  @Column({ type: 'uuid', nullable: true })
  priceListId?: string

  @Column({ type: 'int' })
  revision!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: AggregateStatus

  @Column({ type: 'varchar', length: 3 })
  currency!: string

  @Column({ type: 'decimal', precision: 20, scale: 4, default: 0 })
  materialCost!: string

  @Column({ type: 'decimal', precision: 20, scale: 4, default: 0 })
  scrapCost!: string

  @Column({ type: 'decimal', precision: 20, scale: 4, default: 0 })
  manufacturingCost!: string

  @Column({ type: 'decimal', precision: 20, scale: 4, default: 0 })
  salesCost!: string

  @Column({ type: 'decimal', precision: 20, scale: 4, default: 0 })
  totalCost!: string

  @Column({ type: 'double precision', default: 0 })
  targetGrossMarginRate!: number

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  assumptions!: JsonObject

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  validationIssues!: Array<{ code: string; severity: 'warning' | 'error'; target?: string; message: string }>

  @Column({ type: 'text' })
  changeSummary!: string

  @Column({ type: 'timestamptz', nullable: true })
  lockedAt?: Date

  @Column({ type: 'varchar', nullable: true })
  lockedById?: string
}

@Entity(lifecycleTableName('costing_line'))
@Index(['scopeKey', 'costingRevisionId', 'lineKey'], { unique: true })
export class CostingLineEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  costingRevisionId!: string

  @Column({ type: 'varchar', length: 160 })
  lineKey!: string

  @Column({ type: 'varchar', length: 160, nullable: true })
  materialNo?: string

  @Column({ type: 'varchar', length: 300 })
  materialName!: string

  @Column({ type: 'double precision' })
  quantity!: number

  @Column({ type: 'varchar', length: 40 })
  unit!: string

  @Column({ type: 'decimal', precision: 20, scale: 6, nullable: true })
  unitPrice?: string

  @Column({ type: 'decimal', precision: 20, scale: 4, default: 0 })
  materialAmount!: string

  @Column({ type: 'decimal', precision: 20, scale: 4, default: 0 })
  scrapAmount!: string

  @Column({ type: 'decimal', precision: 20, scale: 4, default: 0 })
  totalAmount!: string

  @Column({ type: 'varchar', default: 'unpriced' })
  priceSource!: PriceSource

  @Column({ type: 'uuid', nullable: true })
  priceConditionId?: string
}

@Entity(lifecycleTableName('quotation'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
export class QuotationRevisionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  technicalBomId!: string

  @Column({ type: 'uuid', nullable: true })
  costingRevisionId?: string

  @Column({ type: 'int' })
  revision!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: AggregateStatus

  @Column({ type: 'varchar', length: 3 })
  currency!: string

  @Column({ type: 'varchar', length: 120, nullable: true })
  quotationNo?: string

  @Column({ type: 'varchar', length: 240, nullable: true })
  customerName?: string

  @Column({ type: 'double precision', default: 0.13 })
  taxRate!: number

  @Column({ type: 'double precision', default: 0 })
  grossMarginRate!: number

  @Column({ type: 'decimal', precision: 20, scale: 4, nullable: true })
  subtotalAmount?: string

  @Column({ type: 'decimal', precision: 20, scale: 4, nullable: true })
  taxAmount?: string

  @Column({ type: 'decimal', precision: 20, scale: 4, nullable: true })
  totalAmount?: string

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  pricingSnapshot!: JsonObject

  @Column({ type: 'text' })
  changeSummary!: string

  @Column({ type: 'timestamptz', nullable: true })
  validUntil?: Date

  @Column({ type: 'timestamptz', nullable: true })
  lockedAt?: Date

  @Column({ type: 'varchar', nullable: true })
  lockedById?: string
}

@Entity(lifecycleTableName('quotation_line'))
@Index(['scopeKey', 'quotationId', 'position'], { unique: true })
export class QuotationLineEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'uuid' })
  quotationId!: string

  @Column({ type: 'int' })
  position!: number

  @Column({ type: 'varchar', length: 160 })
  itemCode!: string

  @Column({ type: 'varchar', length: 300 })
  description!: string

  @Column({ type: 'text', nullable: true })
  specification?: string

  @Column({ type: 'double precision' })
  quantity!: number

  @Column({ type: 'varchar', length: 40 })
  unit!: string

  @Column({ type: 'decimal', precision: 20, scale: 4 })
  unitPrice!: string

  @Column({ type: 'decimal', precision: 20, scale: 4 })
  lineAmount!: string

  @Column({ type: 'text', nullable: true })
  remark?: string
}
