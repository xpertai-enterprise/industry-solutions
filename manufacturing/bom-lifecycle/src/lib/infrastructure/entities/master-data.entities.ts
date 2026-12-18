import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { JsonObject } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

export type BomOntologyDefinitionStatus = 'draft' | 'published'
export type BomOntologySyncStatus = 'pending' | 'succeeded' | 'failed' | 'configuration_required' | 'disabled'
export type SuperBomFamilyStatus = 'active' | 'inactive'
export type SuperBomVersionStatus = 'draft' | 'published' | 'superseded' | 'retired'

@Entity(lifecycleTableName('ontology_definition'))
@Index(['tenantId', 'organizationId', 'resourceId'], { unique: true })
export class BomOntologyDefinitionEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar' })
  resourceId!: string

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'text', nullable: true })
  description?: string

  @Column({ type: 'varchar' })
  baseIri!: string

  @Column({ type: 'varchar' })
  semanticVersion!: string

  @Column({ type: 'varchar', default: 'draft' })
  status!: BomOntologyDefinitionStatus

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  definition!: JsonObject

  @Column({ type: 'varchar' })
  contentHash!: string

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt?: Date
}

@Entity(lifecycleTableName('ontology_sync_run'))
@Index(['tenantId', 'organizationId', 'definitionId', 'createdAt'])
export class BomOntologySyncRunEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  definitionId!: string

  @Column({ type: 'varchar' })
  resourceId!: string

  @Column({ type: 'varchar' })
  semanticVersion!: string

  @Column({ type: 'integer' })
  sourceRevision!: number

  @Column({ type: 'varchar', default: 'pending' })
  status!: BomOntologySyncStatus

  @Column({ type: 'varchar', nullable: true })
  operation?: string

  @Column({ type: 'varchar', nullable: true })
  remoteDefinitionId?: string

  @Column({ type: 'varchar', nullable: true })
  remoteSnapshotId?: string

  @Column({ type: 'varchar', nullable: true })
  remoteGraphVersion?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}

@Entity(lifecycleTableName('super_bom_family'))
@Index(['tenantId', 'organizationId', 'code'], { unique: true })
@Index(['tenantId', 'organizationId', 'status'])
export class SuperBomFamilyEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'text', nullable: true })
  description?: string

  @Column({ type: 'varchar', default: 'active' })
  status!: SuperBomFamilyStatus

  @Column({ type: 'uuid', nullable: true })
  activeVersionId?: string
}

@Entity(lifecycleTableName('super_bom_version'))
@Index(['tenantId', 'organizationId', 'familyId', 'version'], { unique: true })
@Index(['tenantId', 'organizationId', 'familyId', 'status'])
export class SuperBomVersionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' })
  familyId!: string

  @Column({ type: 'varchar' })
  version!: string

  @Column({ type: 'varchar', default: 'draft' })
  status!: SuperBomVersionStatus

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'uuid', nullable: true })
  baseVersionId?: string

  @Column({ type: 'uuid', nullable: true })
  evolutionRequestId?: string

  @Column({ type: 'text', nullable: true })
  changeSummary?: string

  @Column({ type: 'jsonb', default: () => `'${JSON.stringify({ schemaVersion: 2, objectClasses: [], componentRoles: [], featureDefinitions: [], featureAssignments: [], importDatasetRefs: [], sourceEvidence: [], requirementCategories: [], featureBindings: [], nodes: [], rules: [] })}'::jsonb` })
  model!: JsonObject

  @Column({ type: 'varchar', nullable: true })
  contentHash?: string

  @Column({ type: 'varchar', nullable: true })
  publishedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt?: Date
}
