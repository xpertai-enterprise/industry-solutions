import { requirementDetailSchema } from './requirement-detail'
import { z } from 'zod/v3'
import { documentEvidenceSchema, documentJsonSchema } from '../runtime/contracts'

export const investigationCandidateSchema = z.object({
  value: documentJsonSchema.refine(v => v !== null && v !== '', 'A candidate needs an explicit value'),
  unit: z.string().max(40).optional(), rationale: z.string().trim().min(1).max(4000),
  valueEvidence: z.array(documentEvidenceSchema).min(1).max(10),
  scopeEvidence: z.array(documentEvidenceSchema).min(1).max(10)
}).strict()
export const investigatedRequirementSchema = z.object({ detail: requirementDetailSchema, evidence: z.array(documentEvidenceSchema).min(1).max(10) }).strict()
const resultShape = {
  requirements: z.array(investigatedRequirementSchema).max(20).default([]),
  outcome: z.enum(['found', 'conflict', 'not_found', 'limited', 'requires_clarification']), summary: z.string().trim().min(1).max(6000),
  limitations: z.string().max(4000), candidates: z.array(investigationCandidateSchema).max(10),
  supportingEvidence: z.array(documentEvidenceSchema).max(10)
}
function validCandidateCount(result: { outcome: string; candidates: unknown[]; requirements?: object[] }) {
  if (result.outcome === 'requires_clarification') return result.candidates.length === 0 && Boolean(result.requirements?.length)
  return result.outcome === 'found' ? result.candidates.length === 1 : result.outcome === 'conflict' ? result.candidates.length >= 2 : result.candidates.length === 0
}
export const featureInvestigationResultSchema = z.object(resultShape).strict().refine(validCandidateCount, 'found needs one candidate, conflict needs at least two, not_found/limited need none')
const inputEvidence = documentEvidenceSchema.omit({ visualReceiptId: true }).extend({ visualAssetId: z.string().optional() })
export const featureInvestigationInputSchema = z.object({
  groupId: z.string().uuid(), result: z.object({ ...resultShape,
    requirements: z.array(investigatedRequirementSchema.extend({ evidence: z.array(inputEvidence).min(1).max(10) })).max(20).default([]),
    candidates: z.array(investigationCandidateSchema.extend({ valueEvidence: z.array(inputEvidence).min(1).max(10), scopeEvidence: z.array(inputEvidence).min(1).max(10) })).max(10),
    supportingEvidence: z.array(inputEvidence).max(10)
  }).strict().refine(validCandidateCount, 'found needs one candidate, conflict needs at least two, not_found/limited need none')
}).strict()
export const featureInvestigationRecordSchema = z.object({
  relatedGapIds: z.array(z.string().uuid()).max(20).optional(),
  featureKey: z.string().optional(), gapId: z.string().uuid().optional(), groupId: z.string().uuid(), contextId: z.string().uuid(), operationId: z.string(),
  productRevision: z.number().int(), sourceHash: z.string(), workflowHash: z.string(), requestHash: z.string(),
  result: featureInvestigationResultSchema,
  evidenceRepairs: z.array(z.object({
    path: z.string(), reason: z.literal('newline_encoding'), submittedQuote: z.string().max(8000)
  }).strict()).optional(),
  queries: z.array(z.object({ query: z.string(), sourceId: z.string().nullable(), warnings: z.array(z.string()) })),
  sources: z.array(z.object({ sourceId: z.string(), revision: z.string() })),
  readReferences: z.array(z.object({ sourceId: z.string(), sourceRevision: z.string(), chunkId: z.string() })),
  previous: z.array(z.object({ value: documentJsonSchema, unit: z.string().optional() }))
}).strict()
export type FeatureInvestigationRecord = z.infer<typeof featureInvestigationRecordSchema>
