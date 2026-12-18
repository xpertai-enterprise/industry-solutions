import { Column, Entity, Index } from 'typeorm'
import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'
import { bomArtifactTableName } from '../../constants'
import type { MaterialNormalizedDraft, MaterialNormalizedValue, MaterialRelationType } from '../contracts'
import { MaterialOntologyScopedEntity } from './material-ontology-scoped.entity'

@Entity(bomArtifactTableName('material_identifier'))
@Index(['tenantId', 'organizationId', 'type', 'normalizedValue', 'sourceSystemId'])
@Index(['tenantId', 'organizationId', 'materialMasterId'])
export class MaterialIdentifier extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  materialMasterId!: string

  @Column({ type: 'varchar' })
  type!: 'material_no' | 'manufacturer_part_no' | 'drawing_no' | 'gtin' | 'legacy_no' | 'model'

  @Column({ type: 'varchar' })
  value!: string

  @Column({ type: 'varchar' })
  normalizedValue!: string

  @Column({ type: 'uuid', nullable: true })
  sourceSystemId?: string

  @Column({ type: 'boolean', default: false })
  primary!: boolean

  @Column({ type: 'varchar', default: 'approved' })
  status!: 'proposed' | 'approved' | 'rejected'
}

@Entity(bomArtifactTableName('material_attribute_value'))
@Index(['tenantId', 'organizationId', 'materialMasterId', 'attributeDefinitionId'], { unique: true })
@Index(['tenantId', 'organizationId', 'attributeDefinitionId', 'numberValue'])
@Index(['tenantId', 'organizationId', 'attributeDefinitionId', 'enumCode'])
export class MaterialAttributeValue extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  materialMasterId!: string

  @Column({ type: 'uuid' })
  attributeDefinitionId!: string

  @Column({ type: 'varchar' })
  attributeCode!: string

  @Column({ type: 'varchar' })
  valueKind!: MaterialNormalizedValue['kind']

  @Column({ type: 'jsonb' })
  normalizedValue!: MaterialNormalizedValue

  @Column({ type: 'text', nullable: true })
  textValue?: string

  @Column({ type: 'double precision', nullable: true })
  numberValue?: number

  @Column({ type: 'boolean', nullable: true })
  booleanValue?: boolean

  @Column({ type: 'varchar', nullable: true })
  enumCode?: string

  @Column({ type: 'double precision', nullable: true })
  rangeMin?: number

  @Column({ type: 'double precision', nullable: true })
  rangeMax?: number

  @Column({ type: 'varchar', nullable: true })
  unitCode?: string

  @Column({ type: 'text', nullable: true })
  originalValue?: string

  @Column({ type: 'varchar', nullable: true })
  originalUnit?: string

  @Column({ type: 'uuid', nullable: true })
  sourceRecordId?: string

  @Column({ type: 'varchar', nullable: true })
  sourceField?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  evidenceIds!: string[]

  @Column({ type: 'double precision', default: 1 })
  confidence!: number

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('material_source_system'))
@Index(['tenantId', 'organizationId', 'code'], { unique: true })
export class MaterialSourceSystem extends MaterialOntologyScopedEntity {
  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'varchar' })
  kind!: 'sap_odata' | 'erp_resource' | 'plm' | 'excel' | 'drawing_snapshot'

  @Column({ type: 'varchar', nullable: true })
  resourceId?: string

  @Column({ type: 'varchar', nullable: true })
  connectorName?: string

  @Column({ type: 'varchar', default: 'active' })
  status!: 'active' | 'inactive'

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  settings!: Record<string, string | number | boolean>

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('material_import_batch'))
@Index(['tenantId', 'organizationId', 'sourceSystemId', 'createdAt'])
@Index(['tenantId', 'organizationId', 'status'])
export class MaterialImportBatch extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  sourceSystemId!: string

  @Column({ type: 'varchar' })
  sourceKind!: 'excel' | 'sap_odata' | 'uose_resource' | 'plm' | 'drawing_snapshot'

  @Column({ type: 'varchar', default: 'queued' })
  status!: 'queued' | 'staging' | 'mapping' | 'review_required' | 'published' | 'failed' | 'cancelled'

  @Column({ type: 'varchar', nullable: true })
  queueJobId?: string

  @Column({ type: 'jsonb', nullable: true })
  portableFileReference?: WorkspacePortableFileReference

  @Column({ type: 'varchar', nullable: true })
  cursor?: string

  @Column({ type: 'varchar', nullable: true })
  ontologyVersion?: string

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  counts!: { received?: number; staged?: number; mapped?: number; published?: number; rejected?: number }

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  warnings!: string[]

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @Column({ type: 'timestamptz', nullable: true })
  completedAt?: Date
}

