import { documentJsonSchema } from '../../../../document-bom/runtime/contracts'
import { z } from 'zod/v3'
const text = z.string().trim().min(1)
export const evidenceSchema = z
  .object({ sourceId: z.string().uuid(), chunkId: text.max(240), quote: text.max(8000), rationale: text.max(2000) })
  .strict()
export const nodeSchema = z
  .object({
    nodeKey: text.max(180),
    parentNodeKey: text.max(180).optional(),
    itemNumber: text.max(160),
    name: text.max(300),
    quantity: z.number().finite().positive(),
    unit: text.max(40),
    version: text.max(80).optional(),
    description: z.string().max(8000).optional(),
    material: z.string().max(300).optional(),
    dimension: z.string().max(300).optional(),
    referenceDesignator: z.string().max(300).optional(),
    superBomNodeKey: text.max(160).optional(),
    componentRole: text.max(160).optional(),
    objectClassRef: text.max(160).optional(),
    materialRef: text.max(160).optional(),
    structureNodeType: text.max(160).optional(),
    remark: z.string().max(8000).optional(),
    attributes: z.record(documentJsonSchema).optional(),
    evidence: evidenceSchema.optional()
  })
  .strict()
export const featureSchema = z
  .object({
    nodeKey: text.max(180).optional(),
    featureKey: text.max(160),
    value: z.union([text.max(8000), z.number().finite(), z.boolean(), z.array(text.max(500)).min(1).max(100)]),
    evidence: evidenceSchema.optional()
  })
  .strict()
const mutation = {
  draftId: z.string().uuid(),
  expectedRevision: z.number().int().positive(),
  idempotencyKey: text.max(160),
  changeSummary: text.max(1000)
}
export const beginSchema = z
  .object({
    inspectOnly: z.boolean().optional(),
    importId: z.string().uuid().optional(),
    requestId: z.string().uuid(),
    files: z
      .array(
        z
          .object({
            path: text.max(1000),
            processor: text.max(160).optional(),
            transformerIntegration: z.string().uuid().optional()
          })
          .strict()
      )
      .min(1)
      .max(20),
    confirmed: z.literal(true),
    changeSummary: text.max(1000)
  })
  .strict()
export const readSchema = z
  .object({
    importId: z.string().uuid(),
    sourceId: z.string().uuid().optional(),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(100).default(50)
  })
  .strict()
export const prepareSchema = z
  .object({
    importId: z.string().uuid(),
    requestId: z.string().uuid(),
    mode: z.enum(['new', 'replace', 'delta']),
    baseRootId: z.string().uuid().optional(),
    expectedBaseRevision: z.number().int().positive().optional(),
    superBomVersionId: z.string().uuid(),
    itemNumber: text.max(160),
    name: text.max(300),
    sourceRevision: text.max(80),
    evidence: evidenceSchema,
    changeSummary: text.max(1000)
  })
  .strict()
export const nodesSchema = z
  .object({
    ...mutation,
    operations: z
      .array(
        z.discriminatedUnion('op', [
          z.object({ op: z.literal('upsert'), node: nodeSchema.extend({ evidence: evidenceSchema }) }).strict(),
          z
            .object({ op: z.literal('delete'), nodeKey: text.max(180), subtree: z.boolean(), evidence: evidenceSchema })
            .strict()
        ])
      )
      .min(1)
      .max(100)
  })
  .strict()
export const featuresSchema = z
  .object({
    ...mutation,
    features: z
      .array(featureSchema.extend({ evidence: evidenceSchema, resolutionEvidence: evidenceSchema.optional() }))
      .min(1)
      .max(100)
  })
  .strict()
export const validateSchema = z.object({ draftId: z.string().uuid() }).strict()
export const finalizeSchema = z.object(mutation).strict()
export const getSchema = z
  .object({
    importId: z.string().uuid(),
    draftId: z.string().uuid().optional(),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(100).default(50)
  })
  .strict()
export type ImportNode = z.infer<typeof nodeSchema>
export type ImportFeature = z.infer<typeof featureSchema>
export type ImportEvidence = z.infer<typeof evidenceSchema>
export interface ImportSource {
  id: string
  name: string
  path: string
  hash: string
  documentId?: string
  ocrAttempted?: boolean
  processor?: string
  transformerIntegration?: string
  version?: number
  total?: number
  readChunks: string[]
  chunks: Array<{ id: string; text: string; page?: number }>
  error?: string
}
export interface ImportReceipt {
  key: string
  hash: string
  revision: number
  changeSummary: string
  result?: Record<string, unknown>
}
export interface ImportIssue {
  code: string
  message: string
  target?: string
}
export const DOCUMENT_IMPORT_TOOLS = [
  'pbom_library_begin_document_import',
  'pbom_library_read_import_sources',
  'pbom_library_prepare_import_target',
  'pbom_library_write_import_nodes',
  'pbom_library_write_import_features',
  'pbom_library_validate_document_import',
  'pbom_library_finalize_document_import',
  'pbom_library_get_document_import'
] as const
