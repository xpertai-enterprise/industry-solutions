import type { AgentMiddlewareAssistantTaskResult } from '@xpert-ai/plugin-sdk'
import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import type { JsonObject, JsonValue, ValidationIssue } from '../../domain/types'
import { LifecycleScopedEntity } from './base.entity'

export type PbomRootStatus = 'active' | 'inactive'
export type PbomSourceType = 'upload' | 'sync' | 'agent'
export type PbomImportRunStatus = 'succeeded' | 'unchanged' | 'failed' | 'configuration_required'
export type PbomMatchRunStatus = 'completed' | 'selected' | 'failed'
export type PbomSearchProjectionStatus = 'indexed' | 'failed'

@Entity(lifecycleTableName('pbom_root'))
@Index('bom_lifecycle_pbom_active_manifest', ['scopeKey', 'status', 'rootExternalKey', 'id'])
@Index(['scopeKey', 'rootExternalKey', 'revision'], { unique: true })
@Index(['scopeKey', 'superBomVersionId', 'status'])
@Index(['scopeKey', 'itemNumber', 'version', 'status'])
export class PbomRootEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 180 }) rootExternalKey!: string
  @Column({ type: 'varchar', length: 160 }) itemNumber!: string
  @Column({ type: 'varchar', length: 300 }) name!: string
  @Column({ type: 'text', nullable: true }) description?: string
  @Column({ type: 'varchar', length: 80, default: '1' }) version!: string
  @Column({ type: 'integer', default: 1 }) revision!: number
  @Column({ type: 'varchar', length: 160 }) productFamily!: string
  @Column({ type: 'varchar', length: 24, default: 'active' }) status!: PbomRootStatus
  @Column({ type: 'varchar', length: 24 }) sourceType!: PbomSourceType
  @Column({ type: 'varchar', length: 120 }) sourceSystem!: string
  @Column({ type: 'varchar', length: 160, nullable: true }) sourceRevision?: string
  @Column({ type: 'uuid' }) superBomFamilyId!: string
  @Column({ type: 'uuid' }) superBomVersionId!: string
  @Column({ type: 'varchar', length: 80 }) superBomVersion!: string
  @Column({ type: 'varchar', length: 160 }) superBomContentHash!: string
  @Column({ type: 'varchar', length: 300, nullable: true }) sourceFileName?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) sourceFileHash?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) worksheetName?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) importBatchId?: string
  @Column({ type: 'integer', default: 0 }) nodeCount!: number
  @Column({ type: 'integer', default: 0 }) featureCount!: number
  @Column({ type: 'varchar', length: 160 }) contentHash!: string
  @Column({ type: 'timestamptz' }) importedAt!: Date
  @Column({ type: 'timestamptz', nullable: true }) synchronizedAt?: Date
}

@Entity(lifecycleTableName('pbom_node'))
@Index('bom_lifecycle_pbom_node_scan', ['scopeKey', 'id'])
@Index(['scopeKey', 'rootId', 'nodeKey'], { unique: true })
@Index(['scopeKey', 'rootId', 'parentNodeKey'])
export class PbomNodeEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'varchar', length: 180 }) nodeKey!: string
  @Column({ type: 'varchar', length: 180, nullable: true }) parentNodeKey?: string
  @Column({ type: 'integer' }) level!: number
  @Column({ type: 'integer', default: 0 }) sortIndex!: number
  @Column({ type: 'varchar', length: 160 }) itemNumber!: string
  @Column({ type: 'varchar', length: 300 }) name!: string
  @Column({ type: 'text', nullable: true }) description?: string
  @Column({ type: 'double precision', default: 1 }) quantity!: number
  @Column({ type: 'varchar', length: 40, default: 'EA' }) unit!: string
  @Column({ type: 'varchar', length: 80, nullable: true }) version?: string
  @Column({ type: 'varchar', length: 300, nullable: true }) referenceDesignator?: string
  @Column({ type: 'varchar', length: 300, nullable: true }) material?: string
  @Column({ type: 'varchar', length: 300, nullable: true }) dimension?: string
  @Column({ type: 'text', nullable: true }) remark?: string
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) attributes!: JsonObject
}

