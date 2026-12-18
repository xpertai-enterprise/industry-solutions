import { z } from 'zod/v3'

const ref = z.object({ sourceId: z.string().uuid(), sourceRevision: z.string().min(1), chunkId: z.string().min(1), page: z.number().int().positive().optional() })
export const productRowSchema = ref.extend({
  rowId: z.string().min(1), tableId: z.string().min(1), lineNo: z.string().optional(),
  quote: z.string().min(1).max(32000), start: z.number().int().nonnegative(), end: z.number().int().positive(),
  cells: z.array(z.object({ columnPath: z.array(z.string().max(500)).min(1).max(8), rawValue: z.string().max(8000), quote: z.string().max(8000), inheritedFrom: z.object({ start: z.number().int().nonnegative(), end: z.number().int().positive(), quote: z.string().max(32000) }).strict().optional() }).strict()).min(1).max(100)
}).strict()
export type ProductRow = z.infer<typeof productRowSchema>
export const productRawExtractionSchema = z.object({ schemaVersion: z.literal(1), rows: z.array(productRowSchema).min(1).max(30) }).strict().refine(value => JSON.stringify(value).length <= 256000, 'Product row snapshot exceeds 256 KB; use bounded source rows')
export const productEvidenceScopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('row'), rowId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal('clause'), scopeChunkId: z.string().min(1), scopeQuote: z.string().trim().min(2).max(2000), applicability: z.enum(['product', 'all_products']),
    tableId: z.string().regex(/^[a-f0-9]{64}$/).optional(), rationale: z.string().trim().min(5).max(1000) }).strict()
])
// Notice facts are extraction drafts, never material mutations or approved baseline values.
export const noticeInformationSchema = z.object({
  schemaVersion: z.literal(1),
  changes: z.array(z.object({ id: z.string().min(1).max(100), target: z.string().min(1).max(500),
    action: z.enum(['add', 'replace', 'remove', 'update', 'unspecified']), before: z.string().max(2000).optional(), after: z.string().max(2000).optional(),
    quantityMeaning: z.enum(['per_assembly', 'delta', 'target_total', 'affected_products', 'unknown']).default('unknown'),
    evidenceId: z.string().regex(/^[a-f0-9]{64}$/), quote: z.string().min(1).max(4000)
  }).strict()).max(100)
}).strict()
