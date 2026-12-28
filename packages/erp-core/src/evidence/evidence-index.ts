import { z } from 'zod'
import { erpArtifactNamespaceSchema, erpContractRefSchema, erpIdSchema, erpTimestampSchema } from '../ids.js'
import { erpEntityRefSchema } from '../refs/entity-ref.js'
import { erpScopeSchema, isErpScopeWithin } from '../scope.js'
import { erpEvidenceKindSchema, erpEvidenceRefSchema, type ErpEvidenceKind, type ErpEvidenceRef } from './evidence-ref.js'
import { ERP_EVIDENCE_INDEX_SCHEMA_VERSION } from '../version.js'

export const erpEvidenceIndexVisibilitySchema = z.enum(['private', 'scoped', 'restricted'])
export type ErpEvidenceIndexVisibility = z.infer<typeof erpEvidenceIndexVisibilitySchema>

/**
 * A searchable pointer owned by the App that produced the evidence. Core keeps
 * only the lookup contract and never stores the evidence body.
 */
export const erpEvidenceIndexEntrySchema = z
  .object({
    schemaVersion: z.literal(ERP_EVIDENCE_INDEX_SCHEMA_VERSION),
    indexId: erpIdSchema,
    scope: erpScopeSchema,
    subject: erpEntityRefSchema,
    evidence: erpEvidenceRefSchema,
    resolverRef: erpContractRefSchema,
    objectKey: z.string().trim().min(1).max(512),
    visibility: erpEvidenceIndexVisibilitySchema,
    indexedAt: erpTimestampSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (!isErpScopeWithin(value.scope, value.subject.scope)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['subject', 'scope'], message: 'Evidence subject must be within the index scope' })
    }
    if (!isErpScopeWithin(value.scope, value.evidence.source.scope)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['evidence', 'source', 'scope'], message: 'Evidence source must be within the index scope' })
    }
  })

export type ErpEvidenceIndexEntry = z.infer<typeof erpEvidenceIndexEntrySchema>

export const erpEvidenceIndexQuerySchema = z
  .object({
    scope: erpScopeSchema,
    subject: erpEntityRefSchema.optional(),
    sourcePlugin: erpArtifactNamespaceSchema.optional(),
    kinds: z.array(erpEvidenceKindSchema).min(1).max(erpEvidenceKindSchema.options.length).optional(),
    visibility: erpEvidenceIndexVisibilitySchema.optional(),
    limit: z.number().int().min(1).max(100).default(50),
    cursor: erpIdSchema.optional(),
  })
  .strict()

export type ErpEvidenceIndexQuery = z.infer<typeof erpEvidenceIndexQuerySchema>

export const erpEvidenceIndexResultSchema = z
  .object({
    entries: z.array(erpEvidenceIndexEntrySchema),
    nextCursor: erpIdSchema.optional(),
    deniedCount: z.number().int().nonnegative(),
  })
  .strict()

export type ErpEvidenceIndexResult = z.infer<typeof erpEvidenceIndexResultSchema>

export type ErpEvidenceAccessPolicy = (
  entry: ErpEvidenceIndexEntry,
  actor: { userId: string; assistantId?: string; sessionId?: string },
) => boolean | Promise<boolean>

export interface ErpEvidenceIndex {
  upsert(entry: ErpEvidenceIndexEntry): Promise<void> | void
  lookup(
    query: ErpEvidenceIndexQuery,
    actor: { userId: string; assistantId?: string; sessionId?: string },
    policy: ErpEvidenceAccessPolicy,
  ): Promise<ErpEvidenceIndexResult>
}

export function createErpEvidenceIndexEntry(input: ErpEvidenceIndexEntry): ErpEvidenceIndexEntry {
  return erpEvidenceIndexEntrySchema.parse(input)
}

export function evidenceIndexMatchesQuery(entry: ErpEvidenceIndexEntry, query: ErpEvidenceIndexQuery): boolean {
  if (!isErpScopeWithin(query.scope, entry.scope)) return false
  if (query.subject) {
    if (entry.subject.plugin !== query.subject.plugin || entry.subject.kind !== query.subject.kind || entry.subject.id !== query.subject.id) {
      return false
    }
    if (query.subject.revision !== undefined && entry.subject.revision !== query.subject.revision) return false
  }
  if (query.sourcePlugin && entry.evidence.source.plugin !== query.sourcePlugin) return false
  if (query.visibility && entry.visibility !== query.visibility) return false
  if (query.kinds && !query.kinds.includes(entry.evidence.kind as ErpEvidenceKind)) return false
  return true
}