@Entity(lifecycleTableName('pbom_feature_value'))
@Index(['scopeKey', 'rootId', 'featureKey'], { unique: true })
export class PbomFeatureValueEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'varchar', length: 160 }) featureKey!: string
  @Column({ type: 'varchar', length: 240 }) featureName!: string
  @Column({ type: 'jsonb' }) normalizedValue!: JsonValue
  @Column({ type: 'varchar', length: 40, nullable: true }) unit?: string
  @Column({ type: 'varchar', length: 40, default: 'imported' }) valueSource!: string
  @Column({ type: 'jsonb', nullable: true }) evidence?: { runId: string; sourceRootId: string; sourceId: string; quote: string; rationale: string; extractedAt: string }
}

@Entity(lifecycleTableName('pbom_extraction_run'))
@Index(['scopeKey', 'rootId', 'createdAt'])
export class PbomExtractionRunEntity extends LifecycleScopedEntity {
  @Column({ type: 'integer', default: 0 }) batchVersion!: number
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'integer' }) expectedRevision!: number
  @Column({ type: 'varchar', length: 160 }) sourceHash!: string
  @Column({ type: 'varchar', length: 24 }) status!: 'queued' | 'running' | 'succeeded' | 'failed'
  @Column({ type: 'uuid', nullable: true }) resultRootId?: string
  @Column({ type: 'integer', default: 0 }) extractedCount!: number
  @Column({ type: 'text', nullable: true }) errorMessage?: string
  @Column({ type: 'jsonb', nullable: true }) task?: AgentMiddlewareAssistantTaskResult
  @Column({ type: 'varchar', length: 64, nullable: true }) submissionHash?: string
  @Column({ type: 'text', nullable: true }) summary?: string
}

@Entity(lifecycleTableName('pbom_import_run'))
@Index(['scopeKey', 'createdAt'])
export class PbomImportRunEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 24 }) mode!: PbomSourceType
  @Column({ type: 'varchar', length: 40 }) status!: PbomImportRunStatus
  @Column({ type: 'uuid', nullable: true }) rootId?: string
  @Column({ type: 'varchar', length: 120 }) sourceSystem!: string
  @Column({ type: 'varchar', length: 300, nullable: true }) sourceFileName?: string
  @Column({ type: 'varchar', length: 160, nullable: true }) sourceRevision?: string
  @Column({ type: 'integer', default: 0 }) insertedCount!: number
  @Column({ type: 'integer', default: 0 }) replacedCount!: number
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) validationIssues!: ValidationIssue[]
  @Column({ type: 'text', nullable: true }) errorMessage?: string
  @Column({ type: 'timestamptz', nullable: true }) completedAt?: Date
}

@Entity(lifecycleTableName('pbom_search_projection'))
@Index(['scopeKey', 'rootId', 'knowledgebaseId', 'indexVersion'], { unique: true })
@Index(['scopeKey', 'knowledgebaseId', 'status'])
export class PbomSearchProjectionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'varchar', length: 180 }) knowledgebaseId!: string
  @Column({ type: 'varchar', length: 80 }) indexVersion!: string
  @Column({ type: 'varchar', length: 160 }) rootContentHash!: string
  @Column({ type: 'varchar', length: 24 }) status!: PbomSearchProjectionStatus
  @Column({ type: 'varchar', length: 24, nullable: true }) vectorStatus?: 'building' | 'indexed' | 'failed'
  @Column({ type: 'varchar', length: 24, nullable: true }) graphStatus?: 'queued' | 'running' | 'success' | 'failed' | 'cancelled' | 'unavailable'
  @Column({ type: 'varchar', length: 240, nullable: true }) graphSourceVersion?: string
  @Column({ type: 'varchar', length: 180, nullable: true }) graphPublicationId?: string
  @Column({ type: 'integer', default: 0 }) chunkCount!: number
  @Column({ type: 'varchar', length: 180, nullable: true }) documentId?: string
  @Column({ type: 'varchar', length: 180, nullable: true }) folderId?: string
  @Column({ type: 'varchar', length: 500, nullable: true }) folderPath?: string
  @Column({ type: 'text', nullable: true }) errorMessage?: string | null
  @Column({ type: 'timestamptz', nullable: true }) indexedAt?: Date
}

