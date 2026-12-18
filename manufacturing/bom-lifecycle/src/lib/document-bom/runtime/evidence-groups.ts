import { featureGapSchema } from '../evolution/contracts'
import { productRawExtractionSchema, noticeInformationSchema } from './product-row-contracts'
import { superBomTerminologySchema, terminologyProfile, type SuperBomTerm } from '../../domain/super-bom-terminology'
import { superBomFeatureBindingSchema, type SuperBomModel } from '../../domain/super-bom-model'
import { featureSemanticContexts, featureSemanticContextSchema, FEATURE_SEMANTIC_GUIDANCE } from './feature-semantic-context'
import { z } from 'zod/v3'
import { documentFeatureContractSchema } from './ui-contracts'
import { createHash } from 'node:crypto'
const documentHash = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export const DOCUMENT_EVIDENCE_AGENT = 'Agent_DocumentEvidenceSpecialist'
export const DOCUMENT_EVIDENCE_AGENT_TOOL = 'document-evidence-specialist'
export const DOCUMENT_EVIDENCE_MIDDLEWARE = 'bom_lifecycle_document_evidence_middleware'
const productIdentitySchema = z.object({ lineNo: z.string(), name: z.string(), model: z.string(), equipmentTag: z.string().optional() })
export const evidenceGroupSchema = z.object({
  scopeHash: z.string().optional(),
  rowAssociationPolicy: z.literal('warn').default('warn'),
  rowAssociationHint: z.string().default('Row association is advisory. If rawExtraction is absent, inspect the assigned source and product identity, submit evidence refIds, and continue. The server records uncertain row ownership for review; do not invent rowIds or infer missing values.'),
  extractionMode: z.enum(['initial', 'supplement', 'repair']).optional(), noticeInformation: noticeInformationSchema.optional(),
  productIdentity: productIdentitySchema.optional(), rawExtraction: productRawExtractionSchema.optional(),
  productRevision: z.number().int().optional(), key: z.string(), contextId: z.string().uuid(), operationId: z.string(),
  requirementGap: z.object({ id: z.string().uuid(), input: featureGapSchema, hash: z.string() }).strict().optional(),
  features: z.array(documentFeatureContractSchema).max(10),
  fieldSemantics: z.array(featureSemanticContextSchema).max(10).optional(), semanticGuidance: z.string().optional(),
  sources: z.array(z.object({ sourceId: z.string().uuid(), revision: z.string() })).min(1).max(100),
  terminology: superBomTerminologySchema, terminologyGuidance: z.string().optional(),
  visualRules: z.array(superBomFeatureBindingSchema).default([]),
  maxSearchCalls: z.number().int().positive(), maxVisualCalls: z.literal(2)
}).strict()
export type EvidenceGroup = z.infer<typeof evidenceGroupSchema>

/** Feature groups search the assigned corpus, bounded independently from write batches. */
export function planEvidenceGroups(input: {
  scopeHash?: string;
  extractionMode?: 'initial' | 'supplement' | 'repair'; noticeInformation?: z.infer<typeof noticeInformationSchema>;
  productIdentity?: z.infer<typeof productIdentitySchema>; rawExtraction?: z.infer<typeof productRawExtractionSchema>;
  terminology?: SuperBomTerm[]; contextId: string; operationId: string; visualRules?: z.infer<typeof superBomFeatureBindingSchema>[];
  features: z.infer<typeof documentFeatureContractSchema>[];
  model?: SuperBomModel;
  sources: { sourceId: string; revision: string }[]; manualKeys: string[]
}): EvidenceGroup[] {
  const keys = new Set<string>()
  const features = input.features.filter(feature => !input.manualKeys.includes(feature.key) && !keys.has(feature.key) && Boolean(keys.add(feature.key)))
  const sources = [...new Map(input.sources.map(source => [source.sourceId, source])).values()]
  const groups: EvidenceGroup[] = []
  for (let i = 0; i < features.length; i += 10) {
    if (sources.length) {
      const fields = features.slice(i, i + 10); const documents = sources
      const fieldSemantics = featureSemanticContexts(fields, input.model)
      groups.push(evidenceGroupSchema.parse({
        scopeHash: input.scopeHash, extractionMode: input.extractionMode, noticeInformation: input.noticeInformation, productIdentity: input.productIdentity, rawExtraction: input.rawExtraction,
        key: documentHash({ scopeHash: input.scopeHash, extractionMode: input.extractionMode, noticeInformation: input.noticeInformation, productIdentity: input.productIdentity, rawExtraction: input.rawExtraction, contextId: input.contextId, operationId: input.operationId, fields, fieldSemantics, semanticGuidance: FEATURE_SEMANTIC_GUIDANCE, documents }),
        fieldSemantics, semanticGuidance: FEATURE_SEMANTIC_GUIDANCE,
        ...terminologyProfile(input.terminology),
        contextId: input.contextId, operationId: input.operationId, features: fields, sources: documents,
        visualRules: (input.visualRules ?? []).filter(r => fields.some(f => f.key === r.featureKey)),
        maxSearchCalls: 6, maxVisualCalls: 2
      }))
    }
  }
  return groups
}

export const DOCUMENT_EVIDENCE_OWNED_TOOLS = ['bom_lifecycle_document_evidence_group', 'bom_lifecycle_document_evidence_search', 'bom_lifecycle_document_evidence_visual', 'bom_lifecycle_document_evidence_submit'] as const
