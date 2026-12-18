import { Column, Entity, Index } from 'typeorm'
import { LifecycleScopedEntity } from '../../infrastructure/entities/base.entity'
import { lifecycleTableName } from '../../constants'
import type { DocumentEvidence, DocumentFeatureObservation, DocumentProductInput, DocumentChangeIntent } from '../runtime/contracts'
import type { FeatureGapInput, FeatureChangeCandidate, PbomProjectionValue } from './contracts'
import type { EvolutionPublicationReceipt, EvolutionChangeEvaluation, ApprovalDecision } from '@xpert-ai/contracts'

@Entity(lifecycleTableName('product_requirement_gap'))
@Index(['tenantId', 'organizationId', 'caseId', 'productLineId', 'signature'], { unique: true })
export class ProductRequirementGapEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) productLineId!: string
  @Column({ type: 'varchar' }) signature!: string
  @Column({ type: 'varchar' }) contextArtifactId!: string
  @Column({ type: 'integer', default: 0 }) draftAttempt!: number
  @Column({ type: 'varchar', nullable: true }) requesterAgentKey?: string
  @Column({ type: 'jsonb' }) input!: FeatureGapInput
  @Column({ type: 'varchar', default: 'open' }) status!: 'open' | 'proposed' | 'published' | 'adopted' | 'dismissed' | 'resolved'
  @Column({ type: 'uuid', nullable: true }) requestId?: string
  @Column({ type: 'varchar', nullable: true }) resolvedById?: string
  @Column({ type: 'text', nullable: true }) resolutionReason?: string
  @Column({ type: 'uuid', nullable: true }) resolutionArtifactId?: string
}

@Entity(lifecycleTableName('feature_change_request'))
@Index(['tenantId', 'organizationId', 'familyId', 'baselineHash', 'candidateHash'])
@Index(['tenantId', 'organizationId', 'gapId', 'attempt'], { unique: true })
export class FeatureChangeRequestEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) productLineId!: string
  @Column({ type: 'uuid' }) gapId!: string
  @Column({ type: 'integer', default: 0 }) attempt!: number
  @Column({ type: 'jsonb', nullable: true }) engineeringInputs?: { product: DocumentProductInput; intents: DocumentChangeIntent[] }
  @Column({ type: 'uuid' }) familyId!: string
  @Column({ type: 'uuid' }) baselineVersionId!: string
  @Column({ type: 'varchar' }) baselineHash!: string
  @Column({ type: 'varchar' }) baselineVersion!: string
  @Column({ type: 'jsonb', nullable: true }) proposal?: FeatureGapInput | null
  @Column({ type: 'varchar', nullable: true }) candidateHash!: string | null
  @Column({ type: 'jsonb', nullable: true }) candidate!: FeatureChangeCandidate | null
  @Column({ type: 'jsonb', nullable: true }) generation?: { copilotId: string; model: string; promptHash: string } | null
  @Column({ type: 'jsonb' }) evidence!: DocumentEvidence[]
  @Column({ type: 'varchar' }) sourceHash!: string
  @Column({ type: 'jsonb' }) observations!: DocumentFeatureObservation[]
  @Column({ type: 'varchar' }) observationHash!: string
  @Column({ type: 'varchar', default: 'pending' }) status!: 'pending' | 'drafted' | 'tested' | 'rejected' | 'withdrawn' | 'published'
  @Column({ type: 'uuid', nullable: true }) draftVersionId?: string
  @Column({ type: 'integer', nullable: true }) draftRevision?: number
  @Column({ type: 'varchar', nullable: true }) draftHash?: string
  @Column({ type: 'varchar', nullable: true }) platformChangeId?: string
  @Column({ type: 'text', nullable: true }) submissionError?: string | null
  @Column({ type: 'jsonb', nullable: true }) evaluation?: EvolutionChangeEvaluation
  @Column({ type: 'jsonb', nullable: true }) approval?: ApprovalDecision
  @Column({ type: 'jsonb', nullable: true }) receipt?: EvolutionPublicationReceipt
}

@Entity(lifecycleTableName('pbom_model_compatibility'))
@Index(['tenantId', 'organizationId', 'rootId', 'rootContentHash', 'targetVersionId', 'targetContentHash', 'contentHash'], { unique: true })
export class PbomModelCompatibilityEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'varchar' }) rootContentHash!: string
  @Column({ type: 'uuid' }) targetVersionId!: string
  @Column({ type: 'varchar' }) targetContentHash!: string
  @Column({ type: 'jsonb' }) values!: PbomProjectionValue[]
  @Column({ type: 'jsonb' }) missingFeatureKeys!: string[]
  @Column({ type: 'varchar' }) contentHash!: string
}

@Entity(lifecycleTableName('product_model_adoption'))
@Index(['tenantId', 'organizationId', 'caseId', 'productLineId', 'requestId'], { unique: true })
export class ProductModelAdoptionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) productLineId!: string
  @Column({ type: 'uuid' }) requestId!: string
  @Column({ type: 'varchar' }) previousContextId!: string
  @Column({ type: 'varchar' }) contextId!: string
  @Column({ type: 'uuid' }) versionId!: string
  @Column({ type: 'varchar' }) versionHash!: string
}

export const DOCUMENT_EVOLUTION_ENTITIES = [ProductRequirementGapEntity, FeatureChangeRequestEntity, PbomModelCompatibilityEntity, ProductModelAdoptionEntity]
