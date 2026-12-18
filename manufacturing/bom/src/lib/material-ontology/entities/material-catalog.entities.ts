import { Column, Entity, Index } from 'typeorm'
import { bomArtifactTableName } from '../../constants'
import type {
  MaterialAttributeDataType,
  MaterialMatchOperator,
  MaterialMatchRole,
  MaterialMissingPolicy
} from '../contracts'
import { MaterialOntologyScopedEntity } from './material-ontology-scoped.entity'

@Entity(bomArtifactTableName('material_ontology_release'))
@Index(['tenantId', 'organizationId', 'version'], { unique: true })
@Index(['tenantId', 'organizationId', 'status'])
export class MaterialOntologyRelease extends MaterialOntologyScopedEntity {
  @Column({ type: 'varchar' })
  version!: string

  @Column({ type: 'varchar', default: 'draft' })
  status!: 'draft' | 'published' | 'retired'

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  contentHash?: string

  @Column({ type: 'text', nullable: true })
  changeSummary?: string

  @Column({ type: 'varchar', nullable: true })
  publishedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt?: Date
}

@Entity(bomArtifactTableName('material_category'))
@Index(['tenantId', 'organizationId', 'releaseId', 'code'], { unique: true })
@Index(['tenantId', 'organizationId', 'releaseId', 'parentId'])
export class MaterialCategory extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  releaseId!: string

  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  path!: string

  @Column({ type: 'varchar' })
  nameZh!: string

  @Column({ type: 'varchar' })
  nameEn!: string

  @Column({ type: 'uuid', nullable: true })
  parentId?: string

  @Column({ type: 'integer', default: 0 })
  depth!: number

  @Column({ type: 'boolean', default: false })
  leaf!: boolean

  @Column({ type: 'varchar', nullable: true })
  analogGroupCode?: string

  @Column({ type: 'varchar', default: 'active' })
  status!: 'active' | 'inactive'

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  synonyms!: string[]
}

@Entity(bomArtifactTableName('material_code_set'))
@Index(['tenantId', 'organizationId', 'releaseId', 'code'], { unique: true })
export class MaterialCodeSet extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  releaseId!: string

  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  nameZh!: string

  @Column({ type: 'varchar' })
  nameEn!: string

  @Column({ type: 'boolean', default: true })
  active!: boolean
}

@Entity(bomArtifactTableName('material_code_value'))
@Index(['tenantId', 'organizationId', 'codeSetId', 'code'], { unique: true })
export class MaterialCodeValue extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  codeSetId!: string

  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  labelZh!: string

  @Column({ type: 'varchar' })
  labelEn!: string

  @Column({ type: 'integer', default: 0 })
  sortOrder!: number

  @Column({ type: 'boolean', default: true })
  active!: boolean
}

@Entity(bomArtifactTableName('material_attribute_definition'))
@Index(['tenantId', 'organizationId', 'releaseId', 'code'], { unique: true })
@Index(['tenantId', 'organizationId', 'releaseId', 'groupCode'])
export class MaterialAttributeDefinition extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  releaseId!: string

  @Column({ type: 'varchar' })
  code!: string

  @Column({ type: 'varchar' })
  nameZh!: string

  @Column({ type: 'varchar' })
  nameEn!: string

  @Column({ type: 'varchar' })
  groupCode!: 'identity' | 'physical' | 'functional' | 'process' | 'commercial' | 'compliance'

  @Column({ type: 'varchar' })
  dataType!: MaterialAttributeDataType

  @Column({ type: 'varchar', nullable: true })
  dimensionCode?: string

  @Column({ type: 'varchar', nullable: true })
  standardUnitCode?: string

  @Column({ type: 'uuid', nullable: true })
  codeSetId?: string

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  synonyms!: string[]

  @Column({ type: 'boolean', default: true })
  active!: boolean

  @Column({ type: 'timestamptz', nullable: true })
  validFrom?: Date

  @Column({ type: 'timestamptz', nullable: true })
  validTo?: Date
}

@Entity(bomArtifactTableName('material_category_attribute_policy'))
@Index(['tenantId', 'organizationId', 'releaseId', 'categoryId', 'attributeDefinitionId'], { unique: true })
export class MaterialCategoryAttributePolicy extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  releaseId!: string

  @Column({ type: 'uuid' })
  categoryId!: string

  @Column({ type: 'uuid' })
  attributeDefinitionId!: string

  @Column({ type: 'boolean', default: false })
  required!: boolean

  @Column({ type: 'varchar', default: 'similarity' })
  matchRole!: MaterialMatchRole

  @Column({ type: 'varchar', default: 'exact' })
  operator!: MaterialMatchOperator

  @Column({ type: 'double precision', default: 1 })
  weight!: number

  @Column({ type: 'varchar', default: 'penalize' })
  missingPolicy!: MaterialMissingPolicy

  @Column({ type: 'double precision', nullable: true })
  absoluteTolerance?: number

  @Column({ type: 'double precision', nullable: true })
  relativeTolerance?: number

  @Column({ type: 'jsonb', default: () => "'[\"specification\"]'::jsonb" })
  embeddingViews!: Array<'identity' | 'specification' | 'application'>
}

@Entity(bomArtifactTableName('material_synonym'))
@Index(['tenantId', 'organizationId', 'releaseId', 'normalizedTerm', 'locale'])
export class MaterialSynonym extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid' })
  releaseId!: string

  @Column({ type: 'varchar' })
  kind!: 'material_name' | 'category' | 'attribute' | 'enum_value' | 'unit' | 'brand' | 'manufacturer'

  @Column({ type: 'varchar' })
  term!: string

  @Column({ type: 'varchar' })
  normalizedTerm!: string

  @Column({ type: 'varchar' })
  targetCode!: string

  @Column({ type: 'varchar', default: 'zh-Hans' })
  locale!: string

  @Column({ type: 'varchar', nullable: true })
  categoryScope?: string

  @Column({ type: 'varchar', nullable: true })
  attributeScope?: string

  @Column({ type: 'varchar', nullable: true })
  sourceSystemScope?: string

  @Column({ type: 'integer', default: 100 })
  priority!: number

  @Column({ type: 'varchar', default: 'proposed' })
  status!: 'proposed' | 'approved' | 'rejected'

  @Column({ type: 'double precision', default: 1 })
  confidence!: number

  @Column({ type: 'varchar', default: 'manual' })
  source!: 'mapping_template' | 'source_context' | 'ontology' | 'manual' | 'ai'
}

@Entity(bomArtifactTableName('material_ontology_change_proposal'))
@Index(['tenantId', 'organizationId', 'status', 'createdAt'])
@Index(['tenantId', 'organizationId', 'sourceRecordId', 'proposalType', 'proposedCode'], { unique: true })
export class MaterialOntologyChangeProposal extends MaterialOntologyScopedEntity {
  @Column({ type: 'uuid', nullable: true })
  sourceRecordId?: string

  @Column({ type: 'varchar' })
  proposalType!: 'new_category' | 'new_attribute' | 'new_synonym'

  @Column({ type: 'varchar' })
  proposedCode!: string

  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  evidence!: string[]

  @Column({ type: 'varchar', default: 'proposed' })
  status!: 'proposed' | 'accepted_for_release' | 'rejected' | 'published'

  @Column({ type: 'varchar' })
  baseOntologyVersion!: string

  @Column({ type: 'integer', default: 1 })
  revision!: number

  @Column({ type: 'varchar', nullable: true })
  reviewedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date
}
