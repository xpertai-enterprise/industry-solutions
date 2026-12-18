import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import { LifecycleScopedEntity } from '../../infrastructure/entities/base.entity'
import type { DocumentBomKind } from '../contracts'
import type { JsonObject } from '../../domain/types'
import type { StoredProductScopeReview, ProductIntakeTaskState } from './product-identification-contracts'
import type { DocumentArtifactKind, DocumentArtifactPointers, DocumentChangeIntent, DocumentFeatureObservation, DocumentMutationReceipt, DocumentProductInput, DocumentProductPhase, DocumentSourceSnapshot } from './contracts'

@Entity(lifecycleTableName('document_case'))
@Index(['scopeKey', 'caseId'], { unique: true })
@Index(['tenantId', 'organizationId', 'kind'])
export class DocumentBomCaseEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 32 }) kind!: DocumentBomKind
  @Column({ type: 'int', default: 1 }) revision!: number
  @Column({ type: 'boolean', default: false }) productsConfirmed!: boolean
  @Column({ type: 'varchar', nullable: true }) confirmedById?: string | null
  @Column({ type: 'timestamptz', nullable: true }) confirmedAt?: Date | null
  @Column({ type: 'timestamptz', nullable: true }) completedAt?: Date | null
  @Column({ type: 'jsonb', nullable: true }) productScopeReview?: StoredProductScopeReview | null
}

/** Product identity is stable; every current artifact points at an immutable revision. */
@Entity(lifecycleTableName('case_product'))
@Index(['scopeKey', 'caseId', 'lineNo'])
@Index(['scopeKey', 'caseId', 'sourceRowId'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId'])
export class LifecycleCaseProductEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 80 }) lineNo!: string
  @Column({ type: 'varchar', length: 64, nullable: true }) sourceRowId?: string | null
  @Column({ type: 'jsonb' }) input!: DocumentProductInput
  @Column({ type: 'int', default: 1 }) revision!: number
  @Column({ type: 'varchar', length: 40, default: 'identified' }) phase!: DocumentProductPhase
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) artifacts!: DocumentArtifactPointers
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) observations!: DocumentFeatureObservation[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) changeIntents!: DocumentChangeIntent[]
  @Column({ type: 'boolean', default: false }) extractionComplete!: boolean
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) blockers!: string[]
}

@Entity(lifecycleTableName('product_artifact'))
@Index(['scopeKey', 'caseId', 'productLineId', 'kind', 'revision'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId', 'productLineId'])
export class DocumentBomArtifactEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) productLineId!: string
  @Column({ type: 'varchar', length: 40 }) kind!: DocumentArtifactKind
  @Column({ type: 'int' }) revision!: number
  @Column({ type: 'jsonb' }) payload!: JsonObject
  @Column({ type: 'varchar', length: 64 }) contentHash!: string
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) inputArtifacts!: DocumentArtifactPointers
}

@Entity(lifecycleTableName('document_source_snapshot'))
@Index(['scopeKey', 'caseId', 'sourceId', 'sourceRevision'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId'])
export class DocumentBomSourceSnapshotEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) sourceId!: string
  @Column({ type: 'varchar', length: 240 }) sourceRevision!: string
  @Column({ type: 'jsonb' }) snapshot!: DocumentSourceSnapshot
}

@Entity(lifecycleTableName('document_operation'))
@Index(['scopeKey', 'caseId', 'productScope', 'operationId'], { unique: true })
@Index(['tenantId', 'organizationId', 'caseId', 'createdAt'])
export class DocumentBomOperationEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid', nullable: true }) productLineId?: string
  @Column({ type: 'varchar', length: 40 }) productScope!: string
  @Column({ type: 'varchar', length: 128 }) operationId!: string
  @Column({ type: 'varchar', length: 80 }) action!: string
  @Column({ type: 'varchar', length: 64 }) inputHash!: string
  @Column({ type: 'varchar', length: 160 }) actorAgentKey!: string
  @Column({ type: 'varchar', length: 16 }) surface!: 'view' | 'agent'
  @Column({ type: 'jsonb' }) receipt!: DocumentMutationReceipt
}

@Entity(lifecycleTableName('document_source_read'))
@Index(['scopeKey', 'caseId', 'productScope', 'operationId', 'sourceId', 'sourceRevision', 'chunkId'], { unique: true })
export class DocumentBomSourceReadEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 40 }) productScope!: string
  @Column({ type: 'varchar', length: 128 }) operationId!: string
  @Column({ type: 'uuid' }) sourceId!: string
  @Column({ type: 'varchar', length: 240 }) sourceRevision!: string
  @Column({ type: 'varchar', length: 240 }) chunkId!: string
}

@Entity(lifecycleTableName('product_intake_task'))
@Index(['scopeKey', 'caseId'], { unique: true })
export class ProductIntakeTaskEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 24 }) status!: 'running' | 'paused' | 'cancelled' | 'ready_for_review'
  @Column({ type: 'jsonb' }) state!: ProductIntakeTaskState
  @Column({ type: 'varchar', length: 100, nullable: true }) reason?: string | null
}

export const DOCUMENT_BOM_ENTITIES = [ProductIntakeTaskEntity, DocumentBomSourceReadEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity, DocumentBomArtifactEntity, DocumentBomSourceSnapshotEntity, DocumentBomOperationEntity]