@Entity(bomArtifactTableName('source_material_record'))
@Index(['tenantId', 'organizationId', 'sourceSystemId', 'sourceObject', 'externalKey', 'contentHash'], { unique: true })
@Index(['tenantId', 'organizationId', 'importBatchId'])
@Index(['tenantId', 'organizationId', 'materialMasterId'])
export class SourceMaterialRecord extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  sourceSystemId!: string

  @Column({ type: 'uuid' })
  importBatchId!: string

  @Column({ type: 'varchar' })
  sourceObject!: string

  @Column({ type: 'varchar' })
  externalKey!: string

  @Column({ type: 'varchar' })
  contentHash!: string

  @Column({ type: 'varchar', nullable: true })
  sourceRevision?: string

  @Column({ type: 'jsonb' })
  rawRecord!: Record<string, unknown>

  @Column({ type: 'jsonb', nullable: true })
  normalizedDraft?: MaterialNormalizedDraft

  @Column({ type: 'uuid', nullable: true })
  materialMasterId?: string

  @Column({ type: 'varchar', default: 'staged' })
  mappingStatus!: 'staged' | 'mapped' | 'review_required' | 'rejected'

  @Column({ type: 'double precision', nullable: true })
  mappingConfidence?: number

  @Column({ type: 'integer', nullable: true })
  mappedMaterialRevision?: number

  @Column({ type: 'varchar', nullable: true })
  approvedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt?: Date

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('material_identity_decision'))
@Index(['tenantId', 'organizationId', 'sourceRecordId', 'sourceRecordRevision'], { unique: true })
@Index(['tenantId', 'organizationId', 'canonicalMaterialId', 'createdAt'])
export class MaterialIdentityDecision extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  sourceRecordId!: string

  @Column({ type: 'uuid', nullable: true })
  canonicalMaterialId?: string

  @Column({ type: 'varchar' })
  decisionType!: 'create_canonical' | 'merge_identity' | 'reject_source'

  @Column({ type: 'varchar', default: 'approved' })
  status!: 'approved' | 'rejected' | 'superseded'

  @Column({ type: 'double precision', nullable: true })
  confidence?: number

  @Column({ type: 'integer' })
  sourceRecordRevision!: number

  @Column({ type: 'integer', nullable: true })
  canonicalRevision?: number

  @Column({ type: 'text', nullable: true })
  rationale?: string

  @Column({ type: 'varchar', nullable: true })
  decidedById?: string

  @Column({ type: 'timestamptz' })
  decidedAt!: Date

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('material_mapping_template'))
@Index(['tenantId', 'organizationId', 'sourceSystemId', 'sourceObject', 'version'], { unique: true })
export class MaterialMappingTemplate extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  sourceSystemId!: string

  @Column({ type: 'varchar' })
  sourceObject!: string

  @Column({ type: 'varchar' })
  version!: string

  @Column({ type: 'varchar', default: 'draft' })
  status!: 'draft' | 'published' | 'retired'

  @Column({ type: 'jsonb' })
  mappings!: Array<{
    sourceField: string
    targetKind: 'identity' | 'category' | 'attribute' | 'price' | 'ignore'
    targetCode: string
    unitCode?: string
    enumCodeMap?: Record<string, string>
  }>

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  publishedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt?: Date
}

