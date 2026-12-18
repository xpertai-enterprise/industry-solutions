import { z } from 'zod/v3'
import { documentEvidenceSchema, documentJsonSchema } from '../runtime/contracts'

export const investigationFindingSchema = z.object({
  value: documentJsonSchema,
  applicability: z.enum(['applicable', 'not_applicable', 'unclear']),
  scopeReason: z.string().trim().min(10).max(2000),
  valueEvidence: z.array(documentEvidenceSchema).min(1).max(10),
  scopeEvidence: z.array(documentEvidenceSchema).max(10)
}).strict()
export const conflictResearchSchema = z.object({
  groupId: z.string().uuid(), operationId: z.string(), contextId: z.string().uuid(),
  featureKey: z.string(), conflictHash: z.string(), workflowHash: z.string(),
  findings: z.array(investigationFindingSchema).min(2).max(10)
}).strict()
export type ConflictResearch = z.infer<typeof conflictResearchSchema>
export const researchEvidence = (research: ConflictResearch) => research.findings.flatMap(f => [...f.valueEvidence, ...f.scopeEvidence])
