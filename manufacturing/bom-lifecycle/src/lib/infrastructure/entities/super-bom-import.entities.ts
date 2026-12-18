import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { JsonObject } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

@Entity(lifecycleTableName('super_bom_import_dataset'))
@Index(['scopeKey', 'familyId', 'packageHash'], { unique: true })
export class SuperBomImportDatasetEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) familyId!: string
  @Column({ type: 'uuid' }) importedVersionId!: string
  @Column({ type: 'varchar' }) sourceHash!: string
  @Column({ type: 'varchar' }) packageHash!: string
  @Column({ type: 'varchar' }) sourceFileName!: string
  @Column({ type: 'varchar' }) profileId!: string
  @Column({ type: 'varchar', default: 'imported_review_required' }) status!: string
  @Column({ type: 'bytea', select: false }) packageBytes!: Buffer
  @Column({ type: 'jsonb' }) summary!: JsonObject
}

/** Indexed, paginated source facts; occurrence identity never collapses to material identity. */
@Entity(lifecycleTableName('super_bom_source_fact'))
@Index(['scopeKey', 'datasetId', 'kind', 'key'], { unique: true })
@Index(['scopeKey', 'datasetId', 'kind', 'configurationId'])
export class SuperBomSourceFactEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) datasetId!: string
  @Column({ type: 'varchar' }) kind!: 'record' | 'configuration' | 'node' | 'material' | 'value' | 'description' | 'field'
  @Column({ type: 'varchar' }) key!: string
  @Column({ type: 'varchar', nullable: true }) configurationId?: string
  @Column({ type: 'varchar', nullable: true }) parentKey?: string
  @Column({ type: 'jsonb' }) payload!: JsonObject
}

/** Version-scoped semantic interpretations; immutable source facts are never overwritten by review. */
@Entity(lifecycleTableName('super_bom_semantic_fact'))
@Index(['scopeKey', 'versionId', 'datasetId', 'kind', 'key'], { unique: true })
@Index(['scopeKey', 'versionId', 'datasetId', 'kind', 'configurationId'])
export class SuperBomSemanticFactEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) versionId!: string
  @Column({ type: 'uuid' }) datasetId!: string
  @Column({ type: 'varchar' }) kind!: 'description' | 'atomic_value'
  @Column({ type: 'varchar' }) key!: string
  @Column({ type: 'varchar', nullable: true }) configurationId?: string
  @Column({ type: 'varchar', nullable: true }) descriptionKey?: string
  @Column({ type: 'jsonb' }) payload!: JsonObject
}
