import { z } from 'zod'
import { erpEvidenceSchemaVersion } from '../version.js'
import { erpIdSchema, erpRevisionSchema } from '../ids.js'
import { erpEntityRefSchema } from '../refs/entity-ref.js'

export const erpEvidenceKindSchema = z.enum([
  'document',
  'attachment',
  'table_row',
  'tool_output',
  'decision',
])

export type ErpEvidenceKind = z.infer<typeof erpEvidenceKindSchema>

export const erpEvidenceRefSchema = z
  .object({
    schemaVersion: z.literal(erpEvidenceSchemaVersion),
    evidenceId: erpIdSchema,
    source: erpEntityRefSchema,
    kind: erpEvidenceKindSchema,
    label: z.string().trim().min(1).max(256).optional(),
    contentHash: z.string().trim().min(8).max(256).optional(),
    version: z.string().trim().min(1).max(128).optional(),
    sourceRevision: erpRevisionSchema.optional(),
    excerpt: z.string().trim().max(2000).optional(),
  })
  .strict()

export type ErpEvidenceRef = z.infer<typeof erpEvidenceRefSchema>