@Entity(bomArtifactTableName('material_field_mapping_proposal'))
@Index(['tenantId', 'organizationId', 'sourceRecordId', 'sourceField'], { unique: true })
@Index(['tenantId', 'organizationId', 'status', 'createdAt'])
export class MaterialFieldMappingProposalEntity extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  sourceRecordId!: string

  @Column({ type: 'varchar' })
  sourceField!: string

  @Column({ type: 'varchar' })
  targetKind!: 'identity' | 'category' | 'attribute' | 'price' | 'ignore'

  @Column({ type: 'varchar' })
  targetCode!: string

  @Column({ type: 'double precision' })
  confidence!: number

  @Column({ type: 'double precision', nullable: true })
  alternativeConfidence?: number

  @Column({ type: 'jsonb', nullable: true })
  conversion?: { unitCode?: string; enumCodeMap?: Record<string, string> }

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  evidence!: string[]

  @Column({ type: 'varchar' })
  status!: 'auto_accepted' | 'review_required' | 'approved' | 'rejected'

  @Column({ type: 'integer', default: 1 })
  revision!: number
}

@Entity(bomArtifactTableName('source_field_evidence'))
@Index(['tenantId', 'organizationId', 'sourceRecordId', 'sourceField'])
export class SourceFieldEvidence extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  sourceRecordId!: string

  @Column({ type: 'varchar' })
  sourceField!: string

  @Column({ type: 'jsonb', nullable: true })
  rawValue?: unknown

  @Column({ type: 'varchar', nullable: true })
  targetKind?: 'identity' | 'category' | 'attribute' | 'price' | 'ignore'

  @Column({ type: 'varchar', nullable: true })
  targetCode?: string

  @Column({ type: 'double precision', nullable: true })
  confidence?: number

  @Column({ type: 'varchar', default: 'rule' })
  extractionMethod!: 'template' | 'synonym' | 'rule' | 'llm' | 'manual'

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  evidence!: string[]
}

@Entity(bomArtifactTableName('material_relation'))
@Index(['tenantId', 'organizationId', 'sourceMaterialId', 'targetMaterialId', 'relationType'], { unique: true })
export class MaterialRelation extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  sourceMaterialId!: string

  @Column({ type: 'uuid' })
  targetMaterialId!: string

  @Column({ type: 'varchar' })
  relationType!: MaterialRelationType

  @Column({ type: 'varchar', default: 'proposed' })
  status!: 'proposed' | 'approved' | 'rejected' | 'expired'

  @Column({ type: 'double precision', default: 1 })
  confidence!: number

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  applicationConditions!: Array<{ attributeCode: string; operator: string; value: unknown }>

  @Column({ type: 'text', nullable: true })
  rationale?: string

  @Column({ type: 'uuid', nullable: true })
  sourceMatchDecisionId?: string

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  approvedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt?: Date
}

@Entity(bomArtifactTableName('material_audit_event'))
@Index(['tenantId', 'organizationId', 'aggregateType', 'aggregateId', 'createdAt'])
export class MaterialAuditEvent extends MaterialOntologyScopedEntity {
  @Column({ type: 'varchar' })
  aggregateType!: 'ontology_release' | 'material' | 'source_record' | 'import_batch' | 'match_decision' | 'price'

  @Column({ type: 'uuid' })
  aggregateId!: string

  @Column({ type: 'varchar' })
  eventType!: string

  @Column({ type: 'integer', nullable: true })
  baseRevision?: number

  @Column({ type: 'integer', nullable: true })
  resultingRevision?: number

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  payload!: Record<string, unknown>

  @Column({ type: 'varchar', nullable: true })
  correlationId?: string
}
