import { Column, Entity, Index } from 'typeorm'
import { bomArtifactTableName } from '../../constants'
import type {
  MaterialCandidateRelation,
  MaterialEmbeddingView,
  MaterialMatchPurpose,
  MaterialMatchStatus
} from '../contracts'
import type { MaterialNormalizedDraft } from '../contracts'
import { MaterialOntologyScopedEntity } from './material-ontology-scoped.entity'

@Entity(bomArtifactTableName('material_index_state'))
@Index(['tenantId', 'organizationId', 'materialMasterId', 'view', 'embeddingProfileVersion'], { unique: true })
@Index(['tenantId', 'organizationId', 'status', 'updatedAt'])
export class MaterialIndexState extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  materialMasterId!: string

  @Column({ type: 'varchar' })
  view!: MaterialEmbeddingView

  @Column({ type: 'varchar' })
  schemaVersion!: string

  @Column({ type: 'integer' })
  canonicalRevision!: number

  @Column({ type: 'varchar' })
  contentHash!: string

  @Column({ type: 'varchar' })
  embeddingProfileVersion!: string

  @Column({ type: 'varchar', nullable: true })
  knowledgebaseId?: string

  @Column({ type: 'varchar', nullable: true })
  writeKey?: string

  @Column({ type: 'varchar', default: 'pending' })
  status!: 'pending' | 'indexing' | 'indexed' | 'failed' | 'not_configured'

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  indexedAt?: Date | null
}

@Entity(bomArtifactTableName('material_match_run'))
@Index(['tenantId', 'organizationId', 'technicalBomLineId', 'createdAt'])
@Index(['tenantId', 'organizationId', 'queryFingerprint', 'purpose'])
export class MaterialMatchRun extends MaterialOntologyScopedEntity {
  @Column({ type: 'varchar' })
  purpose!: MaterialMatchPurpose

  @Column({ type: 'uuid', nullable: true })
  queryMaterialId?: string

  @Column({ type: 'uuid', nullable: true })
  sourceRecordId?: string

  @Column({ type: 'uuid', nullable: true })
  projectId?: string

  @Column({ type: 'uuid', nullable: true })
  technicalBomLineId?: string

  @Column({ type: 'jsonb' })
  normalizedQuery!: MaterialNormalizedDraft

  @Column({ type: 'varchar' })
  queryFingerprint!: string

  @Column({ type: 'varchar' })
  ontologyVersion!: string

  @Column({ type: 'varchar' })
  indexVersion!: string

  @Column({ type: 'varchar', default: 'not_found' })
  status!: MaterialMatchStatus

  @Column({ type: 'uuid', nullable: true })
  exactMaterialId?: string

  @Column({ type: 'double precision', nullable: true })
  quantity?: number

  @Column({ type: 'varchar', nullable: true })
  unitCode?: string

  @Column({ type: 'varchar', nullable: true })
  currency?: string

  @Column({ type: 'date', nullable: true })
  pricingDate?: string

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('material_match_candidate'))
@Index(['tenantId', 'organizationId', 'matchRunId', 'candidateMaterialId'], { unique: true })
@Index(['tenantId', 'organizationId', 'matchRunId', 'rank'])
export class MaterialMatchCandidate extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  matchRunId!: string

  @Column({ type: 'uuid' })
  candidateMaterialId!: string

  @Column({ type: 'integer' })
  candidateRevision!: number

  @Column({ type: 'integer' })
  rank!: number

  @Column({ type: 'double precision' })
  score!: number

  @Column({ type: 'double precision', default: 0 })
  nameScore!: number

  @Column({ type: 'double precision', default: 0 })
  identityScore!: number

  @Column({ type: 'double precision', default: 0 })
  specificationScore!: number

  @Column({ type: 'double precision', default: 0 })
  applicationScore!: number

  @Column({ type: 'double precision', default: 0 })
  structuredScore!: number

  @Column({ type: 'double precision', default: 0 })
  categoryScore!: number

  @Column({ type: 'boolean', default: true })
  hardFilterPassed!: boolean

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  differences!: Array<{
    attributeCode: string
    result: 'match' | 'conflict' | 'missing_query' | 'missing_candidate'
    queryValue?: unknown
    candidateValue?: unknown
    score: number
    hardFilter: boolean
  }>

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  evidenceIds!: string[]

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  warnings!: string[]
}

@Entity(bomArtifactTableName('material_match_judgement'))
@Index(['tenantId', 'organizationId', 'matchRunId', 'candidateMaterialId'], { unique: true })
@Index(['tenantId', 'organizationId', 'status', 'createdAt'])
export class MaterialMatchJudgement extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  matchRunId!: string

  @Column({ type: 'uuid' })
  candidateMaterialId!: string

  @Column({ type: 'varchar' })
  relationType!: MaterialCandidateRelation

  @Column({ type: 'double precision' })
  confidence!: number

  @Column({ type: 'varchar', default: 'agent_proposed' })
  status!: 'agent_proposed' | 'rejected' | 'stale'

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  matchedAttributeCodes!: string[]

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  conflictingAttributeCodes!: string[]

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  missingCriticalAttributeCodes!: string[]

  @Column({ type: 'text' })
  rationale!: string

  @Column({ type: 'integer' })
  baseRevision!: number

  @Column({ type: 'integer' })
  candidateRevision!: number

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('material_outbox_event'))
@Index(['tenantId', 'organizationId', 'status', 'availableAt'])
export class MaterialOutboxEvent extends MaterialOntologyScopedEntity {
  @Column({ type: 'varchar' })
  topic!: 'canonical_material_changed' | 'ontology_published' | 'source_mapping_approved' | 'match_confirmed'

  @Column({ type: 'uuid' })
  aggregateId!: string

  @Column({ type: 'integer', nullable: true })
  aggregateRevision?: number

  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>

  @Column({ type: 'varchar', default: 'pending' })
  status!: 'pending' | 'processing' | 'completed' | 'failed'

  @Column({ type: 'integer', default: 0 })
  attempts!: number

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  availableAt!: Date

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}
