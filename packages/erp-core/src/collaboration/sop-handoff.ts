import { z } from 'zod'
import { erpEvidenceRefSchema } from '../evidence/evidence-ref.js'
import { erpArtifactNamespaceSchema, erpIdSchema, erpKindSchema, erpRevisionSchema, erpTimestampSchema } from '../ids.js'
import { erpEntityRefSchema } from '../refs/entity-ref.js'
import { erpScopeSchema, isErpScopeWithin } from '../scope.js'
import { erpCollaborationSchemaVersion } from '../version.js'

export const erpSopHandoffStatusSchema = z.enum(['requested', 'accepted', 'blocked', 'completed', 'rejected'])
export type ErpSopHandoffStatus = z.infer<typeof erpSopHandoffStatusSchema>

/**
 * A business handoff between role-owned SOP steps. The platform pipeline owns
 * scheduling, retries, cancellation, and human waiting. This contract carries
 * the business references and authorization facts across module boundaries.
 */
export const erpSopHandoffSchema = z
  .object({
    schemaVersion: z.literal(erpCollaborationSchemaVersion),
    handoffId: erpIdSchema,
    correlationId: erpIdSchema,
    scope: erpScopeSchema,
    sourceModule: erpArtifactNamespaceSchema,
    targetModule: erpArtifactNamespaceSchema,
    sourceRole: erpKindSchema,
    targetRole: erpKindSchema,
    sopKey: erpKindSchema,
    stepKey: erpKindSchema,
    status: erpSopHandoffStatusSchema,
    action: erpKindSchema,
    source: erpEntityRefSchema,
    targets: z.array(erpEntityRefSchema).min(1),
    expectedRevision: erpRevisionSchema,
    evidence: z.array(erpEvidenceRefSchema),
    createdAt: erpTimestampSchema,
    updatedAt: erpTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.source.plugin !== value.sourceModule) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sourceModule'],
        message: 'Source module must match the source reference plugin',
      })
    }

    if (value.targets.some((target) => target.plugin !== value.targetModule)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetModule'],
        message: 'Target module must match every target reference plugin',
      })
    }

    if (!isErpScopeWithin(value.scope, value.source.scope)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['source', 'scope'],
        message: 'SOP source must be within the handoff scope',
      })
    }

    value.targets.forEach((target, index) => {
      if (!isErpScopeWithin(value.scope, target.scope)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['targets', index, 'scope'],
          message: 'SOP target must be within the handoff scope',
        })
      }
    })
  })

export type ErpSopHandoff = z.infer<typeof erpSopHandoffSchema>

export function parseErpSopHandoff(input: unknown): ErpSopHandoff {
  return erpSopHandoffSchema.parse(input)
}
