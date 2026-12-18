import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { CatalogDeclaration, CatalogIssue, CatalogMaterial } from '../../domain/material-catalog'
import { LifecycleScopedEntity } from './base.entity'
import type { ComponentCandidate } from '../../document-bom/runtime/component-change-contracts'

@Entity(lifecycleTableName('material_catalog_snapshot'))
@Index(['tenantId', 'organizationId'])
@Index(['scopeKey', 'importKey'], { unique: true })
@Index(['scopeKey', 'status', 'namespace'])
export class MaterialCatalogSnapshotEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 160 }) namespace!: string
  @Column({ type: 'varchar', length: 64 }) importKey!: string
  @Column({ type: 'varchar', length: 64 }) coverageKey!: string
  @Column({ type: 'varchar', length: 64 }) contentHash!: string
  @Column({ type: 'varchar', length: 64 }) fileHash!: string
  @Column({ type: 'varchar', length: 300 }) fileName!: string
  @Column({ type: 'varchar', length: 24 }) status!: 'draft' | 'published' | 'superseded'
  @Column({ type: 'integer', default: 1 }) revision!: number
  @Column({ type: 'integer' }) itemCount!: number
  @Column({ type: 'jsonb' }) declaration!: CatalogDeclaration
  @Column({ type: 'jsonb' }) issues!: CatalogIssue[]
  @Column({ type: 'timestamptz', nullable: true }) publishedAt?: Date
  @Column({ type: 'varchar', nullable: true }) publishedById?: string
}

@Entity(lifecycleTableName('material_catalog_item'))
@Index(['tenantId', 'organizationId'])
@Index(['scopeKey', 'snapshotId', 'plant', 'materialNo', 'version'], { unique: true })
@Index(['scopeKey', 'snapshotId', 'materialClass', 'status'])
export class MaterialCatalogItemEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) snapshotId!: string
  @Column({ type: 'varchar', length: 160 }) materialNo!: string
  @Column({ type: 'varchar', length: 160 }) version!: string
  @Column({ type: 'varchar', length: 500 }) name!: string
  @Column({ type: 'varchar', length: 160 }) plant!: string
  @Column({ type: 'varchar', length: 160 }) materialClass!: string
  @Column({ type: 'varchar', length: 40 }) unit!: string
  @Column({ type: 'varchar', length: 24 }) status!: 'active' | 'inactive'
  @Column({ type: 'jsonb' }) componentRoles!: string[]
  @Column({ type: 'jsonb' }) aliases!: string[]
  @Column({ type: 'integer' }) sourceRow!: number
}

@Entity(lifecycleTableName('material_catalog_feature'))
@Index(['tenantId', 'organizationId'])
@Index(['scopeKey', 'itemId', 'featureKey'], { unique: true })
export class MaterialCatalogFeatureEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) itemId!: string
  @Column({ type: 'uuid' }) snapshotId!: string
  @Column({ type: 'varchar', length: 160 }) featureKey!: string
  @Column({ type: 'jsonb', nullable: true }) value!: CatalogMaterial['features'][number]['value']
  @Column({ type: 'varchar', length: 40, nullable: true }) unit?: string
  @Column({ type: 'integer' }) sourceRow!: number
}
@Entity(lifecycleTableName('component_selection_candidate'))
@Index(['scopeKey', 'selectionId', 'candidateId'], { unique: true })
@Index(['scopeKey', 'selectionId', 'rank', 'ordinal'])
export class ComponentSelectionCandidateEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) selectionId!: string
  @Column({ type: 'varchar', length: 160 }) candidateId!: string
  @Column({ type: 'integer' }) ordinal!: number
  @Column({ type: 'integer' }) rank!: number
  @Column({ type: 'jsonb' }) candidate!: ComponentCandidate
}
export const MATERIAL_CATALOG_ENTITIES = [MaterialCatalogSnapshotEntity, MaterialCatalogItemEntity, MaterialCatalogFeatureEntity, ComponentSelectionCandidateEntity]
