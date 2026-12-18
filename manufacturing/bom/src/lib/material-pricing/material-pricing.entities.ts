import { bomArtifactTableName } from '../constants'
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import type { MaterialPriceType } from '../material-ontology/contracts'

export type MaterialPriceSourceType = 'manual' | 'external' | 'simulated'
export type MaterialPriceListStatus = 'active' | 'inactive'

abstract class MaterialPricingScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  organizationId?: string

  @Column({ type: 'varchar', nullable: true })
  createdById?: string

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}

@Entity(bomArtifactTableName('material_price_list'))
@Index(['tenantId', 'organizationId', 'status', 'updatedAt'])
export class MaterialPriceList extends MaterialPricingScopedEntity {
  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'varchar', default: 'CNY' })
  currency!: string

  @Column({ type: 'varchar', default: 'manual' })
  sourceType!: MaterialPriceSourceType

  @Column({ type: 'varchar', nullable: true })
  externalSystem?: string

  @Column({ type: 'varchar', default: 'active' })
  status!: MaterialPriceListStatus

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  importedFileName?: string

  @Column({ type: 'timestamptz', nullable: true })
  importedAt?: Date

  @Column({ type: 'timestamptz', nullable: true })
  syncedAt?: Date
}

@Entity(bomArtifactTableName('material_price_condition'))
@Index(['tenantId', 'organizationId', 'priceListId', 'materialNo'])
@Index(['tenantId', 'organizationId', 'priceListId', 'conditionKey'], { unique: true })
@Index(['tenantId', 'organizationId', 'materialNo', 'status'])
@Index(['tenantId', 'organizationId', 'materialMasterId', 'status'])
@Index(['tenantId', 'organizationId', 'referenceDocumentId'])
export class MaterialPriceCondition extends MaterialPricingScopedEntity {
  @Column({ type: 'varchar' })
  priceListId!: string

  @Column({ type: 'varchar' })
  materialNo!: string

  @Column({ type: 'varchar', nullable: true })
  conditionKey?: string

  @Column({ type: 'uuid', nullable: true })
  materialMasterId?: string

  @Column({ type: 'uuid', nullable: true })
  sourceMaterialRecordId?: string

  @Column({ type: 'varchar', default: 'pending_mapping' })
  mappingStatus!: 'pending_mapping' | 'mapped' | 'ambiguous' | 'rejected'

  @Column({ type: 'text', nullable: true })
  description?: string

  @Column({ type: 'text', nullable: true })
  specification?: string

  @Column({ type: 'varchar', nullable: true })
  categoryCode?: string

  @Column({ type: 'varchar', default: 'PC' })
  unit!: string

  @Column({ type: 'varchar', default: 'CNY' })
  currency!: string

  @Column({ type: 'double precision' })
  unitPrice!: number

  @Column({ type: 'varchar', default: 'manual_price_list' })
  priceType!: MaterialPriceType

  @Column({ type: 'double precision', default: 1 })
  priceBaseQuantity!: number

  @Column({ type: 'varchar', default: 'PC' })
  priceUnit!: string

  @Column({ type: 'double precision', nullable: true })
  minimumQuantity?: number

  @Column({ type: 'varchar', nullable: true })
  referenceDocumentId?: string

  @Column({ type: 'varchar', nullable: true })
  externalReference?: string

  @Column({ type: 'varchar', nullable: true })
  supplierCode?: string

  @Column({ type: 'varchar', nullable: true })
  plantCode?: string

  @Column({ type: 'varchar', nullable: true })
  purchasingOrganizationCode?: string

  @Column({ type: 'boolean', default: false })
  taxIncluded!: boolean

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  characteristics!: Array<{
    attributeCode: string
    componentPath?: string
    displayValue: string
    normalizedValue: unknown
    unit?: string
  }>

  @Column({ type: 'varchar', default: 'active' })
  status!: 'active' | 'inactive'

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'timestamptz', nullable: true })
  effectiveFrom?: Date

  @Column({ type: 'timestamptz', nullable: true })
  effectiveTo?: Date
}

export const MATERIAL_PRICING_ENTITIES = [MaterialPriceList, MaterialPriceCondition]
