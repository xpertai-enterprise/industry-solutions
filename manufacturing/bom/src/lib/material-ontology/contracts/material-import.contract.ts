import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'

export type MaterialSourceKind = 'excel' | 'sap_odata' | 'uose_resource' | 'plm' | 'drawing_snapshot'

export type SourceMaterialEnvelope = {
  sourceObject: string
  externalKey: string
  sourceRevision?: string
  cursor?: string
  values: Record<string, string | number | boolean | null | Array<string | number | boolean | null>>
}

export type MaterialSourceReadRequest = {
  sourceSystemId: string
  sourceKind: MaterialSourceKind
  file?: WorkspacePortableFileReference
  cursor?: string
  options?: Record<string, string | number | boolean>
}

export interface MaterialSourceAdapter {
  readonly kind: MaterialSourceKind
  read(request: MaterialSourceReadRequest): AsyncIterable<SourceMaterialEnvelope>
}

export type MaterialFieldMappingProposal = {
  sourceField: string
  targetKind: 'identity' | 'category' | 'attribute' | 'price' | 'ignore'
  targetCode: string
  confidence: number
  alternativeConfidence?: number
  conversion?: { unitCode?: string; enumCodeMap?: Record<string, string> }
  evidence: string[]
  status: 'auto_accepted' | 'review_required' | 'approved' | 'rejected'
}
