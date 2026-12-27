import { z } from 'zod'
import { erpActorSchema } from '../actor.js'
import { erpApprovalSchemaVersion } from '../version.js'
import { erpEvidenceRefSchema } from '../evidence/evidence-ref.js'
import { erpEntityRefSchema } from '../refs/entity-ref.js'
import { erpIdSchema, erpKindSchema, erpRevisionSchema, erpTimestampSchema } from '../ids.js'

export const erpApprovalDecisionTypeSchema = z.enum([
  'approve',
  'reject',
  'request_changes',
  'acknowledge',
])

export type ErpApprovalDecisionType = z.infer<typeof erpApprovalDecisionTypeSchema>

export const erpApprovalDecisionSchema = z
  .object({
    schemaVersion: z.literal(erpApprovalSchemaVersion),
    decisionId: erpIdSchema,
    target: erpEntityRefSchema,
    stage: erpKindSchema,
    decision: erpApprovalDecisionTypeSchema,
    decidedBy: erpActorSchema,
    expectedRevision: erpRevisionSchema,
    evidence: z.array(erpEvidenceRefSchema),
    reason: z.string().trim().min(1).max(4000).optional(),
    decidedAt: erpTimestampSchema,
  })
  .strict()

export type ErpApprovalDecision = z.infer<typeof erpApprovalDecisionSchema>
