import { z } from 'zod/v3'
import { documentFeatureObservationSchema } from './contracts'
import { agentEvidenceInputSchema } from './evidence-refs'

export const documentEvidenceSubmitInput = z.object({ groupId: z.string().uuid(), results: z.array(z.object({
  featureKey: z.string().min(1).max(160), status: z.enum(['identified', 'no_result', 'failed']), reason: z.string().max(1000).optional(),
  observations: z.array(documentFeatureObservationSchema.omit({ featureKey: true }).extend({
    evidence: z.array(agentEvidenceInputSchema).min(1).max(20)
  }).strict()).max(10).default([])
}).strict()).min(1).max(10) }).strict()
