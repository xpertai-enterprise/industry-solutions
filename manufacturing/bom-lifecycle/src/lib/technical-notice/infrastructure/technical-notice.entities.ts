import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { JsonObject } from '../../domain/types'
import type {
  TechnicalNoticeEvidence,
  TechnicalNoticeInterpretationContract,
  TechnicalNoticeItemPayload
} from '../../domain/technical-notice-interpretation'
import { LifecycleScopedEntity } from '../../infrastructure/entities/base.entity'

export type TechnicalNoticeInterpretationStatus = 'draft' | 'review_ready' | 'confirmed' | 'superseded'
export type TechnicalNoticeItemKind = 'contract_feature' | 'identity' | 'feature' | 'clause' | 'non_bom' | 'source_failure'
export type BomChangePlanStatus = 'draft' | 'review_ready' | 'confirmed' | 'materialized' | 'no_effective_change' | 'superseded'
export type ComponentReferenceRole = 'source_component' | 'destination_parent' | 'replacement_material'
export type ComponentReferenceResolutionStatus = 'resolved' | 'ambiguous' | 'not_found' | 'master_data_unavailable' | 'stale'
export type ComponentSubstitutionPolicyStatus = 'draft' | 'published' | 'retired'

@Entity(lifecycleTableName('notice_interpretation'))
@Index(['scopeKey', 'caseId', 'current'])
@Index(['scopeKey', 'caseId', 'artifactRevision'])
export class TechnicalNoticeInterpretationEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  /** Immutable generation of a reparse artifact. Older local rows may be null. */
  @Column({ type: 'integer', nullable: true }) artifactRevision?: number
  /** Mutable server-owned edit revision within one interpretation artifact. */
  @Column({ type: 'integer' }) revision!: number
  @Column({ type: 'boolean', default: true }) current!: boolean
  @Column({ type: 'varchar', length: 24, default: 'draft' }) status!: TechnicalNoticeInterpretationStatus
  @Column({ type: 'uuid' }) masterDataContextId!: string
  @Column({ type: 'uuid' }) superBomVersionId!: string
  @Column({ type: 'varchar', length: 80 }) superBomVersion!: string
  @Column({ type: 'varchar', length: 160 }) superBomContentHash!: string
  @Column({ type: 'varchar', length: 160 }) contractSnapshotHash!: string
  @Column({ type: 'jsonb' }) contractSnapshot!: TechnicalNoticeInterpretationContract
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) sourceDocumentIds!: string[]
  @Column({ type: 'integer', default: 0 }) identityCount!: number
  @Column({ type: 'integer', default: 0 }) featureCount!: number
  @Column({ type: 'integer', default: 0 }) clauseCount!: number
  @Column({ type: 'integer', default: 0 }) nonBomCount!: number
  @Column({ type: 'integer', default: 0 }) sourceFailureCount!: number
  @Column({ type: 'integer', default: 0 }) blockerCount!: number
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) blockers!: JsonObject[]
  @Column({ type: 'timestamptz', nullable: true }) finishedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) confirmedAt?: Date
  @Column({ type: 'varchar', nullable: true }) confirmedById?: string
  @Column({ type: 'varchar', length: 32, default: 'human' }) confirmationMode!: 'human' | 'system_preparation'
  @Column({ type: 'text', nullable: true }) confirmationReason?: string
}

@Entity(lifecycleTableName('notice_interpretation_item'))
@Index(['scopeKey', 'interpretationId', 'kind', 'itemKey'], { unique: true })
@Index(['scopeKey', 'caseId', 'interpretationId', 'kind'])
export class TechnicalNoticeInterpretationItemEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) interpretationId!: string
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 32 }) kind!: TechnicalNoticeItemKind
  @Column({ type: 'varchar', length: 200 }) itemKey!: string
  @Column({ type: 'jsonb' }) payload!: TechnicalNoticeItemPayload | JsonObject
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) evidence!: TechnicalNoticeEvidence[]
  @Column({ type: 'varchar', length: 24, default: 'candidate' }) reviewStatus!: 'candidate' | 'accepted' | 'excluded' | 'conflict'
  @Column({ type: 'integer', default: 1 }) revision!: number
  @Column({ type: 'varchar', length: 128, nullable: true }) lastOperationId?: string
}

@Entity(lifecycleTableName('notice_operation_receipt'))
@Index(['scopeKey', 'targetId', 'operationId'], { unique: true })
export class TechnicalNoticeOperationReceiptEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) targetId!: string
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 128 }) operationId!: string
  @Column({ type: 'varchar', length: 80 }) action!: string
  @Column({ type: 'jsonb' }) receipt!: JsonObject
}

