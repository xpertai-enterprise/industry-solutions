import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../../constants'
import type { EvidenceReference, JsonObject, JsonValue } from '../../../domain/types'
import { LifecycleScopedEntity } from '../../../infrastructure/entities/base.entity'
import type {
  SalesInquiryDeviationStatus,
  SalesInquiryDriveType,
  SalesInquiryHandoffTarget,
  SalesInquiryProductRoute,
  SalesInquiryStatus,
  SalesInquiryValueSource
} from '../../domain/sales-inquiry.types'

@Entity(lifecycleTableName('sales_inquiry'))
@Index(['scopeKey', 'caseId'], { unique: true })
export class SalesInquiryEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 32 }) status!: SalesInquiryStatus
  @Column({ type: 'int' }) revision!: number
  @Column({ type: 'varchar', length: 80 }) parameterCatalogVersion!: string
  @Column({ type: 'varchar', length: 500 }) applicationScenario!: string
  @Column({ type: 'int' }) quantity!: number
  @Column({ type: 'date', nullable: true }) requestedDeliveryDate?: string
  @Column({ type: 'varchar', length: 120, nullable: true }) salesOwnerId?: string
  @Column({ type: 'text', nullable: true }) notes?: string
  @Column({ type: 'timestamptz', nullable: true }) parametersConfirmedAt?: Date
  @Column({ type: 'timestamptz', nullable: true }) technicalReviewCompletedAt?: Date
  @Column({ type: 'int', default: 0 }) currentMatchRevision!: number
  @Column({ type: 'uuid', nullable: true }) selectedCandidateId?: string
  @Column({ type: 'uuid', nullable: true }) currentAgreementId?: string
  @Column({ type: 'uuid', nullable: true }) currentHandoffId?: string
}

@Entity(lifecycleTableName('sales_inquiry_parameter'))
@Index(['scopeKey', 'caseId', 'parameterKey'], { unique: true })
export class SalesInquiryParameterEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 120 }) parameterKey!: string
  @Column({ type: 'varchar', length: 40 }) groupKey!: string
  @Column({ type: 'jsonb' }) rawValue!: JsonValue
  @Column({ type: 'jsonb' }) normalizedValue!: JsonValue
  @Column({ type: 'varchar', length: 40, nullable: true }) unit?: string
  @Column({ type: 'varchar', length: 24 }) source!: SalesInquiryValueSource
  @Column({ type: 'boolean' }) confirmed!: boolean
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) evidence!: EvidenceReference[]
}

@Entity(lifecycleTableName('sales_inquiry_classification'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
@Index(['scopeKey', 'caseId', 'current'])
export class SalesInquiryClassificationEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'int' }) revision!: number
  @Column({ type: 'boolean' }) current!: boolean
  @Column({ type: 'varchar', length: 24 }) productRoute!: SalesInquiryProductRoute
  @Column({ type: 'varchar', length: 24 }) driveType!: SalesInquiryDriveType
  @Column({ type: 'double precision' }) confidence!: number
  @Column({ type: 'text' }) reason!: string
  @Column({ type: 'varchar', length: 120, nullable: true }) confirmedById?: string
  @Column({ type: 'timestamptz' }) confirmedAt!: Date
  @Column({ type: 'varchar', length: 160 }) factsHash!: string
}

@Entity(lifecycleTableName('sales_inquiry_candidate'))
@Index(['scopeKey', 'caseId', 'matchRevision', 'rank'], { unique: true })
@Index(['scopeKey', 'caseId', 'matchRevision', 'pbomRootId'], { unique: true })
export class SalesInquiryCandidateEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'int' }) matchRevision!: number
  @Column({ type: 'uuid' }) pbomRootId!: string
  @Column({ type: 'varchar', length: 180 }) pbomItemNumber!: string
  @Column({ type: 'varchar', length: 300 }) pbomName!: string
  @Column({ type: 'varchar', length: 80 }) pbomVersion!: string
  @Column({ type: 'varchar', length: 160 }) pbomContentHash!: string
  @Column({ type: 'int' }) rank!: number
  @Column({ type: 'double precision' }) score!: number
  @Column({ type: 'int' }) matchedCount!: number
  @Column({ type: 'int' }) mismatchCount!: number
  @Column({ type: 'int' }) missingCount!: number
  @Column({ type: 'varchar', length: 24 }) decision!: 'recommended' | 'review' | 'selected'
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) differences!: JsonObject[]
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) scoreBreakdown!: JsonObject
  @Column({ type: 'text', nullable: true }) selectionJustification?: string
  @Column({ type: 'varchar', length: 120, nullable: true }) selectedById?: string
  @Column({ type: 'timestamptz', nullable: true }) selectedAt?: Date
}