@Entity(lifecycleTableName('pbom_match_run'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
export class PbomMatchRunEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) baselineId!: string
  @Column({ type: 'uuid' }) featureSnapshotId!: string
  @Column({ type: 'varchar', length: 160 }) featureSnapshotHash!: string
  @Column({ type: 'uuid' }) masterDataContextId!: string
  @Column({ type: 'uuid' }) superBomVersionId!: string
  @Column({ type: 'integer' }) revision!: number
  @Column({ type: 'varchar', length: 24 }) status!: PbomMatchRunStatus
  @Column({ type: 'varchar', length: 80 }) algorithmVersion!: string
  @Column({ type: 'varchar', length: 24, default: 'multi' }) requestedRecallMode!: 'feature' | 'multi'
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) recallProviders!: string[]
  @Column({ type: 'varchar', length: 24, nullable: true }) retrievalMode?: 'vector' | 'hybrid'
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) recallWarnings!: string[]
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) recallTrace!: JsonObject
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) manualFilterSnapshot!: JsonObject
  @Column({ type: 'varchar', length: 80, default: 'pbom-facet-cascade-v2' }) facetContractVersion!: string
  @Column({ type: 'varchar', length: 160, nullable: true }) facetSnapshotHash?: string
  @Column({ type: 'integer', default: 0 }) candidateCount!: number
  @Column({ type: 'uuid', nullable: true }) selectedCandidateId?: string
  @Column({ type: 'timestamptz' }) completedAt!: Date
}

@Entity(lifecycleTableName('pbom_match_candidate'))
@Index(['scopeKey', 'matchRunId', 'rank'], { unique: true })
@Index(['scopeKey', 'matchRunId', 'rootId'], { unique: true })
export class PbomMatchCandidateEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) matchRunId!: string
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'integer' }) rank!: number
  @Column({ type: 'double precision' }) score!: number
  @Column({ type: 'double precision' }) confidence!: number
  @Column({ type: 'boolean' }) eligible!: boolean
  @Column({ type: 'varchar', length: 24 }) decision!: 'recommended' | 'review' | 'rejected' | 'selected'
  @Column({ type: 'integer', default: 0 }) matchedCount!: number
  @Column({ type: 'integer', default: 0 }) mismatchCount!: number
  @Column({ type: 'integer', default: 0 }) missingCount!: number
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) differences!: JsonObject[]
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" }) scoreBreakdown!: JsonObject
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) recallProviders!: string[]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) recallEvidence!: JsonObject[]
}

@Entity(lifecycleTableName('pbom_selection'))
@Index(['scopeKey', 'caseId', 'revision'], { unique: true })
@Index(['scopeKey', 'caseId', 'current'])
export class PbomSelectionEntity extends LifecycleScopedEntity {
  @Column({ type: 'uuid' }) caseId!: string
  @Column({ type: 'uuid' }) baselineId!: string
  @Column({ type: 'uuid' }) matchRunId!: string
  @Column({ type: 'uuid' }) candidateId!: string
  @Column({ type: 'uuid' }) rootId!: string
  @Column({ type: 'integer' }) revision!: number
  @Column({ type: 'boolean', default: true }) current!: boolean
  @Column({ type: 'varchar', length: 160 }) featureSnapshotHash!: string
  @Column({ type: 'varchar', length: 160 }) rootContentHash!: string
  @Column({ type: 'text' }) justification!: string
  @Column({ type: 'varchar', length: 32, default: 'manual' }) selectionMode!: 'manual' | 'auto_best_eligible'
  @Column({ type: 'varchar', length: 80, default: 'pbom-selection-policy@1' }) selectionPolicyVersion!: string
  @Column({ type: 'varchar', length: 160, nullable: true }) selectedById?: string
  @Column({ type: 'timestamptz' }) selectedAt!: Date
}
