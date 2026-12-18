export type BomOntologyJsonScalar = string | number | boolean | null
export type BomOntologyJsonValue =
  | BomOntologyJsonScalar
  | BomOntologyJsonValue[]
  | { [key: string]: BomOntologyJsonValue };
export type BomOntologyJsonObject = { [key: string]: BomOntologyJsonValue };

export type BomOntologyAttributeType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'datetime'
  | 'json';

export type BomOntologyCardinality =
  | 'one_to_one'
  | 'one_to_many'
  | 'many_to_one'
  | 'many_to_many';

export interface BomOntologyAttributeDefinition {
  code: string;
  name: string;
  description?: string;
  valueType: BomOntologyAttributeType;
  required: boolean;
  repeated: boolean;
}

export interface BomOntologyEntityTypeDefinition {
  code: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  attributes: BomOntologyAttributeDefinition[];
  defaultStateCode?: string;
}

export interface BomOntologyRelationTypeDefinition {
  code: string;
  name: string;
  description?: string;
  sourceEntityTypeCode: string;
  targetEntityTypeCode: string;
  cardinality: BomOntologyCardinality;
  attributes: BomOntologyAttributeDefinition[];
}

export interface BomOntologyManifest {
  adapterId: string;
  version: {
    semanticVersion: string;
    notes?: string;
  };
  entityTypes: BomOntologyEntityTypeDefinition[];
  relationTypes: BomOntologyRelationTypeDefinition[];
  actionTypes: [];
  states: Array<{
    code: string;
    name: string;
    description?: string;
  }>;
  rules: [];
  metrics: [];
  policies: [];
}

export interface BomOntologyEntityReference {
  entityTypeCode: string;
  externalKey: string;
}

export interface BomOntologyProvenanceEntry {
  ref: string;
  source?: 'manifest' | 'resource_schema' | 'resource_instance' | 'derived';
  evidence?: BomOntologyJsonObject;
}

export interface BomOntologyEntityInput {
  entityTypeCode: string;
  externalKey: string;
  displayName?: string;
  currentStateCode?: string;
  attributes: BomOntologyJsonObject;
  aliases?: string[];
  evidence?: BomOntologyJsonObject;
  provenance?: BomOntologyProvenanceEntry[];
}

export interface BomOntologyRelationInput {
  relationTypeCode: string;
  source: BomOntologyEntityReference;
  target: BomOntologyEntityReference;
  attributes?: BomOntologyJsonObject;
  evidence?: BomOntologyJsonObject;
  provenance?: BomOntologyProvenanceEntry[];
}

export interface BomOntologyResourceDescriptor {
  role: 'business_object';
  displayName: string;
  businessObjectType: string;
  businessObjectKey: string;
  description?: string;
}

export interface BomOntologyDatasetDescriptor {
  role: 'dataset';
  displayName: string;
  description?: string;
}

export interface BomOntologyPublishRequest {
  sourcePlugin: 'bom';
  domainKey: string;
  sourceVersion: string;
  manifest: BomOntologyManifest;
  resourceDescriptor: BomOntologyResourceDescriptor;
  datasetDescriptor: BomOntologyDatasetDescriptor;
  semanticContext: BomOntologyJsonObject;
  entities: BomOntologyEntityInput[];
  relations: BomOntologyRelationInput[];
  actions: [];
}

export interface BomOntologyDefinitionReference {
  definitionId: string;
  semanticVersion: string;
}

export interface BomOntologyResolvedDefinitionReference extends BomOntologyDefinitionReference {
  resourceId: string;
  versionNo: number;
}

export type BomOntologyReferencedPublishRequest = Omit<
  BomOntologyPublishRequest,
  'manifest'
> & {
  definitionRef: BomOntologyDefinitionReference;
};

export interface BomOntologyPublishResponse {
  resourceId: string;
  partitionKey?: string | null;
  snapshotId: string;
  graphVersion: string;
  ontologyId: string;
  definitionRef?: BomOntologyDefinitionReference;
  counts: {
    entities: number;
    relations: number;
    actions: number;
    triples: number;
  };
  warnings: string[];
}

export type BomOntologyDefinitionStatusState =
  | 'unconfigured'
  | 'missing'
  | 'draft'
  | 'outdated'
  | 'publishing'
  | 'failed'
  | 'current';

export interface BomOntologyDefinitionStatus {
  apiConfigured: boolean;
  state: BomOntologyDefinitionStatusState;
  resourceId: string;
  semanticVersion: string;
  baseIri: string;
  definitionId?: string;
  draftRevision?: number;
  publishedRevision?: number | null;
  currentVersionNo?: number;
  currentSemanticVersion?: string;
  versionStatus?: 'publishing' | 'published' | 'failed';
  updatedAt?: string;
  publishedAt?: string | null;
  counts: {
    entityTypes: number;
    relationTypes: number;
    actionTypes: number;
  };
}

export interface BomOntologyDefinitionSyncResult {
  changed: boolean;
  operation:
    | 'already_current'
    | 'created_and_published'
    | 'updated_and_published';
  status: BomOntologyDefinitionStatus;
  definitionId: string;
  versionNo: number;
  semanticVersion: string;
  snapshotId: string;
  graphVersion: string;
  ontologyId: string;
}