@Entity(lifecycleTableName('bom_change_plan'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
@Index(['scopeKey', 'caseId', 'current'])
export class BomChangePlanEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'integer' }) revision!: number
  @Column({ type: 'boolean', default: true }) current!: boolean
  @Column({ type: 'varchar', length: 24, default: 'draft' }) status!: BomChangePlanStatus
  @Column({ type: 'uuid' }) interpretationId!: string
  @Column({ type: 'varchar', length: 160 }) interpretationHash!: string
  @Column({ type: 'uuid' }) pbomSelectionId!: string
  @Column({ type: 'uuid' }) selectedPbomRevisionId!: string
  @Column({ type: 'varchar', length: 160 }) selectedPbomContentHash!: string
  @Column({ type: 'varchar', length: 160 }) superBomContentHash!: string
  @Column({ type: 'varchar', length: 160, nullable: true }) referenceResolutionHash?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) materialSnapshotHash?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) substitutionRulesHash?: string
  @Column({ type: 'varchar', length: 80 }) compilerVersion!: string
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) operations!: JsonObject[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) excludedClauses!: JsonObject[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) conflicts!: JsonObject[]
  @Column({ type: 'integer', default: 0 }) operationCount!: number
  @Column({ type: 'integer', default: 0 }) conflictCount!: number
  @Column({ type: 'integer', default: 0 }) newMaterialCount!: number
  @Column({ type: 'varchar', length: 160 }) contentHash!: string
  @Column({ type: 'timestamptz', nullable: true }) confirmedAt?: Date
  @Column({ type: 'varchar', nullable: true }) confirmedById?: string
  @Column({ type: 'text', nullable: true }) confirmationReason?: string
  @Column({ type: 'uuid', nullable: true }) technicalBomId?: string
}

@Entity(lifecycleTableName('notice_component_resolution'))
@Index(['scopeKey', 'interpretationId', 'clauseId', 'referenceRole'])
@Index(['scopeKey', 'caseId', 'current'])
export class ComponentReferenceResolutionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) interpretationId!: string
  @Column({ type: 'varchar', length: 160 }) clauseId!: string
  @Column({ type: 'varchar', length: 32 }) referenceRole!: ComponentReferenceRole
  @Column({ type: 'integer', default: 1 }) revision!: number
  @Column({ type: 'boolean', default: true }) current!: boolean
  @Column({ type: 'varchar', length: 32 }) status!: ComponentReferenceResolutionStatus
  @Column({ type: 'jsonb' }) referenceIntent!: JsonObject
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) candidates!: JsonObject[]
  @Column({ type: 'varchar', length: 160, nullable: true }) selectedNodeKey?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) selectedMaterialNo?: string
  @Column({ type: 'varchar', length: 300, nullable: true }) selectedMaterialName?: string
  @Column({ type: 'uuid', nullable: true }) selectedPolicyId?: string
  @Column({ type: 'varchar', length: 48, nullable: true }) matchMethod?: string
  @Column({ type: 'decimal', precision: 8, scale: 6, nullable: true }) score?: number
  @Column({ type: 'varchar', length: 80 }) policyVersion!: string
  @Column({ type: 'varchar', length: 160 }) pbomContentHash!: string
  @Column({ type: 'varchar', length: 160, nullable: true }) materialSnapshotHash?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) substitutionRulesHash?: string
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) evidence!: TechnicalNoticeEvidence[]
  @Column({ type: 'boolean', default: false }) automaticallySelected!: boolean
  @Column({ type: 'text', nullable: true }) resolutionReason?: string
  @Column({ type: 'varchar', nullable: true }) resolvedById?: string
}

@Entity(lifecycleTableName('component_substitution_policy'))
@Index(['scopeKey', 'policyKey', 'revision'], { unique: true })
@Index(['scopeKey', 'status', 'productFamilyKey'])
export class ComponentSubstitutionPolicyEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 160 }) policyKey!: string
  @Column({ type: 'integer', default: 1 }) revision!: number
  @Column({ type: 'boolean', default: true }) current!: boolean
  @Column({ type: 'varchar', length: 24, default: 'draft' }) status!: ComponentSubstitutionPolicyStatus
  @Column({ type: 'varchar', length: 160 }) productFamilyKey!: string
  @Column({ type: 'varchar', length: 80, nullable: true }) superBomVersionFrom?: string
  @Column({ type: 'varchar', length: 80, nullable: true }) superBomVersionTo?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) sourceMaterialNo?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) materialClass?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) componentRole?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) nodeType?: string
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) featureConditions!: JsonObject
  @Column({ type: 'varchar', length: 160 }) targetMaterialNo!: string
  @Column({ type: 'varchar', length: 300, nullable: true }) targetMaterialName?: string
  @Column({ type: 'integer', default: 100 }) priority!: number
  @Column({ type: 'timestamptz', nullable: true }) effectiveFrom?: Date
  @Column({ type: 'timestamptz', nullable: true }) effectiveTo?: Date
  @Column({ type: 'boolean', default: false }) autoBindAllowed!: boolean
  @Column({ type: 'varchar', length: 160 }) contentHash!: string
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) evidence!: JsonObject[]
  @Column({ type: 'timestamptz', nullable: true }) publishedAt?: Date
  @Column({ type: 'varchar', nullable: true }) publishedById?: string
  @Column({ type: 'timestamptz', nullable: true }) retiredAt?: Date
  @Column({ type: 'varchar', nullable: true }) retiredById?: string
  @Column({ type: 'text', nullable: true }) retirementReason?: string
  @Column({ type: 'uuid', nullable: true }) derivedFromPolicyId?: string
  @Column({ type: 'uuid', nullable: true }) derivedFromCaseId?: string
}

export const TECHNICAL_NOTICE_ENTITIES = [
  TechnicalNoticeInterpretationEntity,
  TechnicalNoticeInterpretationItemEntity,
  TechnicalNoticeOperationReceiptEntity,
  BomChangePlanEntity,
  ComponentReferenceResolutionEntity,
  ComponentSubstitutionPolicyEntity
] as const
