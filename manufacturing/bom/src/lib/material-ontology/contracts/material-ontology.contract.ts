export type MaterialKind =
  | 'finished_good'
  | 'semi_finished'
  | 'raw_material'
  | 'purchased_part'
  | 'packaging'
  | 'consumable'
  | 'tooling'
  | 'spare_part'
  | 'service'

export type MaterialAttributeDataType =
  | 'text'
  | 'number'
  | 'boolean'
  | 'enum'
  | 'range'
  | 'tolerance'
  | 'list'

export type MaterialNormalizedValue =
  | { kind: 'text'; value: string }
  | { kind: 'number'; value: number; unitCode?: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'enum'; code: string }
  | { kind: 'range'; min?: number; max?: number; unitCode?: string }
  | { kind: 'tolerance'; nominal: number; plus: number; minus: number; unitCode: string }
  | { kind: 'list'; items: MaterialNormalizedValue[] }

export type MaterialMatchRole = 'identity' | 'hard_filter' | 'similarity' | 'pricing' | 'display_only'

export type MaterialMatchOperator =
  | 'exact'
  | 'enum_equal'
  | 'numeric_tolerance'
  | 'range_overlap'
  | 'set_contains'
  | 'text_semantic'

export type MaterialMissingPolicy = 'block' | 'penalize' | 'ignore'

export type MaterialRelationType =
  | 'substitutable_by'
  | 'quote_analog_of'
  | 'variant_of'
  | 'supersedes'

export type MaterialClassificationAssignment = {
  scheme: 'sap_material_group' | 'plm_class' | 'eclass' | 'etim' | 'unspsc' | 'enterprise'
  version?: string
  code: string
  confidence: number
  status: 'proposed' | 'approved' | 'rejected'
}

export type MaterialNormalizedAttribute = {
  attributeCode: string
  value: MaterialNormalizedValue
  displayValue?: string
  originalValue?: string
  originalUnit?: string
  sourceField?: string
  evidenceIds?: string[]
}

export type MaterialNormalizedIdentifier = {
  type: 'material_no' | 'manufacturer_part_no' | 'drawing_no' | 'gtin' | 'legacy_no' | 'model'
  value: string
  sourceSystemId?: string
  primary?: boolean
}

export type MaterialNormalizedDraft = {
  materialKind?: MaterialKind
  primaryCategoryCode?: string
  canonicalName: string
  aliases?: string[]
  materialNo?: string
  specification?: string
  brand?: string
  model?: string
  manufacturerPartNo?: string
  drawingNo?: string
  identifiers?: MaterialNormalizedIdentifier[]
  baseUnitCode?: string
  functionUseContext?: string
  manufacturingProcess?: string[]
  classificationAssignments?: MaterialClassificationAssignment[]
  attributes?: MaterialNormalizedAttribute[]
}

export type MaterialScope = {
  tenantId?: string
  organizationId?: string
  userId?: string
}

export type MaterialEmbeddingView = 'identity' | 'specification' | 'application'

export type CanonicalEmbeddingDocument = {
  view: MaterialEmbeddingView
  text: string
  contentHash: string
}

export const MATERIAL_ONTOLOGY_SCHEMA_VERSION = '1.3.0'
export const MATERIAL_EMBEDDING_PROFILE_VERSION = 'material-ontology:v2'
