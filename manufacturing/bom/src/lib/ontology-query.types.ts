export type OntologyJsonScalar = string | number | boolean | null
export type OntologyJsonValue = OntologyJsonScalar | OntologyJsonValue[] | { [key: string]: OntologyJsonValue }
export type OntologyJsonObject = { [key: string]: OntologyJsonValue }

export type OntologyEntityMatch = {
  entityId: string
  entityTypeCode: string
  externalKey: string
  label: string
  score: number
  partitionKey?: string | null
  attributes: OntologyJsonObject
  evidence?: OntologyJsonObject
}

export type OntologyEntityQueryResult = {
  resourceId: string
  partitionKey?: string | null
  snapshotId?: string | null
  graphVersion?: string | null
  items: OntologyEntityMatch[]
  resolution: {
    status: 'unique' | 'ambiguous' | 'not_found'
    scoreGap: number | null
  }
}

export type OntologyNeighborhoodResult = {
  resourceId: string
  partitionKey?: string | null
  snapshotId: string
  graphVersion: string
  entity: OntologyEntityMatch
  relations: Array<{
    relationId: string
    relationTypeCode: string
    direction: 'outbound' | 'inbound'
    relatedEntityId: string
    relatedEntityTypeCode: string
    relatedEntityExternalKey: string
    relatedEntityLabel: string
    attributes: OntologyJsonObject
  }>
  relatedEntities: OntologyEntityMatch[]
}

export type OntologyResourceItem = {
  resourceId: string
  resourceStatus: 'active' | 'inactive' | 'error'
  version: string
  healthStatus: 'ready' | 'pending' | 'publish_failed' | 'projection_failed' | 'missing_snapshot'
  snapshotId?: string | null
  graphVersion?: string | null
  sourceVersion?: string | null
  descriptor: {
    role: 'definition' | 'business_object' | 'dataset' | 'resource'
    displayName: string
    businessObjectType?: string | null
    businessObjectKey?: string | null
    description?: string | null
  }
  definitionRef?: {
    definitionId: string
    definitionResourceId?: string | null
    semanticVersion: string
  } | null
  partitions?: Array<{
    partitionKey: string
    snapshotId: string
    graphVersion: string
    sourceVersion: string
    healthStatus: OntologyResourceItem['healthStatus']
    descriptor: OntologyResourceItem['descriptor']
    updatedAt: string
  }>
  updatedAt: string
}

export type OntologyPbomRecallRequest = {
  tenantId?: string | null
  organizationId?: string | null
  resourceId?: string
  productText?: string
  features?: Record<string, string | number | boolean | null | undefined>
  componentGroups?: string[]
  topK?: number
}

export type OntologyPbomRecallCandidate = {
  rootId: string
  itemNumber?: string | null
  name?: string | null
  chineseDescription?: string | null
  version?: string | null
  productCode?: string | null
  score: number
  matchedFeatures: Array<{
    key: string
    requested: string
    candidate: string
    score: number
  }>
  matchedComponentGroups: string[]
  missingFeatures: string[]
  missingComponentGroups: string[]
  structureSignals: {
    nodeCount?: number | null
    componentGroupCount?: number | null
  }
  evidence: Array<{
    label?: string | null
    text?: string | null
    source?: string | null
  }>
  resourceId: string
  partitionKey?: string | null
  snapshotId?: string | null
}

export type OntologyPbomRecallResponse = {
  candidates: OntologyPbomRecallCandidate[]
  warnings: string[]
}

export type OntologyQualityGateCheck = {
  code: string
  status: 'passed' | 'blocked'
  message: string
  entityTypeCode?: string
  externalKey?: string
}

export type OntologyQualityGateResult = {
  passed: boolean
  resourceId: string
  partitionKey?: string | null
  snapshotId?: string | null
  graphVersion?: string | null
  checks: OntologyQualityGateCheck[]
}

export type SimilarQuotationProject = {
  resourceId: string
  partitionKey?: string
  projectId: string
  projectNo?: string
  name: string
  customerName?: string
  similarity: number
  matchedFeatures: string[]
  differentFeatures: string[]
  selectedPbom?: {
    rootId: string
    itemNumber?: string
    name?: string
  }
  quotation?: {
    amount?: number
    total?: number
    grossMarginRate?: number
    currency?: string
  }
}
