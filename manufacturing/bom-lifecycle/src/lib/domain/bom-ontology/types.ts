export type BomOntologyJsonScalar = string | number | boolean | null
export type BomOntologyJsonValue = BomOntologyJsonScalar | BomOntologyJsonValue[] | { [key: string]: BomOntologyJsonValue }
export type BomOntologyJsonObject = { [key: string]: BomOntologyJsonValue }

export type BomOntologyAttributeType = 'string' | 'number' | 'integer' | 'boolean' | 'datetime' | 'json'
export type BomOntologyCardinality = 'one_to_one' | 'one_to_many' | 'many_to_one' | 'many_to_many'

export interface BomOntologyAttributeDefinition {
  code: string
  name: string
  description?: string
  valueType: BomOntologyAttributeType
  required: boolean
  repeated: boolean
}

export interface BomOntologyEntityTypeDefinition {
  code: string
  name: string
  description?: string
  icon?: string
  color?: string
  attributes: BomOntologyAttributeDefinition[]
  defaultStateCode?: string
}

export interface BomOntologyRelationTypeDefinition {
  code: string
  name: string
  description?: string
  sourceEntityTypeCode: string
  targetEntityTypeCode: string
  cardinality: BomOntologyCardinality
  attributes: BomOntologyAttributeDefinition[]
}

export interface BomOntologyManifest {
  adapterId: string
  version: { semanticVersion: string; notes?: string }
  entityTypes: BomOntologyEntityTypeDefinition[]
  relationTypes: BomOntologyRelationTypeDefinition[]
  actionTypes: []
  states: Array<{ code: string; name: string; description?: string }>
  rules: []
  metrics: []
  policies: []
}

export interface BomOntologyEntityReference {
  entityTypeCode: string
  externalKey: string
}

export interface BomOntologyEntityInput {
  entityTypeCode: string
  externalKey: string
  displayName?: string
  currentStateCode?: string
  attributes: BomOntologyJsonObject
}

export interface BomOntologyRelationInput {
  relationTypeCode: string
  source: BomOntologyEntityReference
  target: BomOntologyEntityReference
  attributes?: BomOntologyJsonObject
}

export type BomOntologyDefinitionStatusState = 'disabled' | 'unconfigured' | 'missing' | 'draft' | 'outdated' | 'publishing' | 'failed' | 'current'

export interface BomOntologyDefinitionStatus {
  apiConfigured: boolean
  state: BomOntologyDefinitionStatusState
  resourceId: string
  semanticVersion: string
  baseIri: string
  definitionId?: string
  draftRevision?: number
  publishedRevision?: number | null
  currentVersionNo?: number
  currentSemanticVersion?: string
  versionStatus?: 'publishing' | 'published' | 'failed'
  updatedAt?: string
  publishedAt?: string | null
  counts: { entityTypes: number; relationTypes: number; actionTypes: number }
}