@Entity(lifecycleTableName('sales_inquiry_deviation'))
@Index(['scopeKey', 'caseId', 'deviationKey'], { unique: true })
export class SalesInquiryDeviationEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 160 }) deviationKey!: string
  @Column({ type: 'varchar', length: 300 }) title!: string
  @Column({ type: 'varchar', length: 24 }) severity!: 'low' | 'medium' | 'high' | 'critical'
  @Column({ type: 'jsonb', nullable: true }) demandValue?: JsonValue
  @Column({ type: 'jsonb', nullable: true }) referenceValue?: JsonValue
  @Column({ type: 'text' }) disposition!: string
  @Column({ type: 'varchar', length: 24 }) status!: SalesInquiryDeviationStatus
  @Column({ type: 'varchar', length: 120, nullable: true }) reviewedById?: string
  @Column({ type: 'timestamptz', nullable: true }) reviewedAt?: Date
}

@Entity(lifecycleTableName('sales_inquiry_agreement'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
export class SalesInquiryAgreementEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'int' }) revision!: number
  @Column({ type: 'varchar', length: 24 }) status!: 'draft' | 'approved' | 'superseded'
  @Column({ type: 'jsonb' }) content!: JsonObject
  @Column({ type: 'text' }) renderedText!: string
  @Column({ type: 'varchar', length: 160 }) contentHash!: string
  @Column({ type: 'varchar', length: 120, nullable: true }) approvedById?: string
  @Column({ type: 'timestamptz', nullable: true }) approvedAt?: Date
}

@Entity(lifecycleTableName('sales_inquiry_handoff'))
@Index(['scopeKey', 'caseId', 'target'], { unique: true })
export class SalesInquiryHandoffEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'varchar', length: 24 }) target!: SalesInquiryHandoffTarget
  @Column({ type: 'varchar', length: 32 }) status!: 'completed'
  @Column({ type: 'uuid', nullable: true }) targetCaseId?: string
  @Column({ type: 'varchar', length: 180, nullable: true }) targetReference?: string
  @Column({ type: 'jsonb' }) snapshot!: JsonObject
  @Column({ type: 'varchar', length: 160 }) contentHash!: string
  @Column({ type: 'int' }) sourceCaseRevision!: number
  @Column({ type: 'timestamptz' }) handedOffAt!: Date
  @Column({ type: 'varchar', length: 120, nullable: true }) handedOffById?: string
}

@Entity(lifecycleTableName('case_relation'))
@Index(['scopeKey', 'sourceCaseId', 'relationType'], { unique: true })
export class LifecycleCaseRelationEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) sourceCaseId!: string
  @Column({ type: 'uuid', nullable: true }) targetCaseId?: string
  @Column({ type: 'varchar', length: 180, nullable: true }) targetReference?: string
  @Column({ type: 'varchar', length: 40 }) relationType!: 'inquiry_to_bom' | 'inquiry_to_ipd'
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) metadata!: JsonObject
}

export const SALES_INQUIRY_ENTITIES = [
  SalesInquiryEntity,
  SalesInquiryParameterEntity,
  SalesInquiryClassificationEntity,
  SalesInquiryCandidateEntity,
  SalesInquiryDeviationEntity,
  SalesInquiryAgreementEntity,
  SalesInquiryHandoffEntity,
  LifecycleCaseRelationEntity
] as const
